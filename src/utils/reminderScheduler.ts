import {
  Bill,
  CheckinSettings,
  Habit,
  Medication,
  Routine,
  ScheduleItem,
  TaskItem,
  WaterEntriesMap,
  WaterSettings,
} from '../types';
import { isHabitScheduledForDate, isRoutineItemDueOnDate } from './habitSchedule';
import {
  isMedicationActiveOnDate,
  isMedicationDueOnDate,
  isMedicationRegularFrequencyDueOnDate,
} from './medicationSchedule';
import { ScheduledSystemReminder } from './notifications';
import { isScheduleItemOnDate } from './scheduleRecurrence';
import { buildNotificationPayload } from './notificationDeepLink';
import { generateWaterAndCheckinReminders } from './healthPack';

export const MULTI_DAY_REMINDER_HORIZON_DAYS = 14;

export function formatLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Generates local YYYY-MM-DD date strings for today through today+(numDays-1)
 * using local calendar arithmetic (DST-safe; never adds 86,400,000 ms).
 */
export function getNextLocalDateStrings(
  baseDate: Date,
  numDays: number = MULTI_DAY_REMINDER_HORIZON_DAYS
): string[] {
  const dates: string[] = [];
  const y = baseDate.getFullYear();
  const m = baseDate.getMonth();
  const d = baseDate.getDate();
  for (let offset = 0; offset < numDays; offset++) {
    dates.push(formatLocalDateStr(new Date(y, m, d + offset)));
  }
  return dates;
}

/**
 * Parses a date string (YYYY-MM-DD, DD/MM/YYYY, or ISO) and local HH:mm time
 * into a local epoch timestamp (DST-safe).
 */
export function parseLocalDateTimeToTimestamp(
  dateStr?: string,
  timeStr: string = '00:00'
): number | null {
  if (!dateStr) return null;
  let year = 0;
  let month = 0;
  let day = 0;

  const trimmed = dateStr.trim();
  if (/^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{4}$/.test(trimmed)) {
    const parts = trimmed.split(/[\/\-\.]/).map(Number);
    day = parts[0];
    month = parts[1];
    year = parts[2];
  } else if (/^\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2}/.test(trimmed)) {
    const parts = trimmed.split(/[\/\-\.T]/).map(Number);
    year = parts[0];
    month = parts[1];
    day = parts[2];
  } else {
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      year = d.getFullYear();
      month = d.getMonth() + 1;
      day = d.getDate();
    } else {
      return null;
    }
  }

  const [hStr, mStr] = (timeStr || '00:00').split(':');
  const hours = parseInt(hStr, 10) || 0;
  const minutes = parseInt(mStr, 10) || 0;

  const target = new Date(year, month - 1, day, hours, minutes, 0, 0);
  const ts = target.getTime();
  return isNaN(ts) ? null : ts;
}

export function buildReminderId(
  kind: 'med' | 'habit' | 'routine' | 'sched',
  entityId: string,
  dateStr: string,
  timeStr?: string
): string {
  return `${kind}_${entityId}_${dateStr}_${timeStr ?? ''}`;
}

export function getReminderTimingOffsetMs(timing?: string): number {
  switch (timing) {
    case '5m':
    case '5_min_before':
      return 5 * 60 * 1000;
    case '10m':
    case '10_min_before':
      return 10 * 60 * 1000;
    case '15m':
    case '15_min_before':
      return 15 * 60 * 1000;
    case '30m':
    case '30_min_before':
      return 30 * 60 * 1000;
    case '1h':
    case '1_hour_before':
      return 60 * 60 * 1000;
    case '2h':
    case '2_hours_before':
      return 2 * 60 * 60 * 1000;
    case '1d':
    case '1_day_before':
      return 24 * 60 * 60 * 1000;
    default:
      return 0;
  }
}

export function isMedicationScheduledForDate(med: Medication, dateStr: string): boolean {
  if (med.reminderType === 'none') return false;
  return isMedicationDueOnDate(med, dateStr);
}

export interface RecurringDayReminderInputs {
  medications: Medication[];
  doseLogs?: import('../types').DoseLog[];
  habits: Habit[];
  routines?: Routine[];
  scheduleItems: ScheduleItem[];
  nowTs: number;
  todayStr?: string;
}

/**
 * Generates medication, habit, routine, and timeline/schedule reminders for a single local date (YYYY-MM-DD).
 * Uses the exact same shared due-on-date helpers as the UI for both today and future dates,
 * while preserving taken/skipped medication suppression, completed habit/routine suppression,
 * and optional persistent medication repeat reminders (`_again1..3`).
 */
export function generateRecurringRemindersForDate(
  dateStr: string,
  inputs: RecurringDayReminderInputs
): ScheduledSystemReminder[] {
  const { medications, doseLogs = [], habits, routines = [], scheduleItems, nowTs, todayStr } = inputs;
  const isToday = todayStr ? dateStr === todayStr : false;
  const out: ScheduledSystemReminder[] = [];

  const isMedDoseDoneOnDate = (medId: string, timeStr: string, dStr: string) =>
    doseLogs.some(
      log =>
        log.medicationId === medId &&
        log.scheduledTime === timeStr &&
        log.loggedAt.startsWith(dStr) &&
        (log.status === 'taken' || log.status === 'skipped')
    );

  const pushMedWithPersistentRepeats = (
    med: Medication,
    baseId: string,
    scheduledTime: string,
    label: string,
    ts: number,
    isAlarm: boolean,
    notificationStyle?: import('../types').NotificationDisplayStyle
  ) => {
    const title = `💊 Medication: ${med.name}`;
    const body = `${label || scheduledTime} • ${med.dosage}`;
    const payload = buildNotificationPayload({
      type: 'medication',
      id: med.id,
      occurrenceDate: dateStr,
      scheduledTime,
    });
    if (ts > nowTs) {
      out.push({
        id: baseId,
        entityId: med.id,
        scheduledTime,
        occurrenceDate: dateStr,
        title,
        body,
        targetTs: ts,
        category: 'medication',
        isAlarm,
        notificationStyle,
        sound: 'pill',
        payload,
      });
    }

    if (med.repeatUntilTaken) {
      const intervalMin =
        med.repeatIntervalMinutes === 10
          ? 10
          : med.repeatIntervalMinutes === 15
            ? 15
            : 5;
      const stepMs = intervalMin * 60 * 1000;
      for (let k = 1; k <= 3; k++) {
        const againTs = ts + k * stepMs;
        if (againTs > nowTs) {
          out.push({
            id: `${baseId}_again${k}`,
            entityId: med.id,
            scheduledTime,
            occurrenceDate: dateStr,
            title: `💊 Medication: ${med.name} (Repeat ${k}/3)`,
            body,
            targetTs: againTs,
            category: 'medication',
            isAlarm,
            notificationStyle,
            sound: 'pill',
            payload,
          });
        }
      }
    }
  };

  medications.forEach(med => {
    if (!isMedicationActiveOnDate(med, dateStr) || med.reminderType === 'none') return;

    if (isMedicationRegularFrequencyDueOnDate(med, dateStr)) {
      (med.schedules || []).forEach(sched => {
        if (sched.reminderType === 'none') return;
        if (isMedDoseDoneOnDate(med.id, sched.time, dateStr)) return;
        const ts = parseLocalDateTimeToTimestamp(dateStr, sched.time);
        if (!ts) return;
        pushMedWithPersistentRepeats(
          med,
          buildReminderId('med', med.id, dateStr, sched.time),
          sched.time,
          sched.label || sched.time,
          ts,
          (sched.reminderType || med.reminderType) === 'alarm',
          sched.notificationStyle || med.notificationStyle
        );
      });
    }

    if (med.customDateTimes && med.customDateTimes.length > 0) {
      med.customDateTimes.forEach(cdt => {
        if (cdt.date !== dateStr) return;
        if (isMedDoseDoneOnDate(med.id, cdt.time, cdt.date)) return;
        const ts = parseLocalDateTimeToTimestamp(cdt.date, cdt.time);
        if (!ts) return;
        pushMedWithPersistentRepeats(
          med,
          buildReminderId('med', `${med.id}_custom_${cdt.id}`, cdt.date, cdt.time),
          cdt.time,
          cdt.label || cdt.time,
          ts,
          med.reminderType === 'alarm',
          med.notificationStyle
        );
      });
    }
  });

  const habitIdSet = new Set<string>();
  habits.forEach(habit => {
    habitIdSet.add(habit.id);
    if (habit.archived || !habit.reminderType || habit.reminderType === 'none') return;
    if (isToday && habit.completionHistory?.[dateStr]) return;
    if (!isHabitScheduledForDate(habit, dateStr)) return;

    const times: string[] = [];
    if (habit.reminderTime) times.push(habit.reminderTime);
    if (Array.isArray(habit.reminderTimes)) {
      habit.reminderTimes.forEach(t => {
        if (t && !times.includes(t)) times.push(t);
      });
    }

    times.forEach(timeStr => {
      const ts = parseLocalDateTimeToTimestamp(dateStr, timeStr);
      if (ts && ts > nowTs) {
        out.push({
          id: buildReminderId('habit', habit.id, dateStr, timeStr),
          entityId: habit.id,
          scheduledTime: timeStr,
          occurrenceDate: dateStr,
          title: `🔥 Habit: ${habit.name}`,
          body: 'Time to complete your daily habit!',
          targetTs: ts,
          category: 'habit',
          isAlarm: habit.reminderType === 'alarm',
          notificationStyle: habit.notificationStyle,
          sound: 'water',
          payload: buildNotificationPayload({
            type: 'habit',
            id: habit.id,
            occurrenceDate: dateStr,
            scheduledTime: timeStr,
          }),
        });
      }
    });

    if (habit.customDateTimes && habit.customDateTimes.length > 0) {
      habit.customDateTimes.forEach(cdt => {
        if (cdt.date !== dateStr) return;
        const ts = parseLocalDateTimeToTimestamp(cdt.date, cdt.time);
        if (ts && ts > nowTs) {
          out.push({
            id: buildReminderId('habit', `${habit.id}_custom_${cdt.id}`, cdt.date, cdt.time),
            entityId: habit.id,
            scheduledTime: cdt.time,
            occurrenceDate: cdt.date,
            title: `🔥 Habit: ${habit.name}`,
            body: 'Time to complete your daily habit!',
            targetTs: ts,
            category: 'habit',
            isAlarm: habit.reminderType === 'alarm',
            notificationStyle: habit.notificationStyle,
            sound: 'water',
            payload: buildNotificationPayload({
              type: 'habit',
              id: habit.id,
              occurrenceDate: cdt.date,
              scheduledTime: cdt.time,
            }),
          });
        }
      });
    }
  });

  routines.forEach(routine => {
    (routine.items || []).forEach(item => {
      if (habitIdSet.has(item.id)) return;
      if (item.archived || !item.reminderType || item.reminderType === 'none') return;
      const isDoneToday =
        isToday &&
        (Boolean(item.completionHistory?.[dateStr]) ||
          (!item.completionHistory && Boolean(item.completed)));
      if (isDoneToday) return;
      if (!isRoutineItemDueOnDate(item, dateStr)) return;
      const rTime = item.reminderTime || item.scheduledTime;
      if (!rTime) return;

      const ts = parseLocalDateTimeToTimestamp(dateStr, rTime);
      if (ts && ts > nowTs) {
        out.push({
          id: buildReminderId('routine', item.id, dateStr, rTime),
          entityId: item.id,
          scheduledTime: rTime,
          occurrenceDate: dateStr,
          title: `🔥 ${item.title}`,
          body: `${routine.name} • Routine`,
          targetTs: ts,
          category: 'habit',
          isAlarm: item.reminderType === 'alarm',
          notificationStyle: item.notificationStyle,
          sound: 'water',
          payload: buildNotificationPayload({
            type: 'habit',
            id: item.id,
            occurrenceDate: dateStr,
            scheduledTime: rTime,
          }),
        });
      }
    });
  });

  scheduleItems.forEach(item => {
    const isRecurringSchedule = Boolean(item.repeatType && item.repeatType !== 'none');
    if (item.completed && (isToday || !isRecurringSchedule)) return;
    if (item.reminderType === 'none' || item.reminderTiming === 'none') return;
    if (!isScheduleItemOnDate(item, dateStr)) return;
    const baseTs = parseLocalDateTimeToTimestamp(dateStr, item.startTime || '09:00');
    const ts = baseTs ? baseTs - getReminderTimingOffsetMs(item.reminderTiming) : null;
    if (ts && ts > nowTs) {
      out.push({
        id: buildReminderId('sched', item.id, dateStr, item.startTime),
        entityId: item.id,
        scheduledTime: item.startTime,
        occurrenceDate: dateStr,
        title: `📅 ${item.title}`,
        body: `${item.startTime} - ${item.endTime} • ${item.category || 'Timeline'}`,
        targetTs: ts,
        category: 'schedule',
        isAlarm: item.reminderType === 'alarm',
        notificationStyle: item.notificationStyle,
        sound: 'task',
        payload: buildNotificationPayload({
          type: 'schedule',
          id: item.id,
          occurrenceDate: dateStr,
          scheduledTime: item.startTime,
        }),
      });
    }
  });

  return out;
}

export interface UpcomingReminderInputs {
  tasks: TaskItem[];
  medications: Medication[];
  doseLogs?: import('../types').DoseLog[];
  habits: Habit[];
  routines?: Routine[];
  scheduleItems: ScheduleItem[];
  bills: Bill[];
  waterEntries?: WaterEntriesMap;
  waterSettings?: WaterSettings;
  checkinSettings?: CheckinSettings;
  now?: Date;
  horizonDays?: number;
}

/**
 * Generates all upcoming reminders across tasks, bills, and 14 days (today..today+13)
 * of medications, habits, routines, and schedule items.
 */
export function generateUpcomingReminders(
  inputs: UpcomingReminderInputs
): ScheduledSystemReminder[] {
  const {
    tasks,
    medications,
    doseLogs = [],
    habits,
    routines = [],
    scheduleItems,
    bills,
    waterEntries,
    waterSettings,
    checkinSettings,
    now = new Date(),
    horizonDays = MULTI_DAY_REMINDER_HORIZON_DAYS,
  } = inputs;

  const upcoming: ScheduledSystemReminder[] = [];
  const nowTs = now.getTime();
  const todayStr = formatLocalDateStr(now);

  tasks.forEach(task => {
    if (task.completed || task.archived || task.status === 'archived') return;
    const hasTimedSchedule = Boolean(task.dueDate && task.dueTime && !task.isAllDay);
    const hasExplicitAlerts = Boolean(task.alerts && task.alerts.length > 0);
    const effectiveType =
      task.reminderType === 'alarm'
        ? 'alarm'
        : task.reminderType === 'notification'
          ? 'notification'
          : (task.reminderTiming as string) === 'none'
            ? 'none'
            : hasTimedSchedule || hasExplicitAlerts
              ? 'notification'
              : 'none';
    if (effectiveType === 'none') return;

    const pushedAlertTargets = new Set<string>();
    const ts =
      task.dueDate && task.dueTime
        ? parseLocalDateTimeToTimestamp(task.dueDate, task.dueTime)
        : null;

    if (task.dueDate && task.dueTime && ts && ts > nowTs - 1500) {
      pushedAlertTargets.add(`${task.dueDate}_${task.dueTime}`);
      upcoming.push({
        id: `task_due_${task.id}_${task.dueDate}_${task.dueTime}`,
        entityId: task.id,
        scheduledTime: task.dueTime,
        occurrenceDate: task.dueDate,
        title: `${effectiveType === 'alarm' ? '🚨' : '⏰'} ${task.title}`,
        body: `Due at ${task.dueTime} • ${task.category || task.project || 'Task'}`,
        targetTs: ts,
        category: 'task',
        isAlarm: effectiveType === 'alarm',
        notificationStyle: task.notificationStyle,
        sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
        payload: buildNotificationPayload({
          type: 'task',
          id: task.id,
          occurrenceDate: task.dueDate,
          scheduledTime: task.dueTime,
        }),
      });
    }

    if (task.alerts && task.alerts.length > 0) {
      task.alerts.forEach(alert => {
        if (alert.triggered) return;
        const targetDate = alert.date || task.dueDate || todayStr;
        let alertTs: number | null = null;
        let scheduledTimeLabel = alert.time || task.dueTime || '09:00';

        if (alert.type === 'custom' && alert.time) {
          alertTs = parseLocalDateTimeToTimestamp(targetDate, alert.time);
          scheduledTimeLabel = alert.time;
        } else if (alert.type === 'custom' && alert.customDateTime) {
          const parsed = new Date(alert.customDateTime).getTime();
          if (!isNaN(parsed)) alertTs = parsed;
        } else if (ts) {
          if (alert.type === 'on_time') {
            if (pushedAlertTargets.has(`${targetDate}_${task.dueTime}`)) return;
            alertTs = ts;
          } else {
            alertTs = ts - getReminderTimingOffsetMs(alert.type);
          }
        }

        if (alertTs && alertTs > nowTs - 1500) {
          const dedupKey = `${targetDate}_${alertTs}`;
          if (pushedAlertTargets.has(dedupKey)) return;
          pushedAlertTargets.add(dedupKey);

          upcoming.push({
            id: `task_alert_${task.id}_${alert.id || alert.type}_${targetDate}_${scheduledTimeLabel}`,
            entityId: task.id,
            scheduledTime: scheduledTimeLabel,
            occurrenceDate: targetDate,
            title: `🔔 ${task.title}`,
            body: `${alert.label || 'Upcoming task'} • Due at ${scheduledTimeLabel}`,
            targetTs: alertTs,
            category: 'task',
            isAlarm: effectiveType === 'alarm',
            notificationStyle: alert.notificationStyle || task.notificationStyle,
            sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
            payload: buildNotificationPayload({
              type: 'task',
              id: task.id,
              occurrenceDate: targetDate,
              scheduledTime: scheduledTimeLabel,
            }),
          });
        }
      });
    }

    if (task.dateSchedules && task.dateSchedules.length > 0) {
      task.dateSchedules.forEach(ds => {
        if (!ds.date) return;
        const dsBaseTime = ds.dueTime || task.dueTime;
        const dsTs = dsBaseTime ? parseLocalDateTimeToTimestamp(ds.date, dsBaseTime) : null;
        if (dsTs && dsTs > nowTs - 1500 && !pushedAlertTargets.has(`${ds.date}_${dsBaseTime}`)) {
          pushedAlertTargets.add(`${ds.date}_${dsBaseTime}`);
          upcoming.push({
            id: `task_ds_due_${task.id}_${ds.date}_${dsBaseTime}`,
            entityId: task.id,
            scheduledTime: dsBaseTime,
            occurrenceDate: ds.date,
            title: `${effectiveType === 'alarm' ? '🚨' : '⏰'} ${task.title}`,
            body: `Due at ${dsBaseTime} • ${task.category || task.project || 'Task'}`,
            targetTs: dsTs,
            category: 'task',
            isAlarm: effectiveType === 'alarm',
            notificationStyle: task.notificationStyle,
            sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
            payload: buildNotificationPayload({
              type: 'task',
              id: task.id,
              occurrenceDate: ds.date,
              scheduledTime: dsBaseTime,
            }),
          });
        }
        if (ds.alerts && ds.alerts.length > 0) {
          ds.alerts.forEach(alert => {
            if (alert.triggered) return;
            const alertTime = alert.time || dsBaseTime || '09:00';
            let alertTs = parseLocalDateTimeToTimestamp(ds.date, alertTime);
            if (alertTs && alert.type !== 'custom') {
              alertTs -= getReminderTimingOffsetMs(alert.type);
            }
            if (alertTs && alertTs > nowTs - 1500) {
              const dedupKey = `${ds.date}_${alertTs}`;
              if (pushedAlertTargets.has(dedupKey)) return;
              pushedAlertTargets.add(dedupKey);
              upcoming.push({
                id: `task_ds_alert_${task.id}_${alert.id || alert.type}_${ds.date}_${alertTime}`,
                entityId: task.id,
                scheduledTime: alertTime,
                occurrenceDate: ds.date,
                title: `🔔 ${task.title}`,
                body: `${alert.label || 'Upcoming task'} • Due at ${alertTime}`,
                targetTs: alertTs,
                category: 'task',
                isAlarm: effectiveType === 'alarm',
                notificationStyle: alert.notificationStyle || task.notificationStyle,
                sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
                payload: buildNotificationPayload({
                  type: 'task',
                  id: task.id,
                  occurrenceDate: ds.date,
                  scheduledTime: alertTime,
                }),
              });
            }
          });
        }
      });
    }
  });

  // Multi-day recurring reminders: today through today + (horizonDays - 1) (default 14 days)
  const localDates = getNextLocalDateStrings(now, horizonDays);
  for (const dateStr of localDates) {
    const dayReminders = generateRecurringRemindersForDate(dateStr, {
      medications,
      doseLogs,
      habits,
      routines,
      scheduleItems,
      nowTs,
      todayStr,
    });
    for (const r of dayReminders) {
      upcoming.push(r);
    }
  }

  bills.forEach(bill => {
    if (bill.status === 'paid' || bill.isPaid || bill.archived) return;
    if (!bill.reminderType || bill.reminderType === 'none') return;
    const dueDateObj = new Date(bill.dueDate);
    if (isNaN(dueDateObj.getTime())) return;
    const reminderDateObj = new Date(dueDateObj);
    reminderDateObj.setDate(dueDateObj.getDate() - (bill.reminderDaysBefore || 0));
    const reminderDateStr = formatLocalDateStr(reminderDateObj);
    const ts = parseLocalDateTimeToTimestamp(reminderDateStr, '09:00');
    if (ts && ts > nowTs) {
      upcoming.push({
        id: `bill_${bill.id}_${reminderDateStr}`,
        entityId: bill.id,
        scheduledTime: '09:00',
        occurrenceDate: bill.dueDate.slice(0, 10),
        title: `💳 Bill Due: ${bill.title}`,
        body: `Due on ${bill.dueDate} • ₹${bill.amount}`,
        targetTs: ts,
        category: 'bill',
        isAlarm: bill.reminderType === 'alarm',
        notificationStyle: bill.notificationStyle,
        sound: 'task',
        payload: buildNotificationPayload({
          type: 'bill',
          id: bill.id,
          occurrenceDate: bill.dueDate,
          scheduledTime: '09:00',
        }),
      });
    }
  });

  if (waterSettings?.reminderEnabled || checkinSettings?.reminderEnabled) {
    const healthReminders = generateWaterAndCheckinReminders({
      now,
      waterEntries,
      waterSettings,
      checkinSettings,
    });
    for (const hr of healthReminders) {
      upcoming.push(hr);
    }
  }

  return upcoming;
}
