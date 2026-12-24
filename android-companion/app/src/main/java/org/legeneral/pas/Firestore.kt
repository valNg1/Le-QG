package org.legeneral.pas

import org.json.JSONObject

/** Envoi atomique vers Firestore (REST officiel), authentifié par le jeton de l'utilisateur. */
object Firestore {
    fun commit(idToken: String, body: String): HttpResult = Http.post(
        "https://firestore.googleapis.com/v1/projects/${Config.PROJECT_ID}/databases/(default)/documents:commit",
        body,
        headers = mapOf("Authorization" to "Bearer $idToken"),
    )

    /** Never replace a previously imported Health Connect record with a less detailed Google estimate. */
    fun hasHealthConnectImport(idToken: String, uid: String, day: String): Boolean {
        val res = Http.get(
            "https://firestore.googleapis.com/v1/projects/${Config.PROJECT_ID}/databases/(default)/documents/users/$uid/data/piliers-hc-$day",
            mapOf("Authorization" to "Bearer $idToken"),
        )
        if (res.code == 404) return false
        if (!res.ok) throw IllegalStateException("Import existant indisponible")
        val fields = JSONObject(res.body).optJSONObject("fields") ?: return false
        return fields.has("night") && fields.optJSONObject("source")?.optString("stringValue") != "google-sleep"
    }

    fun sleepTarget(idToken: String, uid: String): Long? {
        val res = Http.get(
            "https://firestore.googleapis.com/v1/projects/${Config.PROJECT_ID}/databases/(default)/documents/users/$uid/data/piliers-v1-settings",
            mapOf("Authorization" to "Bearer $idToken"),
        )
        if (res.code == 404) return null
        if (!res.ok) throw IllegalStateException("Repère de sommeil indisponible")
        return JSONObject(res.body).optJSONObject("fields")?.optJSONObject("target")
            ?.optString("integerValue")?.toLongOrNull()?.takeIf { it in 1..1440 }
    }

    fun explain(res: HttpResult): String = when (res.code) {
        401 -> "Session refusée : reconnectez-vous."
        403 -> "Refusé par les règles Firestore. Les règles « Santé & Équilibre » sont-elles publiées dans la Console Firebase ?"
        else -> "Échec de l'envoi (code ${res.code})."
    }
}
