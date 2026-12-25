package com.botfather.mafia;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import java.util.List;

/**
 * Lightweight Trusted Web Activity / Chrome Custom Tabs launcher for Botfather Mafia.
 * Uses Chrome's native engine so Google OAuth, WebGL 3D, and Web Speech work cleanly
 * without Android WebView's 403 disallowed_useragent block.
 */
public class MainActivity extends Activity {
    private static final String TARGET_URL = "https://botfather-mafia-hq-64113279694.us-east1.run.app/";
    private static final String EXTRA_SESSION = "android.support.customtabs.extra.SESSION";
    private static final String EXTRA_TOOLBAR_COLOR = "android.support.customtabs.extra.TOOLBAR_COLOR";
    private static final String EXTRA_NAV_BAR_COLOR = "androidx.browser.customtabs.extra.NAVIGATION_BAR_COLOR";
    private static final String EXTRA_LAUNCH_TWA = "androidx.browser.trusted.extra.LAUNCH_AS_TRUSTED_WEB_ACTIVITY";
    private static final String EXTRA_SHARE_STATE = "androidx.browser.customtabs.extra.SHARE_STATE";

    private boolean launched = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        launchApp();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (launched) {
            finish();
        }
    }

    private String findCustomTabsPackage() {
        Intent serviceIntent = new Intent("android.support.customtabs.action.CustomTabsService");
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

    private void launchApp() {
        Uri uri = Uri.parse(TARGET_URL);
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        Bundle extras = new Bundle();
        extras.putBinder(EXTRA_SESSION, null);
        intent.putExtras(extras);
        intent.putExtra(EXTRA_TOOLBAR_COLOR, Color.parseColor("#0A0A0B"));
        intent.putExtra(EXTRA_NAV_BAR_COLOR, Color.parseColor("#0A0A0B"));
        intent.putExtra(EXTRA_LAUNCH_TWA, true);
        intent.putExtra(EXTRA_SHARE_STATE, 2);

        String chromePkg = findCustomTabsPackage();
        if (chromePkg != null) {
            intent.setPackage(chromePkg);
        }

        try {
            launched = true;
            startActivity(intent);
        } catch (Exception fallbackErr) {
            Intent browserIntent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(browserIntent);
        }
    }
}
