package cn.gxa3.poker;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(HotspotPlugin.class);
        registerPlugin(GxOrientationPlugin.class);
        super.onCreate(savedInstanceState);
        if (bridge == null) return;
        // The app starts in portrait; the table screen's GxOrientation plugin switches
        // requestedOrientation while it is open and restores portrait when it closes.
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        // Keep https://localhost a secure camera context. Only the debug client
        // may connect to mixed-content LAN servers selected by the user.
        WebSettings settings = bridge.getWebView().getSettings();
        settings.setMixedContentMode(BuildConfig.DEBUG
            ? WebSettings.MIXED_CONTENT_ALWAYS_ALLOW : WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setAllowFileAccess(false);
        settings.setSupportZoom(false);
    }

    @Override
    public void onResume() {
        super.onResume();
        // Never force portrait on resume: it would undo the plugin's landscape
        // orientation when the user returns from the system UI. The manifest
        // default is portrait, and GxOrientationPlugin.stop()/onDestroy restore it.
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsetsCompat.Type.systemBars());
        }
    }
}
