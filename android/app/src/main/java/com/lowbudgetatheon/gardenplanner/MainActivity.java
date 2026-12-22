package com.lowbudgetatheon.gardenplanner;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.app.NotificationManager;
import android.os.Build;
import android.provider.Settings;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * A thin shell around the planner in assets/www. Pages load from
 * https://appassets.androidplatform.net so browser storage works normally and
 * the garden is saved on the phone. The "GP" bridge adds clipboard copy,
 * saving a backup file, the app version, status bar colors and job
 * notifications. The only internet use is the free Open-Meteo weather
 * forecast for the location chosen in Settings; the garden stays on the phone.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final int PICK_FILE = 42;
    private static final int SAVE_FILE = 43;
    private static final int ASK_NOTIFY = 44;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSave;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        web.setBackgroundColor(Color.parseColor(night ? "#121510" : "#F3F1EA"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true; // outside links open in the phone's browser
            }
        });
        // Lets <input type="file"> open the phone's file picker (seed CSVs, restoring a backup)
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    startActivityForResult(i, PICK_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "GP");

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(START);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE && fileCallback != null) {
            Uri[] picked = null;
            if (result == RESULT_OK && data != null && data.getData() != null) picked = new Uri[]{data.getData()};
            fileCallback.onReceiveValue(picked);
            fileCallback = null;
            return;
        }
        if (request == SAVE_FILE) {
            boolean ok = false;
            if (result == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData())) {
                    if (os != null) { os.write(pendingSave.getBytes(StandardCharsets.UTF_8)); ok = true; }
                } catch (IOException e) { ok = false; }
            }
            pendingSave = null;
            web.evaluateJavascript("window.__gpSaved && window.__gpSaved(" + ok + ")", null);
            return;
        }
        super.onActivityResult(request, result, data);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.gpResume && window.gpResume()", null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == ASK_NOTIFY) {
            prefsAsked();
            web.evaluateJavascript("window.__gpNotify && window.__gpNotify(" + notifyOn() + ")", null);
        }
    }

    private void prefsAsked() { Notifier.prefs(this).edit().putBoolean("asked", true).apply(); }

    private boolean notifyOn() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        return nm != null && nm.areNotificationsEnabled();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // The page closes an open bed plan or selection first; otherwise the app closes.
        web.evaluateJavascript("(window.gpBack && window.gpBack()) === true", v -> {
            if (!"true".equals(v)) leave();
        });
    }

    private void leave() { super.onBackPressed(); }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    class Bridge {
        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
            catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Garden Planner", text));
        }

        /* Save a text file (the backup) wherever the user picks */
        @JavascriptInterface
        public void saveFile(String name, String text) {
            ui.post(() -> {
                pendingSave = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("application/json");
                i.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, SAVE_FILE); }
                catch (Exception e) { pendingSave = null; web.evaluateJavascript("window.__gpSaved && window.__gpSaved(false)", null); }
            });
        }

        /* Next 15 days of jobs plus the notification settings, as JSON */
        @JavascriptInterface
        public void setSchedule(String json) {
            Notifier.prefs(MainActivity.this).edit().putString("sched", json).apply();
            Notifier.channels(MainActivity.this);
            Notifier.schedule(MainActivity.this);
        }

        /* Job ids ticked off from a notification; cleared once read */
        @JavascriptInterface
        public String takeDone() {
            String d = Notifier.prefs(MainActivity.this).getString("done", "[]");
            Notifier.prefs(MainActivity.this).edit().putString("done", "[]").apply();
            return d;
        }

        /* "granted", "ask" (Android 13+ and not asked yet) or "denied" */
        @JavascriptInterface
        public String notifyStatus() {
            if (notifyOn()) return "granted";
            if (Build.VERSION.SDK_INT >= 33 && !Notifier.prefs(MainActivity.this).getBoolean("asked", false)) return "ask";
            return "denied";
        }

        @JavascriptInterface
        public void requestNotify() {
            ui.post(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
                        && !Notifier.prefs(MainActivity.this).getBoolean("asked", false)) {
                    requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, ASK_NOTIFY);
                } else {
                    web.evaluateJavascript("window.__gpNotify && window.__gpNotify(" + notifyOn() + ")", null);
                }
            });
        }

        @JavascriptInterface
        public void openNotifySettings() {
            ui.post(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    startActivity(i);
                } catch (Exception e) {
                    try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
                }
            });
        }

        @JavascriptInterface
        public void setBarColor(final String hex, final boolean light) {
            ui.post(() -> {
                try {
                    int c = Color.parseColor(hex);
                    Window w = getWindow();
                    w.setStatusBarColor(c);
                    w.setNavigationBarColor(c);
                    View dv = w.getDecorView();
                    int lightFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    int f = dv.getSystemUiVisibility();
                    dv.setSystemUiVisibility(light ? (f | lightFlags) : (f & ~lightFlags));
                } catch (Exception ignored) { }
            });
        }
    }
}
