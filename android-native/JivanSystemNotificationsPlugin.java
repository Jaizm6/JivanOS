package com.jaiz.jivanos;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Native Capacitor Plugin for JivanOS Phone-Wide Notification & Overlay Styles:
 * - Normal Notification (Phone Notification Panel - Default)
 * - Pop-Up Reminder Card (Phone-Wide System Overlay & Full-Screen Card)
 * - Notification Alert (Phone-Wide Heads-Up Top Alert)
 * - Camera i-Land (Dynamic Pill) Notification (Top Cutout Capsule)
 */
@CapacitorPlugin(name = "JivanSystemNotifications")
public class JivanSystemNotificationsPlugin extends Plugin {

    private static JivanSystemNotificationsPlugin activeInstance = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        JivanNotificationReceiver.ensureNotificationChannels(getContext());
    }

    public static void notifyLiveBridgeIfActive(
            String actionId,
            String entityId,
            String category,
            String scheduledTime
    ) {
        if (activeInstance == null) return;
        try {
            JSObject payload = new JSObject();
            payload.put("action", actionId);
            payload.put("entityId", entityId != null ? entityId : "");
            payload.put("taskId", entityId != null ? entityId : "");
            payload.put("category", category != null ? category : "task");
            payload.put("scheduledTime", scheduledTime != null ? scheduledTime : "");
            activeInstance.notifyListeners("reminderActionPerformed", payload, true);
        } catch (Throwable ignored) {
        }
    }

    @PluginMethod
    public void checkOverlayPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", JivanNotificationReceiver.canDrawOverlays(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(ctx)) {
            try {
                Intent intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } catch (Throwable ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("granted", JivanNotificationReceiver.canDrawOverlays(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void checkNotificationPermission(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            ret.put("enabled", JivanNotificationReceiver.areSystemNotificationsEnabled(getContext()));
        } catch (Throwable ignored) {
            ret.put("enabled", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void checkExactAlarmPermission(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            ret.put("granted", JivanNotificationReceiver.canScheduleExactAlarms(getContext()));
            ret.put("sdkInt", Build.VERSION.SDK_INT);
        } catch (Throwable ignored) {
            ret.put("granted", false);
            ret.put("sdkInt", Build.VERSION.SDK_INT);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {
        Context ctx = getContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && !JivanNotificationReceiver.canScheduleExactAlarms(ctx)) {
                try {
                    Intent intent = new Intent(
                            Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                            Uri.parse("package:" + ctx.getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                } catch (Throwable fallbackErr) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(intent);
                    } catch (Throwable ignored) {
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("granted", JivanNotificationReceiver.canScheduleExactAlarms(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void checkBatteryOptimization(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            ret.put("exempt", JivanNotificationReceiver.isIgnoringBatteryOptimizations(getContext()));
        } catch (Throwable ignored) {
            ret.put("exempt", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    && !JivanNotificationReceiver.isIgnoringBatteryOptimizations(ctx)) {
                try {
                    Intent intent = new Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + ctx.getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(intent);
                } catch (Throwable fallbackErr) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(intent);
                    } catch (Throwable ignored) {
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("exempt", JivanNotificationReceiver.isIgnoringBatteryOptimizations(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void getReminderDiagnostics(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Context ctx = getContext();
            if (ctx != null) {
                JSONObject snap = JivanNotificationReceiver.buildDiagnosticsSnapshot(ctx);
                ret = new JSObject(snap.toString());
            }
        } catch (Throwable ignored) {
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void syncReminders(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.reject("syncReminders failed: missing context");
                return;
            }
            JivanNotificationReceiver.ensureNotificationChannels(ctx);

            SharedPreferences prefs = ctx.getSharedPreferences(
                    JivanNotificationReceiver.PREFS_NAME,
                    Context.MODE_PRIVATE
            );

            JSArray items = call.getArray("notifications");
            long nowMs = System.currentTimeMillis();

            // Deduplicate by stable id and collect full reminder payloads for persistence
            Map<Integer, JSONObject> byId = new LinkedHashMap<>();
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    int id = item.optInt("id", (int) (System.currentTimeMillis() % 1000000) + i);
                    long targetTs = item.optLong("targetTs", 0L);
                    if (id == 0 || targetTs <= nowMs - 1500L) continue;

                    JSONObject record = new JSONObject();
                    record.put("id", id);
                    record.put("title", item.optString("title", "JivanOS Reminder"));
                    record.put("body", item.optString("body", ""));
                    record.put("category", item.optString("category", "task"));
                    record.put("entityId", item.optString("entityId", ""));
                    record.put("scheduledTime", item.optString("scheduledTime", ""));
                    record.put("notificationStyle", item.optString("notificationStyle", "normal_panel"));
                    record.put("isAlarm", item.optBoolean("isAlarm", false));
                    record.put("targetTs", targetTs);
                    byId.put(id, record);
                }
            }

            List<JSONObject> sorted = new ArrayList<>(byId.values());
            Collections.sort(sorted, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject a, JSONObject b) {
                    return Long.compare(a.optLong("targetTs", 0L), b.optLong("targetTs", 0L));
                }
            });

            int registerLimit = Math.min(sorted.size(), JivanNotificationReceiver.MAX_REGISTERED_ALARMS);
            Set<Integer> nextRegisteredSet = new HashSet<>();
            for (int i = 0; i < registerLimit; i++) {
                nextRegisteredSet.add(sorted.get(i).optInt("id", 0));
            }

            // 1. Cancel previously registered AlarmManager IDs that are no longer in the new active window
            try {
                String prevJson = prefs.getString(JivanNotificationReceiver.KEY_SCHEDULED_IDS, "[]");
                JSONArray prevIds = new JSONArray(prevJson);
                for (int i = 0; i < prevIds.length(); i++) {
                    int oldId = prevIds.optInt(i, 0);
                    if (oldId != 0 && !nextRegisteredSet.contains(oldId)) {
                        JivanNotificationReceiver.cancelNativeReminder(ctx, oldId);
                    }
                }
            } catch (Throwable ignored) {
            }

            // 2. Register only the nearest MAX_REGISTERED_ALARMS (~150) with AlarmManager
            JSONArray nextIds = new JSONArray();
            for (int i = 0; i < registerLimit; i++) {
                JSONObject rec = sorted.get(i);
                int id = rec.optInt("id", 0);
                long targetTs = rec.optLong("targetTs", 0L);
                long effectiveTriggerTs = Math.max(nowMs + 50L, targetTs);
                String method = JivanNotificationReceiver.scheduleExactNativeReminder(
                        ctx,
                        id,
                        rec.optString("title", "JivanOS Reminder"),
                        rec.optString("body", ""),
                        rec.optString("category", "task"),
                        rec.optString("entityId", ""),
                        rec.optString("scheduledTime", ""),
                        rec.optString("notificationStyle", "normal_panel"),
                        rec.optBoolean("isAlarm", false),
                        effectiveTriggerTs
                );
                rec.put("scheduleMethod", method);
                nextIds.put(id);
            }

            // 3. Persist FULL reminder list (replacing previous list) + registered alarm IDs
            JSONArray fullStored = new JSONArray();
            for (JSONObject rec : sorted) {
                fullStored.put(rec);
            }
            prefs.edit()
                    .putString(JivanNotificationReceiver.KEY_STORED_REMINDERS, fullStored.toString())
                    .putString(JivanNotificationReceiver.KEY_SCHEDULED_IDS, nextIds.toString())
                    .apply();

            ret.put("scheduledCount", nextIds.length());
            ret.put("storedCount", fullStored.length());
        } catch (Throwable t) {
            String message = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            call.reject("syncReminders failed: " + message);
            return;
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void showNow(PluginCall call) {
        Context ctx = getContext();
        int id = call.getInt("id", (int) (System.currentTimeMillis() % 1000000));
        String title = call.getString("title", "JivanOS Reminder");
        String body = call.getString("body", "");
        String category = call.getString("category", "task");
        String entityId = call.getString("entityId", "");
        String scheduledTime = call.getString("scheduledTime", "");
        String style = call.getString("notificationStyle", "normal_panel");
        boolean isAlarm = Boolean.TRUE.equals(call.getBoolean("isAlarm", false));

        Intent trigger = new Intent(ctx, JivanNotificationReceiver.class);
        trigger.setAction(JivanNotificationReceiver.ACTION_TRIGGER_REMINDER);
        trigger.putExtra("notifId", id);
        trigger.putExtra("title", title);
        trigger.putExtra("body", body);
        trigger.putExtra("category", category);
        trigger.putExtra("entityId", entityId);
        trigger.putExtra("scheduledTime", scheduledTime);
        trigger.putExtra("notificationStyle", style);
        trigger.putExtra("isAlarm", isAlarm);
        ctx.sendBroadcast(trigger);

        JSObject ret = new JSObject();
        ret.put("delivered", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingActions(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(
                JivanNotificationReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
        );
        String raw = prefs.getString(JivanNotificationReceiver.KEY_PENDING_ACTIONS, "[]");
        prefs.edit().putString(JivanNotificationReceiver.KEY_PENDING_ACTIONS, "[]").apply();

        JSObject ret = new JSObject();
        try {
            ret.put("actions", new JSArray(raw));
        } catch (Throwable t) {
            ret.put("actions", new JSArray());
        }
        call.resolve(ret);
    }
}
