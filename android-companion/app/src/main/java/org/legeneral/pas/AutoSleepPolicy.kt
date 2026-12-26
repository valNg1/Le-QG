package org.legeneral.pas

import org.json.JSONObject

internal enum class HealthReadState { READ, DENIED, UNAVAILABLE }
internal data class AutoSleepDecision(val night: ImportedNight?, val waiting: String)

/** Pure consent and import policy, shared by manual and automatic sync. */
internal object AutoSleepPolicy {
    fun allowed(owner: String?, currentUid: String?, currentGeneration: String?, jobGeneration: String?): Boolean =
        owner != null && owner == currentUid && currentGeneration != null && currentGeneration == jobGeneration

    fun canReadHealth(background: Boolean, sleep: Boolean, feature: Boolean, backgroundPermission: Boolean): Boolean =
        sleep && (!background || feature && backgroundPermission)

    fun runAllowed(consented: Boolean, background: Boolean, foregroundActive: Boolean): Boolean =
        consented && (background || foregroundActive)

    /** Keep missing export, missing permission and an unavailable provider distinct. */
    fun decide(background: Boolean, healthState: HealthReadState, health: ImportedNight?, google: ImportedNight?): AutoSleepDecision {
        val night = SleepSync.preferred(if (healthState == HealthReadState.READ) health else null, google)
        val waiting = when (healthState) {
            HealthReadState.READ -> "Aucune nuit récente dans Santé Connect. Vérifiez l’export dans Sleep."
            HealthReadState.DENIED -> if (background) "Lecture Santé Connect en arrière-plan non autorisée ou indisponible. Ouvrez le compagnon pour la reprise automatique."
                else "Autorisez la lecture du sommeil dans Santé Connect."
            HealthReadState.UNAVAILABLE -> "Lecture Santé Connect indisponible. Vérifiez le service et réessayez."
        }
        return AutoSleepDecision(night, waiting)
    }

    fun importStatus(night: ImportedNight, today: String, available: Boolean): String {
        if (!available) return "Import non recréé : la nuit a déjà été synchronisée puis supprimée."
        val source = if (night.source == "google-sleep") "Google (estimation)" else "Santé Connect"
        return "Nuit du ${night.day} disponible · $source." +
            if (night.day != today) " Aucune nuit d’aujourd’hui disponible pour l’instant." else ""
    }

    /** Returns detailed and total valid coverage in seconds, not a medical quality score. */
    private fun coverage(fields: JSONObject): Pair<Long, Long> {
        val values = fields.optJSONObject("timeline")?.optJSONObject("arrayValue")?.optJSONArray("values") ?: return 0L to 0L
        if (values.length() > 4096) return 0L to 0L
        var detailed = 0L
        var total = 0L
        var last = 0L
        for (i in 0 until values.length()) {
            val item = values.optJSONObject(i)?.optJSONObject("mapValue")?.optJSONObject("fields") ?: return 0L to 0L
            val from = item.optJSONObject("startOffsetSeconds")?.optString("integerValue")?.toLongOrNull() ?: return 0L to 0L
            val to = item.optJSONObject("endOffsetSeconds")?.optString("integerValue")?.toLongOrNull() ?: return 0L to 0L
            val stage = item.optJSONObject("stage")?.optString("stringValue")
            if (from < last || to <= from || to > 7 * 86400L || stage !in setOf("awake","light","deep","rem","sleeping","unknown")) return 0L to 0L
            last = to
            if (stage in setOf("awake","light","deep","rem")) detailed += to - from
            total += to - from
        }
        return detailed to total
    }

    fun shouldWrite(existing: JSONObject?, candidate: JSONObject, previouslyImported: Boolean, automatic: Boolean): Boolean {
        if (existing == null) return !automatic || !previouslyImported
        if (!existing.has("night")) return true
        val oldGoogle = existing.optJSONObject("source")?.optString("stringValue") == "google-sleep"
        val newGoogle = candidate.optJSONObject("source")?.optString("stringValue") == "google-sleep"
        if (!oldGoogle && newGoogle) return false
        // Do not lose measured phases to a less detailed later reading.
        if (!oldGoogle && !newGoogle) {
            if (listOf("awake", "light", "deep", "rem").any { existing.has(it) && !candidate.has(it) }) return false
            val oldCoverage = coverage(existing)
            val newCoverage = coverage(candidate)
            // Prefer a complete timeline with genuine stages over a generic or shorter one.
            if (newCoverage.first < oldCoverage.first || newCoverage.second < oldCoverage.second) return false
        }
        val keys = setOf("night", "source", "start", "end", "awake", "light", "deep", "rem", "timeline", "origin")
        return keys.any { existing.optJSONObject(it)?.toString() != candidate.optJSONObject(it)?.toString() }
    }
}
