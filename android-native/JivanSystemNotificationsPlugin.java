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
    public void syncReminders(PluginCall call) {
        Context ctx = getContext();
        JivanNotificationReceiver.ensureNotificationChannels(ctx);

        SharedPreferences prefs = ctx.getSharedPreferences(
                JivanNotificationReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
        );

        // 1. Cancel previously scheduled native AlarmManager IDs
        try {
            String prevJson = prefs.getString(JivanNotificationReceiver.KEY_SCHEDULED_IDS, "[]");
            JSONArray prevIds = new JSONArray(prevJson);
            for (int i = 0; i < prevIds.length(); i++) {
                int oldId = prevIds.optInt(i, 0);
                if (oldId != 0) {
                    JivanNotificationReceiver.cancelNativeReminder(ctx, oldId);
                }
            }
        } catch (Throwable ignored) {
        }

        JSArray items = call.getArray("notifications");
        JSONArray nextIds = new JSONArray();

        if (items != null) {
            try {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.getJSONObject(i);
                    if (item == null) continue;
                    int id = item.optInt("id", (int) (System.currentTimeMillis() % 1000000) + i);
                    String title = item.optString("title", "JivanOS Reminder");
                    String body = item.optString("body", "");
                    String category = item.optString("category", "task");
                    String entityId = item.optString("entityId", "");
                    String scheduledTime = item.optString("scheduledTime", "");
                    String style = item.optString("notificationStyle", "normal_panel");
                    boolean isAlarm = item.optBoolean("isAlarm", false);
                    long targetTs = item.optLong("targetTs", 0L);

                    long nowMs = System.currentTimeMillis();
                    if (targetTs > nowMs - 1500L) {
                        long effectiveTriggerTs = Math.max(nowMs + 50L, targetTs);
                        JivanNotificationReceiver.scheduleExactNativeReminder(
                                ctx,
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
                        nextIds.put(id);
                    }
                }
            } catch (Throwable ignored) {
            }
        }

        prefs.edit().putString(JivanNotificationReceiver.KEY_SCHEDULED_IDS, nextIds.toString()).apply();
        JSObject ret = new JSObject();
        ret.put("scheduledCount", nextIds.length());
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
