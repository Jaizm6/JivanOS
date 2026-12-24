package com.jaiz.jivanos;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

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
@CapacitorPlugin(
        name = "JivanSystemNotifications",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = { "android.permission.POST_NOTIFICATIONS" }
                )
        }
)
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

    public static void notifyLiveBridgeChecklistIfActive(
            String opId,
            String action,
            String type,
            String itemId,
            String occurrenceDate,
            String rowId,
            Boolean targetChecked,
            int snoozeMinutes
    ) {
        if (activeInstance == null) return;
        try {
            JSObject payload = new JSObject();
            payload.put("id", opId != null ? opId : "");
            payload.put("action", action != null ? action : "");
            payload.put("type", type != null ? type : "task");
            payload.put("itemId", itemId != null ? itemId : "");
            payload.put("occurrenceDate", occurrenceDate != null ? occurrenceDate : "");
            payload.put("rowId", rowId != null ? rowId : "");
            if (targetChecked != null) {
                payload.put("targetChecked", targetChecked);
            } else {
                payload.put("targetChecked", JSONObject.NULL);
            }
            payload.put("snoozeMinutes", snoozeMinutes);
            payload.put("createdAt", System.currentTimeMillis());
            activeInstance.notifyListeners("checklistActionPerformed", payload, true);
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
    public void requestNotificationPermission(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                JSObject ret = new JSObject();
                ret.put("granted", JivanNotificationReceiver.areSystemNotificationsEnabled(getContext()));
                ret.put("state", JivanNotificationReceiver.areSystemNotificationsEnabled(getContext()) ? "granted" : "denied");
                call.resolve(ret);
                return;
            }
            if (getPermissionState("notifications") == PermissionState.GRANTED) {
                JSObject ret = new JSObject();
                ret.put("granted", true);
                ret.put("state", "granted");
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
        } catch (Throwable ignored) {
            JSObject ret = new JSObject();
            ret.put("granted", JivanNotificationReceiver.areSystemNotificationsEnabled(getContext()));
            ret.put("state", "denied");
            call.resolve(ret);
        }
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        boolean granted = false;
        try {
            granted = getPermissionState("notifications") == PermissionState.GRANTED
                    || JivanNotificationReceiver.areSystemNotificationsEnabled(getContext());
        } catch (Throwable ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("state", granted ? "granted" : "denied");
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

                    // Persist optional checklist state separately so PendingIntent stays tiny and survives reboot
                    JSONArray checklistRows = item.optJSONArray("checklistRows");
                    if (checklistRows != null && checklistRows.length() > 0) {
                        JSONObject stateJson = new JSONObject();
                        stateJson.put("notifId", id);
                        stateJson.put("tag", item.optString("tag", "jivanos_checklist_" + id));
                        stateJson.put("type", item.optString("category", "task"));
                        stateJson.put("itemId", item.optString("entityId", ""));
                        stateJson.put("occurrenceDate", item.optString("occurrenceDate", ""));
                        stateJson.put("title", item.optString("title", "JivanOS Reminder"));
                        stateJson.put("body", item.optString("body", ""));
                        stateJson.put("style", item.optString("notificationStyle", "normal_panel"));
                        stateJson.put("channelId", JivanNotificationReceiver.resolveChannelForStyle(
                                item.optString("notificationStyle", "normal_panel"),
                                item.optBoolean("isAlarm", false)
                        ));
                        stateJson.put("isAlarm", item.optBoolean("isAlarm", false));
                        stateJson.put("scheduledTime", item.optString("scheduledTime", ""));
                        stateJson.put("autoCompleteRule", item.optString("autoCompleteRule", "none"));
                        stateJson.put("parentUpdatedAt", item.optLong("parentUpdatedAt", 0L));
                        stateJson.put("hasAddAmount", item.optBoolean("hasAddAmount", false));
                        stateJson.put("snoozeMinutes", item.optInt("snoozeMinutes", 10));
                        stateJson.put("rows", checklistRows);
                        ChecklistOutboxLogic.ChecklistNotificationState parsedState =
                                ChecklistOutboxStore.jsonToState(stateJson);
                        if (parsedState != null) {
                            ChecklistOutboxStore.saveNotificationState(ctx, parsedState);
                        }
                    }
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

        // Optional additive checklist extras for RemoteViews expandable checkbox notification
        JSArray checklistRows = call.getArray("checklistRows");
        if (checklistRows != null && checklistRows.length() > 0) {
            trigger.putExtra("checklistRowsJson", checklistRows.toString());
            trigger.putExtra("occurrenceDate", call.getString("occurrenceDate", ""));
            trigger.putExtra("autoCompleteRule", call.getString("autoCompleteRule", "none"));
            trigger.putExtra("parentUpdatedAt", call.getData().optLong("parentUpdatedAt", 0L));
            trigger.putExtra("hasAddAmount", Boolean.TRUE.equals(call.getBoolean("hasAddAmount", false)));
            trigger.putExtra("tag", call.getString("tag", "jivanos_checklist_" + id));
            trigger.putExtra("snoozeMinutes", call.getInt("snoozeMinutes", 10));
        }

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

    @PluginMethod
    public void drainOutbox(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Context ctx = getContext();
            JSONArray drained = ctx != null ? ChecklistOutboxStore.drainOutbox(ctx) : new JSONArray();
            ret.put("entries", new JSArray(drained.toString()));
        } catch (Throwable ignored) {
            ret.put("entries", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void markOutboxApplied(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Context ctx = getContext();
            JSArray idsArr = call.getArray("ids");
            List<String> ids = new ArrayList<>();
            if (idsArr != null) {
                for (int i = 0; i < idsArr.length(); i++) {
                    String id = idsArr.optString(i, "").trim();
                    if (!id.isEmpty()) ids.add(id);
                }
            }
            if (ctx != null && !ids.isEmpty()) {
                ChecklistOutboxStore.markApplied(ctx, ids);
            }
            ret.put("markedCount", ids.size());
        } catch (Throwable ignored) {
            ret.put("markedCount", 0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void updateChecklistNotification(PluginCall call) {
        JSObject ret = new JSObject();
        boolean updated = false;
        try {
            Context ctx = getContext();
            if (ctx != null) {
                int id = call.getInt("id", 0);
                String style = call.getString("notificationStyle", "normal_panel");
                boolean isAlarm = Boolean.TRUE.equals(call.getBoolean("isAlarm", false));
                JSONObject stateJson = new JSONObject();
                stateJson.put("notifId", id);
                stateJson.put("tag", call.getString("tag", "jivanos_checklist_" + id));
                stateJson.put("type", call.getString("category", call.getString("type", "task")));
                stateJson.put("itemId", call.getString("entityId", call.getString("itemId", "")));
                stateJson.put("occurrenceDate", call.getString("occurrenceDate", ""));
                stateJson.put("title", call.getString("title", "JivanOS Reminder"));
                stateJson.put("body", call.getString("body", ""));
                stateJson.put("style", style);
                stateJson.put("channelId", JivanNotificationReceiver.resolveChannelForStyle(style, isAlarm));
                stateJson.put("isAlarm", isAlarm);
                stateJson.put("scheduledTime", call.getString("scheduledTime", ""));
                stateJson.put("autoCompleteRule", call.getString("autoCompleteRule", "none"));
                stateJson.put("parentUpdatedAt", call.getData().optLong("parentUpdatedAt", 0L));
                stateJson.put("hasAddAmount", Boolean.TRUE.equals(call.getBoolean("hasAddAmount", false)));
                stateJson.put("snoozeMinutes", call.getInt("snoozeMinutes", 10));
                JSArray rows = call.getArray("checklistRows");
                stateJson.put("rows", rows != null ? rows : new JSONArray());

                ChecklistOutboxLogic.ChecklistNotificationState state =
                        ChecklistOutboxStore.jsonToState(stateJson);
                if (state != null && !state.getRows().isEmpty()) {
                    updated = ChecklistNotificationHelper.showOrUpdateChecklistNotification(ctx, state, true);
                }
            }
        } catch (Throwable ignored) {
        }
        ret.put("updated", updated);
        call.resolve(ret);
    }

    @PluginMethod
    public void dismissChecklistNotification(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Context ctx = getContext();
            if (ctx != null) {
                ChecklistNotificationHelper.dismissChecklistNotification(
                        ctx,
                        call.getInt("id", 0),
                        call.getString("tag", ""),
                        call.getString("category", call.getString("type", "")),
                        call.getString("entityId", call.getString("itemId", "")),
                        call.getString("occurrenceDate", "")
                );
            }
            ret.put("dismissed", true);
        } catch (Throwable ignored) {
            ret.put("dismissed", false);
        }
        call.resolve(ret);
    }
}
