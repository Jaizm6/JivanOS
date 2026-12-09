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
import android.os.Handler;
import android.os.Looper;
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

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Android BroadcastReceiver & Phone-Wide System Overlay Manager for JivanOS.
 *
 * Fires at exact scheduled timestamps via AlarmManager even when JivanOS is closed,
 * in the background, or another app is open, and renders the user's chosen delivery style:
 *   1. "normal_panel"       -> Standard notification inside the phone's notification shade/panel (default)
 *   2. "popup_card"         -> Phone-wide floating Pop-Up Reminder Card (over any app via SYSTEM_ALERT_WINDOW, plus fullScreenIntent fallback)
 *   3. "notification_alert" -> High-priority heads-up Notification Alert banner at the top of the phone screen
 *   4. "dynamic_island"     -> Camera Island (Dynamic Pill) floating capsule around the top camera cutout of the phone
 *
 * Also supports 1-tap category-aware actions (Done/Taken/Mark Paid/+250 ml, Snooze, Skip)
 * directly from the phone overlay or notification shade.
 */
public class JivanNotificationReceiver extends BroadcastReceiver {

    public static final String ACTION_TRIGGER_REMINDER = "com.jaiz.jivanos.ACTION_TRIGGER_REMINDER";
    public static final String ACTION_PERFORM_REMINDER_CTA = "com.jaiz.jivanos.ACTION_PERFORM_REMINDER_CTA";

    public static final String PREFS_NAME = "jivanos_native_notif_prefs";
    public static final String KEY_PENDING_ACTIONS = "pending_reminder_actions_json";
    public static final String KEY_SCHEDULED_IDS = "scheduled_alarm_ids_json";

    public static final String CHANNEL_NORMAL_PANEL = "jivanos_channel_normal_panel";
    public static final String CHANNEL_HEADS_UP_ALERT = "jivanos_channel_heads_up_alert";
    public static final String CHANNEL_POPUP_OVERLAY = "jivanos_channel_popup_overlay";
    public static final String CHANNEL_ALARM_AUDIO = "jivanos_channel_alarm_zero_vib";

    private static View activeOverlayView = null;
    private static WindowManager activeWindowManager = null;
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static Runnable autoCollapseRunnable = null;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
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

        // 3. Pop-Up Card & Camera Island Overlay Channel
        NotificationChannel overlayChannel = new NotificationChannel(
                CHANNEL_POPUP_OVERLAY,
                "Pop-Up Card & Camera i-Land Reminders",
                NotificationManager.IMPORTANCE_HIGH
        );
        overlayChannel.setDescription("Phone-wide Pop-Up Reminder Cards and Camera i-Land Dynamic Pill alerts");
        overlayChannel.enableVibration(true);
        overlayChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(overlayChannel);

        // 4. Urgent Alarm Channel (Strict zero vibration, audio only)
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

        // Always post the backing system notification so it stays accessible in the phone's notification panel
        postSystemNotification(context, notifId, title, body, category, entityId, scheduledTime, style, isAlarm);

        // If the user selected a phone-wide visual style (Pop-Up Card, Camera i-Land Dynamic Pill, or Heads-Up Alert)
        // and granted "Display over other apps", render the live phone-wide overlay directly on the phone screen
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
    }

    public static boolean canDrawOverlays(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(context);
        }
        return true;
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

        String channelId = CHANNEL_NORMAL_PANEL;
        int priority = NotificationCompat.PRIORITY_DEFAULT;
        if (isAlarm) {
            channelId = CHANNEL_ALARM_AUDIO;
            priority = NotificationCompat.PRIORITY_MAX;
        } else if ("popup_card".equals(style) || "dynamic_island".equals(style)) {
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
                .setAutoCancel(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .addAction(0, primaryTitle, primaryPi)
                .addAction(0, "Snooze " + snoozeMins + "m", snoozePi)
                .addAction(0, skipTitle, skipPi);

        if (isAlarm) {
            builder.setVibrate(new long[]{0L});
            builder.setCategory(NotificationCompat.CATEGORY_ALARM);
            builder.setFullScreenIntent(contentPi, true);
        } else if ("popup_card".equals(style) || "notification_alert".equals(style) || "dynamic_island".equals(style)) {
            builder.setCategory(NotificationCompat.CATEGORY_REMINDER);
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

    public static void scheduleExactNativeReminder(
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
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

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

        PendingIntent pi = PendingIntent.getBroadcast(
                context,
                notifId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException se) {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        }
    }

    public static void cancelNativeReminder(Context context, int notifId) {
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
    }

    // =========================================================================
    // PHONE-WIDE WINDOWMANAGER OVERLAY:
    // Renders Camera i-Land (Dynamic Pill), Pop-Up Reminder Card, or Alert Banner
    // directly on the phone screen over any app!
    // =========================================================================

    public static void dismissActiveOverlay() {
        mainHandler.post(() -> {
            if (autoCollapseRunnable != null) {
                mainHandler.removeCallbacks(autoCollapseRunnable);
                autoCollapseRunnable = null;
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

        int overlayWidth = isDynamicIsland
                ? Math.min(dp(context, 360), (int) (screenW * 0.94f))
                : Math.min(dp(context, 410), (int) (screenW * 0.94f));

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                overlayWidth,
                WindowManager.LayoutParams.WRAP_CONTENT,
                layoutType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
        );

        if (isDynamicIsland) {
            params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            params.y = dp(context, 8);
        } else if (isPopupCard) {
            params.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            params.y = dp(context, 18);
        } else {
            // notification_alert (top heads-up alert card)
            params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            params.y = dp(context, 14);
        }

        LinearLayout root = new LinearLayout(context);
        root.setOrientation(LinearLayout.VERTICAL);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(isDynamicIsland ? Color.parseColor("#050507") : Color.parseColor("#18181B"));
        bg.setCornerRadius(dp(context, isDynamicIsland ? 34 : 26));
        bg.setStroke(dp(context, 1), isDynamicIsland ? Color.parseColor("#336366F1") : Color.parseColor("#26FFFFFF"));
        root.setBackground(bg);
        int padH = dp(context, isDynamicIsland ? 16 : 18);
        int padV = dp(context, isDynamicIsland ? 12 : 16);
        root.setPadding(padH, padV, padH, padV);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            root.setElevation(dp(context, 20));
        }

        // Top Header row: Category Icon + Label + Time/Style Badge + Close X
        LinearLayout headerRow = new LinearLayout(context);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView badgeTv = new TextView(context);
        String catIcon = getCategoryEmoji(category);
        String badgeText = isDynamicIsland
                ? catIcon + "  i-LAND • " + (TextUtils.isEmpty(scheduledTime) ? "NOW" : scheduledTime)
                : catIcon + "  " + category.toUpperCase() + (TextUtils.isEmpty(scheduledTime) ? " • NOW" : " • " + scheduledTime);
        badgeTv.setText(badgeText);
        badgeTv.setTextColor(Color.parseColor("#60A5FA"));
        badgeTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        badgeTv.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        headerRow.addView(badgeTv, badgeLp);

        TextView closeBtn = new TextView(context);
        closeBtn.setText("✕");
        closeBtn.setTextColor(Color.parseColor("#A1A1AA"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        closeBtn.setPadding(dp(context, 8), dp(context, 2), dp(context, 4), dp(context, 2));
        closeBtn.setOnClickListener(v -> dismissActiveOverlay());
        headerRow.addView(closeBtn);

        root.addView(headerRow);

        // Title
        TextView titleTv = new TextView(context);
        titleTv.setText(title);
        titleTv.setTextColor(Color.WHITE);
        titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, isDynamicIsland ? 15.5f : 18f);
        titleTv.setTypeface(Typeface.DEFAULT_BOLD);
        titleTv.setMaxLines(2);
        titleTv.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(context, 4);
        root.addView(titleTv, titleLp);

        // Subtitle / Body
        if (!TextUtils.isEmpty(body)) {
            TextView bodyTv = new TextView(context);
            bodyTv.setText(body);
            bodyTv.setTextColor(Color.parseColor("#A1A1AA"));
            bodyTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, isDynamicIsland ? 12f : 13.5f);
            bodyTv.setMaxLines(isDynamicIsland ? 2 : 3);
            bodyTv.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
            );
            bodyLp.topMargin = dp(context, 2);
            root.addView(bodyTv, bodyLp);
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
        root.addView(snoozeRow, snoozeRowLp);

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

        root.addView(actionRow, actionRowLp);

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
                                params.y = Math.max(dp(context, 4), initialY + (int) dy);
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

            if (!isAlarm) {
                autoCollapseRunnable = JivanNotificationReceiver::dismissActiveOverlay;
                mainHandler.postDelayed(autoCollapseRunnable, 22000L);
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

    private static int dp(Context context, int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                context.getResources().getDisplayMetrics()
        );
    }
}
