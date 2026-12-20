package org.legeneral.pas

import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

internal data class SleepWindow(val start: Instant, val end: Instant, val minutes: Long? = null)
internal data class ImportedNight(val day: String, val minutes: Long)

internal object SleepSync {
    /** Select one completed night, not a daytime nap and not multiple sources added together. */
    fun latest(records: List<SleepWindow>, now: Instant, zone: ZoneId): ImportedNight? {
        val today = now.atZone(zone).toLocalDate()
        return records.asSequence().mapNotNull { record ->
            val day = record.end.atZone(zone).toLocalDate()
            if (record.end <= record.start || record.end > now || day < today.minusDays(1)) return@mapNotNull null
            val windowStart = day.minusDays(1).atTime(22, 0).atZone(zone).toInstant()
            val windowEnd = day.atTime(6, 0).atZone(zone).toInstant()
            val overnight = Duration.between(maxOf(record.start, windowStart), minOf(record.end, windowEnd)).toMinutes()
            val elapsed = Duration.between(record.start, record.end).toMinutes()
            val minutes = record.minutes ?: elapsed
            if (overnight < 30 || minutes !in 1..minOf(1440L, elapsed)) return@mapNotNull null
            record.end to ImportedNight(day.toString(), minutes)
        }.maxWithOrNull(compareBy<Pair<Instant, ImportedNight>>({ it.second.day }, { it.second.minutes }, { it.first }))?.second
    }

    private fun int(value: Long) = JSONObject().put("integerValue", value.toString())

    fun commitBody(projectId: String, uid: String, night: ImportedNight, target: Long?): String {
        val fields = JSONObject().put("night", int(night.minutes))
        if (target != null && target in 1..1440) fields.put("target", int(target))
        val name = "projects/$projectId/databases/(default)/documents/users/$uid/data/piliers-hc-${night.day}"
        return JSONObject().put("writes", JSONArray().put(
            JSONObject().put("update", JSONObject().put("name", name).put("fields", fields)),
        )).toString()
    }
}
