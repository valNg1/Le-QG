package org.legeneral.pas

import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

internal data class StageWindow(val start: Instant, val end: Instant, val type: String)
internal data class SleepWindow(val start: Instant, val end: Instant, val minutes: Long? = null,
                               val stages: Map<String, Long> = emptyMap())
internal data class ImportedNight(val day: String, val minutes: Long, val source: String = "health-connect",
                                  val start: Instant? = null, val end: Instant? = null,
                                  val stages: Map<String, Long> = emptyMap())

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
            record.end to ImportedNight(day.toString(), minutes, start = record.start, end = record.end, stages = record.stages)
        }.maxWithOrNull(compareBy<Pair<Instant, ImportedNight>>({ it.second.day }, { it.second.minutes }, { it.first }))?.second
    }

    /** Pick one night, preferring Health Connect when both cover the same wake date. */
    fun preferred(health: ImportedNight?, google: ImportedNight?): ImportedNight? =
        if (health == null || google != null && google.day > health.day) google else health

    /** No invented phases: only nonoverlapping periods within the measured session. */
    fun stageMinutes(start: Instant, end: Instant, stages: List<StageWindow>): Map<String, Long> {
        if (stages.isEmpty()) return emptyMap()
        val accepted = setOf("awake", "light", "deep", "rem", "sleeping", "unknown")
        val ordered = stages.sortedBy { it.start }
        if (ordered.any { it.start < start || it.end > end || it.end <= it.start || it.type !in accepted } ||
            ordered.zipWithNext().any { (a, b) -> a.end > b.start }) return emptyMap()
        val seconds = ordered.groupBy { it.type }.mapValues { (_, parts) -> parts.sumOf { Duration.between(it.start, it.end).seconds } }
        val visible = seconds.filterKeys { it in setOf("awake", "light", "deep", "rem") }.mapValues { it.value / 60 }.toMutableMap()
        if (!seconds.containsKey("awake") && !seconds.containsKey("unknown") &&
            seconds.values.sum() == Duration.between(start, end).seconds) visible["awake"] = 0
        return visible
    }

    private fun int(value: Long) = JSONObject().put("integerValue", value.toString())
    private fun string(value: String) = JSONObject().put("stringValue", value)

    fun commitBody(projectId: String, uid: String, night: ImportedNight, target: Long?, updateTime: String? = null, conditional: Boolean = false): String {
        val fields = JSONObject().put("night", int(night.minutes)).put("source", string(night.source))
        if (night.start != null && night.end != null && night.end > night.start) {
            fields.put("start", string(night.start.toString())).put("end", string(night.end.toString()))
        }
        if (night.source == "health-connect") night.stages.forEach { (key, value) ->
            if (key in setOf("awake", "light", "deep", "rem") && value in 0..1440) fields.put(key, int(value))
        }
        if (target != null && target in 1..1440) fields.put("target", int(target))
        val name = "projects/$projectId/databases/(default)/documents/users/$uid/data/piliers-hc-${night.day}"
        val write = JSONObject().put("update", JSONObject().put("name", name).put("fields", fields))
        if (conditional) write.put("currentDocument", if (updateTime == null) JSONObject().put("exists", false)
            else JSONObject().put("updateTime", updateTime))
        return JSONObject().put("writes", JSONArray().put(write)).toString()
    }
}
