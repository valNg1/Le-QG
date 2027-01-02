package org.legeneral.mobile.uat
import org.json.JSONObject
import org.json.JSONArray
import org.legeneral.pas.ImportedNight

/** Plain allowlisted data; no Health Connect record IDs, raw samples or account names. */
internal object NightPayload {
    fun toJson(night: ImportedNight): JSONObject {
        val out=JSONObject().put("date",night.day).put("night",night.minutes).put("source","health-connect")
        if(night.start!=null&&night.end!=null){out.put("start",night.start.toString()).put("end",night.end.toString())}
        if(night.origin=="sleep-as-android")out.put("origin",night.origin)
        for((name,minutes) in night.stages) if(name in setOf("awake","light","deep","rem")&&minutes in 0..1440)out.put(name,minutes)
        if(night.timeline.isNotEmpty())out.put("timeline",JSONArray().apply{for(s in night.timeline)put(JSONObject().put("stage",s.stage).put("startOffsetSeconds",s.startOffsetSeconds).put("endOffsetSeconds",s.endOffsetSeconds))})
        return out
    }
}
