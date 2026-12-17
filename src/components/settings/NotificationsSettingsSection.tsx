import React, { useState, useEffect } from 'react';
import { ChevronRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  NotificationDisplayStyle,
  soundEngine,
} from '../../utils/audio';
import { haptics } from '../../utils/haptics';
import {
  notificationService,
  ScheduledOneMinuteTestInfo,
  NativeReminderFireDiag,
} from '../../utils/notifications';
import { M3Switch } from '../common/PetalExpressive';

interface NotificationsSettingsSectionProps {
  onOpenAlarmStudio: () => void;
}

export const NotificationsSettingsSection: React.FC<NotificationsSettingsSectionProps> = ({
  onOpenAlarmStudio,
}) => {
  const {
    hydration,
    toggleWaterReminder,
    toggleAdaptiveWaterReminder,
    sendAdaptiveHydrationNotification,
    pushNotification,
  } = useApp();

  const [alarmPopupStyle, setAlarmPopupStyle] = useState<NotificationDisplayStyle>(() =>
    soundEngine.getNotificationDisplayStyle()
  );
  const [notifPermission, setNotifPermission] = useState<string>(() => {
    if (notificationService.isNativePlatform()) return 'checking';
    return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default';
  });
  const [oneMinTest, setOneMinTest] = useState<ScheduledOneMinuteTestInfo | null>(null);
  const [oneMinFireDiag, setOneMinFireDiag] = useState<NativeReminderFireDiag | null>(null);
  const [oneMinSecLeft, setOneMinSecLeft] = useState<number>(0);

  useEffect(() => {
    if (!oneMinTest) return;
    let active = true;
    const poll = async () => {
      const rem = Math.max(0, Math.ceil((oneMinTest.targetTs - Date.now()) / 1000));
      if (active) setOneMinSecLeft(rem);
      const fire = await notificationService.getTestReminderFireStatus(
        oneMinTest.numericId,
        oneMinTest.targetTs
      );
      if (fire && active) {
        setOneMinFireDiag(fire);
        console.info('[JivanOS Test Reminder] Verified fire', fire);
      }
    };
    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [oneMinTest]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      notificationService
        .checkPermissionAsync()
        .then(status => {
          if (active) setNotifPermission(status);
        })
        .catch(() => {});
    };
    refresh();
    const handleVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        refresh();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisible);
    }
    return () => {
      active = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisible);
      }
    };
  }, []);

  const permissionLabel =
    notifPermission === 'checking'
      ? 'Checking...'
      : notifPermission === 'granted'
        ? 'Allowed'
        : notifPermission === 'denied'
          ? 'Blocked'
          : 'Ask';

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Group 1: Phone Notification Style & Permissions */}
      <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden">
        {/* Default Notification Delivery Style */}
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[15px] font-medium text-slate-900 dark:text-zinc-100 block">
                Notification display type
              </span>
              <span className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                {alarmPopupStyle === 'normal_panel'
                  ? 'Normal Notification in phone panel (no in-app pop-up card)'
                  : alarmPopupStyle === 'dynamic_island'
                    ? 'Camera i-Land (Dynamic Pill) around top camera cutout'
                    : alarmPopupStyle === 'notification_alert'
                      ? 'Top heads-up Notification Alert banner'
                      : 'Interactive Pop-Up Reminder Card'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (alarmPopupStyle === 'normal_panel') {
                  notificationService.notify('🔔 Normal Phone Panel Notification', {
                    body: 'Delivered to your phone notification panel without an in-app pop-up card.',
                    category: 'task',
                    notificationStyle: 'normal_panel',
                  });
                  return;
                }
                notificationService.notify('⏰ Sample Scheduled Reminder', {
                  body: 'Tap Snooze, Skip, or Done directly from the notification',
                  category: 'task',
                  scheduledTime: '09:00',
                  notificationStyle: alarmPopupStyle,
                  skipSound: true,
                });
                window.dispatchEvent(
                  new CustomEvent('jivanos_trigger_alarm', {
                    detail: {
                      id: `settings_pip_alarm_${Date.now()}`,
                      source: 'task',
                      title: 'Sample Scheduled Reminder',
                      subtitle: 'Tap Snooze, Skip, or Done to dismiss',
                      dueDateLabel: 'Today, 9:00 AM',
                      listIcon: '⏰',
                      listLabel: 'Reminders',
                      dueTime: '09:00',
                      reminderType: 'notification',
                      notificationStyle: alarmPopupStyle,
                      forcePreview: true,
                    },
                  })
                );
              }}
              className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
            >
              Test style
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-zinc-800">
            {[
              { id: 'normal_panel' as NotificationDisplayStyle, label: 'Phone Panel' },
              { id: 'popup_card' as NotificationDisplayStyle, label: 'Pop-Up Card' },
              { id: 'notification_alert' as NotificationDisplayStyle, label: 'Alert Banner' },
              { id: 'dynamic_island' as NotificationDisplayStyle, label: 'Camera i-Land' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={async () => {
                  const normalized = soundEngine.normalizeDisplayStyle(opt.id);
                  setAlarmPopupStyle(normalized);
                  soundEngine.setNotificationDisplayStyle(normalized);
                  haptics.toggle();
                  if (normalized !== 'normal_panel' && notificationService.isNativePlatform()) {
                    const granted = await notificationService.hasPhoneOverlayPermission();
                    if (!granted) {
                      await notificationService.requestPhoneOverlayPermission();
                    }
                  }
                }}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold transition cursor-pointer truncate ${
                  alarmPopupStyle === opt.id
                    ? 'bg-white dark:bg-[#4F46E5] text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {alarmPopupStyle !== 'normal_panel' && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200/70 dark:border-indigo-800/50">
              <div className="min-w-0">
                <span className="text-[11.5px] font-bold text-indigo-950 dark:text-indigo-200 block">
                  OPPO Live Alerts &amp; Phone Cutout Pill Permission
                </span>
                <span className="text-[10.5px] text-indigo-700/85 dark:text-indigo-300/80 block">
                  Allow &ldquo;Display over other apps&rdquo; on OPPO Reno / Android so Dynamic Pill &amp; Pop-Up Cards appear over any screen.
                </span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await notificationService.requestPhoneOverlayPermission();
                }}
                className="px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                Allow on Phone
              </button>
            </div>
          )}
        </div>

        <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

        {/* Exact Alarms & Snooze */}
        <button
          type="button"
          onClick={onOpenAlarmStudio}
          className="w-full min-h-[54px] px-4 py-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <span className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
            Exact alarms &amp; snooze
          </span>
          <ChevronRight className="w-4 h-4 text-slate-300 dark:text-zinc-600 shrink-0" />
        </button>

        <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

        {/* System Notification Permission */}
        <button
          type="button"
          onClick={async () => {
            if (notifPermission === 'checking') return;
            if (notifPermission !== 'granted') {
              await notificationService.requestPermission();
              const resolved = await notificationService.checkPermissionAsync();
              setNotifPermission(resolved);
            } else {
              soundEngine.playAlarmChime();
              pushNotification('Test Reminder Alert', 'Notifications are working.', 'task');
            }
          }}
          className="w-full min-h-[54px] px-4 py-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              System notifications
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {notifPermission === 'granted' ? 'Tap to send a test alert' : 'Tap to grant permission'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[13px] shrink-0">
            <span
              className={
                notifPermission === 'granted'
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : 'text-slate-400 dark:text-zinc-500'
              }
            >
              {permissionLabel}
            </span>
            <ChevronRight className="w-4 h-4 text-slate-300 dark:text-zinc-600" />
          </div>
        </button>

        <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

        {/* 1-Minute Real Scheduler Test */}
        <div className="px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
                1-minute reliability test
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Schedules through exact native/web sync and reports actual firing delay.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                setOneMinFireDiag(null);
                const info = await notificationService.scheduleOneMinuteTestReminder(60_000);
                setOneMinTest(info);
                setOneMinSecLeft(60);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Send test reminder in 1 minute
            </button>
          </div>
          {oneMinTest && (
            <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-800 text-xs text-slate-700 dark:text-zinc-200 tabular-nums">
              {oneMinFireDiag ? (
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Fired at {new Date(oneMinFireDiag.firedAt).toLocaleTimeString()} · delay {oneMinFireDiag.delaySec >= 0 ? `+${oneMinFireDiag.delaySec}` : oneMinFireDiag.delaySec}s ({oneMinFireDiag.method})
                </span>
              ) : (
                <span>
                  Scheduled for {new Date(oneMinTest.targetTs).toLocaleTimeString()} ({oneMinSecLeft}s remaining · {oneMinTest.viaNative ? 'native' : 'web'} sync)
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Group 3: Hydration Reminders */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-3">
          <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            Hydration reminders
          </span>
          <button
            type="button"
            onClick={() => {
              soundEngine.playWaterDropNotification();
              sendAdaptiveHydrationNotification(true);
            }}
            className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
          >
            Test chime
          </button>
        </div>

        <div className="rounded-[22px] bg-white dark:bg-zinc-900 border border-[#E5E7EB]/80 dark:border-zinc-800/90 overflow-hidden">
          <div
            onClick={() =>
              toggleWaterReminder(!hydration.reminderEnabled, hydration.reminderIntervalHours || 2)
            }
            className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
          >
            <span className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
              Water intake reminders
            </span>
            <div onClick={(e) => e.stopPropagation()}>
              <M3Switch
                checked={Boolean(hydration.reminderEnabled)}
                onChange={(val) => toggleWaterReminder(val, hydration.reminderIntervalHours || 2)}
              />
            </div>
          </div>

          <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-[15px] font-medium text-slate-900 dark:text-zinc-100 shrink-0">
              Interval
            </span>
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-slate-100 dark:bg-zinc-800">
              {[1, 2, 3, 4].map((hrs) => {
                const active = (hydration.reminderIntervalHours || 2) === hrs;
                return (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => toggleWaterReminder(true, hrs)}
                    className={`min-w-[40px] h-8 px-2.5 rounded-full text-xs font-semibold transition cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#4F46E5] text-white'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {hrs}h
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mx-4 border-t border-slate-100 dark:border-zinc-800/80" />

          <div
            onClick={() => toggleAdaptiveWaterReminder(!hydration.adaptiveRemindersEnabled)}
            className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-slate-900 dark:text-zinc-100">
                Adaptive pace coaching
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                Adjusts prompts toward {hydration.targetMl} ml daily goal
              </p>
            </div>
            <div onClick={(e) => e.stopPropagation()} className="shrink-0">
              <M3Switch
                checked={Boolean(hydration.adaptiveRemindersEnabled)}
                onChange={toggleAdaptiveWaterReminder}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
