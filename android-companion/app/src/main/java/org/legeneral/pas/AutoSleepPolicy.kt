package org.legeneral.pas

import org.json.JSONObject

/** Pure consent and import policy, shared by manual and automatic sync. */
internal object AutoSleepPolicy {
    fun allowed(owner: String?, currentUid: String?, currentGeneration: String?, jobGeneration: String?): Boolean =
        owner != null && owner == currentUid && currentGeneration != null && currentGeneration == jobGeneration

    fun canReadHealth(background: Boolean, sleep: Boolean, feature: Boolean, backgroundPermission: Boolean): Boolean =
        sleep && (!background || feature && backgroundPermission)

    fun shouldWrite(existing: JSONObject?, candidate: JSONObject, previouslyImported: Boolean, automatic: Boolean): Boolean {
        if (existing == null) return !automatic || !previouslyImported
        if (!existing.has("night")) return true
        val oldGoogle = existing.optJSONObject("source")?.optString("stringValue") == "google-sleep"
        val newGoogle = candidate.optJSONObject("source")?.optString("stringValue") == "google-sleep"
        if (!oldGoogle && newGoogle) return false
        // Do not lose measured phases to a less detailed later reading.
        if (!oldGoogle && !newGoogle && automatic &&
            listOf("awake", "light", "deep", "rem").any { existing.has(it) && !candidate.has(it) }) return false
        val keys = setOf("night", "source", "start", "end", "awake", "light", "deep", "rem")
        return keys.any { existing.optJSONObject(it)?.toString() != candidate.optJSONObject(it)?.toString() }
    }
}
