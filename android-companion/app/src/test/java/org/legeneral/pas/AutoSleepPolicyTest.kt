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

    @Test fun conditionalCommitUsesExistingVersionOrRequiresAbsence() {
        val existing = JSONObject(SleepSync.commitBody("p", "uid", health, 480, "2026-12-24T07:00:00Z", true))
            .getJSONArray("writes").getJSONObject(0).getJSONObject("currentDocument")
        assertEquals("2026-12-24T07:00:00Z", existing.getString("updateTime"))
        val absent = JSONObject(SleepSync.commitBody("p", "uid", health, 480, null, true))
            .getJSONArray("writes").getJSONObject(0).getJSONObject("currentDocument")
        assertFalse(absent.getBoolean("exists"))
    }
}
