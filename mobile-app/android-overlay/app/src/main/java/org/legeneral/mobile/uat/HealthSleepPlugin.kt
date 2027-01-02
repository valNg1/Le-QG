package org.legeneral.mobile.uat

import android.content.Intent
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.*
import org.legeneral.pas.HealthSleepReader
import java.time.Instant
import java.time.ZoneId

@CapacitorPlugin(name = "HealthSleep")
class HealthSleepPlugin : Plugin() {
    private val worker = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private fun response(status: String) = JSObject().put("status", status)
    private suspend fun statusValue(): String = try {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) "unavailable"
        else if (HealthSleepReader.canRead(context, false)) "ready" else "permission_required"
    } catch (_: SecurityException) { "permission_required" } catch (_: Exception) { "error" }

    private fun reply(call: PluginCall, work: suspend () -> JSObject) {
        worker.launch {
            val result = try { work() } catch (e: CancellationException) { throw e }
              catch (_: SecurityException) { response("permission_required") }
              catch (_: Exception) { response("error") }
            withContext(Dispatchers.Main) { call.resolve(result) }
        }
    }
    @PluginMethod fun status(call: PluginCall) = reply(call) { response(statusValue()) }
    @PluginMethod fun requestPermission(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.resolve(response("unavailable"));return
        }
        startActivityForResult(call, Intent(activity, SleepPermissionActivity::class.java), "permissionResult")
    }
    @ActivityCallback private fun permissionResult(call: PluginCall?, result: ActivityResult) {
        if (call != null) reply(call) { response(statusValue()) }
    }
    @PluginMethod fun readLatestNight(call: PluginCall) = reply(call) {
        val status = statusValue()
        if (status != "ready") response(status)
        else {
            val night = HealthSleepReader.read(context, Instant.now(), ZoneId.systemDefault())
            // Recheck the permission after the read; never expose stale data after revocation.
            if (statusValue() != "ready") response("permission_required")
            else if (night == null) response("no_night")
            else response("ok").put("night", NightPayload.toJson(night))
        }
    }
    override fun handleOnResume() { notifyListeners("foreground", JSObject()) }
    override fun handleOnDestroy() { worker.cancel() }
}
