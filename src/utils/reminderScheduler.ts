import {
  Bill,
  Habit,
  Medication,
  Routine,
  ScheduleItem,
  TaskItem,
} from '../types';
import { isHabitScheduledForDate } from './habitSchedule';
import { ScheduledSystemReminder } from './notifications';
import { isScheduleItemOnDate } from './scheduleRecurrence';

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

function normalizeYmd(raw?: string): string | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function calendarDaysBetween(startYmd: string, targetYmd: string): number | null {
  const sm = startYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = targetYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sm || !tm) return null;
  const startUtc = Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]));
  const targetUtc = Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]));
  return Math.round((targetUtc - startUtc) / 86400000);
}

function matchesWeekdayNameList(customDays: string[], dateStr: string): boolean {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return true;
  const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
  if (isNaN(localDate.getTime())) return true;
  const dayIdx = localDate.getDay();
  const shortName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dayIdx].toLowerCase();
  const fullName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayIdx].toLowerCase();
  return customDays.some(cd => {
    const normalized = cd.trim().toLowerCase();
    return (
      normalized === shortName ||
      normalized === fullName ||
      normalized === shortName.slice(0, 2) ||
      normalized === shortName.slice(0, 3)
    );
  });
}

export function isMedicationScheduledForDate(med: Medication, dateStr: string): boolean {
  if (!med.active || med.archived || med.reminderType === 'none') return false;

  const startYmd = normalizeYmd(med.startDate);
  const endYmd = normalizeYmd(med.endDate);
  if (startYmd && dateStr < startYmd) return false;
  if (endYmd && dateStr > endYmd) return false;

  const freq = med.frequency;
  if (!freq || freq === 'daily' || freq === 'twice_daily' || freq === 'thrice_daily' || freq === 'as_needed') {
    return true;
  }
  if (freq === 'custom_dates') {
    return false;
  }
  if (freq === 'weekly_days') {
    if (med.customDays && med.customDays.length > 0) {
      return matchesWeekdayNameList(med.customDays, dateStr);
    }
    return true;
  }
  if (freq === 'weekly') {
    if (med.customDays && med.customDays.length > 0) {
      return matchesWeekdayNameList(med.customDays, dateStr);
    }
    if (!startYmd) return true;
    const diff = calendarDaysBetween(startYmd, dateStr);
    return diff !== null && diff >= 0 && diff % 7 === 0;
  }

  const intervalMap: Record<string, number> = {
    alternate_days: 2,
    every_3_days: 3,
    every_4_days: 4,
    every_5_days: 5,
    every_6_days: 6,
  };
  const interval = intervalMap[freq];
  if (interval) {
    if (!startYmd) return true;
    const diff = calendarDaysBetween(startYmd, dateStr);
    return diff !== null && diff >= 0 && diff % interval === 0;
  }

  return true;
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
 * Today's output matches the existing per-day format identically (plus Item 4 done/taken/skipped suppression);
 * future days apply multi-day recurrence rules and include dateStr in the ID.
 */
export function generateRecurringRemindersForDate(
  dateStr: string,
  inputs: RecurringDayReminderInputs
): ScheduledSystemReminder[] {
  const { medications, doseLogs = [], habits, routines = [], scheduleItems, nowTs, todayStr } = inputs;
  const isToday = todayStr ? dateStr === todayStr : false;
  const out: ScheduledSystemReminder[] = [];

  medications.forEach(med => {
    if (!med.active || med.archived || med.reminderType === 'none') return;

    if (isToday || isMedicationScheduledForDate(med, dateStr)) {
      (med.schedules || []).forEach(sched => {
        if (!isToday && sched.reminderType === 'none') return;
        if (isToday && doseLogs.length > 0) {
          const alreadyDoneToday = doseLogs.some(
            log =>
              log.medicationId === med.id &&
              log.scheduledTime === sched.time &&
              log.loggedAt.startsWith(dateStr) &&
              (log.status === 'taken' || log.status === 'skipped')
          );
          if (alreadyDoneToday) return;
        }
        const ts = parseLocalDateTimeToTimestamp(dateStr, sched.time);
        if (ts && ts > nowTs) {
          out.push({
            id: buildReminderId('med', med.id, dateStr, sched.time),
            entityId: med.id,
            scheduledTime: sched.time,
            title: `💊 Medication: ${med.name}`,
            body: `${sched.label || sched.time} • ${med.dosage}`,
            targetTs: ts,
            category: 'medication',
            isAlarm: isToday
              ? med.reminderType === 'alarm'
              : (sched.reminderType || med.reminderType) === 'alarm',
            notificationStyle: sched.notificationStyle || med.notificationStyle,
            sound: 'pill',
          });
        }
      });
    }

    if (!isToday && med.customDateTimes && med.customDateTimes.length > 0) {
      const startYmd = normalizeYmd(med.startDate);
      const endYmd = normalizeYmd(med.endDate);
      if ((!startYmd || dateStr >= startYmd) && (!endYmd || dateStr <= endYmd)) {
        med.customDateTimes.forEach(cdt => {
          if (cdt.date !== dateStr) return;
          const ts = parseLocalDateTimeToTimestamp(cdt.date, cdt.time);
          if (ts && ts > nowTs) {
            out.push({
              id: buildReminderId('med', `${med.id}_custom_${cdt.id}`, cdt.date, cdt.time),
              entityId: med.id,
              scheduledTime: cdt.time,
              title: `💊 Medication: ${med.name}`,
              body: `${cdt.label || cdt.time} • ${med.dosage}`,
              targetTs: ts,
              category: 'medication',
              isAlarm: med.reminderType === 'alarm',
              notificationStyle: med.notificationStyle,
              sound: 'pill',
            });
          }
        });
      }
    }
  });

  const habitIdSet = new Set<string>();
  habits.forEach(habit => {
    habitIdSet.add(habit.id);
    if (habit.archived || !habit.reminderType || habit.reminderType === 'none') return;
    if (isToday && habit.completionHistory?.[dateStr]) return;
    if (!isToday && !isHabitScheduledForDate(habit, dateStr)) return;

    const times: string[] = [];
    if (habit.reminderTime) times.push(habit.reminderTime);
    if (!isToday && Array.isArray(habit.reminderTimes)) {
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
          title: `🔥 Habit: ${habit.name}`,
          body: 'Time to complete your daily habit!',
          targetTs: ts,
          category: 'habit',
          isAlarm: habit.reminderType === 'alarm',
          notificationStyle: habit.notificationStyle,
          sound: 'water',
        });
      }
    });

    if (!isToday && habit.customDateTimes && habit.customDateTimes.length > 0) {
      habit.customDateTimes.forEach(cdt => {
        if (cdt.date !== dateStr) return;
        const ts = parseLocalDateTimeToTimestamp(cdt.date, cdt.time);
        if (ts && ts > nowTs) {
          out.push({
            id: buildReminderId('habit', `${habit.id}_custom_${cdt.id}`, cdt.date, cdt.time),
            entityId: habit.id,
            scheduledTime: cdt.time,
            title: `🔥 Habit: ${habit.name}`,
            body: 'Time to complete your daily habit!',
            targetTs: ts,
            category: 'habit',
            isAlarm: habit.reminderType === 'alarm',
            notificationStyle: habit.notificationStyle,
            sound: 'water',
          });
        }
      });
    }
  });

  if (!isToday) {
    routines.forEach(routine => {
      (routine.items || []).forEach(item => {
        if (habitIdSet.has(item.id)) return;
        if (item.archived || !item.reminderType || item.reminderType === 'none') return;
        const rTime = item.reminderTime || item.scheduledTime;
        if (!rTime) return;
        const pseudoHabit = {
          frequency: item.frequency || 'daily',
          customDays: item.customDays,
          targetDaysPerWeek:
            !item.frequency || item.frequency === 'daily'
              ? 7
              : item.customDays?.length || 7,
        } as Habit;
        if (!isHabitScheduledForDate(pseudoHabit, dateStr)) return;

        const ts = parseLocalDateTimeToTimestamp(dateStr, rTime);
        if (ts && ts > nowTs) {
          out.push({
            id: buildReminderId('routine', item.id, dateStr, rTime),
            entityId: item.id,
            scheduledTime: rTime,
            title: `🔥 ${item.title}`,
            body: `${routine.name} • Routine`,
            targetTs: ts,
            category: 'habit',
            isAlarm: item.reminderType === 'alarm',
            notificationStyle: item.notificationStyle,
            sound: 'water',
          });
        }
      });
    });
  }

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
        title: `📅 ${item.title}`,
        body: `${item.startTime} - ${item.endTime} • ${item.category || 'Timeline'}`,
        targetTs: ts,
        category: 'schedule',
        isAlarm: item.reminderType === 'alarm',
        notificationStyle: item.notificationStyle,
        sound: 'task',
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
        title: `${effectiveType === 'alarm' ? '🚨' : '⏰'} ${task.title}`,
        body: `Due at ${task.dueTime} • ${task.category || task.project || 'Task'}`,
        targetTs: ts,
        category: 'task',
        isAlarm: effectiveType === 'alarm',
        notificationStyle: task.notificationStyle,
        sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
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
            title: `🔔 ${task.title}`,
            body: `${alert.label || 'Upcoming task'} • Due at ${scheduledTimeLabel}`,
            targetTs: alertTs,
            category: 'task',
            isAlarm: effectiveType === 'alarm',
            notificationStyle: alert.notificationStyle || task.notificationStyle,
            sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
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
            title: `${effectiveType === 'alarm' ? '🚨' : '⏰'} ${task.title}`,
            body: `Due at ${dsBaseTime} • ${task.category || task.project || 'Task'}`,
            targetTs: dsTs,
            category: 'task',
            isAlarm: effectiveType === 'alarm',
            notificationStyle: task.notificationStyle,
            sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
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
                title: `🔔 ${task.title}`,
                body: `${alert.label || 'Upcoming task'} • Due at ${alertTime}`,
                targetTs: alertTs,
                category: 'task',
                isAlarm: effectiveType === 'alarm',
                notificationStyle: alert.notificationStyle || task.notificationStyle,
                sound: effectiveType === 'alarm' ? 'alarm' : 'drop',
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
        title: `💳 Bill Due: ${bill.title}`,
        body: `Due on ${bill.dueDate} • ₹${bill.amount}`,
        targetTs: ts,
        category: 'bill',
        isAlarm: bill.reminderType === 'alarm',
        notificationStyle: bill.notificationStyle,
        sound: 'task',
      });
    }
  });

  return upcoming;
}
