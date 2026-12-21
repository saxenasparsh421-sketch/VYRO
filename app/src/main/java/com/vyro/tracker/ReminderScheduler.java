package com.vyro.tracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Calendar;

final class ReminderScheduler {
    private static final String PREFS = "vyro_local_data";
    private ReminderScheduler() { }

    static void schedule(Context context) {
        String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("reminders", "[]");
        try {
            JSONArray reminders = new JSONArray(raw);
            AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarmManager == null) return;
            for (int i = 0; i < 12; i++) {
                PendingIntent old = pendingIntent(context, i, "", "");
                alarmManager.cancel(old);
            }
            for (int i = 0; i < reminders.length() && i < 12; i++) {
                JSONObject item = reminders.optJSONObject(i);
                if (item == null || !item.optBoolean("enabled", true)) continue;
                int hour = Math.max(0, Math.min(23, item.optInt("hour", 9)));
                int minute = Math.max(0, Math.min(59, item.optInt("minute", 0)));
                String title = item.optString("title", "VYRO reminder");
                String body = item.optString("body", "Check today's plan.");
                Calendar next = Calendar.getInstance();
                next.set(Calendar.HOUR_OF_DAY, hour);
                next.set(Calendar.MINUTE, minute);
                next.set(Calendar.SECOND, 0);
                next.set(Calendar.MILLISECOND, 0);
                if (!next.after(Calendar.getInstance())) next.add(Calendar.DAY_OF_YEAR, 1);
                PendingIntent pending = pendingIntent(context, i, title, body);
                alarmManager.setInexactRepeating(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), AlarmManager.INTERVAL_DAY, pending);
            }
        } catch (Exception ignored) { }
    }

    private static PendingIntent pendingIntent(Context context, int id, String title, String body) {
        Intent intent = new Intent(context, ReminderReceiver.class);
        intent.setAction("com.vyro.tracker.REMINDER." + id);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, 1100 + id, intent, flags);
    }
}
