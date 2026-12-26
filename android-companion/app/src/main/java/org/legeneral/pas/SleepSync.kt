package org.legeneral.pas

import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

internal data class StageWindow(val start: Instant, val end: Instant, val type: String)
internal data class StageSegment(val stage: String, val startOffsetSeconds: Long, val endOffsetSeconds: Long)
internal data class SleepWindow(val start: Instant, val end: Instant, val minutes: Long? = null,
                               val stages: Map<String, Long> = emptyMap(),
                               val timeline: List<StageSegment> = emptyList(), val origin: String? = null)
internal data class ImportedNight(val day: String, val minutes: Long, val source: String = "health-connect",
                                  val start: Instant? = null, val end: Instant? = null,
                                  val stages: Map<String, Long> = emptyMap(),
                                  val timeline: List<StageSegment> = emptyList(), val origin: String? = null)

internal object SleepSync {
    /** Select one completed night, not a daytime nap and not multiple sources added together. */
    fun latest(records: List<SleepWindow>, now: Instant, zone: ZoneId): ImportedNight? {
        val today = now.atZone(zone).toLocalDate()
        val candidates = records.asSequence().mapNotNull { record ->
            val day = record.end.atZone(zone).toLocalDate()
            if (record.end <= record.start || record.end > now || day < today.minusDays(1)) return@mapNotNull null
            val windowStart = day.minusDays(1).atTime(22, 0).atZone(zone).toInstant()
            val windowEnd = day.atTime(6, 0).atZone(zone).toInstant()
            val overnight = Duration.between(maxOf(record.start, windowStart), minOf(record.end, windowEnd)).toMinutes()
            val elapsed = Duration.between(record.start, record.end).toMinutes()
            val minutes = record.minutes ?: elapsed
            if (overnight < 30 || minutes !in 1..minOf(1440L, elapsed)) return@mapNotNull null
            record.end to ImportedNight(day.toString(), minutes, start = record.start, end = record.end, stages = record.stages,
                timeline = record.timeline, origin = record.origin)
        }.map { it.second }.toList()
        val longest = candidates.maxWithOrNull(compareBy<ImportedNight>({ it.day }, { it.minutes }, { it.end })) ?: return null
        // A verified Sleep record for the same physical night can be slightly shorter than
        // a generic in-bed summary. Use measured phases, not the longer generic duration.
        // A small fragment must not replace the main session; at least half the main
        // session window must overlap, and a richer measured timeline stays preferred.
        return candidates.filter { candidate ->
            candidate.day == longest.day && candidate.origin == "sleep-as-android" &&
                detailedSeconds(candidate) >= detailedSeconds(longest) && sameMainNight(candidate, longest)
        }.maxWithOrNull(compareBy<ImportedNight>({ detailedSeconds(it) }, { it.minutes }, { it.end })) ?: longest
    }

    private fun detailedSeconds(night: ImportedNight): Long {
        val measured = setOf("awake", "light", "deep", "rem")
        return if (night.timeline.isNotEmpty()) night.timeline.filter { it.stage in measured }.sumOf { it.endOffsetSeconds - it.startOffsetSeconds }
            else night.stages.filterKeys { it in measured }.values.sum() * 60
    }

    private fun sameMainNight(candidate: ImportedNight, main: ImportedNight): Boolean {
        val a = candidate.start ?: return false
        val b = candidate.end ?: return false
        val c = main.start ?: return false
        val d = main.end ?: return false
        val overlap = Duration.between(maxOf(a,c),minOf(b,d)).seconds
        return overlap * 2 >= Duration.between(c,d).seconds
    }

    /** Pick one night, preferring Health Connect when both cover the same wake date. */
    fun preferred(health: ImportedNight?, google: ImportedNight?): ImportedNight? =
        if (health == null || google != null && google.day > health.day) google else health

    private val stageTypes = setOf("awake", "light", "deep", "rem", "sleeping", "unknown")
    private const val maxSegments = 4096

    /** Reject malformed/overlapping stages as a whole; gaps stay unclassified. */
    private fun validatedWindows(start: Instant, end: Instant, stages: List<StageWindow>): List<StageWindow>? {
        if (end <= start || stages.isEmpty() || stages.size > maxSegments) return null
        val ordered = stages.sortedBy { it.start }
        if (ordered.any { it.start < start || it.end > end || it.end <= it.start || it.type !in stageTypes } ||
            ordered.zipWithNext().any { (a, b) -> a.end > b.start }) return null
        return ordered
    }

    /** Seconds relative to the measured start, never extrapolate or fill gaps. */
    fun timeline(start: Instant, end: Instant, stages: List<StageWindow>): List<StageSegment> =
        validatedWindows(start, end, stages)?.mapNotNull { stage ->
            val from = Duration.between(start, stage.start).seconds
            val to = Duration.between(start, stage.end).seconds
            if (to > from) StageSegment(stage.type, from, to) else null
        }.orEmpty()

    private fun validTimeline(start: Instant, end: Instant, timeline: List<StageSegment>): Boolean {
        val elapsed = Duration.between(start, end).seconds
        return timeline.isNotEmpty() && timeline.size <= maxSegments &&
            timeline.all { it.stage in stageTypes && it.startOffsetSeconds >= 0 &&
                it.endOffsetSeconds > it.startOffsetSeconds && it.endOffsetSeconds <= elapsed } &&
            timeline.zipWithNext().none { (a,b) -> a.endOffsetSeconds > b.startOffsetSeconds }
    }

    /** No invented phases: only nonoverlapping periods within the measured session. */
    fun stageMinutes(start: Instant, end: Instant, stages: List<StageWindow>): Map<String, Long> {
        val ordered = validatedWindows(start, end, stages) ?: return emptyMap()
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
        if (night.source == "health-connect") {
            if (night.origin == "sleep-as-android") fields.put("origin", string(night.origin))
            if (night.start != null && night.end != null && validTimeline(night.start, night.end, night.timeline)) {
                val values = JSONArray()
                for (segment in night.timeline) {
                    val entry = JSONObject().put("stage", string(segment.stage))
                        .put("startOffsetSeconds", int(segment.startOffsetSeconds))
                        .put("endOffsetSeconds", int(segment.endOffsetSeconds))
                    values.put(JSONObject().put("mapValue", JSONObject().put("fields", entry)))
                }
                fields.put("timeline", JSONObject().put("arrayValue", JSONObject().put("values", values)))
            }
        }
        if (target != null && target in 1..1440) fields.put("target", int(target))
        val name = "projects/$projectId/databases/(default)/documents/users/$uid/data/piliers-hc-${night.day}"
        val write = JSONObject().put("update", JSONObject().put("name", name).put("fields", fields))
        if (conditional) write.put("currentDocument", if (updateTime == null) JSONObject().put("exists", false)
            else JSONObject().put("updateTime", updateTime))
        return JSONObject().put("writes", JSONArray().put(write)).toString()
    }
}
