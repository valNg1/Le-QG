package org.legeneral.pas

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import com.google.android.gms.location.SleepSegmentEvent
import java.time.Instant
import java.time.ZoneId

/** Store the estimate locally; enqueue an import only after explicit automatic-sync consent. */
class GoogleSleepReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val prefs = GoogleSleep.prefs(context)
        val uid = Auth.uid(context)
        if (intent.action != GoogleSleep.ACTION || uid == null || !GoogleSleep.allowed(context) ||
            prefs.getString("owner", null) != uid || !SleepSegmentEvent.hasEvents(intent)) return
        val now = Instant.now()
        val latest = SleepSegmentEvent.extractEvents(intent)
            .filter { it.status == SleepSegmentEvent.STATUS_SUCCESSFUL && it.endTimeMillis > it.startTimeMillis }
            .mapNotNull { event ->
                val start = Instant.ofEpochMilli(event.startTimeMillis)
                val end = Instant.ofEpochMilli(event.endTimeMillis)
                val minutes = event.segmentDurationMillis / 60000L
                val night = SleepSync.latest(listOf(SleepWindow(start, end, minutes)), now, ZoneId.systemDefault())
                if (night == null) null else event
            }.maxByOrNull { it.endTimeMillis } ?: return
        if (latest.endTimeMillis < prefs.getLong("end", 0)) return
        prefs.edit().putLong("start", latest.startTimeMillis).putLong("end", latest.endTimeMillis)
            .putLong("minutes", latest.segmentDurationMillis / 60000L).apply()
        AutoSleep.trigger(context)
    }
}

internal object GoogleSleep {
    const val ACTION = "org.legeneral.pas.GOOGLE_SLEEP"
    fun prefs(context: Context) = context.getSharedPreferences("google_sleep", Context.MODE_PRIVATE)
    fun allowed(c: Context) = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
        c.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED
    fun pending(c: Context): PendingIntent {
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(c, 102, Intent(c, GoogleSleepReceiver::class.java).setAction(ACTION), flags)
    }
    fun begin(c: Context, uid: String) {
        val p = prefs(c)
        if (p.getString("owner", null) != uid) p.edit().clear().putString("owner", uid).apply()
    }
    fun clear(c: Context) { prefs(c).edit().clear().apply() }
    fun latest(c: Context, now: Instant, zone: ZoneId): ImportedNight? {
        val uid = Auth.uid(c) ?: return null
        val p = prefs(c)
        if (!allowed(c) || p.getString("owner", null) != uid || !p.contains("end")) return null
        val start = Instant.ofEpochMilli(p.getLong("start", 0))
        val end = Instant.ofEpochMilli(p.getLong("end", 0))
        return SleepSync.latest(listOf(SleepWindow(start, end, p.getLong("minutes", 0))), now, zone)
            ?.copy(source = "google-sleep")
    }
}
