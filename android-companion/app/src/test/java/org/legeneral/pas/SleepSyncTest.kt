package org.legeneral.pas

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class SleepSyncTest {
    private val zone = ZoneId.of("Europe/Paris")
    private fun time(s: String) = Instant.parse(s)
    private fun session(start: String, end: String, minutes: Long? = null) =
        SleepWindow(time(start), time(end), minutes)

    @Test fun latestCompletedNightIgnoresAfternoonNapAndFutureRecord() {
        val records = listOf(
            session("2026-12-19T22:00:00Z", "2026-12-20T06:00:00Z", 425),
            session("2026-12-20T13:00:00Z", "2026-12-20T13:30:00Z"),
            session("2026-12-20T23:00:00Z", "2026-12-21T06:00:00Z"),
        )
        assertEquals(ImportedNight("2026-12-20", 425), SleepSync.latest(records, time("2026-12-20T14:00:00Z"), zone)?.copy(start=null,end=null))
    }

    @Test fun aShortNightCountsAndAnEarlyNapDoesNotReplaceIt() {
        val records = listOf(
            session("2026-12-20T01:00:00Z", "2026-12-20T01:50:00Z"),
            session("2026-12-20T03:30:00Z", "2026-12-20T04:05:00Z"),
        )
        assertEquals(ImportedNight("2026-12-20", 50), SleepSync.latest(records, time("2026-12-20T13:00:00Z"), zone)?.copy(start=null,end=null))
    }

    @Test fun elapsedMinutesAcrossDstAndWakeDate() {
        val record = session("2026-10-24T21:00:00Z", "2026-10-25T06:00:00Z")
        assertEquals(ImportedNight("2026-10-25", 540), SleepSync.latest(listOf(record), time("2026-10-25T12:00:00Z"), zone)?.copy(start=null,end=null))
    }

    @Test fun emptyOldOrNapDoesNotBecomeAZero() {
        val now = time("2026-12-20T16:00:00Z")
        assertNull(SleepSync.latest(emptyList(), now, zone))
        assertNull(SleepSync.latest(listOf(session("2026-12-17T22:00:00Z", "2026-12-18T06:00:00Z")), now, zone))
        assertNull(SleepSync.latest(listOf(session("2026-12-20T13:00:00Z", "2026-12-20T16:00:00Z")), now, zone))
        assertNull(SleepSync.latest(listOf(session("2026-12-19T22:00:00Z", "2026-12-20T06:00:00Z", 0)), now, zone))
    }

    @Test fun payloadOnlyUpdatesTheSeparateOwnerDateDocument() {
        val body = JSONObject(SleepSync.commitBody("p", "uid", ImportedNight("2026-12-20", 425), 450))
        val write = body.getJSONArray("writes").getJSONObject(0)
        val update = write.getJSONObject("update")
        assertTrue(update.getString("name").endsWith("/users/uid/data/piliers-hc-2026-12-20"))
        assertEquals(setOf("night", "target", "source"), update.getJSONObject("fields").keys().asSequence().toSet())
        assertEquals("425", update.getJSONObject("fields").getJSONObject("night").getString("integerValue"))
        assertEquals("450", update.getJSONObject("fields").getJSONObject("target").getString("integerValue"))
    }
    @Test fun directEstimateIsFallbackOnlyAndNeverAddedToHealthConnect() {
        val direct = ImportedNight("2026-12-24", 432, "google-sleep")
        val hc = ImportedNight("2026-12-24", 419)
        assertEquals(hc, SleepSync.preferred(hc, direct))
        assertEquals(direct, SleepSync.preferred(ImportedNight("2026-12-23", 420), direct))
        assertEquals(direct, SleepSync.preferred(null, direct))
    }

    @Test fun googlePayloadIdentifiesSourceWithoutChangingManualDoc() {
        val night = ImportedNight("2026-12-24", 432, "google-sleep", time("2026-12-23T22:57:00Z"), time("2026-12-24T06:09:00Z"))
        val update = JSONObject(SleepSync.commitBody("p", "uid", night, 480)).getJSONArray("writes").getJSONObject(0).getJSONObject("update")
        val fields=update.getJSONObject("fields")
        assertEquals("google-sleep", fields.getJSONObject("source").getString("stringValue"))
        assertEquals("2026-12-23T22:57:00Z", fields.getJSONObject("start").getString("stringValue"))
        assertFalse(fields.has("deep"))
        assertTrue(update.getString("name").endsWith("/users/uid/data/piliers-hc-2026-12-24"))
    }

    @Test fun absentOrOverlappingStagesAreNotInvented() {
        val start = time("2026-12-23T23:00:00Z")
        val end = time("2026-12-24T06:00:00Z")
        assertEquals(emptyMap<String, Long>(), SleepSync.stageMinutes(start, end, emptyList()))
        assertEquals(mapOf("deep" to 120L, "light" to 300L, "awake" to 0L), SleepSync.stageMinutes(start, end, listOf(
            StageWindow(start, start.plusSeconds(7200), "deep"), StageWindow(start.plusSeconds(7200), end, "light"))))
        assertEquals(emptyMap<String, Long>(), SleepSync.stageMinutes(start, end, listOf(StageWindow(start, end, "light"),StageWindow(start,end,"deep"))))
    }
    @Test fun timelineUsesMeasuredOffsetsAndPreservesGapsInChronologicalOrder() {
        val start = time("2026-12-24T23:00:00Z")
        val end = start.plusSeconds(8 * 3600)
        val windows = listOf(StageWindow(start.plusSeconds(7200), start.plusSeconds(9000), "rem"),
            StageWindow(start, start.plusSeconds(3600), "deep"),
            StageWindow(start.plusSeconds(9000), start.plusSeconds(9600), "awake"),
            StageWindow(start.plusSeconds(9600), start.plusSeconds(9700), "unknown"))
        val timeline = SleepSync.timeline(start, end, windows)
        assertEquals(listOf(StageSegment("deep",0,3600), StageSegment("rem",7200,9000),
            StageSegment("awake",9000,9600), StageSegment("unknown",9600,9700)), timeline)
        val night = SleepSync.latest(listOf(SleepWindow(start, end, 450, timeline=timeline, origin="sleep-as-android")),
            end.plusSeconds(60), zone)!!
        val fields = JSONObject(SleepSync.commitBody("p", "uid", night, 480)).getJSONArray("writes")
            .getJSONObject(0).getJSONObject("update").getJSONObject("fields")
        val values = fields.getJSONObject("timeline").getJSONObject("arrayValue").getJSONArray("values")
        assertEquals(4, values.length())
        val rem = values.getJSONObject(1).getJSONObject("mapValue").getJSONObject("fields")
        assertEquals("rem", rem.getJSONObject("stage").getString("stringValue"))
        assertEquals("7200", rem.getJSONObject("startOffsetSeconds").getString("integerValue"))
        assertEquals("9000", rem.getJSONObject("endOffsetSeconds").getString("integerValue"))
        assertEquals("sleep-as-android", fields.getJSONObject("origin").getString("stringValue"))
        assertEquals("450", fields.getJSONObject("night").getString("integerValue"))
    }

    @Test fun invalidTimelineMustNeverBeSentAndUnknownDoesNotCountAsMeasuredSleep() {
        val start = time("2026-12-24T23:00:00Z")
        val end = start.plusSeconds(6000)
        assertTrue(SleepSync.timeline(start,end,listOf(StageWindow(start,start.plusSeconds(3000),"light"),StageWindow(start.plusSeconds(2000),end,"rem"))).isEmpty())
        assertTrue(SleepSync.timeline(start,end,listOf(StageWindow(start.minusSeconds(1),end,"light"))).isEmpty())
        assertTrue(SleepSync.timeline(start,end,listOf(StageWindow(start,end,"made-up"))).isEmpty())
        val invalid = ImportedNight("2026-12-25", 100,start=start,end=end,timeline=listOf(StageSegment("rem",0,7000)))
        val google = invalid.copy(source="google-sleep",timeline=listOf(StageSegment("rem",0,6000)), origin="sleep-as-android")
        val fields = { n: ImportedNight -> JSONObject(SleepSync.commitBody("p","uid",n,null)).getJSONArray("writes").getJSONObject(0).getJSONObject("update").getJSONObject("fields") }
        assertFalse(fields(invalid).has("timeline"))
        assertFalse(fields(google).has("timeline"))
        assertFalse(fields(google).has("origin"))
        assertEquals(emptyMap<String,Long>(), SleepSync.stageMinutes(start,end,listOf(StageWindow(start,end,"unknown"))))
    }

    @Test fun verifiedSleepWithRealPhasesWinsAgainstLongerGenericDuplicateButNotShortFragment() {
        val start = time("2026-12-24T23:00:00Z")
        val generic = SleepWindow(start, start.plusSeconds(8*3600), 480, timeline=listOf(StageSegment("sleeping",0,28800)))
        val detailed = SleepWindow(start.plusSeconds(300), start.plusSeconds(7*3600+1800), 445,
            stages=mapOf("rem" to 90L), timeline=listOf(StageSegment("rem",0,5400)), origin="sleep-as-android")
        val now = start.plusSeconds(12*3600)
        assertEquals("sleep-as-android", SleepSync.latest(listOf(generic,detailed),now,zone)?.origin)
        val fragment = detailed.copy(end=start.plusSeconds(3600), minutes=55,
            stages=mapOf("rem" to 20L), timeline=listOf(StageSegment("rem",0,1200)))
        assertNull(SleepSync.latest(listOf(generic,fragment),now,zone)?.origin)
        val richerOther = generic.copy(stages=mapOf("rem" to 105L), timeline=listOf(StageSegment("rem",0,6300)))
        assertNull(SleepSync.latest(listOf(richerOther,detailed),now,zone)?.origin)
    }

}
