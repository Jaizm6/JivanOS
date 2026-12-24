package com.jaiz.jivanos;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Reschedules persisted JivanOS reminders after device reboot, in-place app update,
 * manual clock change, or timezone change so alarms survive restarts without opening the app.
 */
public class JivanReminderBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        try {
            String action = intent.getAction();
            if (action == null) return;

            String reason;
            if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
                reason = "BOOT_COMPLETED";
            } else if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
                reason = "MY_PACKAGE_REPLACED";
            } else if (Intent.ACTION_TIME_CHANGED.equals(action)) {
                reason = "TIME_SET";
            } else if (Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
                reason = "TIMEZONE_CHANGED";
            } else {
                return;
            }

            Context appCtx = context.getApplicationContext();
            JivanNotificationReceiver.rescheduleFromStore(appCtx != null ? appCtx : context, reason);
        } catch (Throwable ignored) {
            // Never crash on boot/update/time broadcasts
        }
    }
}
