package org.legeneral.pas

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import java.time.Instant
import java.time.ZoneId

/** Same consent and non-destructive import path, whether scheduled or resumed on screen. */
internal object SleepAutoSync {
    enum class Outcome { COMPLETE, RETRY }

    suspend fun run(c: Context, generation: String?, background: Boolean,
                    foregroundActive: suspend () -> Boolean = { false }): Outcome {
        suspend fun allowed(): Boolean = AutoSleepPolicy.runAllowed(
            AutoSleep.allowed(c, generation), background, !background && foregroundActive())
        if (!allowed()) return Outcome.COMPLETE
        val uid = Auth.uid(c) ?: return Outcome.COMPLETE
        val prefix = if (background) "En arrière-plan : " else "À l’ouverture : "
        suspend fun status(value: String) {
            // Do not write a stale result after pause, account switch or opt-out.
            if (allowed()) AutoSleep.status(c, generation, prefix + value)
        }
        try {
            val now = Instant.now()
            val zone = ZoneId.systemDefault()
            val google = GoogleSleep.latest(c, now, zone)
            var healthState = HealthReadState.UNAVAILABLE
            val health = try {
                if (HealthConnectClient.getSdkStatus(c) != HealthConnectClient.SDK_AVAILABLE) null
                else if (HealthSleepReader.canRead(c, background)) {
                    if (!allowed()) return Outcome.COMPLETE
                    HealthSleepReader.read(c, now, zone).also { healthState = HealthReadState.READ }
                } else { healthState = HealthReadState.DENIED; null }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { null }
            if (!allowed()) return Outcome.COMPLETE
            val decision = AutoSleepPolicy.decide(background, healthState, health, google)
            val night = decision.night
            if (night == null) {
                status(decision.waiting)
                return Outcome.COMPLETE
            }
            // Automatic foreground retry is still automatic, preserving deliberate deletions.
            val outcome = SleepImport.send(c, uid, night, true) {
                allowed() && if (night.source == "health-connect") HealthSleepReader.canRead(c, background)
                    else GoogleSleep.allowed(c) && GoogleSleep.prefs(c).getString("owner", null) == uid
            }
            if (outcome.error != null) {
                status("Import différé. Réessayez si nécessaire.")
                return if (outcome.error.code == 429 || outcome.error.code >= 500 || outcome.error.code == 409) Outcome.RETRY else Outcome.COMPLETE
            }
            val displayed = outcome.preservedSource?.let { night.copy(source=it.first, origin=it.second) } ?: night
            status(AutoSleepPolicy.importStatus(displayed, now.atZone(zone).toLocalDate().toString(), outcome.written || outcome.preserved) +
                if (displayed.source == "google-sleep" && health == null) " " + decision.waiting else "")
            return Outcome.COMPLETE
        } catch (e: CancellationException) {
            if (!AutoSleep.allowed(c, generation)) return Outcome.COMPLETE
            throw e
        } catch (_: AuthException) {
            status("Session à renouveler : reconnectez-vous.")
            return Outcome.COMPLETE
        } catch (_: Exception) {
            status("Import différé. Nouvelle tentative automatique.")
            return Outcome.RETRY
        }
    }
}

/** Only reads completed nights, only for the current consenting account. */
class SleepAutoWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = when (SleepAutoSync.run(applicationContext, inputData.getString("generation"), true)) {
        SleepAutoSync.Outcome.COMPLETE -> Result.success()
        SleepAutoSync.Outcome.RETRY -> Result.retry()
    }
}
