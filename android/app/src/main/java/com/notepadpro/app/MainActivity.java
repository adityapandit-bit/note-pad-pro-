package com.notepadpro.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Local plugin (not in capacitor.plugins.json): lets the web layer
        // download a release APK and open the Android installer for updates.
        registerPlugin(NotePadUpdaterPlugin.class);
        // Immersive full-screen while writing (hides status/nav bars).
        registerPlugin(FullscreenPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
