package org.legeneral.pas

import android.content.Context
import org.json.JSONObject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Same import path for background and foreground. Conditional commits protect cross-device races. */
internal object SleepImport {
    private val lock = Mutex()
    data class Outcome(val written: Boolean, val preserved: Boolean, val error: HttpResult? = null,
                       val preservedSource: Pair<String, String?>? = null)
    suspend fun send(context: Context, uid: String, night: ImportedNight, automatic: Boolean,
                     permitted: suspend () -> Boolean): Outcome = withContext(Dispatchers.IO) {
        lock.withLock {
            fun sessionMatches() = Auth.uid(context) == uid && Auth.isSignedIn(context)
            if (!sessionMatches() || !permitted()) throw CancellationException("Import no longer authorized")
            val token = Auth.freshIdToken(context)
            if (!sessionMatches() || !permitted()) throw CancellationException("Import no longer authorized")
            val known = AutoSleep.wasImported(context, uid, night.day)
            // A conditional write makes a stale Google estimate unable to overwrite a new Health Connect import.
            repeat(3) {
                val existing = Firestore.sleepDocument(token, uid, night.day)
                val target = existing?.fields?.optJSONObject("target")?.optString("integerValue")?.toLongOrNull()
                    ?: Firestore.sleepTarget(token, uid)
                val body = SleepSync.commitBody(Config.PROJECT_ID, uid, night, target, existing?.updateTime, true)
                val fields = JSONObject(body).getJSONArray("writes").getJSONObject(0).getJSONObject("update").getJSONObject("fields")
                if (!AutoSleepPolicy.shouldWrite(existing?.fields, fields, known, automatic)) {
                    if (existing?.fields?.has("night") == true && sessionMatches() && permitted()) AutoSleep.recordImport(context, uid, night.day)
                    return@withLock Outcome(false, existing?.fields?.has("night") == true,
                        preservedSource = existing?.fields?.let(AutoSleepPolicy::preservedSource))
                }
                currentCoroutineContext().ensureActive()
                if (!sessionMatches() || !permitted()) throw CancellationException("Import no longer authorized")
                val result = Firestore.commit(token, body)
                if (result.ok) {
                    if (sessionMatches() && permitted()) AutoSleep.recordImport(context, uid, night.day)
                    return@withLock Outcome(true, false)
                }
                // Retry a conditional conflict by rereading the current document.
                if (result.code !in listOf(409, 412, 400) || !result.body.contains("FAILED_PRECONDITION") && !result.body.contains("ABORTED") && !result.body.contains("ALREADY_EXISTS"))
                    return@withLock Outcome(false, false, result)
            }
            return@withLock Outcome(false, false, HttpResult(409, "Concurrent import"))
        }
    }
}
