package org.legeneral.pas

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AutoSleepPolicyTest {
    private val google = ImportedNight("2026-12-24", 432, "google-sleep")
    private val health = ImportedNight("2026-12-24", 419, stages = mapOf("rem" to 90L))
    private fun fields(night: ImportedNight) = JSONObject(SleepSync.commitBody("p", "uid", night, 480))
        .getJSONArray("writes").getJSONObject(0).getJSONObject("update").getJSONObject("fields")

    @Test fun consentIsAccountAndActivationBound() {
        assertTrue(AutoSleepPolicy.allowed("uid", "uid", "on", "on"))
        assertFalse(AutoSleepPolicy.allowed("uid", "another", "on", "on"))
        assertFalse(AutoSleepPolicy.allowed("uid", null, "on", "on"))
        assertFalse(AutoSleepPolicy.allowed("uid", "uid", null, "on"))
        assertFalse(AutoSleepPolicy.allowed("uid", "uid", "new", "old"))
    }

    @Test fun backgroundHealthNeedsBothPermissionsAndFeature() {
        assertTrue(AutoSleepPolicy.canReadHealth(true, true, true, true))
        assertFalse(AutoSleepPolicy.canReadHealth(true, false, true, true))
        assertFalse(AutoSleepPolicy.canReadHealth(true, true, false, true))
        assertFalse(AutoSleepPolicy.canReadHealth(true, true, true, false))
        assertTrue(AutoSleepPolicy.canReadHealth(false, true, false, false))
    }

    @Test fun duplicateDoesNotWriteAndDetailedSourceCanUpgradeGoogle() {
        assertFalse(AutoSleepPolicy.shouldWrite(fields(health), fields(health), true, true))
        assertFalse(AutoSleepPolicy.shouldWrite(fields(health), fields(google), true, true))
        assertTrue(AutoSleepPolicy.shouldWrite(fields(google), fields(health), true, true))
        assertTrue(AutoSleepPolicy.shouldWrite(null, fields(google), false, true))
        assertFalse(AutoSleepPolicy.shouldWrite(null, fields(google), true, true))
        assertTrue(AutoSleepPolicy.shouldWrite(null, fields(google), true, false))
    }

    @Test fun incompleteHealthUpdateCannotEraseAvailablePhases() {
        assertFalse(AutoSleepPolicy.shouldWrite(fields(health), fields(health.copy(stages=emptyMap())), true, true))
    }

    private fun withTimeline(fields: JSONObject, segments: List<Triple<String, Long, Long>>): JSONObject {
        val values = org.json.JSONArray()
        for ((stage, start, end) in segments) {
            val map = JSONObject().put("stage", JSONObject().put("stringValue", stage))
                .put("startOffsetSeconds", JSONObject().put("integerValue", start.toString()))
                .put("endOffsetSeconds", JSONObject().put("integerValue", end.toString()))
            values.put(JSONObject().put("mapValue", JSONObject().put("fields", map)))
        }
        return fields.put("timeline", JSONObject().put("arrayValue", JSONObject().put("values", values)))
    }

    @Test fun addingTimelineToIdenticalTotalsTriggersUpdate() {
        val existing = fields(health)
        val candidate = withTimeline(fields(health), listOf(Triple("rem", 0L, 5400L)))
        assertTrue(AutoSleepPolicy.shouldWrite(existing, candidate, true, true))
        assertFalse(AutoSleepPolicy.shouldWrite(candidate, candidate, true, true))
    }

    @Test fun neitherManualNorBackgroundUpdateCanEraseExistingTimeline() {
        val existing = withTimeline(fields(health), listOf(Triple("light",0L,1200L), Triple("rem", 1200L, 6600L)))
        assertFalse(AutoSleepPolicy.shouldWrite(existing, fields(health), true, true))
        assertFalse(AutoSleepPolicy.shouldWrite(existing, fields(health), true, false))
        val poorer = withTimeline(fields(health.copy(minutes=418)), listOf(Triple("sleeping",0L,6600L)))
        assertFalse(AutoSleepPolicy.shouldWrite(existing, poorer, true, false))
        val richer = withTimeline(fields(health), listOf(Triple("deep",0L,1200L), Triple("rem", 1200L,6600L), Triple("light",6600L, 7200L)))
        assertTrue(AutoSleepPolicy.shouldWrite(existing, richer, true, true))
    }

    @Test fun foregroundCatchUpNeedsAutoConsentAndAnActiveActivity() {
        assertTrue(AutoSleepPolicy.runAllowed(true, false, true))
        assertFalse(AutoSleepPolicy.runAllowed(true, false, false))
        assertFalse(AutoSleepPolicy.runAllowed(false, false, true))
        assertTrue(AutoSleepPolicy.runAllowed(true, true, false))
        assertFalse(AutoSleepPolicy.runAllowed(false, true, false))
        // Foreground needs normal sleep permission, not the additional background permission.
        assertTrue(AutoSleepPolicy.canReadHealth(false, true, false, false))
        assertFalse(AutoSleepPolicy.canReadHealth(true, true, false, false))
    }

    @Test fun missingExportIsDistinctFromMissingBackgroundPermission() {
        val denied = AutoSleepPolicy.decide(true, HealthReadState.DENIED, health, null)
        assertNull(denied.night)
        assertTrue(denied.waiting.contains("arrière-plan"))
        val empty = AutoSleepPolicy.decide(false, HealthReadState.READ, null, null)
        assertNull(empty.night)
        assertTrue(empty.waiting.contains("export"))
        val unavailable = AutoSleepPolicy.decide(false, HealthReadState.UNAVAILABLE, null, null)
        assertTrue(unavailable.waiting.contains("indisponible"))
        assertEquals(health, AutoSleepPolicy.decide(false, HealthReadState.READ, health, google).night)
        assertEquals(google, AutoSleepPolicy.decide(true, HealthReadState.DENIED, health, google).night)
    }

    @Test fun previousNightIsNotPresentedAsTodaysAndGoogleRemainsAnEstimate() {
        val result = AutoSleepPolicy.importStatus(google, "2026-12-25", true)
        assertTrue(result.contains("24"))
        assertTrue(result.contains("aujourd’hui"))
        assertTrue(result.contains("estimation"))
        assertTrue(AutoSleepPolicy.importStatus(health, "2026-12-24", false).contains("supprimée"))
    }

    @Test fun actualSleepPhasesUpgradeGenericLongerCoverage() {
        val generic = withTimeline(fields(health.copy(stages=emptyMap(), minutes=480)), listOf(Triple("sleeping",0L,28800L)))
        val detailed = withTimeline(fields(health.copy(origin="sleep-as-android",minutes=445)), listOf(Triple("rem",0L,5400L)))
        assertTrue(AutoSleepPolicy.shouldWrite(generic,detailed,true,true))
        assertFalse(AutoSleepPolicy.shouldWrite(detailed,generic,true,true))
    }

    @Test fun laterShortSleepFragmentCannotReplaceWholeStoredNight() {
        val generic = fields(health.copy(stages=emptyMap(),minutes=480))
        val short = withTimeline(fields(health.copy(minutes=55,origin="sleep-as-android")), listOf(Triple("rem",0L,1200L)))
        assertFalse(AutoSleepPolicy.shouldWrite(generic,short,true,true))
        assertFalse(AutoSleepPolicy.shouldWrite(fields(google.copy(minutes=480)),short,true,true))
        val a = java.time.Instant.parse("2026-12-24T00:00:00Z")
        val b = a.plusSeconds(8*3600)
        val whole = fields(health.copy(stages=emptyMap(),minutes=480,start=a,end=b))
        val disjoint = fields(health.copy(minutes=445,origin="sleep-as-android",start=b,end=b.plusSeconds(445*60L)))
        assertFalse(AutoSleepPolicy.shouldWrite(whole,disjoint,true,true))
    }

    @Test fun preservedRecordKeepsItsOwnSourceNotCandidateFallback() {
        val old = fields(health.copy(origin="sleep-as-android"))
        val retained = AutoSleepPolicy.preservedSource(old)
        assertEquals("health-connect",retained.first)
        assertEquals("sleep-as-android",retained.second)
        assertTrue(AutoSleepPolicy.importStatus(health.copy(origin="sleep-as-android"),"2026-12-24",true).contains("Sleep as Android"))
        assertEquals("google-sleep" to null,AutoSleepPolicy.preservedSource(fields(google)))
    }

    @Test fun conditionalCommitUsesExistingVersionOrRequiresAbsence() {
        val existing = JSONObject(SleepSync.commitBody("p", "uid", health, 480, "2026-12-24T07:00:00Z", true))
            .getJSONArray("writes").getJSONObject(0).getJSONObject("currentDocument")
        assertEquals("2026-12-24T07:00:00Z", existing.getString("updateTime"))
        val absent = JSONObject(SleepSync.commitBody("p", "uid", health, 480, null, true))
            .getJSONArray("writes").getJSONObject(0).getJSONObject("currentDocument")
        assertFalse(absent.getBoolean("exists"))
    }
}
