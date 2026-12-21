package com.vyro.tracker;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Calendar;

public class MainActivity extends Activity {
    private static final int REQUEST_FILE = 4101;
    private static final int REQUEST_NOTIFICATIONS = 4102;
    private static final String PREFS = "vyro_local_data";
    private WebView webView;
    private ValueCallback<Uri[]> fileChooserCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(0xFF151719);
        getWindow().setNavigationBarColor(0xFF151719);
        createNotificationChannel(this);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF151719);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setDefaultTextEncodingName("UTF-8");
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        webView.addJavascriptInterface(new VyroBridge(this), "VyroNative");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooserCallback != null) fileChooserCallback.onReceiveValue(null);
                fileChooserCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try {
                    startActivityForResult(intent, REQUEST_FILE);
                    return true;
                } catch (Exception error) {
                    fileChooserCallback = null;
                    Toast.makeText(MainActivity.this, "Image picker unavailable on this device.", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });
        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_FILE && fileChooserCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri uri = data.getData();
                try { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
                catch (Exception ignored) { }
                result = new Uri[]{uri};
            }
            fileChooserCallback.onReceiveValue(result);
            fileChooserCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
        } else {
            Toast.makeText(this, "Notifications are enabled.", Toast.LENGTH_SHORT).show();
        }
    }

    private void sendTestNotification() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestNotificationPermission();
            return;
        }
        ReminderReceiver.showNotification(this, "VYRO is ready", "Your reminders are set up on this device.", 9090);
    }

    public class VyroBridge {
        private final Context context;
        VyroBridge(Context context) { this.context = context; }

        @JavascriptInterface
        public String loadState() {
            return getSharedPreferences(PREFS, MODE_PRIVATE).getString("state", "{}");
        }

        @JavascriptInterface
        public void saveState(String json) {
            if (json == null) return;
            // Keep accidental or malformed uploads from growing the app's local preference store without limit.
            if (json.length() > 3_500_000) return;
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("state", json).apply();
        }

        @JavascriptInterface
        public void setReminders(String json) {
            if (json == null || json.length() > 20000) return;
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("reminders", json).apply();
            ReminderScheduler.schedule(context);
        }

        @JavascriptInterface
        public void requestNotifications() {
            runOnUiThread(() -> requestNotificationPermission());
        }

        @JavascriptInterface
        public void testNotification() {
            runOnUiThread(() -> sendTestNotification());
        }

        @JavascriptInterface
        public void shareBackup(String json) {
            if (json == null || json.length() > 3_500_000) return;
            runOnUiThread(() -> {
                try {
                    Intent share = new Intent(Intent.ACTION_SEND);
                    share.setType("text/plain");
                    share.putExtra(Intent.EXTRA_SUBJECT, "VYRO local backup");
                    share.putExtra(Intent.EXTRA_TEXT, json);
                    startActivity(Intent.createChooser(share, "Save or share your VYRO backup"));
                } catch (Exception ignored) {
                    Toast.makeText(MainActivity.this, "Backup sharing is unavailable.", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public String appVersion() { return "1.0.0"; }
    }

    static void createNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel("vyro_daily", "VYRO reminders", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Meal, training, study and daily review reminders.");
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }
}
