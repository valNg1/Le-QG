package org.legeneral.mobile.uat
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import org.legeneral.pas.HealthSleepReader

/** Internal activity in the same APK, using the official Health Connect result contract. */
class SleepPermissionActivity : ComponentActivity() {
    private val launcher = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { _ -> finish() }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            if (HealthConnectClient.getSdkStatus(this) != HealthConnectClient.SDK_AVAILABLE) { finish();return }
            try { launcher.launch(setOf(HealthSleepReader.readSleep)) } catch (_: Exception) { finish() }
        }
    }
}
