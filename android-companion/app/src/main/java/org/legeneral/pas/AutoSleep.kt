package org.legeneral.pas

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Opt-in local to the signed-in account; never stored as a global or server-side permission. */
internal object AutoSleep {
    private const val PERIODIC = "sleep-auto-periodic"
    private const val EVENT = "sleep-auto-event"
    private fun prefs(c: Context) = c.getSharedPreferences("auto_sleep", Context.MODE_PRIVATE)
    fun generation(c: Context): String? = prefs(c).getString("generation", null)
    fun allowed(c: Context, generation: String?): Boolean = AutoSleepPolicy.allowed(
        prefs(c).getString("owner", null), Auth.uid(c), generation(c), generation) && Auth.isSignedIn(c)
    fun enabled(c: Context) = allowed(c, generation(c))

    fun enable(c: Context) {
        val uid = Auth.uid(c) ?: return
        if (!enabled(c)) {
            val p = prefs(c)
            p.edit().putString("owner", uid).putString("generation", UUID.randomUUID().toString()).remove("status").apply()
        }
        schedule(c)
    }

    fun disable(c: Context) {
        prefs(c).edit().remove("owner").remove("generation").remove("status").apply()
        WorkManager.getInstance(c).cancelUniqueWork(PERIODIC)
        WorkManager.getInstance(c).cancelUniqueWork(EVENT)
    }

    fun logout(c: Context) {
        disable(c)
        prefs(c).edit().clear().apply()
    }

    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    fun schedule(c: Context) {
        val generation = generation(c) ?: return
        if (!allowed(c, generation)) return
        val work = PeriodicWorkRequestBuilder<SleepAutoWorker>(2, TimeUnit.HOURS)
            .setInputData(workDataOf("generation" to generation)).setConstraints(network).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, work)
    }

    fun trigger(c: Context) {
        val generation = generation(c) ?: return
        if (!allowed(c, generation)) return
        val work = OneTimeWorkRequestBuilder<SleepAutoWorker>()
            .setInputData(workDataOf("generation" to generation)).setConstraints(network).build()
        WorkManager.getInstance(c).enqueueUniqueWork(EVENT, ExistingWorkPolicy.KEEP, work)
    }

    fun status(c: Context): String? = if (enabled(c)) prefs(c).getString("status", null) else null
    fun status(c: Context, generation: String?, value: String) {
        if (allowed(c, generation)) prefs(c).edit().putString("status", value).apply()
    }
    fun lastDay(c: Context): String? =
        if (prefs(c).getString("historyOwner", null) == Auth.uid(c)) prefs(c).getString("lastDay", null) else null
    fun wasImported(c: Context, uid: String, day: String): Boolean {
        val p = prefs(c)
        return p.getString("historyOwner", null) == uid && p.getStringSet("days", emptySet())?.contains(day) == true
    }
    @Synchronized fun recordImport(c: Context, uid: String, day: String) {
        if (Auth.uid(c) != uid) return
        val p = prefs(c)
        val same = p.getString("historyOwner", null) == uid
        val old = if (same) p.getStringSet("days", emptySet()).orEmpty() else emptySet()
        val days = (old + day).sortedDescending().take(7)
        p.edit().putString("historyOwner", uid).putStringSet("days", days.toSet())
            .putString("lastDay", days.first()).putString("lastSyncAt", Instant.now().toString()).apply()
    }
}
