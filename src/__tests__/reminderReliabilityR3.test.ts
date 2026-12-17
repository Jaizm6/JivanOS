import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collectMissedRemindersLast12Hours,
  findPastDueRecurringTasks,
} from '../utils/missedReminders';
import {
  checkDoseSpacingWarning,
  computeDefaultMinDoseGapMinutes,
} from '../utils/medicationSchedule';
import { notificationService } from '../utils/notifications';
import { DoseLog, Habit, Medication, Routine, TaskItem } from '../types';

describe('Reminder reliability round 3 features', () => {
  // May 10, 2026 14:00:00 local time
  const NOW = new Date(2026, 4, 10, 14, 0, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('collects missed reminders from last 12h as Missed without duplicate _again entries or already-shown duplicates', () => {
    const meds: Medication[] = [
      {
        id: 'm1',
        name: 'Metformin',
        dosage: '500mg',
        instructions: '',
        frequency: 'daily',
        schedules: [
          { time: '08:00', label: 'Morning' }, // 6h ago -> missed
          { time: '01:00', label: 'Night' }, // 13h ago -> outside 12h window
          { time: '10:00', label: 'Midday' }, // 4h ago -> taken -> suppressed
        ],
        repeatUntilTaken: true,
        repeatIntervalMinutes: 5,
        color: '#3b82f6',
        iconType: 'pill',
        totalPills: 30,
        remainingPills: 29,
        refillThreshold: 5,
        startDate: '2026-05-01',
        active: true,
        reminderType: 'alarm',
      },
    ];
    const doseLogs: DoseLog[] = [
      {
        id: 'dl-taken',
        medicationId: 'm1',
        medicationName: 'Metformin',
        scheduledTime: '10:00',
        status: 'taken',
        loggedAt: '2026-05-10T10:02:00.000Z',
      },
    ];
    const habits: Habit[] = [
      {
        id: 'h-miss',
        name: 'Stretch',
        category: 'health',
        tags: [],
        frequency: 'daily',
        targetDaysPerWeek: 7,
        reminderType: 'notification',
        reminderTime: '09:00', // 5h ago -> missed
        currentStreak: 1,
        bestStreak: 1,
        completionHistory: {},
        createdAt: '2026-05-01',
        color: '#10b981',
      },
    ];
    const routines: Routine[] = [
      {
        id: 'r1',
        name: 'Morning',
        timeOfDay: 'morning',
        items: [
          {
            id: 'ri-done',
            title: 'Done Step',
            scheduledTime: '07:00',
            completed: true,
            completionHistory: { '2026-05-10': true },
            reminderType: 'notification',
          },
        ],
      },
    ];
    const tasks: TaskItem[] = [
      {
        id: 't-miss',
        title: 'Submit Report',
        completed: false,
        priority: 'high',
        status: 'todo',
        quadrant: 'urgent_important',
        category: 'work',
        tags: [],
        dueDate: '2026-05-10',
        dueTime: '12:30', // 1.5h ago -> missed
        subtasks: [],
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'none',
        createdAt: '2026-05-01',
      },
    ];

    const first = collectMissedRemindersLast12Hours({
      tasks,
      medications: meds,
      doseLogs,
      habits,
      routines,
      scheduleItems: [],
      bills: [],
      now: NOW,
      alreadyShownIds: new Set(),
    });

    const missedIds = first.missedNotifications.map(n => n.id);
    expect(missedIds).toContain('missed_med_m1_2026-05-10_08:00');
    expect(missedIds).toContain('missed_habit_h-miss_2026-05-10_09:00');
    expect(missedIds).toContain('missed_task_due_t-miss_2026-05-10_12:30');
    expect(missedIds.some(id => id.includes('_again'))).toBe(false);
    expect(missedIds).not.toContain('missed_med_m1_2026-05-10_01:00');
    expect(missedIds).not.toContain('missed_med_m1_2026-05-10_10:00');
    expect(missedIds).not.toContain('missed_routine_ri-done_2026-05-10_07:00');
    expect(first.missedNotifications.every(n => n.isMissed === true)).toBe(true);
    expect(first.suppressedScheduleKeys).toContain('med_m1_2026-05-10_08:00');
    expect(first.suppressedTaskKeys).toContain('task_due_t-miss_2026-05-10_12:30');

    // Subsequent open with alreadyShownIds does not re-create notifications, while keeping alarm suppression
    const second = collectMissedRemindersLast12Hours({
      tasks,
      medications: meds,
      doseLogs,
      habits,
      routines,
      scheduleItems: [],
      bills: [],
      now: NOW,
      alreadyShownIds: new Set(first.newShownIds),
    });
    expect(second.missedNotifications).toEqual([]);
    expect(second.suppressedScheduleKeys).toContain('med_m1_2026-05-10_08:00');
    expect(second.suppressedTaskKeys).toContain('task_due_t-miss_2026-05-10_12:30');
  });

  it('detects past-due recurring tasks without mutating due dates', () => {
    const tasks: TaskItem[] = [
      {
        id: 'rec-past-day',
        title: 'Water Plants',
        completed: false,
        priority: 'medium',
        status: 'todo',
        quadrant: 'not_urgent_important',
        category: 'home',
        tags: [],
        dueDate: '2026-05-09',
        subtasks: [],
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'daily',
        createdAt: '2026-05-01',
      },
      {
        id: 'rec-earlier-today',
        title: 'Standup',
        completed: false,
        priority: 'medium',
        status: 'todo',
        quadrant: 'urgent_important',
        category: 'work',
        tags: [],
        dueDate: '2026-05-10',
        dueTime: '09:00',
        subtasks: [],
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'weekdays',
        createdAt: '2026-05-01',
      },
      {
        id: 'rec-future',
        title: 'Evening Walk',
        completed: false,
        priority: 'low',
        status: 'todo',
        quadrant: 'not_urgent_important',
        category: 'health',
        tags: [],
        dueDate: '2026-05-10',
        dueTime: '18:00',
        subtasks: [],
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'daily',
        createdAt: '2026-05-01',
      },
    ];

    const res = findPastDueRecurringTasks(tasks, NOW);
    expect(res.count).toBe(2);
    expect(res.taskIds).toEqual(['rec-past-day', 'rec-earlier-today']);
    expect(tasks[0].dueDate).toBe('2026-05-09');
  });

  it('computes half-interval default dose spacing and warns until elapsed >= gap', () => {
    const twiceDailyMed: Medication = {
      id: 'med-gap',
      name: 'Ibuprofen',
      dosage: '400mg',
      instructions: '',
      frequency: 'twice_daily',
      schedules: [
        { time: '08:00', label: 'AM' },
        { time: '20:00', label: 'PM' },
      ],
      color: '#ef4444',
      iconType: 'pill',
      totalPills: 20,
      remainingPills: 20,
      refillThreshold: 5,
      startDate: '2026-05-01',
      active: true,
    };

    // 12h interval -> default half-interval is 6h (360 minutes)
    expect(computeDefaultMinDoseGapMinutes(twiceDailyMed)).toBe(360);

    const recentLog: DoseLog[] = [
      {
        id: 'l1',
        medicationId: 'med-gap',
        medicationName: 'Ibuprofen',
        scheduledTime: '08:00',
        status: 'taken',
        loggedAt: new Date(NOW.getTime() - 90 * 60 * 1000).toISOString(),
      },
    ];

    const warn = checkDoseSpacingWarning(twiceDailyMed, recentLog, NOW.getTime());
    expect(warn.tooClose).toBe(true);
    expect(warn.elapsedMinutes).toBe(90);
    expect(warn.requiredGapMinutes).toBe(360);

    // Override custom per-med gap to 60 minutes -> no warning at 90 minutes
    const okCustom = checkDoseSpacingWarning(
      { ...twiceDailyMed, minDoseGapMinutes: 60 },
      recentLog,
      NOW.getTime()
    );
    expect(okCustom.tooClose).toBe(false);
  });

  it('schedules 1-minute test reminder through syncScheduledReminders and records actual fire delay', async () => {
    const spy = vi.spyOn(notificationService, 'syncScheduledReminders');
    const info = await notificationService.scheduleOneMinuteTestReminder(60_000);
    expect(info.targetTs).toBe(NOW.getTime() + 60_000);
    expect(spy).toHaveBeenCalled();

    // Subsequent unrelated sync must preserve active 1-minute test reminder
    await notificationService.syncScheduledReminders([]);
    expect(await notificationService.getTestReminderFireStatus(info.numericId, info.targetTs)).toBeNull();

    vi.advanceTimersByTime(60_000);
    const fireDiag = await notificationService.getTestReminderFireStatus(
      info.numericId,
      info.targetTs
    );
    expect(fireDiag).not.toBeNull();
    expect(fireDiag!.id).toBe(info.numericId);
    expect(Math.abs(fireDiag!.delaySec)).toBeLessThanOrEqual(1);
    spy.mockRestore();
  });
});
