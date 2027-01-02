package org.legeneral.mobile.uat
import org.junit.Test
import org.junit.Assert.*
import org.legeneral.pas.ImportedNight
import org.legeneral.pas.StageSegment
import java.time.Instant

class NightPayloadTest {
    @Test fun missingPhaseIsNotInventedAndNoUnrelatedFields() {
        val result=NightPayload.toJson(ImportedNight("2027-01-02",450,start=Instant.parse("2027-01-01T22:00:00Z"),end=Instant.parse("2027-01-02T06:00:00Z"),stages=mapOf("light" to 120L,"unknown" to 30L),timeline=listOf(StageSegment("light",0,7200)),origin="sleep-as-android"))
        assertEquals(450,result.getInt("night"));assertEquals("sleep-as-android",result.getString("origin"));assertEquals(120,result.getInt("light"));assertFalse(result.has("rem"));assertFalse(result.has("unknown"));assertFalse(result.has("uid"));assertEquals(1,result.getJSONArray("timeline").length())
    }
}
