package com.jaiz.jivanos;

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
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Native Android BroadcastReceiver, OPPO ColorOS 15 Live Alerts (Fluid Cloud) Bridge &
 * Phone-Wide Cutout Dynamic Pill / Pop-Up Manager for JivanOS.
 *
 * Fires at exact scheduled timestamps via AlarmManager even when JivanOS is closed,
 * in the background, or another app is open, and renders the user's chosen delivery style:
 *   1. "normal_panel"       -> Standard notification inside the phone's notification shade/panel (default)
 *   2. "popup_card"         -> Phone-wide floating Pop-Up Reminder Card (over any app via SYSTEM_ALERT_WINDOW, plus fullScreenIntent fallback)
 *   3. "notification_alert" -> High-priority heads-up Notification Alert banner at the top of the phone screen
 *   4. "dynamic_island"     -> Camera i-Land (Dynamic Pill & OPPO ColorOS Live Alerts / Fluid Cloud) capsule
 *                              wrapping around the top-center punch-hole camera cutout (e.g., OPPO Reno 14)
 */
public class JivanNotificationReceiver extends BroadcastReceiver {

    public static final String ACTION_TRIGGER_REMINDER = "com.jaiz.jivanos.ACTION_TRIGGER_REMINDER";
    public static final String ACTION_PERFORM_REMINDER_CTA = "com.jaiz.jivanos.ACTION_PERFORM_REMINDER_CTA";
    public static final String ACTION_CHECKLIST_ACTION = ChecklistOutboxLogic.ACTION_CHECKLIST_ACTION;

    public static final String PREFS_NAME = "jivanos_native_notif_prefs";
    public static final String KEY_PENDING_ACTIONS = "pending_reminder_actions_json";
    public static final String KEY_SCHEDULED_IDS = "scheduled_alarm_ids_json";
    public static final String KEY_STORED_REMINDERS = "stored_reminders_json";
    public static final String KEY_DIAG_EVENTS = "reminder_diag_events_json";

    public static final int MAX_REGISTERED_ALARMS = 150;
    public static final int MAX_DIAG_EVENTS = 200;
    private static final long TWELVE_HOURS_MS = 12L * 60L * 60L * 1000L;
    private static final int MISSED_SUMMARY_NOTIF_ID = 9009001;
    private static final Object DIAG_LOCK = new Object();
    private static final Object STORE_LOCK = new Object();

    public static final String CHANNEL_NORMAL_PANEL = "jivanos_channel_normal_panel";
    public static final String CHANNEL_HEADS_UP_ALERT = "jivanos_channel_heads_up_alert";
    public static final String CHANNEL_POPUP_OVERLAY = "jivanos_channel_popup_overlay";
    public static final String CHANNEL_LIVE_ALERTS_ISLAND = "jivanos_channel_live_alerts_island";
    public static final String CHANNEL_ALARM_AUDIO = "jivanos_channel_alarm_zero_vib";

    private static View activeOverlayView = null;
    private static WindowManager activeWindowManager = null;
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static Runnable autoCollapseRunnable = null;
    private static Runnable autoCompactIslandRunnable = null;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (ACTION_CHECKLIST_ACTION.equals(action)) {
            ChecklistNotificationHelper.handleChecklistBroadcastAsync(context, intent, goAsync());
            return;
        }
        if (ACTION_PERFORM_REMINDER_CTA.equals(action)) {
            handleUserAction(context, intent);
            return;
        }
        handleTriggerReminder(context, intent);
    }

    public static void ensureNotificationChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        // 1. Normal Panel Channel (Default: appears cleanly in phone notification panel without intrusive popup card)
        NotificationChannel normalChannel = new NotificationChannel(
                CHANNEL_NORMAL_PANEL,
                "Normal Phone Panel Notifications",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        normalChannel.setDescription("Standard reminders delivered quietly to your phone notification panel");
        normalChannel.enableVibration(true);
        nm.createNotificationChannel(normalChannel);

        // 2. Notification Alert Channel (Heads-Up top banner alert across the phone)
        NotificationChannel alertChannel = new NotificationChannel(
                CHANNEL_HEADS_UP_ALERT,
                "Heads-Up Notification Alerts",
                NotificationManager.IMPORTANCE_HIGH
        );
        alertChannel.setDescription("Top-of-screen heads-up notification banner alerts");
        alertChannel.enableVibration(true);
        alertChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alertChannel);

        // 3. Pop-Up Card Overlay Channel
        NotificationChannel overlayChannel = new NotificationChannel(
                CHANNEL_POPUP_OVERLAY,
                "Pop-Up Card Reminders",
                NotificationManager.IMPORTANCE_HIGH
        );
        overlayChannel.setDescription("Phone-wide Pop-Up Reminder Cards");
        overlayChannel.enableVibration(true);
        overlayChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(overlayChannel);

        // 4. Camera i-Land / OPPO ColorOS Live Alerts (Fluid Cloud) Channel
        NotificationChannel liveIslandChannel = new NotificationChannel(
                CHANNEL_LIVE_ALERTS_ISLAND,
                "Camera i-Land & Live Alerts (Dynamic Pill)",
                NotificationManager.IMPORTANCE_HIGH
        );
        liveIslandChannel.setDescription("Dynamic Pill & ColorOS Live Alerts / Fluid Cloud around the top camera cutout");
        liveIslandChannel.enableVibration(true);
        liveIslandChannel.setBypassDnd(true);
        liveIslandChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(liveIslandChannel);

        // 5. Urgent Alarm Channel (Strict zero vibration, audio only)
        NotificationChannel alarmChannel = new NotificationChannel(
                CHANNEL_ALARM_AUDIO,
                "Urgent Alarms (Audio Only, Zero Vibration)",
                NotificationManager.IMPORTANCE_HIGH
        );
        alarmChannel.setDescription("High-priority alarms with ringtone audio and strictly zero vibration");
        alarmChannel.enableVibration(false);
        alarmChannel.setVibrationPattern(new long[]{0L});
        Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmUri != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            alarmChannel.setSound(alarmUri, attrs);
        }
        alarmChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alarmChannel);
    }

    private void handleTriggerReminder(Context context, Intent intent) {
        ensureNotificationChannels(context);

        int notifId = intent.getIntExtra("notifId", (int) (System.currentTimeMillis() % 1000000));
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String category = intent.getStringExtra("category");
        String entityId = intent.getStringExtra("entityId");
        String scheduledTime = intent.getStringExtra("scheduledTime");
        String style = intent.getStringExtra("notificationStyle");
        boolean isAlarm = intent.getBooleanExtra("isAlarm", false);

        if (TextUtils.isEmpty(title)) title = "JivanOS Reminder";
        if (TextUtils.isEmpty(body)) body = "Scheduled reminder due now";
        if (TextUtils.isEmpty(category)) category = "task";
        if (TextUtils.isEmpty(style)) style = isAlarm ? "popup_card" : "normal_panel";

        long scheduledTargetTs = intent.getLongExtra("targetTs", 0L);
        String scheduleMethod = intent.getStringExtra("scheduleMethod");
        if (TextUtils.isEmpty(scheduleMethod)) scheduleMethod = "direct";
        long firedAtMs = System.currentTimeMillis();

        // 1. Always post the system notification (use RemoteViews checklist layout when rows are present; otherwise keep standard notification unchanged)
        boolean postedChecklist = false;
        try {
            String occDate = intent.getStringExtra("occurrenceDate");
            String checklistRowsJson = intent.getStringExtra("checklistRowsJson");
            String safeOccDate = occDate != null ? occDate : "";
            ChecklistOutboxLogic.ChecklistNotificationState checklistState = null;

            if (!TextUtils.isEmpty(checklistRowsJson)) {
                List<ChecklistOutboxLogic.ChecklistRowState> parsedRows =
                        ChecklistNotificationHelper.parseRowsJson(checklistRowsJson);
                if (!parsedRows.isEmpty()) {
                    String tag = intent.getStringExtra("tag");
                    String autoCompleteRule = intent.getStringExtra("autoCompleteRule");
                    long parentUpdatedAt = intent.getLongExtra("parentUpdatedAt", 0L);
                    boolean hasAddAmount = intent.getBooleanExtra("hasAddAmount", false);
                    int snoozeMinutes = intent.getIntExtra("snoozeMinutes", getDefaultSnoozeMinutes(category));
                    checklistState = new ChecklistOutboxLogic.ChecklistNotificationState(
                            notifId,
                            !TextUtils.isEmpty(tag) ? tag : "jivanos_checklist_" + notifId,
                            ChecklistOutboxLogic.normalizeType(category),
                            entityId != null ? entityId : "",
                            safeOccDate,
                            title,
                            body,
                            resolveChannelForStyle(style, isAlarm),
                            style,
                            isAlarm,
                            scheduledTime != null ? scheduledTime : "",
                            ChecklistOutboxLogic.normalizeAutoCompleteRule(autoCompleteRule),
                            parentUpdatedAt,
                            hasAddAmount,
                            snoozeMinutes,
                            parsedRows
                    );
                }
            } else if (!TextUtils.isEmpty(entityId)) {
                ChecklistOutboxLogic.ChecklistNotificationState storedState =
                        ChecklistOutboxStore.getNotificationState(context, category, entityId, safeOccDate);
                if (storedState != null && !storedState.getRows().isEmpty()) {
                    checklistState = storedState;
                }
            }

            if (checklistState != null && !"dynamic_island".equals(style)) {
                postedChecklist = ChecklistNotificationHelper.showOrUpdateChecklistNotification(
                        context,
                        checklistState,
                        false
                );
            }
        } catch (Throwable ignored) {
            postedChecklist = false;
        }

        if (!postedChecklist) {
            postSystemNotification(context, notifId, title, body, category, entityId, scheduledTime, style, isAlarm);
        }

        // 2. If user selected Camera i-Land (dynamic_island), Pop-Up Card, or Notification Alert
        // and granted "Display over other apps", render the cutout-aware phone-wide overlay directly over the screen
        if (!"normal_panel".equals(style) && canDrawOverlays(context)) {
            final String fTitle = title;
            final String fBody = body;
            final String fCategory = category;
            final String fEntityId = entityId != null ? entityId : "";
            final String fScheduledTime = scheduledTime != null ? scheduledTime : "";
            final String fStyle = style;
            final int fNotifId = notifId;
            final boolean fIsAlarm = isAlarm;

            mainHandler.post(() -> showPhoneWideOverlay(
                    context.getApplicationContext(),
                    fNotifId,
                    fTitle,
                    fBody,
                    fCategory,
                    fEntityId,
                    fScheduledTime,
                    fStyle,
                    fIsAlarm
            ));
        }

        // 3. Passive diagnostics ring buffer + rolling window top-up (never crashes reminder delivery)
        recordFireDiagEvent(context, notifId, scheduledTargetTs, firedAtMs, scheduleMethod, category, title);
        topUpFromStoreAfterFire(context, notifId);
    }

    public static boolean canDrawOverlays(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(context);
        }
        return true;
    }

    public static String resolveChannelForStyle(String style, boolean isAlarm) {
        if (isAlarm) return CHANNEL_ALARM_AUDIO;
        if ("dynamic_island".equals(style)) return CHANNEL_LIVE_ALERTS_ISLAND;
        if ("popup_card".equals(style)) return CHANNEL_POPUP_OVERLAY;
        if ("notification_alert".equals(style)) return CHANNEL_HEADS_UP_ALERT;
        return CHANNEL_NORMAL_PANEL;
    }

    private void postSystemNotification(
            Context context,
            int notifId,
            String title,
            String body,
            String category,
            String entityId,
            String scheduledTime,
            String style,
            boolean isAlarm
    ) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        boolean isDynamicIsland = "dynamic_island".equals(style);
        String channelId = CHANNEL_NORMAL_PANEL;
        int priority = NotificationCompat.PRIORITY_DEFAULT;
        if (isAlarm) {
            channelId = CHANNEL_ALARM_AUDIO;
            priority = NotificationCompat.PRIORITY_MAX;
        } else if (isDynamicIsland) {
            channelId = CHANNEL_LIVE_ALERTS_ISLAND;
            priority = NotificationCompat.PRIORITY_MAX;
        } else if ("popup_card".equals(style)) {
            channelId = CHANNEL_POPUP_OVERLAY;
            priority = NotificationCompat.PRIORITY_HIGH;
        } else if ("notification_alert".equals(style)) {
            channelId = CHANNEL_HEADS_UP_ALERT;
            priority = NotificationCompat.PRIORITY_HIGH;
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra("notifAction", "open");
        openIntent.putExtra("entityId", entityId);
        openIntent.putExtra("category", category);
        openIntent.putExtra("scheduledTime", scheduledTime);
        openIntent.putExtra("notificationStyle", style);

        PendingIntent contentPi = PendingIntent.getActivity(
                context,
                notifId,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String primaryActionId = getPrimaryActionId(category);
        String primaryTitle = getPrimaryActionTitle(category);
        int snoozeMins = getDefaultSnoozeMinutes(category);
        String skipTitle = getSkipActionTitle(category);

        PendingIntent primaryPi = buildActionPendingIntent(
                context, notifId * 10 + 1, notifId, primaryActionId, title, body, category, entityId, scheduledTime, style
        );
        PendingIntent snoozePi = buildActionPendingIntent(
                context, notifId * 10 + 2, notifId, "snooze_" + snoozeMins, title, body, category, entityId, scheduledTime, style
        );
        PendingIntent skipPi = buildActionPendingIntent(
                context, notifId * 10 + 3, notifId, "skip", title, body, category, entityId, scheduledTime, style
        );

        int iconRes = context.getApplicationInfo().icon;
        if (iconRes == 0) {
            iconRes = android.R.drawable.ic_popup_reminder;
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(iconRes)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(priority)
                .setContentIntent(contentPi)
                .setAutoCancel(!isDynamicIsland)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .addAction(0, primaryTitle, primaryPi)
                .addAction(0, "Snooze " + snoozeMins + "m", snoozePi)
                .addAction(0, skipTitle, skipPi);

        if (isDynamicIsland) {
            // OPPO Reno 14 (ColorOS 15) Live Alerts / Fluid Cloud + Android 15/16 Promoted Ongoing Notification support:
            // ColorOS promotes ongoing chronometer/alarm notifications into the top status-bar Live Alert capsule.
            String chipLabel = TextUtils.isEmpty(scheduledTime) ? "LIVE" : scheduledTime;
            builder.setOngoing(true)
                    .setUsesChronometer(true)
                    .setWhen(System.currentTimeMillis())
                    .setShowWhen(true)
                    .setSubText("Live Alert • " + chipLabel)
                    .setCategory(NotificationCompat.CATEGORY_ALARM)
                    .setColorized(true)
                    .setColor(Color.parseColor("#09090B"))
                    .setFullScreenIntent(contentPi, true);

            Bundle liveExtras = new Bundle();
            // Android 15/16 Promoted Ongoing Notification / Live Updates standard keys
            liveExtras.putBoolean("android.requestPromotedOngoing", true);
            liveExtras.putString("android.shortCriticalText", chipLabel);
            // OPPO ColorOS 14 / 15 Fluid Cloud & Live Alerts keys
            liveExtras.putBoolean("oplus.notification.fluid_cloud", true);
            liveExtras.putInt("oplus.notification.fluid_cloud.type", 1);
            liveExtras.putInt("oplus.notification.fluid_cloud.state", 1);
            liveExtras.putString("oplus.notification.fluid_cloud.title", title);
            liveExtras.putString("oplus.notification.fluid_cloud.content", body);
            liveExtras.putString("oplus.notification.short_title", chipLabel);
            liveExtras.putBoolean("com.oplus.notification.live_alert", true);
            builder.addExtras(liveExtras);

            // Auto-clear the ongoing flag after 45 seconds if untouched so it never gets stuck in the shade forever
            final NotificationManager fNm = nm;
            final int fId = notifId;
            mainHandler.postDelayed(() -> {
                try {
                    builder.setOngoing(false).setUsesChronometer(false);
                    fNm.notify(fId, builder.build());
                } catch (Throwable ignored) {
                }
            }, 45000L);
        } else if (isAlarm) {
            builder.setVibrate(new long[]{0L});
            builder.setCategory(NotificationCompat.CATEGORY_ALARM);
            builder.setFullScreenIntent(contentPi, true);
        } else if ("popup_card".equals(style) || "notification_alert".equals(style)) {
            builder.setCategory(NotificationCompat.CATEGORY_REMINDER);
            builder.setFullScreenIntent(contentPi, true);
        }

        nm.notify(notifId, builder.build());
    }

    private PendingIntent buildActionPendingIntent(
            Context context,
            int requestCode,
            int notifId,
            String actionId,
            String title,
            String body,
            String category,
            String entityId,
            String scheduledTime,
            String style
    ) {
        Intent actionIntent = new Intent(context, JivanNotificationReceiver.class);
        actionIntent.setAction(ACTION_PERFORM_REMINDER_CTA);
        actionIntent.putExtra("notifId", notifId);
        actionIntent.putExtra("actionId", actionId);
        actionIntent.putExtra("title", title);
        actionIntent.putExtra("body", body);
        actionIntent.putExtra("category", category);
        actionIntent.putExtra("entityId", entityId);
        actionIntent.putExtra("scheduledTime", scheduledTime);
        actionIntent.putExtra("notificationStyle", style);

        return PendingIntent.getBroadcast(
                context,
                requestCode,
                actionIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void handleUserAction(Context context, Intent intent) {
        int notifId = intent.getIntExtra("notifId", 0);
        String actionId = intent.getStringExtra("actionId");
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String category = intent.getStringExtra("category");
        String entityId = intent.getStringExtra("entityId");
        String scheduledTime = intent.getStringExtra("scheduledTime");
        String style = intent.getStringExtra("notificationStyle");

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && notifId != 0) {
            nm.cancel(notifId);
        }
        dismissActiveOverlay();

        if (TextUtils.isEmpty(actionId) || "dismiss".equals(actionId)) {
            return;
        }

        if ("medication".equalsIgnoreCase(category)
                && ("taken".equals(actionId) || "skip".equals(actionId))
                && !TextUtils.isEmpty(entityId)) {
            cancelMedicationAgainAlarms(context, nm, entityId, scheduledTime);
        }

        // If user tapped Snooze, schedule an exact native follow-up alarm directly in Android AlarmManager
        // so it works even if JivanOS is never opened
        if (actionId.startsWith("snooze_")) {
            int mins = 5;
            try {
                mins = Integer.parseInt(actionId.replace("snooze_", "").trim());
            } catch (Throwable ignored) {
            }
            long triggerAtMs = System.currentTimeMillis() + (mins * 60L * 1000L);
            scheduleExactNativeReminder(
                    context,
                    notifId + 1000,
                    title != null ? title : "Snoozed Reminder",
                    body != null ? body : "Snoozed for " + mins + "m",
                    category != null ? category : "task",
                    entityId != null ? entityId : "",
                    scheduledTime != null ? scheduledTime : "",
                    style != null ? style : "normal_panel",
                    false,
                    triggerAtMs
            );
        }

        // Record action in SharedPreferences so JS AppContext syncs task/med/habit/bill state immediately
        // if running now or on next app launch
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING_ACTIONS, "[]");
            JSONArray arr = new JSONArray(raw);
            JSONObject obj = new JSONObject();
            obj.put("action", actionId);
            obj.put("entityId", entityId != null ? entityId : "");
            obj.put("taskId", entityId != null ? entityId : "");
            obj.put("category", category != null ? category : "task");
            obj.put("scheduledTime", scheduledTime != null ? scheduledTime : "");
            obj.put("timestamp", System.currentTimeMillis());
            arr.put(obj);
            prefs.edit().putString(KEY_PENDING_ACTIONS, arr.toString()).apply();
        } catch (Throwable ignored) {
        }

        // Also notify live WebView immediately if JivanOS is currently in memory
        JivanSystemNotificationsPlugin.notifyLiveBridgeIfActive(actionId, entityId, category, scheduledTime);
    }

    public static int hashReminderIdToInt32(String input) {
        if (input == null) return 1;
        int hash = 0;
        for (int i = 0; i < input.length(); i++) {
            hash = (hash << 5) - hash + (int) input.charAt(i);
        }
        int positive = (int) (Math.abs((long) hash) % 2000000000L);
        return positive == 0 ? 1 : positive;
    }

    private static void cancelMedicationAgainAlarms(
            Context context,
            NotificationManager nm,
            String entityId,
            String scheduledTime
    ) {
        if (context == null || TextUtils.isEmpty(entityId)) return;
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Calendar cal = Calendar.getInstance();
            String todayStr = sdf.format(cal.getTime());
            cal.add(Calendar.DAY_OF_YEAR, -1);
            String yesterdayStr = sdf.format(cal.getTime());

            Set<Integer> cancelIds = new HashSet<>();
            String safeTime = scheduledTime != null ? scheduledTime : "";
            String[] dates = new String[]{todayStr, yesterdayStr};
            for (String dateStr : dates) {
                String baseKey = "med_" + entityId + "_" + dateStr + "_" + safeTime;
                cancelIds.add(hashReminderIdToInt32(baseKey));
                for (int k = 1; k <= 3; k++) {
                    cancelIds.add(hashReminderIdToInt32(baseKey + "_again" + k));
                }
            }

            long nowMs = System.currentTimeMillis();
            long cutoffFutureMs = nowMs + (2L * 60L * 60L * 1000L);
            synchronized (STORE_LOCK) {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String storedRaw = prefs.getString(KEY_STORED_REMINDERS, "[]");
                String idsRaw = prefs.getString(KEY_SCHEDULED_IDS, "[]");
                JSONArray storedArr = new JSONArray(storedRaw);
                JSONArray nextStored = new JSONArray();

                for (int i = 0; i < storedArr.length(); i++) {
                    JSONObject obj = storedArr.optJSONObject(i);
                    if (obj == null) continue;
                    int id = obj.optInt("id", 0);
                    String recCat = obj.optString("category", "");
                    String recEntity = obj.optString("entityId", "");
                    String recTime = obj.optString("scheduledTime", "");
                    long targetTs = obj.optLong("targetTs", 0L);

                    boolean timeMatches = TextUtils.isEmpty(safeTime) || TextUtils.isEmpty(recTime) || safeTime.equals(recTime);
                    boolean isMatchingMedDose =
                            "medication".equalsIgnoreCase(recCat) &&
                            entityId.equals(recEntity) &&
                            timeMatches &&
                            targetTs <= cutoffFutureMs;

                    if (cancelIds.contains(id) || isMatchingMedDose) {
                        if (id != 0) cancelIds.add(id);
                    } else {
                        nextStored.put(obj);
                    }
                }

                JSONArray prevIds = new JSONArray(idsRaw);
                JSONArray nextIds = new JSONArray();
                for (int i = 0; i < prevIds.length(); i++) {
                    int id = prevIds.optInt(i, 0);
                    if (id != 0 && !cancelIds.contains(id)) {
                        nextIds.put(id);
                    }
                }

                prefs.edit()
                        .putString(KEY_STORED_REMINDERS, nextStored.toString())
                        .putString(KEY_SCHEDULED_IDS, nextIds.toString())
                        .apply();
            }

            for (Integer id : cancelIds) {
                if (id == null || id == 0) continue;
                cancelNativeReminder(context, id);
                if (nm != null) {
                    nm.cancel(id);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    public static boolean canScheduleExactAlarms(Context context) {
        if (context == null) return false;
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                return true;
            }
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            return am != null && am.canScheduleExactAlarms();
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean isIgnoringBatteryOptimizations(Context context) {
        if (context == null) return false;
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                return true;
            }
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean areSystemNotificationsEnabled(Context context) {
        if (context == null) return false;
        try {
            return NotificationManagerCompat.from(context).areNotificationsEnabled();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static PendingIntent buildTriggerPendingIntent(
            Context context,
            int notifId,
            String title,
            String body,
            String category,
            String entityId,
            String scheduledTime,
            String notificationStyle,
            boolean isAlarm,
            long triggerAtMs,
            String scheduleMethod
    ) {
        Intent intent = new Intent(context, JivanNotificationReceiver.class);
        intent.setAction(ACTION_TRIGGER_REMINDER);
        intent.putExtra("notifId", notifId);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        intent.putExtra("category", category);
        intent.putExtra("entityId", entityId);
        intent.putExtra("scheduledTime", scheduledTime);
        intent.putExtra("notificationStyle", notificationStyle);
        intent.putExtra("isAlarm", isAlarm);
        intent.putExtra("targetTs", triggerAtMs);
        intent.putExtra("scheduleMethod", scheduleMethod);

        return PendingIntent.getBroadcast(
                context,
                notifId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static String scheduleExactNativeReminder(
            Context context,
            int notifId,
            String title,
            String body,
            String category,
            String entityId,
            String scheduledTime,
            String notificationStyle,
            boolean isAlarm,
            long triggerAtMs
    ) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return "none";

            boolean exactAllowed = canScheduleExactAlarms(context);

            if (exactAllowed) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    try {
                        PendingIntent pi = buildTriggerPendingIntent(
                                context, notifId, title, body, category, entityId, scheduledTime,
                                notificationStyle, isAlarm, triggerAtMs, "alarmClock"
                        );
                        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
                        PendingIntent showPi = launchIntent != null
                                ? PendingIntent.getActivity(
                                        context,
                                        notifId,
                                        launchIntent,
                                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                                )
                                : pi;
                        AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
                        am.setAlarmClock(clockInfo, pi);
                        return "alarmClock";
                    } catch (Throwable ignored) {
                        // Fall through to exactIdle below
                    }
                }

                try {
                    PendingIntent exactPi = buildTriggerPendingIntent(
                            context, notifId, title, body, category, entityId, scheduledTime,
                            notificationStyle, isAlarm, triggerAtMs, "exactIdle"
                    );
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, exactPi);
                    } else {
                        am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, exactPi);
                    }
                    return "exactIdle";
                } catch (Throwable ignored) {
                    // Fall through to recorded last-resort inexact fallback below
                }
            }

            // Last-resort inexact fallback (explicitly recorded in diagnostics ring buffer)
            PendingIntent inexactPi = buildTriggerPendingIntent(
                    context, notifId, title, body, category, entityId, scheduledTime,
                    notificationStyle, isAlarm, triggerAtMs, "inexact"
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, inexactPi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, inexactPi);
            }
            recordInexactFallbackEvent(context, notifId, triggerAtMs);
            return "inexact";
        } catch (Throwable ignored) {
            return "failed";
        }
    }

    public static void cancelNativeReminder(Context context, int notifId) {
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(context, JivanNotificationReceiver.class);
            intent.setAction(ACTION_TRIGGER_REMINDER);
            PendingIntent pi = PendingIntent.getBroadcast(
                    context,
                    notifId,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            am.cancel(pi);
            pi.cancel();
        } catch (Throwable ignored) {
        }
    }

    public static void appendDiagEvent(Context context, JSONObject event) {
        if (context == null || event == null) return;
        synchronized (DIAG_LOCK) {
            try {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String raw = prefs.getString(KEY_DIAG_EVENTS, "[]");
                JSONArray existing;
                try {
                    existing = new JSONArray(raw);
                } catch (Throwable t) {
                    existing = new JSONArray();
                }
                existing.put(event);

                JSONArray trimmed = existing;
                if (existing.length() > MAX_DIAG_EVENTS) {
                    trimmed = new JSONArray();
                    int start = existing.length() - MAX_DIAG_EVENTS;
                    for (int i = start; i < existing.length(); i++) {
                        trimmed.put(existing.opt(i));
                    }
                }
                prefs.edit().putString(KEY_DIAG_EVENTS, trimmed.toString()).apply();
            } catch (Throwable ignored) {
            }
        }
    }

    private static void recordFireDiagEvent(
            Context context,
            int notifId,
            long targetTs,
            long firedAtMs,
            String method,
            String category,
            String title
    ) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "fire");
            ev.put("id", notifId);
            ev.put("targetTs", targetTs);
            ev.put("firedAt", firedAtMs);
            double delaySec = targetTs > 0L ? Math.round(((firedAtMs - targetTs) / 1000.0) * 10.0) / 10.0 : 0.0;
            ev.put("delaySec", delaySec);
            ev.put("method", method != null ? method : "unknown");
            ev.put("category", category != null ? category : "task");
            ev.put("title", title != null ? title : "");
            appendDiagEvent(context, ev);
        } catch (Throwable ignored) {
        }
    }

    private static void recordInexactFallbackEvent(Context context, int notifId, long targetTs) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "inexact_fallback");
            ev.put("id", notifId);
            ev.put("targetTs", targetTs);
            ev.put("at", System.currentTimeMillis());
            ev.put("method", "inexact");
            appendDiagEvent(context, ev);
        } catch (Throwable ignored) {
        }
    }

    private static String scheduleFromJsonRecord(Context context, JSONObject rec, long nowMs) {
        int id = rec.optInt("id", 0);
        if (id == 0) return "none";
        String title = rec.optString("title", "JivanOS Reminder");
        String body = rec.optString("body", "");
        String category = rec.optString("category", "task");
        String entityId = rec.optString("entityId", "");
        String scheduledTime = rec.optString("scheduledTime", "");
        String style = rec.optString("notificationStyle", "normal_panel");
        boolean isAlarm = rec.optBoolean("isAlarm", false);
        long targetTs = rec.optLong("targetTs", 0L);
        long effectiveTriggerTs = Math.max(nowMs + 50L, targetTs);

        String method = scheduleExactNativeReminder(
                context,
                id,
                title,
                body,
                category,
                entityId,
                scheduledTime,
                style,
                isAlarm,
                effectiveTriggerTs
        );
        try {
            rec.put("scheduleMethod", method);
        } catch (Throwable ignored) {
        }
        return method;
    }

    /**
     * Tops up AlarmManager after a reminder fires so the rolling ~150-alarm window
     * advances through the persisted store without requiring the app to be opened.
     */
    public static void topUpFromStoreAfterFire(Context context, int firedNotifId) {
        if (context == null) return;
        synchronized (STORE_LOCK) {
            try {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String storedRaw = prefs.getString(KEY_STORED_REMINDERS, "[]");
                String idsRaw = prefs.getString(KEY_SCHEDULED_IDS, "[]");
                JSONArray storedArr = new JSONArray(storedRaw);
                if (storedArr.length() == 0) return;

                long nowMs = System.currentTimeMillis();
                List<JSONObject> futureList = new ArrayList<>();
                Set<Integer> futureIds = new HashSet<>();
                for (int i = 0; i < storedArr.length(); i++) {
                    JSONObject obj = storedArr.optJSONObject(i);
                    if (obj == null) continue;
                    int id = obj.optInt("id", 0);
                    long targetTs = obj.optLong("targetTs", 0L);
                    if (id == 0 || id == firedNotifId) continue;
                    if (targetTs <= nowMs - 1500L) continue;
                    futureList.add(obj);
                    futureIds.add(id);
                }

                Collections.sort(futureList, new Comparator<JSONObject>() {
                    @Override
                    public int compare(JSONObject a, JSONObject b) {
                        return Long.compare(a.optLong("targetTs", 0L), b.optLong("targetTs", 0L));
                    }
                });

                Set<Integer> registeredSet = new HashSet<>();
                JSONArray prevIds = new JSONArray(idsRaw);
                for (int i = 0; i < prevIds.length(); i++) {
                    int existingId = prevIds.optInt(i, 0);
                    if (existingId != 0 && existingId != firedNotifId && futureIds.contains(existingId)) {
                        registeredSet.add(existingId);
                    }
                }

                for (JSONObject rec : futureList) {
                    if (registeredSet.size() >= MAX_REGISTERED_ALARMS) break;
                    int id = rec.optInt("id", 0);
                    if (id != 0 && !registeredSet.contains(id)) {
                        scheduleFromJsonRecord(context, rec, nowMs);
                        registeredSet.add(id);
                    }
                }

                JSONArray nextStored = new JSONArray();
                for (JSONObject rec : futureList) {
                    nextStored.put(rec);
                }
                JSONArray nextRegistered = new JSONArray();
                for (Integer regId : registeredSet) {
                    nextRegistered.put(regId);
                }
                prefs.edit()
                        .putString(KEY_STORED_REMINDERS, nextStored.toString())
                        .putString(KEY_SCHEDULED_IDS, nextRegistered.toString())
                        .apply();
            } catch (Throwable ignored) {
            }
        }
    }

    /**
     * Reloads persisted reminders on boot, package update, time change, or timezone change:
     * - Drops expired entries from store
     * - Re-registers nearest MAX_REGISTERED_ALARMS future reminders via scheduleExactNativeReminder
     * - Posts ONE grouped missed notification if reminders were missed in the last 12 hours
     * - Records a reschedule event in the passive diagnostics ring buffer
     */
    public static void rescheduleFromStore(Context context, String reason) {
        if (context == null) return;
        synchronized (STORE_LOCK) {
            try {
                ensureNotificationChannels(context);
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String storedRaw = prefs.getString(KEY_STORED_REMINDERS, "[]");
                String prevIdsRaw = prefs.getString(KEY_SCHEDULED_IDS, "[]");

                JSONArray storedArr = new JSONArray(storedRaw);
                long nowMs = System.currentTimeMillis();
                long missedCutoffMs = nowMs - TWELVE_HOURS_MS;

                List<JSONObject> futureList = new ArrayList<>();
                int expiredCount = 0;
                int missedLast12hCount = 0;

                for (int i = 0; i < storedArr.length(); i++) {
                    JSONObject rec = storedArr.optJSONObject(i);
                    if (rec == null) continue;
                    int id = rec.optInt("id", 0);
                    long targetTs = rec.optLong("targetTs", 0L);
                    if (id == 0 || targetTs <= 0L) continue;
                    if (targetTs > nowMs - 1500L) {
                        futureList.add(rec);
                    } else {
                        expiredCount++;
                        if (targetTs >= missedCutoffMs) {
                            missedLast12hCount++;
                        }
                    }
                }

                Collections.sort(futureList, new Comparator<JSONObject>() {
                    @Override
                    public int compare(JSONObject a, JSONObject b) {
                        return Long.compare(a.optLong("targetTs", 0L), b.optLong("targetTs", 0L));
                    }
                });

                int regLimit = Math.min(futureList.size(), MAX_REGISTERED_ALARMS);
                Set<Integer> nextRegisteredSet = new HashSet<>();
                for (int i = 0; i < regLimit; i++) {
                    int id = futureList.get(i).optInt("id", 0);
                    if (id != 0) nextRegisteredSet.add(id);
                }

                // Cancel previously registered alarms that are no longer in the active window
                try {
                    JSONArray prevIds = new JSONArray(prevIdsRaw);
                    for (int i = 0; i < prevIds.length(); i++) {
                        int oldId = prevIds.optInt(i, 0);
                        if (oldId != 0 && !nextRegisteredSet.contains(oldId)) {
                            cancelNativeReminder(context, oldId);
                        }
                    }
                } catch (Throwable ignored) {
                }

                JSONArray nextRegisteredIds = new JSONArray();
                int inexactCount = 0;
                for (int i = 0; i < regLimit; i++) {
                    JSONObject rec = futureList.get(i);
                    int id = rec.optInt("id", 0);
                    if (id == 0) continue;
                    String method = scheduleFromJsonRecord(context, rec, nowMs);
                    if ("inexact".equals(method)) {
                        inexactCount++;
                    }
                    nextRegisteredIds.put(id);
                }

                JSONArray nextStored = new JSONArray();
                for (JSONObject rec : futureList) {
                    nextStored.put(rec);
                }

                prefs.edit()
                        .putString(KEY_STORED_REMINDERS, nextStored.toString())
                        .putString(KEY_SCHEDULED_IDS, nextRegisteredIds.toString())
                        .apply();

                if (missedLast12hCount > 0) {
                    postMissedRemindersSummary(context, missedLast12hCount);
                }

                JSONObject ev = new JSONObject();
                ev.put("type", "reschedule");
                ev.put("reason", reason != null ? reason : "unknown");
                ev.put("at", nowMs);
                ev.put("registeredCount", nextRegisteredIds.length());
                ev.put("storedCount", nextStored.length());
                ev.put("expiredCount", expiredCount);
                ev.put("missedLast12hCount", missedLast12hCount);
                ev.put("inexactCount", inexactCount);
                appendDiagEvent(context, ev);
            } catch (Throwable ignored) {
            }
        }
    }

    private static void postMissedRemindersSummary(Context context, int missedCount) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            Intent openIntent = new Intent(context, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent contentPi = PendingIntent.getActivity(
                    context,
                    MISSED_SUMMARY_NOTIF_ID,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            int iconRes = context.getApplicationInfo().icon;
            if (iconRes == 0) {
                iconRes = android.R.drawable.ic_popup_reminder;
            }

            String title = missedCount == 1
                    ? "1 reminder was missed"
                    : missedCount + " reminders were missed";

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_NORMAL_PANEL)
                    .setSmallIcon(iconRes)
                    .setContentTitle(title)
                    .setContentText("Tap to review missed reminders in JivanOS")
                    .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                    .setContentIntent(contentPi)
                    .setAutoCancel(true)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

            nm.notify(MISSED_SUMMARY_NOTIF_ID, builder.build());
        } catch (Throwable ignored) {
        }
    }

    /**
     * Read-only passive diagnostics snapshot for Core Check.
     */
    public static JSONObject buildDiagnosticsSnapshot(Context context) {
        JSONObject out = new JSONObject();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray storedArr = new JSONArray(prefs.getString(KEY_STORED_REMINDERS, "[]"));
            JSONArray idsArr = new JSONArray(prefs.getString(KEY_SCHEDULED_IDS, "[]"));
            JSONArray eventsArr = new JSONArray(prefs.getString(KEY_DIAG_EVENTS, "[]"));

            out.put("exactAlarmGranted", canScheduleExactAlarms(context));
            out.put("batteryOptimizationExempt", isIgnoringBatteryOptimizations(context));
            out.put("notificationsEnabled", areSystemNotificationsEnabled(context));
            out.put("sdkInt", Build.VERSION.SDK_INT);
            out.put("registeredCount", idsArr.length());
            out.put("storedCount", storedArr.length());

            long nowMs = System.currentTimeMillis();
            List<JSONObject> upcoming = new ArrayList<>();
            for (int i = 0; i < storedArr.length(); i++) {
                JSONObject rec = storedArr.optJSONObject(i);
                if (rec != null && rec.optLong("targetTs", 0L) >= nowMs - 1500L) {
                    upcoming.add(rec);
                }
            }
            Collections.sort(upcoming, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject a, JSONObject b) {
                    return Long.compare(a.optLong("targetTs", 0L), b.optLong("targetTs", 0L));
                }
            });

            JSONArray nextFive = new JSONArray();
            for (int i = 0; i < Math.min(5, upcoming.size()); i++) {
                JSONObject rec = upcoming.get(i);
                JSONObject brief = new JSONObject();
                brief.put("id", rec.optInt("id", 0));
                brief.put("targetTs", rec.optLong("targetTs", 0L));
                brief.put("title", rec.optString("title", ""));
                brief.put("category", rec.optString("category", "task"));
                brief.put("method", rec.optString("scheduleMethod", "stored"));
                nextFive.put(brief);
            }
            out.put("nextReminders", nextFive);

            List<JSONObject> fires = new ArrayList<>();
            JSONObject lastReschedule = null;
            int inexactFallbackCount = 0;
            for (int i = 0; i < eventsArr.length(); i++) {
                JSONObject ev = eventsArr.optJSONObject(i);
                if (ev == null) continue;
                String type = ev.optString("type", "");
                if ("fire".equals(type)) {
                    fires.add(ev);
                } else if ("reschedule".equals(type)) {
                    lastReschedule = ev;
                } else if ("inexact_fallback".equals(type)) {
                    inexactFallbackCount++;
                }
            }

            JSONArray lastTwentyFires = new JSONArray();
            int startFire = Math.max(0, fires.size() - 20);
            for (int i = startFire; i < fires.size(); i++) {
                lastTwentyFires.put(fires.get(i));
            }
            out.put("lastFires", lastTwentyFires);
            out.put("lastReschedule", lastReschedule != null ? lastReschedule : JSONObject.NULL);
            out.put("inexactFallbackCount", inexactFallbackCount);
            out.put("totalDiagEvents", eventsArr.length());
        } catch (Throwable ignored) {
        }
        return out;
    }

    // =========================================================================
    // PHONE-WIDE WINDOWMANAGER OVERLAY (OPPO RENO 14 CUTOUT-AWARE):
    // Renders Camera i-Land (Dynamic Pill / Live Alert), Pop-Up Reminder Card,
    // or Alert Banner directly on the phone screen over any app!
    // =========================================================================

    public static void dismissActiveOverlay() {
        mainHandler.post(() -> {
            if (autoCollapseRunnable != null) {
                mainHandler.removeCallbacks(autoCollapseRunnable);
                autoCollapseRunnable = null;
            }
            if (autoCompactIslandRunnable != null) {
                mainHandler.removeCallbacks(autoCompactIslandRunnable);
                autoCompactIslandRunnable = null;
            }
            if (activeOverlayView != null && activeWindowManager != null) {
                try {
                    activeWindowManager.removeView(activeOverlayView);
                } catch (Throwable ignored) {
                }
            }
            activeOverlayView = null;
        });
    }

    public static void showPhoneWideOverlay(
            Context context,
            int notifId,
            String title,
            String body,
            String category,
            String entityId,
            String scheduledTime,
            String style,
            boolean isAlarm
    ) {
        if (!canDrawOverlays(context)) return;
        dismissActiveOverlay();

        WindowManager wm = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        if (wm == null) return;
        activeWindowManager = wm;

        DisplayMetrics dm = context.getResources().getDisplayMetrics();
        int screenW = dm.widthPixels;

        int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        boolean isDynamicIsland = "dynamic_island".equals(style);
        boolean isPopupCard = "popup_card".equals(style);

        int expandedWidth = isDynamicIsland
                ? Math.min(dp(context, 368), (int) (screenW * 0.94f))
                : Math.min(dp(context, 410), (int) (screenW * 0.94f));

        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_INSET_DECOR;

        if (isDynamicIsland) {
            // Allow drawing right inside the top status bar around the OPPO Reno 14 center punch-hole camera cutout
            flags |= WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        }

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                expandedWidth,
                WindowManager.LayoutParams.WRAP_CONTENT,
                layoutType,
                flags,
                PixelFormat.TRANSLUCENT
        );

        // CRITICAL for OPPO Reno 14 (ColorOS 15 / Android 15):
        // Explicitly allow the overlay window into the top punch-hole camera cutout region
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }

        if (isDynamicIsland) {
            params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            params.y = dp(context, 4);
        } else if (isPopupCard) {
            params.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            params.y = dp(context, 18);
        } else {
            // notification_alert (top heads-up alert card)
            params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            params.y = dp(context, 12);
        }

        LinearLayout root = new LinearLayout(context);
        root.setOrientation(LinearLayout.VERTICAL);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(isDynamicIsland ? Color.parseColor("#040406") : Color.parseColor("#18181B"));
        bg.setCornerRadius(dp(context, isDynamicIsland ? 36 : 26));
        bg.setStroke(dp(context, isDynamicIsland ? 1.5f : 1f), isDynamicIsland ? Color.parseColor("#666366F1") : Color.parseColor("#26FFFFFF"));
        root.setBackground(bg);
        int padH = dp(context, isDynamicIsland ? 14 : 18);
        int padV = dp(context, isDynamicIsland ? 10 : 16);
        root.setPadding(padH, padV, padH, padV);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            root.setElevation(dp(context, 24));
        }

        // Top Header / Compact Cutout Pill Bar
        LinearLayout headerRow = new LinearLayout(context);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView badgeTv = new TextView(context);
        String catIcon = getCategoryEmoji(category);
        String timeTag = TextUtils.isEmpty(scheduledTime) ? "LIVE" : scheduledTime;
        String badgeText = isDynamicIsland
                ? catIcon + "  " + title + " • " + timeTag
                : catIcon + "  " + category.toUpperCase() + " • " + timeTag;
        badgeTv.setText(badgeText);
        badgeTv.setTextColor(isDynamicIsland ? Color.WHITE : Color.parseColor("#60A5FA"));
        badgeTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, isDynamicIsland ? 12.5f : 11.5f);
        badgeTv.setTypeface(Typeface.DEFAULT_BOLD);
        badgeTv.setSingleLine(true);
        badgeTv.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        headerRow.addView(badgeTv, badgeLp);

        // Quick 1-Tap Primary Action Pill right inside the top bar for instant completion in compact mode
        if (isDynamicIsland) {
            TextView quickDoneChip = new TextView(context);
            quickDoneChip.setText("✓ " + getPrimaryActionTitle(category));
            quickDoneChip.setTextColor(Color.WHITE);
            quickDoneChip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
            quickDoneChip.setTypeface(Typeface.DEFAULT_BOLD);
            quickDoneChip.setPadding(dp(context, 10), dp(context, 4), dp(context, 10), dp(context, 4));
            GradientDrawable qdBg = new GradientDrawable();
            qdBg.setColor(Color.parseColor("#10B981"));
            qdBg.setCornerRadius(dp(context, 99));
            quickDoneChip.setBackground(qdBg);
            LinearLayout.LayoutParams qdLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            qdLp.leftMargin = dp(context, 6);
            quickDoneChip.setOnClickListener(v -> triggerOverlayAction(
                    context, notifId, getPrimaryActionId(category), title, body, category, entityId, scheduledTime, style
            ));
            headerRow.addView(quickDoneChip, qdLp);
        }

        // Expandable Details Container (for two-stage OPPO Reno 14 Live Alert pill collapse/expand)
        final LinearLayout expandableBody = new LinearLayout(context);
        expandableBody.setOrientation(LinearLayout.VERTICAL);

        if (isDynamicIsland) {
            final TextView toggleBtn = new TextView(context);
            toggleBtn.setText("▴");
            toggleBtn.setTextColor(Color.parseColor("#A5B4FC"));
            toggleBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            toggleBtn.setPadding(dp(context, 8), dp(context, 2), dp(context, 4), dp(context, 2));
            toggleBtn.setOnClickListener(v -> {
                if (expandableBody.getVisibility() == View.VISIBLE) {
                    expandableBody.setVisibility(View.GONE);
                    toggleBtn.setText("▾");
                } else {
                    expandableBody.setVisibility(View.VISIBLE);
                    toggleBtn.setText("▴");
                }
            });
            headerRow.addView(toggleBtn);
            headerRow.setOnClickListener(v -> toggleBtn.performClick());
        }

        TextView closeBtn = new TextView(context);
        closeBtn.setText("✕");
        closeBtn.setTextColor(Color.parseColor("#A1A1AA"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        closeBtn.setPadding(dp(context, 8), dp(context, 2), dp(context, 4), dp(context, 2));
        closeBtn.setOnClickListener(v -> {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notifId != 0) nm.cancel(notifId);
            dismissActiveOverlay();
        });
        headerRow.addView(closeBtn);

        root.addView(headerRow);

        // Title inside expandable body
        if (!isDynamicIsland) {
            TextView titleTv = new TextView(context);
            titleTv.setText(title);
            titleTv.setTextColor(Color.WHITE);
            titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
            titleTv.setTypeface(Typeface.DEFAULT_BOLD);
            titleTv.setMaxLines(2);
            titleTv.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            titleLp.topMargin = dp(context, 4);
            expandableBody.addView(titleTv, titleLp);
        }

        // Subtitle / Body
        if (!TextUtils.isEmpty(body)) {
            TextView bodyTv = new TextView(context);
            bodyTv.setText(body);
            bodyTv.setTextColor(Color.parseColor("#CBD5E1"));
            bodyTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, isDynamicIsland ? 12f : 13.5f);
            bodyTv.setMaxLines(isDynamicIsland ? 2 : 3);
            bodyTv.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            bodyLp.topMargin = dp(context, isDynamicIsland ? 6 : 2);
            expandableBody.addView(bodyTv, bodyLp);
        }

        // Snooze Quick Row (5m, 10m, 15m, 30m)
        LinearLayout snoozeRow = new LinearLayout(context);
        snoozeRow.setOrientation(LinearLayout.HORIZONTAL);
        snoozeRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams snoozeRowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        snoozeRowLp.topMargin = dp(context, 10);

        int[] snoozeOptions = "medication".equals(category)
                ? new int[]{5, 10, 15, 30}
                : "bill".equals(category)
                ? new int[]{10, 30, 60}
                : new int[]{5, 10, 15, 30};

        for (int i = 0; i < snoozeOptions.length; i++) {
            final int mins = snoozeOptions[i];
            TextView chip = new TextView(context);
            chip.setText("⏱ " + (mins == 60 ? "1h" : mins + "m"));
            chip.setTextColor(Color.parseColor("#E4E4E7"));
            chip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            chip.setTypeface(Typeface.DEFAULT_BOLD);
            chip.setGravity(Gravity.CENTER);
            chip.setPadding(dp(context, 6), dp(context, 6), dp(context, 6), dp(context, 6));

            GradientDrawable chipBg = new GradientDrawable();
            chipBg.setColor(Color.parseColor("#27272A"));
            chipBg.setCornerRadius(dp(context, 12));
            chip.setBackground(chipBg);

            LinearLayout.LayoutParams chipLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            if (i > 0) chipLp.leftMargin = dp(context, 6);
            chip.setOnClickListener(v -> triggerOverlayAction(
                    context, notifId, "snooze_" + mins, title, body, category, entityId, scheduledTime, style
            ));
            snoozeRow.addView(chip, chipLp);
        }
        expandableBody.addView(snoozeRow, snoozeRowLp);

        // Action Row: Skip + Primary CTA (Done / Taken / Mark Paid / +250 ml)
        LinearLayout actionRow = new LinearLayout(context);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams actionRowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        actionRowLp.topMargin = dp(context, 8);

        TextView skipBtn = new TextView(context);
        skipBtn.setText(getSkipActionTitle(category));
        skipBtn.setTextColor(Color.parseColor("#D4D4D8"));
        skipBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        skipBtn.setTypeface(Typeface.DEFAULT_BOLD);
        skipBtn.setGravity(Gravity.CENTER);
        skipBtn.setPadding(dp(context, 12), dp(context, 10), dp(context, 12), dp(context, 10));
        GradientDrawable skipBg = new GradientDrawable();
        skipBg.setColor(Color.parseColor("#27272A"));
        skipBg.setCornerRadius(dp(context, 14));
        skipBtn.setBackground(skipBg);
        skipBtn.setOnClickListener(v -> triggerOverlayAction(
                context, notifId, "skip", title, body, category, entityId, scheduledTime, style
        ));
        LinearLayout.LayoutParams skipLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        actionRow.addView(skipBtn, skipLp);

        TextView doneBtn = new TextView(context);
        doneBtn.setText("✓ " + getPrimaryActionTitle(category));
        doneBtn.setTextColor(Color.WHITE);
        doneBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        doneBtn.setTypeface(Typeface.DEFAULT_BOLD);
        doneBtn.setGravity(Gravity.CENTER);
        doneBtn.setPadding(dp(context, 12), dp(context, 10), dp(context, 12), dp(context, 10));
        GradientDrawable doneBg = new GradientDrawable();
        doneBg.setColor(Color.parseColor("#4F46E5"));
        doneBg.setCornerRadius(dp(context, 14));
        doneBtn.setBackground(doneBg);
        doneBtn.setOnClickListener(v -> triggerOverlayAction(
                context, notifId, getPrimaryActionId(category), title, body, category, entityId, scheduledTime, style
        ));
        LinearLayout.LayoutParams doneLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.25f);
        doneLp.leftMargin = dp(context, 8);
        actionRow.addView(doneBtn, doneLp);

        expandableBody.addView(actionRow, actionRowLp);
        root.addView(expandableBody);

        // Allow vertical drag adjustment on phone screen
        root.setOnTouchListener(new View.OnTouchListener() {
            private int initialY;
            private float initialTouchY;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        initialY = params.y;
                        initialTouchY = event.getRawY();
                        return false;
                    case MotionEvent.ACTION_MOVE:
                        float dy = event.getRawY() - initialTouchY;
                        if (Math.abs(dy) > dp(context, 6)) {
                            if ((params.gravity & Gravity.BOTTOM) == Gravity.BOTTOM) {
                                params.y = Math.max(dp(context, 12), initialY - (int) dy);
                            } else {
                                params.y = Math.max(dp(context, 2), initialY + (int) dy);
                            }
                            try {
                                wm.updateViewLayout(root, params);
                            } catch (Throwable ignored) {
                            }
                            return true;
                        }
                        return false;
                }
                return false;
            }
        });

        try {
            wm.addView(root, params);
            activeOverlayView = root;

            if (isDynamicIsland && !isAlarm) {
                // On OPPO Reno 14, show the expanded Live Alert for 8 seconds, then shrink to the compact cutout capsule
                // around the camera hole for another 25 seconds so it stays glanceable without blocking the screen!
                autoCompactIslandRunnable = () -> {
                    try {
                        expandableBody.setVisibility(View.GONE);
                    } catch (Throwable ignored) {
                    }
                };
                mainHandler.postDelayed(autoCompactIslandRunnable, 8000L);
            }

            if (!isAlarm) {
                autoCollapseRunnable = JivanNotificationReceiver::dismissActiveOverlay;
                mainHandler.postDelayed(autoCollapseRunnable, 32000L);
            }
        } catch (Throwable ignored) {
        }
    }

    private static void triggerOverlayAction(
            Context context,
            int notifId,
            String actionId,
            String title,
            String body,
            String category,
            String entityId,
            String scheduledTime,
            String style
    ) {
        Intent intent = new Intent(context, JivanNotificationReceiver.class);
        intent.setAction(ACTION_PERFORM_REMINDER_CTA);
        intent.putExtra("notifId", notifId);
        intent.putExtra("actionId", actionId);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        intent.putExtra("category", category);
        intent.putExtra("entityId", entityId);
        intent.putExtra("scheduledTime", scheduledTime);
        intent.putExtra("notificationStyle", style);
        context.sendBroadcast(intent);
    }

    private static String getCategoryEmoji(String category) {
        if ("medication".equalsIgnoreCase(category)) return "💊";
        if ("habit".equalsIgnoreCase(category)) return "🔥";
        if ("bill".equalsIgnoreCase(category) || "bills".equalsIgnoreCase(category)) return "💳";
        if ("water".equalsIgnoreCase(category)) return "💧";
        if ("schedule".equalsIgnoreCase(category)) return "📅";
        return "✅";
    }

    private static String getPrimaryActionId(String category) {
        if ("medication".equalsIgnoreCase(category)) return "taken";
        if ("bill".equalsIgnoreCase(category) || "bills".equalsIgnoreCase(category)) return "paid";
        if ("water".equalsIgnoreCase(category)) return "drink";
        return "done";
    }

    private static String getPrimaryActionTitle(String category) {
        if ("medication".equalsIgnoreCase(category)) return "Taken";
        if ("bill".equalsIgnoreCase(category) || "bills".equalsIgnoreCase(category)) return "Mark Paid";
        if ("water".equalsIgnoreCase(category)) return "+250 ml";
        return "Done";
    }

    private static String getSkipActionTitle(String category) {
        if ("medication".equalsIgnoreCase(category)) return "Skip Dose";
        if ("habit".equalsIgnoreCase(category)) return "Skip Today";
        return "Skip";
    }

    private static int getDefaultSnoozeMinutes(String category) {
        if ("medication".equalsIgnoreCase(category) || "habit".equalsIgnoreCase(category)) return 10;
        if ("bill".equalsIgnoreCase(category) || "bills".equalsIgnoreCase(category)) return 30;
        if ("water".equalsIgnoreCase(category)) return 15;
        return 5;
    }

    private static int dp(Context context, float value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                context.getResources().getDisplayMetrics()
        );
    }
}
