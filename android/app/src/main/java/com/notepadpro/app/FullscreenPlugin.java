package com.notepadpro.app;

import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/*
 * Immersive full-screen plugin for writing.
 *
 * setImmersive({enabled:true}) hides the Android status and navigation
 * bars (sticky immersive flags — a swipe from the edge briefly reveals
 * them, then they fade back), giving the page the whole display while
 * the user writes. {enabled:false} restores the system bars.
 * The web layer calls this when the editor opens/closes, based on the
 * "Full screen writing" setting.
 */
@CapacitorPlugin(name = "Fullscreen")
public class FullscreenPlugin extends Plugin {

    private boolean immersive = false;

    @PluginMethod
    public void setImmersive(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        immersive = enabled != null && enabled;
        getActivity().runOnUiThread(this::apply);
        call.resolve();
    }

    private void apply() {
        View decor = getActivity().getWindow().getDecorView();
        if (immersive) {
            decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN);
        } else {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (immersive) {
            getActivity().runOnUiThread(this::apply);
        }
    }
}
