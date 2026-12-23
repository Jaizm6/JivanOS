import {
  AppNotification,
  Bill,
  DoseLog,
  Habit,
  Medication,
  Routine,
  ScheduleItem,
  TaskItem,
} from '../types';
import {
  formatLocalDateStr,
  generateRecurringRemindersForDate,
  getReminderTimingOffsetMs,
  parseLocalDateTimeToTimestamp,
} from './reminderScheduler';
import { buildNotificationPayload } from './notificationDeepLink';

export const SHOWN_MISSED_REMINDERS_KEY = 'jivanos_shown_missed_reminders_v1';
export const MISSED_WINDOW_MS = 12 * 60 * 60 * 1000;

export interface MissedCatchUpInputs {
  tasks: TaskItem[];
  medications: Medication[];
  doseLogs?: DoseLog[];
  habits: Habit[];
  routines?: Routine[];
  scheduleItems: ScheduleItem[];
  bills: Bill[];
  now?: Date;
  alreadyShownIds?: Set<string>;
}

export interface MissedCatchUpResult {
  missedNotifications: AppNotification[];
  newShownIds: string[];
  suppressedScheduleKeys: string[];
  suppressedTaskKeys: string[];
}

export function loadShownMissedReminderIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SHOWN_MISSED_REMINDERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function persistShownMissedReminderIds(ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-500);
    localStorage.setItem(SHOWN_MISSED_REMINDERS_KEY, JSON.stringify(trimmed));
  } catch {
    // Non-fatal
  }
}

/**
 * Finds reminders scheduled in `[now - 12h, now)` that were not completed/taken/skipped.
 * Never triggers or re-fires any OS alarm; returns UI drawer "Missed" notifications for
 * reminders not yet shown plus `checkReminders` suppression keys so opening the app never
 * re-fires past alarms.
 */
export function collectMissedRemindersLast12Hours(
  inputs: MissedCatchUpInputs
): MissedCatchUpResult {
  const {
    tasks,
    medications,
    doseLogs = [],
    habits,
    routines = [],
    scheduleItems,
    bills,
    now = new Date(),
    alreadyShownIds = new Set<string>(),
  } = inputs;

  const nowMs = now.getTime();
  const windowStartMs = nowMs - MISSED_WINDOW_MS;
  const todayStr = formatLocalDateStr(now);
  const yesterdayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayStr = formatLocalDateStr(yesterdayDate);
  const scanDates = yesterdayStr === todayStr ? [todayStr] : [yesterdayStr, todayStr];

  const habitMap = new Map(habits.map(h => [h.id, h]));
  const routineItemMap = new Map<string, Routine['items'][number]>();
  routines.forEach(r => {
    (r.items || []).forEach(it => {
      routineItemMap.set(it.id, it);
    });
  });

  const candidates: Array<{
    reminderId: string;
    entityId?: string;
    scheduledTime?: string;
    occurrenceDate?: string;
    title: string;
    body: string;
    category: AppNotification['category'];
    source: AppNotification['source'];
    targetTs: number;
    scheduleKey?: string;
    taskKey?: string;
  }> = [];

  for (const dateStr of scanDates) {
    // Pass nowTs before the 12h window and `todayStr: dateStr` so completed items on `dateStr` are suppressed
    const dayItems = generateRecurringRemindersForDate(dateStr, {
      medications,
      doseLogs,
      habits,
      routines,
      scheduleItems,
      nowTs: windowStartMs - 1,
      todayStr: dateStr,
    });

    for (const r of dayItems) {
      if (r.id.includes('_again')) continue;
      if (r.targetTs < windowStartMs || r.targetTs >= nowMs) continue;

      if (r.category === 'habit' && r.entityId) {
        const linkedHabit = habitMap.get(r.entityId);
        if (linkedHabit?.completionHistory?.[dateStr]) continue;
        const rItem = routineItemMap.get(r.entityId);
        if (rItem && (rItem.completionHistory?.[dateStr] || (!rItem.completionHistory && rItem.completed))) {
          continue;
        }
      }

      const cleanTitle = r.title.replace(/^[^\w\s]+\s*/, '');
      let scheduleKey: string | undefined;
      if (r.category === 'medication' && r.entityId && r.scheduledTime) {
        if (r.id.includes('_custom_')) {
          const customMarker = `${r.entityId}_custom_`;
          const rest = r.id.slice(r.id.indexOf(customMarker) + customMarker.length);
          const cdtId = rest.split(`_${dateStr}_`)[0] || '';
          scheduleKey = `med_custom_${r.entityId}_${dateStr}_${r.scheduledTime}_${cdtId}`;
        } else {
          scheduleKey = `med_${r.entityId}_${dateStr}_${r.scheduledTime}`;
        }
      } else if (r.category === 'habit' && r.entityId && r.scheduledTime) {
        scheduleKey = `habit_${r.entityId}_${dateStr}_${r.scheduledTime}`;
      } else if (r.category === 'schedule' && r.entityId) {
        scheduleKey = `sched_${r.entityId}_${dateStr}_${r.scheduledTime || ''}`;
      }

      candidates.push({
        reminderId: r.id,
        entityId: r.entityId,
        scheduledTime: r.scheduledTime,
        occurrenceDate: dateStr,
        title: `Missed: ${cleanTitle}`,
        body: r.body,
        category: r.category === 'schedule' ? 'calendar' : r.category,
        source: r.category,
        targetTs: r.targetTs,
        scheduleKey,
      });
    }
  }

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

    const dueTs =
      task.dueDate && task.dueTime
        ? parseLocalDateTimeToTimestamp(task.dueDate, task.dueTime)
        : null;

    if (task.dueDate && task.dueTime && dueTs !== null && dueTs >= windowStartMs && dueTs < nowMs) {
      candidates.push({
        reminderId: `task_due_${task.id}_${task.dueDate}_${task.dueTime}`,
        entityId: task.id,
        scheduledTime: task.dueTime,
        occurrenceDate: task.dueDate,
        title: `Missed: ${task.title}`,
        body: `Was due at ${task.dueTime} • ${task.category || task.project || 'Task'}`,
        category: 'task',
        source: 'task',
        targetTs: dueTs,
        taskKey: `task_due_${task.id}_${task.dueDate}_${task.dueTime}`,
      });
    }

    if (task.alerts && task.alerts.length > 0) {
      task.alerts.forEach(alert => {
        if (alert.triggered) return;
        const targetDate = alert.date || task.dueDate || todayStr;
        let alertTs: number | null = null;
        const timeLabel = alert.time || task.dueTime || '09:00';
        if (alert.type === 'custom' && alert.time) {
          alertTs = parseLocalDateTimeToTimestamp(targetDate, alert.time);
        } else if (alert.type === 'custom' && alert.customDateTime) {
          const parsed = new Date(alert.customDateTime).getTime();
          if (!isNaN(parsed)) alertTs = parsed;
        } else if (dueTs !== null) {
          alertTs =
            alert.type === 'on_time'
              ? dueTs
              : dueTs - getReminderTimingOffsetMs(alert.type);
        }
        if (alertTs !== null && alertTs >= windowStartMs && alertTs < nowMs) {
          candidates.push({
            reminderId: `task_alert_${task.id}_${alert.id || alert.type}_${targetDate}_${timeLabel}`,
            entityId: task.id,
            scheduledTime: timeLabel,
            occurrenceDate: targetDate,
            title: `Missed: ${task.title}`,
            body: `${alert.label || 'Task alert'} • ${timeLabel}`,
            category: 'task',
            source: 'task',
            targetTs: alertTs,
            taskKey: `task_alert_${task.id}_${alert.id || alert.type}_${alert.date || task.dueDate}_${alert.time || task.dueTime || ''}`,
          });
        }
      });
    }
  });

  bills.forEach(bill => {
    if (bill.status === 'paid' || bill.isPaid || bill.archived) return;
    if (!bill.reminderType || bill.reminderType === 'none') return;
    const dueDateObj = new Date(bill.dueDate);
    if (isNaN(dueDateObj.getTime())) return;
    const reminderDateObj = new Date(dueDateObj);
    reminderDateObj.setDate(dueDateObj.getDate() - (bill.reminderDaysBefore || 0));
    const reminderDateStr = formatLocalDateStr(reminderDateObj);
    const ts = parseLocalDateTimeToTimestamp(reminderDateStr, '09:00');
    if (ts !== null && ts >= windowStartMs && ts < nowMs) {
      candidates.push({
        reminderId: `bill_${bill.id}_${reminderDateStr}`,
        entityId: bill.id,
        scheduledTime: '09:00',
        occurrenceDate: bill.dueDate.slice(0, 10),
        title: `Missed: ${bill.title}`,
        body: `Bill due ${bill.dueDate} • ₹${bill.amount}`,
        category: 'bills',
        source: 'bill',
        targetTs: ts,
        scheduleKey: `bill_${bill.id}_${reminderDateStr}`,
      });
    }
  });

  // Sort most recent missed first and deduplicate by reminderId
  candidates.sort((a, b) => b.targetTs - a.targetTs);
  const seen = new Set<string>();
  const suppressedScheduleKeys: string[] = [];
  const suppressedTaskKeys: string[] = [];
  const missedNotifications: AppNotification[] = [];
  const newShownIds: string[] = [];

  for (const c of candidates) {
    if (seen.has(c.reminderId)) continue;
    seen.add(c.reminderId);

    if (c.scheduleKey) suppressedScheduleKeys.push(c.scheduleKey);
    if (c.taskKey) suppressedTaskKeys.push(c.taskKey);

    if (alreadyShownIds.has(c.reminderId)) continue;

    newShownIds.push(c.reminderId);
    missedNotifications.push({
      id: `missed_${c.reminderId}`,
      title: c.title,
      body: c.body,
      category: c.category,
      timestamp: new Date(c.targetTs).toISOString(),
      scheduledTime: c.scheduledTime,
      occurrenceDate: c.occurrenceDate,
      read: false,
      entityId: c.entityId,
      taskId: c.source === 'task' ? c.entityId : undefined,
      source: c.source,
      isMissed: true,
      payload: buildNotificationPayload({
        type: c.source || c.category,
        id: c.entityId,
        occurrenceDate: c.occurrenceDate,
        scheduledTime: c.scheduledTime,
      }),
    });
  }

  return {
    missedNotifications,
    newShownIds,
    suppressedScheduleKeys,
    suppressedTaskKeys,
  };
}

export interface PastDueRecurringResult {
  count: number;
  taskIds: string[];
}

/**
 * Identifies incomplete recurring tasks whose dueDate (or dueDate + dueTime) is in the past.
 * Pure read-only check: never mutates task due dates so overdue tasks remain overdue.
 */
export function findPastDueRecurringTasks(
  tasks: TaskItem[],
  now: Date = new Date()
): PastDueRecurringResult {
  const nowMs = now.getTime();
  const todayStr = formatLocalDateStr(now);
  const overdueIds: string[] = [];

  for (const task of tasks) {
    if (task.completed || task.archived || task.status === 'archived') continue;
    if (!task.recurring || task.recurring === 'none') continue;
    if (!task.dueDate) continue;

    const dueDateNorm = task.dueDate.trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dueDateNorm)) {
      if (dueDateNorm < todayStr) {
        overdueIds.push(task.id);
        continue;
      }
      if (dueDateNorm === todayStr && task.dueTime && !task.isAllDay) {
        const dueTs = parseLocalDateTimeToTimestamp(dueDateNorm, task.dueTime);
        if (dueTs !== null && dueTs < nowMs) {
          overdueIds.push(task.id);
        }
      }
    }
  }

  return {
    count: overdueIds.length,
    taskIds: overdueIds,
  };
}
