package org.legeneral.pas

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import java.time.Instant
import java.time.ZoneId

/** Only reads completed nights, only for the current consenting account. */
class SleepAutoWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val c = applicationContext
        val generation = inputData.getString("generation")
        if (!AutoSleep.allowed(c, generation)) return Result.success()
        val uid = Auth.uid(c) ?: return Result.success()
        try {
            val now = Instant.now()
            val zone = ZoneId.systemDefault()
            val google = GoogleSleep.latest(c, now, zone)
            val health = try {
                if (HealthSleepReader.canRead(c, true)) HealthSleepReader.read(c, now, zone) else null
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { null }
            val night = SleepSync.preferred(health, google)
            if (night == null) {
                AutoSleep.status(c, generation, "En attente d'une nuit disponible et des autorisations nécessaires.")
                return Result.success()
            }
            val outcome = SleepImport.send(c, uid, night, true) {
                AutoSleep.allowed(c, generation) &&
                    if (night.source == "health-connect") HealthSleepReader.canRead(c, true)
                    else GoogleSleep.allowed(c) && GoogleSleep.prefs(c).getString("owner", null) == uid
            }
            if (outcome.error != null) {
                AutoSleep.status(c, generation, "Import différé. Réessayez si nécessaire.")
                return if (outcome.error.code == 429 || outcome.error.code >= 500 || outcome.error.code == 409) Result.retry() else Result.success()
            }
            AutoSleep.status(c, generation, if (outcome.written || outcome.preserved) "Nuit du ${night.day} disponible."
                else "Import non recréé : la nuit a déjà été synchronisée puis supprimée.")
            return Result.success()
        } catch (e: CancellationException) {
            if (!AutoSleep.allowed(c, generation)) return Result.success()
            throw e
        } catch (_: AuthException) {
            AutoSleep.status(c, generation, "Session à renouveler : reconnectez-vous.")
            return Result.success()
        } catch (_: Exception) {
            AutoSleep.status(c, generation, "Import différé. Nouvelle tentative automatique.")
            return Result.retry()
        }
    }
}
