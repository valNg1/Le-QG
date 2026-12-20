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
        assertEquals(ImportedNight("2026-12-20", 425), SleepSync.latest(records, time("2026-12-20T14:00:00Z"), zone))
    }

    @Test fun aShortNightCountsAndAnEarlyNapDoesNotReplaceIt() {
        val records = listOf(
            session("2026-12-20T01:00:00Z", "2026-12-20T01:50:00Z"),
            session("2026-12-20T03:30:00Z", "2026-12-20T04:05:00Z"),
        )
        assertEquals(ImportedNight("2026-12-20", 50), SleepSync.latest(records, time("2026-12-20T13:00:00Z"), zone))
    }

    @Test fun elapsedMinutesAcrossDstAndWakeDate() {
        val record = session("2026-10-24T21:00:00Z", "2026-10-25T06:00:00Z")
        assertEquals(ImportedNight("2026-10-25", 540), SleepSync.latest(listOf(record), time("2026-10-25T12:00:00Z"), zone))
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
        assertEquals(setOf("night", "target"), update.getJSONObject("fields").keys().asSequence().toSet())
        assertEquals("425", update.getJSONObject("fields").getJSONObject("night").getString("integerValue"))
        assertEquals("450", update.getJSONObject("fields").getJSONObject("target").getString("integerValue"))
    }
}
