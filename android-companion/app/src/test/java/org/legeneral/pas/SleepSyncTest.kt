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
}
