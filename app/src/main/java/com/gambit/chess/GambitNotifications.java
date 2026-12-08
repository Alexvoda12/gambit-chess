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
 * Local streak reminders. The schedule deliberately mirrors Duolingo's
 * pressure loop: four touchpoints a day, an "you opened and left" nudge,
 * then loss/guilt follow-ups over two weeks. All copy is generated from the
 * player's own streak, lessons, puzzles and rating; nothing leaves the device.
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
    static final long SNOOZE_MS = 15L * 60L * 1000L;
    static final long NUDGE_DELAY_MS = 20L * 60L * 1000L;
    static final long RECENT_APP_MS = 90L * 1000L;

    static final String[] TYPES = {
            "morning", "afternoon", "evening", "lastchance", "nudge",
            "day2", "day3", "day7", "day14", "snooze"
    };

    private static final int COLOR_GREEN = Color.rgb(129, 182, 76);
    private static final int COLOR_ORANGE = Color.rgb(240, 185, 59);
    private static final int COLOR_RED = Color.rgb(232, 93, 74);

    // AlarmManager work is relatively expensive. A move or a clock tick may
    // sync the same streak data dozens of times, so only rebuild the schedule
    // when something that affects the reminders actually changed. The first
    // sync of every process still runs, which restores alarms after a
    // force-stop killed them.
    private static boolean syncedThisProcess = false;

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

        String previousLast = p.getString("lastSolve", "");
        String nextLast = data.optString("lastSolve", "");
        String anchor = p.getString("anchorDate", "");
        if (anchor.isEmpty() || !nextLast.equals(previousLast)) {
            anchor = todayKey();
        }

        boolean enabled = data.optBoolean("enabled", true);
        int streak = Math.max(0, data.optInt("streak", 0));
        int bestStreak = Math.max(0, data.optInt("bestStreak", 0));
        int lessonsDone = Math.max(0, data.optInt("lessonsDone", 0));
        int puzzlesSolved = Math.max(0, data.optInt("puzzlesSolved", 0));
        int rating = Math.max(0, data.optInt("rating", 1200));

        boolean firstProcessSync = !syncedThisProcess;
        boolean scheduleChanged = firstProcessSync
                || p.getBoolean("enabled", true) != enabled
                || !name.equals(p.getString("name", "Игрок"))
                || p.getInt("streak", 0) != streak
                || p.getInt("bestStreak", 0) != bestStreak
                || !nextLast.equals(previousLast)
                || !anchor.equals(p.getString("anchorDate", ""))
                || p.getInt("lessonsDone", 0) != lessonsDone
                || p.getInt("puzzlesSolved", 0) != puzzlesSolved
                || p.getInt("rating", 1200) != rating;

        p.edit()
                .putBoolean("enabled", enabled)
                .putString("name", name)
                .putInt("streak", streak)
                .putInt("bestStreak", bestStreak)
                .putString("lastSolve", nextLast)
                .putString("anchorDate", anchor)
                .putInt("lessonsDone", lessonsDone)
                .putInt("puzzlesSolved", puzzlesSolved)
                .putInt("rating", rating)
                .putLong("lastSyncAt", System.currentTimeMillis())
                .apply();

        if (!scheduleChanged) return;
        syncedThisProcess = true;
        if (!enabled) {
            cancelAll(context);
            return;
        }
        reschedule(context);
        scheduleNudge(context);
    }

    static void reschedule(Context context) {
        cancelAll(context);
        if (!isEnabled(context)) return;
        scheduleSequence(context);
    }

    private static void scheduleSequence(Context context) {
        SharedPreferences p = prefs(context);
        long now = System.currentTimeMillis();
        String lastSolve = p.getString("lastSolve", "");
        int days = daysSince(lastSolve, todayKey());
        boolean practicedToday = days == 0;

        // Four pressure touchpoints: morning, afternoon, evening, last chance.
        // If the player already practised today, start with tomorrow; otherwise
        // take the next four future slots across today/tomorrow.
        int[][] slots = {{10, 30}, {14, 30}, {18, 30}, {22, 45}};
        String[] slotTypes = {"morning", "afternoon", "evening", "lastchance"};
        int startOffset = practicedToday ? 1 : 0;
        int scheduled = 0;
        for (int offset = startOffset; offset <= startOffset + 1 && scheduled < 4; offset++) {
            for (int i = 0; i < slots.length && scheduled < 4; i++) {
                long at = atDay(offset, slots[i][0], slots[i][1]);
                if (at > now + 60_000L) {
                    scheduleAt(context, slotTypes[i], at);
                    scheduled++;
                }
            }
        }

        // Long-tail loss/guilt sequence. It is anchored to the day the player
        // last practised, not to the latest sync: opening the app every day
        // must not push the guilt reminders further into the future.
        String anchor = p.getString("anchorDate", todayKey());
        int anchorAge = Math.max(0, daysSince(anchor, todayKey()));
        scheduleFollowUp(context, "day2", anchorAge, 2);
        scheduleFollowUp(context, "day3", anchorAge, 3);
        scheduleFollowUp(context, "day7", anchorAge, 7);
        scheduleFollowUp(context, "day14", anchorAge, 14);
    }

    private static void scheduleFollowUp(Context context, String type, int anchorAge, int targetDay) {
        int offset = targetDay - anchorAge;
        // The four-slot window already covers today and tomorrow. Only add a
        // long-tail reminder once it is at least two days away, otherwise two
        // different messages would land within half an hour.
        if (offset < 2) return;
        scheduleAt(context, type, atDay(offset, 19, 0));
    }

    /**
     * If a player with a live streak opens the app and leaves without a move,
     * bring them back after 20 minutes with an explicit "you were just here"
     * guilt message. Capped before midnight so the countdown stays honest.
     */
    private static void scheduleNudge(Context context) {
        SharedPreferences p = prefs(context);
        if (!p.getBoolean("enabled", true)) return;
        int streak = p.getInt("streak", 0);
        if (streak <= 0) return;
        int days = daysSince(p.getString("lastSolve", ""), todayKey());
        if (days != 1) return;

        long now = System.currentTimeMillis();
        Calendar c = Calendar.getInstance();
        int hour = c.get(Calendar.HOUR_OF_DAY);
        if (hour < 8) return;
        if (hour >= 23 && c.get(Calendar.MINUTE) >= 40) return;

        Calendar deadline = Calendar.getInstance();
        deadline.set(Calendar.HOUR_OF_DAY, 23);
        deadline.set(Calendar.MINUTE, 40);
        deadline.set(Calendar.SECOND, 0);
        deadline.set(Calendar.MILLISECOND, 0);
        long at = Math.min(now + NUDGE_DELAY_MS, deadline.getTimeInMillis());
        if (at <= now + 60_000L) return;
        scheduleAt(context, "nudge", at);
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
            manager.notify(NOTIFICATION_BASE + 50, build(context, "evening"));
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
        boolean atRisk = streak > 0 && days <= 1;
        boolean lost = streak > 0 && days > 1;
        int effectiveStreak = atRisk ? streak : 0;
        String left = timeLeft();
        int seed = Math.abs(todayKey().hashCode() * 31 + type.hashCode() + streak * 7 + best * 3);

        String title;
        String body;
        int color;

        if ("morning".equals(type)) {
            if (lost) {
                title = "🔴 Серия " + streak + " " + pluralDays(streak) + " сгорела";
                body = pick(new String[]{
                        "Ты не сыграл вчера. Серия " + streak + " " + pluralDays(streak)
                                + " обнулилась. Один урок — и новая серия началась.",
                        "Король недоволен. Ты потерял " + streak + " " + pluralDays(streak)
                                + " серии. Вернись одним ходом.",
                        "Пропущенный день стоил тебе серии. Не начинай с нуля — начни с одного урока."
                }, seed);
                color = COLOR_RED;
            } else if (atRisk) {
                title = "🟢 Утро. Серия " + streak + " " + pluralDays(streak) + " ждёт";
                body = pick(new String[]{
                        name + ", ты ещё не сделал ход. Серия пока цела. Не тяни до ночи.",
                        "Один урок до вечера — и серия " + streak + " " + pluralDays(streak) + " в безопасности.",
                        "Король проснулся раньше тебя. Сделай ход.",
                        "Утро без хода. Вечером будет поздно. Начни сейчас."
                }, seed);
                color = COLOR_GREEN;
            } else {
                title = "🟢 Король ждёт ход";
                body = pick(new String[]{
                        "Пустая доска. Твой ход. 10 минут — и день засчитан.",
                        "Один урок — и новая серия началась. Без давления. Почти.",
                        "Король смотрит на доску. Ты — единственный, кто может сделать ход.",
                        "Сегодня без хода — завтра без серии. Начни сейчас."
                }, seed);
                color = COLOR_GREEN;
            }
        } else if ("afternoon".equals(type)) {
            if (lost) {
                title = "🔴 Серия уже сгорела";
                body = pick(new String[]{
                        "Ты потерял " + streak + " " + pluralDays(streak)
                                + " серии. Один урок — и начнётся новая.",
                        "Вчерашний пропуск всё ещё висит. Король ждёт возвращения.",
                        "Не дай одному дню превратиться в привычку. Вернись."
                }, seed);
                color = COLOR_RED;
            } else if (atRisk) {
                title = "🟠 День уходит. Серия под угрозой";
                body = pick(new String[]{
                        "Половина дня прошла. Серия " + streak + " " + pluralDays(streak)
                                + " держится на одном ходе.",
                        "Ты не играл сегодня. Вечером будет поздно. Один урок — и всё спасено.",
                        "Король недоволен. Серия " + streak + " " + pluralDays(streak) + " ждёт.",
                        "Ты правда хочешь начать с нуля? До полуночи " + left + "."
                }, seed);
                color = COLOR_ORANGE;
            } else {
                title = "🟠 Пора за доску";
                body = pick(new String[]{
                        "Один урок или задача — и день засчитан.",
                        "Твой ход. 10 минут — и прогресс снова растёт.",
                        "Король не любит пустую доску. Заполни её."
                }, seed);
                color = COLOR_ORANGE;
            }
        } else if ("evening".equals(type)) {
            if (lost) {
                title = "🔴 Серия сгорела";
                body = pick(new String[]{
                        "Серия " + streak + " " + pluralDays(streak)
                                + " обнулилась. Один урок — и новая серия началась.",
                        "Ты потерял " + streak + " " + pluralDays(streak)
                                + " серии. Король всё видел. Вернись.",
                        "Пропуск уже случился. Не добавляй к нему второй день."
                }, seed);
                color = COLOR_RED;
            } else if (atRisk) {
                title = "🟠 Серия " + streak + " " + pluralDays(streak) + " под угрозой";
                body = pick(new String[]{
                        name + ", до полуночи " + left + ". Если не сыграешь, серия обнулится.",
                        "Ты не сделал ход. Серия " + streak + " " + pluralDays(streak)
                                + " сгорит. Один урок — и всё спасено.",
                        "Король ждёт. Серия " + streak + " " + pluralDays(streak)
                                + " не простит пропуск.",
                        "Ты правда хочешь начать с нуля? До полуночи " + left + "."
                }, seed);
                color = COLOR_ORANGE;
            } else {
                title = "🟠 Вечер без шахмат";
                body = pick(new String[]{
                        "Один урок — и день не пропал. Король ждёт.",
                        "До полуночи " + left + ". Времени хватит на один ход.",
                        "Пустая доска. Один ход. Начни новую серию."
                }, seed);
                color = COLOR_ORANGE;
            }
        } else if ("lastchance".equals(type)) {
            if (lost) {
                title = "🔴 Серия уже сгорела";
                body = "Полночь прошла. Серия " + streak + " " + pluralDays(streak)
                        + " потеряна. Начни новую сейчас — не завтра.";
                color = COLOR_RED;
            } else if (atRisk) {
                title = "🔴 Последний шанс";
                body = pick(new String[]{
                        "Осталось " + left + ". Серия " + streak + " " + pluralDays(streak)
                                + " исчезнет в 00:00.",
                        left + " до полуночи. Один ход — или серия " + streak + " "
                                + pluralDays(streak) + " сгорает.",
                        "Король всё видел. Серия " + streak + " " + pluralDays(streak)
                                + " на последнем ходу.",
                        "Сейчас или никогда. Серия " + streak + " " + pluralDays(streak)
                                + " не бесконечна."
                }, seed);
                color = COLOR_RED;
            } else {
                title = "🔴 Один ход до сна";
                body = "До полуночи " + left + ". Один урок — и день не пропал.";
                color = COLOR_RED;
            }
        } else if ("nudge".equals(type)) {
            if (lost) {
                title = "🟠 Ты зашёл и ушёл";
                body = "Серия " + streak + " " + pluralDays(streak)
                        + " уже сгорела. Но прогресс остался. Один урок — и начнём заново.";
                color = COLOR_ORANGE;
            } else if (atRisk) {
                title = "🟠 Ты зашёл и ушёл";
                body = pick(new String[]{
                        name + ", серия " + streak + " " + pluralDays(streak)
                                + " осталась без хода. Король всё видел.",
                        "Ты был в приложении, но не сыграл. Серия " + streak + " "
                                + pluralDays(streak) + " под угрозой.",
                        "Один урок. Ты уже был здесь — вернись на 5 минут.",
                        "Король ждал ход. Ты закрыл доску. Серия " + streak + " "
                                + pluralDays(streak) + " помнит."
                }, seed);
                color = COLOR_ORANGE;
            } else {
                title = "🟠 Ты зашёл и ушёл";
                body = "Один урок — и день засчитан. Ты уже был здесь, остался только ход.";
                color = COLOR_ORANGE;
            }
        } else if ("day2".equals(type)) {
            if (streak > 0) {
                title = "🔴 Серия " + streak + " " + pluralDays(streak) + " сгорела";
                body = pick(new String[]{
                        "Ты потерял " + streak + " " + pluralDays(streak)
                                + " серии. Один урок — и новая серия началась.",
                        "Серия " + streak + " " + pluralDays(streak)
                                + " обнулилась. Не начинай с нуля — начни с одного хода.",
                        "Король недоволен. Ты вложил " + lessons + " "
                                + pluralLessons(lessons) + ". Не сливай прогресс.",
                        "Пропуск стоил тебе " + streak + " " + pluralDays(streak)
                                + " серии. Вернись, пока не стало привычкой."
                }, seed);
                color = COLOR_RED;
            } else {
                title = "🟠 День без шахмат";
                body = "Один пропущенный день — не приговор. Вернись одним ходом.";
                color = COLOR_ORANGE;
            }
        } else if ("day3".equals(type)) {
            title = "🟠 Три дня без ходов";
            body = pick(new String[]{
                    "Твой рейтинг " + rating + " стоит на месте. Соперники не ждут.",
                    "Ты вложил " + lessons + " " + pluralLessons(lessons) + " и "
                            + puzzles + " " + pluralPuzzles(puzzles)
                            + ". Бросить сейчас — обесценить их.",
                    "Король скучает. Серия — нет, она уже сгорела.",
                    "Три дня. Привычка слабеет. Один ход её вернёт."
            }, seed);
            color = COLOR_ORANGE;
        } else if ("day7".equals(type)) {
            title = "🔴 Неделя без шахмат";
            body = pick(new String[]{
                    "Ты уже прошёл " + lessons + " " + pluralLessons(lessons) + " и решил "
                            + puzzles + " " + pluralPuzzles(puzzles)
                            + ". Всё это ждёт. Серия — нет.",
                    "Неделя. Король перестал ждать. Но прогресс остался.",
                    "Твой рейтинг " + rating + " не растёт сам. Вернись одним ходом.",
                    "Семь дней. Ещё немного — и привычка умрёт."
            }, seed);
            color = COLOR_RED;
        } else if ("day14".equals(type)) {
            title = "🔴 Последнее напоминание";
            body = pick(new String[]{
                    "Две недели. Я перестану писать. Но прогресс останется — если вернёшься.",
                    "Король не будет ждать вечно. Один ход — и он снова твой.",
                    "Ты вложил " + lessons + " " + pluralLessons(lessons)
                            + ". Не оставляй их в пустой комнате.",
                    "14 дней. Это последнее напоминание. Дальше — тишина."
            }, seed);
            color = COLOR_RED;
        } else {
            title = "🔴 Серия всё ещё под угрозой";
            body = atRisk
                    ? "Осталось " + left + ". Один ход — и серия " + effectiveStreak + " "
                    + pluralDays(effectiveStreak) + " спасена."
                    : "Один ход — и день засчитан.";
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
        String primaryAction = atRisk ? "Спасти серию" : "Играть";
        builder.addAction(new Notification.Action.Builder(actionIcon, primaryAction, openPending).build());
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

    private static String pluralLessons(int n) {
        int x = Math.abs(n);
        int d = x % 10;
        int h = x % 100;
        if (d == 1 && h != 11) return "урок";
        if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "урока";
        return "уроков";
    }

    private static String pluralPuzzles(int n) {
        int x = Math.abs(n);
        int d = x % 10;
        int h = x % 100;
        if (d == 1 && h != 11) return "задачу";
        if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "задачи";
        return "задач";
    }
}
