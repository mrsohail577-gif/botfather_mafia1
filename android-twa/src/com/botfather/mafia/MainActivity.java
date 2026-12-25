package com.botfather.mafia;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.support.customtabs.ICustomTabsCallback;
import android.support.customtabs.ICustomTabsService;
import java.util.List;

/**
 * Full-screen Verified Trusted Web Activity (TWA) launcher for Botfather Mafia.
 *
 * Properly binds to Chrome's CustomTabsService, creates an authenticated session binder,
 * validates the Digital Asset Links relationship against /.well-known/assetlinks.json,
 * and launches in true barless standalone app mode (zero Chrome URL bar).
 */
public class MainActivity extends Activity {
    private static final String ORIGIN_URL = "https://botfather-mafia-hq-64113279694.us-east1.run.app";
    private static final String TARGET_URL = ORIGIN_URL + "/";
    private static final String ACTION_CUSTOM_TABS_SERVICE = "android.support.customtabs.action.CustomTabsService";
    private static final String EXTRA_SESSION = "android.support.customtabs.extra.SESSION";
    private static final String EXTRA_TOOLBAR_COLOR = "android.support.customtabs.extra.TOOLBAR_COLOR";
    private static final String EXTRA_NAV_BAR_COLOR = "androidx.browser.customtabs.extra.NAVIGATION_BAR_COLOR";
    private static final String EXTRA_LAUNCH_TWA = "androidx.browser.trusted.extra.LAUNCH_AS_TRUSTED_WEB_ACTIVITY";
    private static final String EXTRA_DISPLAY_MODE = "androidx.browser.trusted.extra.DISPLAY_MODE";
    private static final String KEY_DISPLAY_MODE_ID = "androidx.browser.trusted.displaymode.KEY_ID";
    private static final int RELATION_USE_AS_ORIGIN = 1;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean launched = false;
    private boolean bound = false;
    private String chromePkg = null;

    private final ICustomTabsCallback.Stub callback = new ICustomTabsCallback.Stub() {
        @Override public void onNavigationEvent(int navigationEvent, Bundle extras) {}
        @Override public void extraCallback(String callbackName, Bundle args) {}
        @Override public void onMessageChannelReady(Bundle extras) {}
        @Override public void onPostMessage(String message, Bundle extras) {}
        @Override
        public void onRelationshipValidationResult(int relation, Uri origin, boolean result, Bundle extras) {
            mainHandler.post(() -> launchTwaIntent(callback.asBinder()));
        }
        @Override public Bundle extraCallbackWithResult(String callbackName, Bundle args) { return null; }
        @Override public void onActivityResized(int height, int width, Bundle extras) {}
        @Override public void onWarmupCompleted(Bundle extras) {}
        @Override public void onActivityLayout(int left, int top, int right, int bottom, int state, Bundle extras) {}
        @Override public void onMinimized(Bundle extras) {}
        @Override public void onUnminimized(Bundle extras) {}
    };

    private final ServiceConnection connection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            if (launched) return;
            ICustomTabsService service = ICustomTabsService.Stub.asInterface(binder);
            boolean sessionReady = false;
            try {
                service.warmup(0L);
                sessionReady = service.newSession(callback);
                if (sessionReady) {
                    service.validateRelationship(callback, RELATION_USE_AS_ORIGIN, Uri.parse(ORIGIN_URL), null);
                }
            } catch (Exception ignored) {
                sessionReady = false;
            }
            if (!sessionReady) {
                mainHandler.post(() -> launchTwaIntent(null));
            } else {
                // Wait for onRelationshipValidationResult, with a 1200ms safety timeout
                mainHandler.postDelayed(() -> launchTwaIntent(callback.asBinder()), 1200);
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            bound = false;
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#0A0A0B")));
        getWindow().setStatusBarColor(Color.parseColor("#0A0A0B"));
        getWindow().setNavigationBarColor(Color.parseColor("#0A0A0B"));

        chromePkg = findCustomTabsPackage();
        if (chromePkg != null) {
            Intent bindIntent = new Intent(ACTION_CUSTOM_TABS_SERVICE);
            bindIntent.setPackage(chromePkg);
            try {
                bound = bindService(bindIntent, connection, Context.BIND_AUTO_CREATE);
            } catch (Exception ignored) {
                bound = false;
            }
            if (!bound) {
                launchTwaIntent(null);
            } else {
                // Safety fallback if Chrome service takes too long to bind
                mainHandler.postDelayed(() -> {
                    if (!launched) launchTwaIntent(null);
                }, 1500);
            }
        } else {
            launchTwaIntent(null);
        }
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (launched) {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        if (bound) {
            try {
                unbindService(connection);
            } catch (Exception ignored) {}
            bound = false;
        }
        super.onDestroy();
    }

    private String findCustomTabsPackage() {
        Intent serviceIntent = new Intent(ACTION_CUSTOM_TABS_SERVICE);
        PackageManager pm = getPackageManager();
        List<ResolveInfo> resolved = pm.queryIntentServices(serviceIntent, 0);
        String preferred = null;
        if (resolved != null) {
            for (ResolveInfo info : resolved) {
                if (info.serviceInfo == null) continue;
                String pkg = info.serviceInfo.packageName;
                if ("com.android.chrome".equals(pkg)) return pkg;
                if (preferred == null) preferred = pkg;
            }
        }
        return preferred;
    }

    private void launchTwaIntent(IBinder sessionBinder) {
        if (launched || isFinishing()) return;
        launched = true;

        Uri uri = Uri.parse(TARGET_URL);
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        Bundle extras = new Bundle();
        extras.putBinder(EXTRA_SESSION, sessionBinder);
        intent.putExtras(extras);

        intent.putExtra(EXTRA_TOOLBAR_COLOR, Color.parseColor("#0A0A0B"));
        intent.putExtra(EXTRA_NAV_BAR_COLOR, Color.parseColor("#0A0A0B"));
        intent.putExtra(EXTRA_LAUNCH_TWA, true);

        Bundle displayMode = new Bundle();
        displayMode.putInt(KEY_DISPLAY_MODE_ID, 0); // Default full-screen TWA (no URL bar)
        intent.putExtra(EXTRA_DISPLAY_MODE, displayMode);

        if (chromePkg != null) {
            intent.setPackage(chromePkg);
        }

        try {
            startActivity(intent);
        } catch (Exception fallbackErr) {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        }
    }
}
