package org.legeneral.mobile.uat;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HealthSleepPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
