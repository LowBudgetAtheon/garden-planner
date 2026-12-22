package com.lowbudgetatheon.gardenplanner;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;

/**
 * Daily job notifications and the evening frost/heat check.
 * The page hands over the next 15 days of jobs (setSchedule); alarms fire
 * here even when the app is closed. Alarms are inexact so the phone can
 * batch them; they usually arrive within a few minutes of the chosen time.
 */
public class Notifier extends BroadcastReceiver {
    static final String PREFS = "gp_notify";
    static final String A_DAILY = "gp.DAILY", A_EVENING = "gp.EVENING", A_DONE = "gp.DONE", A_SNOOZE = "gp.SNOOZE";
    static final int ID_DAILY = 1, ID_FROST = 2, ID_HEAT = 3, ID_WEEK = 4;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static JSONObject sched(Context c) {
        try { return new JSONObject(prefs(c).getString("sched", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    static String key(Calendar cal) { return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(cal.getTime()); }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel jobs = new NotificationChannel("jobs", "Garden jobs", NotificationManager.IMPORTANCE_DEFAULT);
        jobs.setDescription("The day's garden jobs");
        NotificationChannel wx = new NotificationChannel("weather", "Frost and heat", NotificationManager.IMPORTANCE_HIGH);
        wx.setDescription("Frost or heat coming while tender plants are outside");
        nm.createNotificationChannel(jobs);
        nm.createNotificationChannel(wx);
    }

    static PendingIntent pi(Context c, String action, int req) {
        Intent i = new Intent(c, Notifier.class).setAction(action);
        return PendingIntent.getBroadcast(c, req, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Set (or clear) the daily and evening alarms from the saved settings. */
    static void schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        JSONObject s = sched(c);
        PendingIntent daily = pi(c, A_DAILY, 10), evening = pi(c, A_EVENING, 11);
        am.cancel(daily);
        am.cancel(evening);
        if (s.optBoolean("daily", true) || s.optBoolean("weekly", false)) {
            int h = 7, m = 0;
            try { String[] t = s.optString("time", "07:00").split(":"); h = Integer.parseInt(t[0]); m = Integer.parseInt(t[1]); } catch (Exception ignored) { }
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next(h, m), daily);
        }
        if (s.optBoolean("frost", true) && !s.isNull("lat")) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next(18, 0), evening);
        }
    }

    static long next(int h, int m) {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, h);
        cal.set(Calendar.MINUTE, m);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis() + 30_000) cal.add(Calendar.DAY_OF_YEAR, 1);
        return cal.getTimeInMillis();
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (a == null) return;
        channels(c);
        switch (a) {
            case A_DAILY:
                daily(c, false);
                schedule(c);
                break;
            case A_SNOOZE:
                cancel(c, ID_DAILY);
                AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
                if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 2 * 3600_000L, pi(c, "gp.SNOOZED", 12));
                break;
            case "gp.SNOOZED":
                daily(c, true);
                break;
            case A_DONE:
                markDone(c);
                cancel(c, ID_DAILY);
                break;
            case A_EVENING: {
                final PendingResult pr = goAsync();
                new Thread(() -> {
                    try { evening(c); } catch (Exception ignored) { }
                    schedule(c);
                    pr.finish();
                }).start();
                break;
            }
            case Intent.ACTION_BOOT_COMPLETED:
            case Intent.ACTION_MY_PACKAGE_REPLACED:
                schedule(c);
                break;
            default:
                break;
        }
    }

    static void cancel(Context c, int id) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(id);
    }

    static JSONArray jobsOn(Context c, JSONObject s, String day) {
        JSONObject days = s.optJSONObject("days");
        JSONObject d = days == null ? null : days.optJSONObject(day);
        JSONArray js = d == null ? null : d.optJSONArray("jobs");
        if (js == null) return new JSONArray();
        // leave out jobs ticked off from a notification since the page last ran
        JSONArray done = doneIds(c);
        JSONArray out = new JSONArray();
        for (int i = 0; i < js.length(); i++) {
            JSONObject j = js.optJSONObject(i);
            if (j != null && !contains(done, j.optString("id"))) out.put(j);
        }
        return out;
    }

    static boolean contains(JSONArray a, String v) {
        for (int i = 0; i < a.length(); i++) if (v.equals(a.optString(i))) return true;
        return false;
    }

    static JSONArray doneIds(Context c) {
        try { return new JSONArray(prefs(c).getString("done", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static void markDone(Context c) {
        JSONArray js = jobsOn(c, sched(c), key(Calendar.getInstance()));
        JSONArray done = doneIds(c);
        for (int i = 0; i < js.length(); i++) done.put(js.optJSONObject(i).optString("id"));
        prefs(c).edit().putString("done", done.toString()).apply();
    }

    static void daily(Context c, boolean snoozed) {
        JSONObject s = sched(c);
        Calendar now = Calendar.getInstance();
        if (s.optBoolean("daily", true)) {
            JSONArray js = jobsOn(c, s, key(now));
            if (js.length() > 0 || !s.optBoolean("skip", true)) {
                StringBuilder body = new StringBuilder();
                for (int i = 0; i < js.length(); i++) {
                    if (i > 0) body.append('\n');
                    body.append("• ").append(js.optJSONObject(i).optString("text"));
                }
                String title = js.length() == 0 ? "Nothing due in the garden today"
                        : js.length() == 1 ? "1 garden job today" : js.length() + " garden jobs today";
                Notification.Builder b = builder(c, "jobs").setContentTitle(title);
                if (js.length() > 0) {
                    String first = js.optJSONObject(0).optString("text");
                    b.setContentText(js.length() == 1 ? first : first + " +" + (js.length() - 1) + " more")
                     .setStyle(new Notification.BigTextStyle().bigText(body.toString()));
                    b.addAction(new Notification.Action.Builder(null, "Mark all done", pi(c, A_DONE, 13)).build());
                    if (!snoozed) b.addAction(new Notification.Action.Builder(null, "Snooze 2 hours", pi(c, A_SNOOZE, 14)).build());
                } else {
                    b.setContentText("Enjoy the day off.");
                }
                post(c, ID_DAILY, b);
            }
        }
        if (!snoozed && s.optBoolean("weekly", false) && now.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) {
            StringBuilder body = new StringBuilder();
            int total = 0;
            Calendar d = (Calendar) now.clone();
            for (int i = 1; i <= 7; i++) {
                d.add(Calendar.DAY_OF_YEAR, 1);
                JSONArray js = jobsOn(c, s, key(d));
                if (js.length() == 0) continue;
                total += js.length();
                String wd = new SimpleDateFormat("EEE", Locale.US).format(d.getTime());
                for (int k = 0; k < js.length(); k++) {
                    if (body.length() > 0) body.append('\n');
                    body.append(wd).append(": ").append(js.optJSONObject(k).optString("text"));
                }
            }
            Notification.Builder b = builder(c, "jobs")
                    .setContentTitle(total == 0 ? "A quiet week in the garden" : "This week: " + total + (total == 1 ? " job" : " jobs"))
                    .setContentText(total == 0 ? "Nothing planned for the next 7 days." : body.toString().split("\n")[0]);
            if (total > 0) b.setStyle(new Notification.BigTextStyle().bigText(body.toString()));
            post(c, ID_WEEK, b);
        }
    }

    /** Evening check: frost tonight or heat tomorrow while plants that mind it are outside. */
    static void evening(Context c) throws Exception {
        JSONObject s = sched(c);
        if (!s.optBoolean("frost", true) || s.isNull("lat")) return;
        JSONObject days = s.optJSONObject("days");
        Calendar now = Calendar.getInstance();
        JSONObject today = days == null ? null : days.optJSONObject(key(now));
        if (today == null) return;
        JSONArray tender = today.optJSONArray("tender"), heat = today.optJSONArray("heat");
        boolean wantFrost = tender != null && tender.length() > 0, wantHeat = heat != null && heat.length() > 0;
        if (!wantFrost && !wantHeat) return;

        String url = "https://api.open-meteo.com/v1/forecast?latitude=" + s.optDouble("lat") + "&longitude=" + s.optDouble("lon")
                + "&hourly=temperature_2m&daily=temperature_2m_max&temperature_unit=fahrenheit&timezone=auto&forecast_days=2";
        JSONObject wx = new JSONObject(get(url));

        if (wantFrost) {
            JSONArray times = wx.getJSONObject("hourly").getJSONArray("time");
            JSONArray temps = wx.getJSONObject("hourly").getJSONArray("temperature_2m");
            String tomorrow = key(plus(now, 1));
            int hourNow = now.get(Calendar.HOUR_OF_DAY);
            double min = 999;
            for (int i = 0; i < times.length(); i++) {
                String t = times.getString(i); // e.g. 2027-05-02T03:00
                String day = t.substring(0, 10);
                int hr = Integer.parseInt(t.substring(11, 13));
                boolean tonight = (day.equals(key(now)) && hr >= hourNow) || (day.equals(tomorrow) && hr <= 9);
                if (tonight && !temps.isNull(i)) min = Math.min(min, temps.getDouble(i));
            }
            if (min <= 33) {
                String list = join(tender);
                post(c, ID_FROST, builder(c, "weather")
                        .setContentTitle("Frost possible tonight (" + Math.round(min) + "°F)")
                        .setContentText("Cover or bring in: " + list)
                        .setStyle(new Notification.BigTextStyle().bigText("Low near " + Math.round(min) + "°F. Cover or bring in: " + list + ".")));
            }
        }
        if (wantHeat) {
            JSONArray max = wx.getJSONObject("daily").getJSONArray("temperature_2m_max");
            if (max.length() > 1 && !max.isNull(1) && max.getDouble(1) >= 90) {
                String list = join(heat);
                post(c, ID_HEAT, builder(c, "weather")
                        .setContentTitle("Hot tomorrow (" + Math.round(max.getDouble(1)) + "°F)")
                        .setContentText("Water early and shade: " + list)
                        .setStyle(new Notification.BigTextStyle().bigText("High near " + Math.round(max.getDouble(1)) + "°F. Water early in the day and give some shade to: " + list + ".")));
            }
        }
    }

    static Calendar plus(Calendar c, int d) { Calendar x = (Calendar) c.clone(); x.add(Calendar.DAY_OF_YEAR, d); return x; }

    static String join(JSONArray a) {
        StringBuilder b = new StringBuilder();
        int n = Math.min(a.length(), 6);
        for (int i = 0; i < n; i++) { if (i > 0) b.append(", "); b.append(a.optString(i)); }
        if (a.length() > n) b.append(" and ").append(a.length() - n).append(" more");
        return b.toString();
    }

    static String get(String u) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(u).openConnection();
        con.setConnectTimeout(7000);
        con.setReadTimeout(7000);
        try (BufferedReader r = new BufferedReader(new InputStreamReader(con.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
            return sb.toString();
        } finally { con.disconnect(); }
    }

    static Notification.Builder builder(Context c, String channel) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channel) : new Notification.Builder(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return b.setSmallIcon(R.drawable.ic_notify)
                .setColor(Color.parseColor("#2F6A2C"))
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, 20, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }

    static void post(Context c, int id, Notification.Builder b) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return;
        try { nm.notify(id, b.build()); } catch (SecurityException ignored) { }
    }
}
