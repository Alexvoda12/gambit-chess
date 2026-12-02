package com.gambit.chess;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * Local streak reminders. The schedule deliberately mimics Duolingo's
 * comeback loop: a friendly nudge first, then a countdown before midnight,
 * then loss/guilt follow-ups over the next week. All copy is generated from
 * the player's own streak and rating; nothing is sent over the network.
 */
final class GambitNotifications {
    static final String TAG = "GambitNotify";
    static final String PREFS = "gambit_notifications";
    static final String CHANNEL_ID = "gambit_streak";
    static final String ACTION_REMINDER = "com.gambit.chess.REMINDER";
    static final String ACTION_SNOOZE = "com.gambit.chess.SNOOZE";
    static final String EXTRA_TYPE = "type";

    static final int REQUEST_BASE = 4200;
    static final int NOTIFICATION_BASE = 7300;
    static final int OPEN_REQUEST = 8100;
    static final int SNOOZE_REQUEST = 8101;
    static final long SNOOZE_MS = 30L * 60L * 1000L;
    static final long RECENT_APP_MS = 90L * 1000L;

    static final String[] TYPES = {"comeback", "lastchance", "day2", "day3", "day7", "snooze"};

    private static final int COLOR_GREEN = Color.rgb(129, 182, 76);
    private static final int COLOR_ORANGE = Color.rgb(240, 185, 59);
    private static final int COLOR_RED = Color.rgb(232, 93, 74);

    private GambitNotifications() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context context) {
        return prefs(context).getBoolean("enabled", true);
    }

    static boolean permissionGranted(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    static boolean wasPermissionAsked(Context context) {
        return prefs(context).getBoolean("permissionAsked", false);
    }

    static void markPermissionAsked(Context context) {
        prefs(context).edit().putBoolean("permissionAsked", true).apply();
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Серия и напоминания",
                NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Напоминания о серии, уроках и задачах");
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 180, 90, 180});
        channel.setShowBadge(true);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
    }

    static void sync(Context context, JSONObject data) {
        if (data == null) return;
        SharedPreferences p = prefs(context);
        String name = data.optString("name", "Игрок").trim();
        if (name.isEmpty()) name = "Игрок";
        if (name.length() > 18) name = name.substring(0, 18);

        p.edit()
                .putBoolean("enabled", data.optBoolean("enabled", true))
                .putString("name", name)
                .putInt("streak", Math.max(0, data.optInt("streak", 0)))
                .putInt("bestStreak", Math.max(0, data.optInt("bestStreak", 0)))
                .putString("lastSolve", data.optString("lastSolve", ""))
                .putInt("lessonsDone", Math.max(0, data.optInt("lessonsDone", 0)))
                .putInt("puzzlesSolved", Math.max(0, data.optInt("puzzlesSolved", 0)))
                .putInt("rating", Math.max(0, data.optInt("rating", 1200)))
                .putLong("lastSyncAt", System.currentTimeMillis())
                .apply();

        if (!isEnabled(context)) {
            cancelAll(context);
            return;
        }
        reschedule(context);
    }

    static void reschedule(Context context) {
        cancelAll(context);
        if (!isEnabled(context)) return;
        scheduleSequence(context);
    }

    private static void scheduleSequence(Context context) {
        SharedPreferences p = prefs(context);
        long now = System.currentTimeMillis();
        String today = todayKey();
        String lastSolve = p.getString("lastSolve", "");
        int days = daysSince(lastSolve, today);
        boolean practicedToday = days == 0;
        boolean streakAlive = p.getInt("streak", 0) > 0 && days <= 1;

        if (practicedToday) {
            // Duolingo's 24-hour rhythm, clamped to a civilised evening slot.
            long comeback = nextDayAt(now, 24);
            scheduleAt(context, "comeback", comeback);
            scheduleAt(context, "lastchance", atDay(1, 22, 45));
            scheduleAt(context, "day2", atDay(2, 20, 15));
            scheduleAt(context, "day3", atDay(4, 19, 20));
            scheduleAt(context, "day7", atDay(8, 19, 25));
            return;
        }

        boolean todaySlot = false;
        long evening = atDay(0, 18, 30);
        long lastChance = atDay(0, 22, 45);
        if (evening > now + 60_000L) {
            scheduleAt(context, "comeback", evening);
            todaySlot = true;
        }
        if (lastChance > now + 60_000L) {
            scheduleAt(context, "lastchance", lastChance);
            todaySlot = true;
        }

        if (!todaySlot) {
            scheduleAt(context, "comeback", atDay(1, 18, 30));
            scheduleAt(context, "lastchance", atDay(1, 22, 45));
        }

        // After one missed day the streak is gone; use the strongest loss
        // message as soon as the calendar has actually flipped.
        scheduleAt(context, "day2", atDay(todaySlot ? 1 : 2, 20, 15));
        scheduleAt(context, "day3", atDay(todaySlot ? 3 : 4, 19, 20));
        scheduleAt(context, "day7", atDay(todaySlot ? 7 : 8, 19, 25));

        // Keep the local variable meaningful for future copy changes.
        if (!streakAlive && days > 1) {
            Log.d(TAG, "streak already lost: stored=" + p.getInt("streak", 0) + " days=" + days);
        }
    }

    static void scheduleAt(Context context, String type, long at) {
        if (type == null) return;
        if (at <= System.currentTimeMillis() + 1_000L) return;
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;

        Intent intent = new Intent(context, ReminderReceiver.class);
        intent.setAction(ACTION_REMINDER);
        intent.putExtra(EXTRA_TYPE, type);
        PendingIntent pending = PendingIntent.getBroadcast(
                context,
                requestCode(type),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        } else {
            manager.set(AlarmManager.RTC_WAKEUP, at, pending);
        }
        Log.d(TAG, "scheduled " + type + " at " + new Date(at));
    }

    static void cancelAll(Context context) {
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        for (String type : TYPES) {
            Intent intent = new Intent(context, ReminderReceiver.class);
            intent.setAction(ACTION_REMINDER);
            intent.putExtra(EXTRA_TYPE, type);
            PendingIntent pending = PendingIntent.getBroadcast(
                    context,
                    requestCode(type),
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            manager.cancel(pending);
            pending.cancel();
        }
    }

    static void show(Context context, String type) {
        if (type == null || type.isEmpty()) return;
        if (!isEnabled(context) || !permissionGranted(context)) return;
        if (MainActivity.isVisible) {
            Log.d(TAG, "skip " + type + ": app is in foreground");
            return;
        }
        long lastSync = prefs(context).getLong("lastSyncAt", 0L);
        if (System.currentTimeMillis() - lastSync < RECENT_APP_MS) {
            Log.d(TAG, "skip " + type + ": app was opened just now");
            return;
        }
        ensureChannel(context);
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        try {
            manager.notify(notificationId(type), build(context, type));
            prefs(context).edit().putLong("lastNotifiedAt", System.currentTimeMillis()).apply();
        } catch (SecurityException e) {
            Log.w(TAG, "notification permission lost", e);
        }
    }

    static void snooze(Context context, String type) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(notificationId(type));
        scheduleAt(context, "snooze", System.currentTimeMillis() + SNOOZE_MS);
    }

    /** User-facing preview from Settings; ignores the foreground suppression. */
    static boolean preview(Context context) {
        if (!permissionGranted(context)) return false;
        ensureChannel(context);
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;
        try {
            manager.notify(NOTIFICATION_BASE + 50, build(context, "lastchance"));
            return true;
        } catch (SecurityException e) {
            Log.w(TAG, "preview permission lost", e);
            return false;
        }
    }

    private static Notification build(Context context, String type) {
        SharedPreferences p = prefs(context);
        String name = p.getString("name", "Игрок");
        int streak = p.getInt("streak", 0);
        int best = Math.max(streak, p.getInt("bestStreak", 0));
        int lessons = p.getInt("lessonsDone", 0);
        int puzzles = p.getInt("puzzlesSolved", 0);
        int rating = p.getInt("rating", 1200);
        int days = daysSince(p.getString("lastSolve", ""), todayKey());
        int effectiveStreak = days <= 1 ? streak : 0;
        String left = timeLeft();
        int seed = Math.abs((todayKey().hashCode() * 31 + type.hashCode() + streak * 7 + best * 3));

        String title;
        String body;
        int color;

        if ("comeback".equals(type)) {
            if (effectiveStreak > 0) {
                title = "🟢 Серия " + effectiveStreak + " " + pluralDays(effectiveStreak) + " ждёт";
                body = pick(new String[]{
                        "Один урок — и день засчитан. Без него серия начнёт таять.",
                        name + ", твой ход. 10 минут — и серия снова растёт.",
                        "Доска скучает. Сделай один ход, чтобы день не пропал."
                }, seed);
            } else if (best > 0) {
                title = "🟢 Верни лучшую серию";
                body = pick(new String[]{
                        "Твой рекорд — " + best + " " + pluralDays(best) + ". Один урок, и новая серия началась.",
                        "Доска ждёт. Начни новую серию сегодня, а не в понедельник.",
                        "Один ход. Один урок. Серия снова твоя."
                }, seed);
            } else {
                title = "🟢 Пора за доску";
                body = pick(new String[]{
                        "Один урок или задача — и день засчитан. Без давления. Почти.",
                        name + ", твой ход. 10 минут — и прогресс снова растёт.",
                        "Соперники уже разминаются. Ты — следующий."
                }, seed);
            }
            color = COLOR_GREEN;
        } else if ("lastchance".equals(type)) {
            if (effectiveStreak > 0) {
                title = "🔴 Последний шанс";
                body = "Осталось " + left + ". Серия " + effectiveStreak + " " + pluralDays(effectiveStreak)
                        + " сгорит в полночь.";
            } else {
                title = "🔴 Один ход до сна";
                body = "До полуночи " + left + ". Один урок — и день не пропал.";
            }
            color = COLOR_RED;
        } else if ("day2".equals(type)) {
            if (streak > 0) {
                title = "🟠 Серия сгорела";
                body = "Серия " + streak + " " + pluralDays(streak)
                        + " сгорела без хода. Начни новую сегодня — завтра будет легче.";
            } else {
                title = "🟠 День без шахмат";
                body = "Один пропущенный день — не приговор. Вернись одним ходом.";
            }
            color = COLOR_ORANGE;
        } else if ("day3".equals(type)) {
            title = "🟠 Три дня тишины";
            body = "Соперники тренируются. Твой рейтинг " + rating + " — нет. Пора сделать ход.";
            color = COLOR_ORANGE;
        } else if ("day7".equals(type)) {
            title = "🔴 Неделя без шахмат";
            body = "Прогресс сохранён: " + lessons + " уроков, " + puzzles + " задач. Серия — нет. Вернись одним ходом.";
            color = COLOR_RED;
        } else {
            title = "🔴 Серия всё ещё под угрозой";
            body = "Осталось " + left + ". Один ход — и серия спасена.";
            color = COLOR_RED;
        }

        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPending = PendingIntent.getActivity(
                context,
                OPEN_REQUEST,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent snooze = new Intent(context, NotificationActionReceiver.class);
        snooze.setAction(ACTION_SNOOZE);
        snooze.putExtra(EXTRA_TYPE, type);
        PendingIntent snoozePending = PendingIntent.getBroadcast(
                context,
                SNOOZE_REQUEST,
                snooze,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(context, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(context);
            builder.setPriority(Notification.PRIORITY_HIGH);
        }

        builder.setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setColor(color)
                .setAutoCancel(true)
                .setContentIntent(openPending)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setShowWhen(true)
                .setWhen(System.currentTimeMillis());

        Icon actionIcon = Icon.createWithResource(context, R.drawable.ic_notification);
        builder.addAction(new Notification.Action.Builder(actionIcon, "Играть", openPending).build());
        builder.addAction(new Notification.Action.Builder(actionIcon, "Позже", snoozePending).build());
        return builder.build();
    }

    private static String pick(String[] variants, int seed) {
        return variants[Math.abs(seed % variants.length)];
    }

    private static int requestCode(String type) {
        return REQUEST_BASE + typeCode(type);
    }

    private static int notificationId(String type) {
        return NOTIFICATION_BASE + typeCode(type);
    }

    private static int typeCode(String type) {
        for (int i = 0; i < TYPES.length; i++) {
            if (TYPES[i].equals(type)) return i;
        }
        return 0;
    }

    private static long atDay(int offset, int hour, int minute) {
        Calendar c = Calendar.getInstance();
        c.add(Calendar.DAY_OF_YEAR, offset);
        c.set(Calendar.HOUR_OF_DAY, hour);
        c.set(Calendar.MINUTE, minute);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    private static long nextDayAt(long now, int hours) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(now + hours * 60L * 60L * 1000L);
        int h = c.get(Calendar.HOUR_OF_DAY);
        if (h < 9) {
            c.set(Calendar.HOUR_OF_DAY, 10);
            c.set(Calendar.MINUTE, 0);
        } else if (h > 21) {
            c.set(Calendar.HOUR_OF_DAY, 20);
            c.set(Calendar.MINUTE, 30);
        }
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    private static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static int daysSince(String from, String to) {
        if (from == null || from.isEmpty()) return 99;
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            f.setLenient(false);
            Date a = f.parse(from);
            Date b = f.parse(to);
            if (a == null || b == null) return 99;
            return (int) Math.round((b.getTime() - a.getTime()) / 86400000.0);
        } catch (Exception e) {
            return 99;
        }
    }

    private static String timeLeft() {
        Calendar midnight = Calendar.getInstance();
        midnight.add(Calendar.DAY_OF_YEAR, 1);
        midnight.set(Calendar.HOUR_OF_DAY, 0);
        midnight.set(Calendar.MINUTE, 0);
        midnight.set(Calendar.SECOND, 0);
        midnight.set(Calendar.MILLISECOND, 0);
        long minutes = Math.max(0L, (midnight.getTimeInMillis() - System.currentTimeMillis()) / 60_000L);
        if (minutes <= 0) return "меньше минуты";
        long h = minutes / 60;
        long m = minutes % 60;
        if (h > 0) return h + " ч" + (m > 0 ? " " + m + " мин" : "");
        return m + " мин";
    }

    private static String pluralDays(int n) {
        int x = Math.abs(n);
        int d = x % 10;
        int h = x % 100;
        if (d == 1 && h != 11) return "день";
        if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "дня";
        return "дней";
    }
}
