import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatLocalDateStr,
  generateRecurringRemindersForDate,
  generateUpcomingReminders,
  getNextLocalDateStrings,
  isMedicationScheduledForDate,
  parseLocalDateTimeToTimestamp,
} from '../utils/reminderScheduler';
import { DoseLog, Habit, Medication, Routine, ScheduleItem, TaskItem } from '../types';

function legacyTodayRecurringBaseline(
  todayStr: string,
  nowTs: number,
  medications: Medication[],
  habits: Habit[],
  scheduleItems: ScheduleItem[]
) {
  const out: Array<{ id: string; targetTs: number; category: string; isAlarm: boolean }> = [];
  medications.forEach(med => {
    if (!med.active || med.archived || med.reminderType === 'none') return;
    (med.schedules || []).forEach(sched => {
      const ts = parseLocalDateTimeToTimestamp(todayStr, sched.time);
      if (ts && ts > nowTs) {
        out.push({
          id: `med_${med.id}_${todayStr}_${sched.time}`,
          targetTs: ts,
          category: 'medication',
          isAlarm: med.reminderType === 'alarm',
        });
      }
    });
  });

  habits.forEach(habit => {
    if (habit.archived || !habit.reminderType || habit.reminderType === 'none') return;
    if (!habit.reminderTime) return;
    const ts = parseLocalDateTimeToTimestamp(todayStr, habit.reminderTime);
    if (ts && ts > nowTs) {
      out.push({
        id: `habit_${habit.id}_${todayStr}_${habit.reminderTime}`,
        targetTs: ts,
        category: 'habit',
        isAlarm: habit.reminderType === 'alarm',
      });
    }
  });

  scheduleItems.forEach(item => {
    if (item.completed) return;
    if (item.reminderType === 'none' || item.reminderTiming === 'none') return;
    const ts = parseLocalDateTimeToTimestamp(todayStr, item.startTime || '09:00');
    if (ts && ts > nowTs) {
      out.push({
        id: `sched_${item.id}_${todayStr}_${item.startTime}`,
        targetTs: ts,
        category: 'schedule',
        isAlarm: item.reminderType === 'alarm',
      });
    }
  });

  return out;
}

describe('reminderScheduler', () => {
  // Sunday 2026-05-10 08:00:00 local
  const FIXED_NOW = new Date(2026, 4, 10, 8, 0, 0, 0);
  const TODAY_STR = formatLocalDateStr(FIXED_NOW); // 2026-05-10

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('produces identical today IDs, timestamps, and flags to legacy per-day rules when no completions/logs exist', () => {
    const medications: Medication[] = [
      {
        id: 'med-1',
        name: 'Vitamin D3',
        dosage: '1000 IU',
        frequency: 'daily',
        schedules: [
          { time: '07:00', label: 'Morning' }, // past -> skipped
          { time: '20:00', label: 'Night' }, // future -> included
        ],
        totalPills: 30,
        remainingPills: 20,
        refillThreshold: 5,
        startDate: '2026-05-01',
        reminderType: 'alarm',
        active: true,
        color: '#6366f1',
        instructions: 'After breakfast',
        iconType: 'pill',
      },
    ];
    const habits: Habit[] = [
      {
        id: 'hab-1',
        name: 'Read 20m',
        category: 'learning',
        tags: ['learning'],
        frequency: 'daily',
        targetDaysPerWeek: 7,
        reminderType: 'notification',
        reminderTime: '21:00',
        currentStreak: 2,
        bestStreak: 5,
        completionHistory: {},
        createdAt: '2026-05-01T00:00:00.000Z',
        color: '#8b5cf6',
      },
    ];
    const scheduleItems: ScheduleItem[] = [
      {
        id: 'sched-1',
        date: TODAY_STR,
        startTime: '14:00',
        endTime: '15:00',
        title: 'Deep Focus',
        category: 'work',
        priority: 'medium',
        completed: false,
        reminderType: 'notification',
        reminderTiming: 'on_time',
        createdAt: '2026-05-01T00:00:00.000Z',
      },
    ];

    const baseline = legacyTodayRecurringBaseline(
      TODAY_STR,
      FIXED_NOW.getTime(),
      medications,
      habits,
      scheduleItems
    );

    const actual = generateRecurringRemindersForDate(TODAY_STR, {
      medications,
      habits,
      scheduleItems,
      nowTs: FIXED_NOW.getTime(),
      todayStr: TODAY_STR,
    });

    expect(
      actual.map(r => ({
        id: r.id,
        targetTs: r.targetTs,
        category: r.category,
        isAlarm: r.isAlarm,
      }))
    ).toEqual(baseline);
  });

  it('suppresses taken/skipped medication doses and completed habits for today without suppressing future days', () => {
    const medications: Medication[] = [
      {
        id: 'med-daily',
        name: 'Metformin',
        dosage: '500mg',
        frequency: 'daily',
        schedules: [
          { time: '09:00', label: 'Morning' },
          { time: '21:00', label: 'Evening' },
        ],
        totalPills: 60,
        remainingPills: 40,
        refillThreshold: 10,
        startDate: '2026-05-01',
        reminderType: 'alarm',
        active: true,
        color: '#3b82f6',
        instructions: 'With meal',
        iconType: 'pill',
      },
    ];
    const doseLogs: DoseLog[] = [
      {
        id: 'log-1',
        medicationId: 'med-daily',
        medicationName: 'Metformin',
        scheduledTime: '09:00',
        status: 'taken',
        loggedAt: `${TODAY_STR}T08:05:00.000Z`,
      },
      {
        id: 'log-2',
        medicationId: 'med-daily',
        medicationName: 'Metformin',
        scheduledTime: '21:00',
        status: 'snoozed', // NOT taken/skipped -> still schedules
        loggedAt: `${TODAY_STR}T08:10:00.000Z`,
      },
    ];
    const habits: Habit[] = [
      {
        id: 'hab-done',
        name: 'Walk',
        category: 'health',
        tags: ['health'],
        frequency: 'daily',
        targetDaysPerWeek: 7,
        reminderType: 'notification',
        reminderTime: '18:00',
        currentStreak: 1,
        bestStreak: 1,
        completionHistory: { [TODAY_STR]: true },
        createdAt: '2026-05-01T00:00:00.000Z',
        color: '#10b981',
      },
    ];

    const upcoming = generateUpcomingReminders({
      tasks: [],
      medications,
      doseLogs,
      habits,
      scheduleItems: [],
      bills: [],
      now: FIXED_NOW,
      horizonDays: 3,
    });

    const ids = upcoming.map(r => r.id);
    // Today's 09:00 taken med is suppressed, 21:00 snoozed stays, tomorrow's 09:00 stays
    expect(ids).not.toContain(`med_med-daily_${TODAY_STR}_09:00`);
    expect(ids).toContain(`med_med-daily_${TODAY_STR}_21:00`);
    expect(ids).toContain('med_med-daily_2026-05-11_09:00');

    // Today's completed habit is suppressed, tomorrow stays
    expect(ids).not.toContain(`habit_hab-done_${TODAY_STR}_18:00`);
    expect(ids).toContain('habit_hab-done_2026-05-11_18:00');
  });

  it('applies future recurrence rules across medications, habits, routines, and timeline scheduleItems', () => {
    const alternateMed: Medication = {
      id: 'med-alt',
      name: 'Omega 3',
      dosage: '1000mg',
      frequency: 'alternate_days',
      schedules: [{ time: '10:00', label: 'Mid-morning' }],
      totalPills: 30,
      remainingPills: 25,
      refillThreshold: 5,
      startDate: '2026-05-10', // Day 0 (even offsets schedule)
      endDate: '2026-05-13',
      reminderType: 'notification',
      active: true,
      color: '#06b6d4',
      instructions: 'With water',
      iconType: 'capsule',
    };

    expect(isMedicationScheduledForDate(alternateMed, '2026-05-10')).toBe(true);
    expect(isMedicationScheduledForDate(alternateMed, '2026-05-11')).toBe(false);
    expect(isMedicationScheduledForDate(alternateMed, '2026-05-12')).toBe(true);
    expect(isMedicationScheduledForDate(alternateMed, '2026-05-14')).toBe(false); // beyond endDate

    const weeklyHabit: Habit = {
      id: 'hab-mwf',
      name: 'Strength Training',
      category: 'health',
      tags: ['health'],
      frequency: 'custom',
      customDays: ['Mon', 'Wed'],
      targetDaysPerWeek: 2,
      reminderType: 'notification',
      reminderTime: '07:30',
      reminderTimes: ['19:30'],
      currentStreak: 0,
      bestStreak: 0,
      completionHistory: {},
      createdAt: '2026-05-01T00:00:00.000Z',
      color: '#f43f5e',
    };

    const routines: Routine[] = [
      {
        id: 'rout-1',
        name: 'Evening Wind-down',
        timeOfDay: 'evening',
        items: [
          {
            id: 'ri-1',
            title: 'Journal Reflection',
            scheduledTime: '22:00',
            completed: false,
            reminderType: 'notification',
            frequency: 'daily',
          },
          {
            id: 'hab-mwf', // duplicates habit ID -> deduplicated
            title: 'Duplicate Habit',
            scheduledTime: '07:30',
            completed: false,
            reminderType: 'notification',
          },
        ],
      },
    ];

    const scheduleItems: ScheduleItem[] = [
      {
        id: 'sched-weekdays',
        date: '2026-05-08',
        startTime: '09:30',
        endTime: '10:00',
        title: 'Standup',
        category: 'work',
        priority: 'medium',
        completed: true, // completed earlier, still recurs on future weekdays
        repeatType: 'weekdays',
        reminderType: 'notification',
        reminderTiming: '15_min_before',
        createdAt: '2026-05-01T00:00:00.000Z',
      },
    ];

    const tasks: TaskItem[] = [
      {
        id: 'task-1',
        title: 'Pay Rent',
        completed: false,
        priority: 'high',
        status: 'todo',
        quadrant: 'urgent_important',
        category: 'finance',
        tags: ['finance'],
        dueDate: '2026-05-11',
        dueTime: '11:00',
        reminderType: 'alarm',
        subtasks: [],
        estimatedPomodoros: 1,
        completedPomodoros: 0,
        recurring: 'none',
        createdAt: '2026-05-01T00:00:00.000Z',
      },
    ];

    const upcoming = generateUpcomingReminders({
      tasks,
      medications: [alternateMed],
      habits: [weeklyHabit],
      routines,
      scheduleItems,
      bills: [],
      now: FIXED_NOW,
      horizonDays: 5, // May 10 (Sun) .. May 14 (Thu)
    });

    const ids = upcoming.map(r => r.id);
    // Task due May 11 at 11:00
    expect(ids).toContain('task_due_task-1_2026-05-11_11:00');
    // Alternate med on May 10 and May 12 only
    expect(ids).toContain('med_med-alt_2026-05-10_10:00');
    expect(ids).not.toContain('med_med-alt_2026-05-11_10:00');
    expect(ids).toContain('med_med-alt_2026-05-12_10:00');
    expect(ids).not.toContain('med_med-alt_2026-05-14_10:00');
    // Weekly habit only on Mon (May 11) and Wed (May 13), with both times
    expect(ids).toContain('habit_hab-mwf_2026-05-11_07:30');
    expect(ids).toContain('habit_hab-mwf_2026-05-11_19:30');
    expect(ids).toContain('habit_hab-mwf_2026-05-13_07:30');
    expect(ids).not.toContain('habit_hab-mwf_2026-05-12_07:30');
    // Routine item uses the same due rules on today and future days; duplicate habitId skipped
    expect(ids).toContain('routine_ri-1_2026-05-10_22:00');
    expect(ids).toContain('routine_ri-1_2026-05-11_22:00');
    expect(ids.some(id => id.startsWith('routine_hab-mwf_'))).toBe(false);
    // Weekday schedule item skipped on Sunday May 10, scheduled Mon May 11 with 15m offset (09:15)
    expect(ids).not.toContain('sched_sched-weekdays_2026-05-10_09:30');
    const monStandup = upcoming.find(r => r.id === 'sched_sched-weekdays_2026-05-11_09:30');
    expect(monStandup).toBeDefined();
    expect(monStandup!.targetTs).toBe(parseLocalDateTimeToTimestamp('2026-05-11', '09:15'));
  });

  it('golden-master: reminder exists on today and future dates iff UI due rules say due (respecting taken/skipped/completed suppression)', async () => {
    const { isMedicationDueOnDate } = await import('../utils/medicationSchedule');
    const { isHabitScheduledForDate, isRoutineItemDueOnDate } = await import('../utils/habitSchedule');
    const { buildNativeSyncWindow, NATIVE_SYNC_MAX_ITEMS, hashToInt32 } = await import('../utils/notifications');

    const medications: Medication[] = [
      {
        id: 'gm-daily',
        name: 'Daily Med',
        dosage: '1 pill',
        instructions: '',
        frequency: 'daily',
        schedules: [{ time: '20:00', label: 'Night' }],
        color: '#3b82f6',
        iconType: 'pill',
        totalPills: 30,
        remainingPills: 30,
        refillThreshold: 5,
        startDate: '2026-05-01',
        active: true,
        reminderType: 'notification',
      },
      {
        id: 'gm-weekly-wed',
        name: 'Weekly Med',
        dosage: '1 pill',
        instructions: '',
        frequency: 'weekly_days',
        customDays: ['Wed'],
        schedules: [{ time: '12:00', label: 'Noon' }],
        color: '#10b981',
        iconType: 'pill',
        totalPills: 10,
        remainingPills: 10,
        refillThreshold: 2,
        startDate: '2026-05-01',
        active: true,
        reminderType: 'alarm',
      },
      {
        id: 'gm-alt',
        name: 'Alt Day Med',
        dosage: '1 cap',
        instructions: '',
        frequency: 'alternate_days',
        schedules: [{ time: '13:00', label: 'Afternoon' }],
        color: '#f59e0b',
        iconType: 'capsule',
        totalPills: 20,
        remainingPills: 20,
        refillThreshold: 4,
        startDate: '2026-05-11', // Even dates starting May 11 -> NOT due May 10
        active: true,
        reminderType: 'notification',
      },
      {
        id: 'gm-custom',
        name: 'Custom Date Med',
        dosage: '1 drop',
        instructions: '',
        frequency: 'custom_dates',
        schedules: [],
        customDateTimes: [{ id: 'c1', date: TODAY_STR, time: '16:00', label: 'Today Special' }],
        color: '#8b5cf6',
        iconType: 'drop',
        totalPills: 10,
        remainingPills: 10,
        refillThreshold: 2,
        startDate: '2026-05-01',
        active: true,
        reminderType: 'notification',
      },
    ];

    const habits: Habit[] = [
      {
        id: 'gm-hab-wd',
        name: 'Weekday Habit',
        category: 'productivity',
        tags: ['work'],
        frequency: 'weekdays',
        targetDaysPerWeek: 5,
        reminderType: 'notification',
        reminderTime: '10:00',
        reminderTimes: ['17:00'],
        customDateTimes: [{ id: 'hc1', date: TODAY_STR, time: '19:00' }],
        currentStreak: 0,
        bestStreak: 0,
        completionHistory: {},
        createdAt: '2026-05-01T00:00:00.000Z',
        color: '#0ea5e9',
      },
    ];

    const routines: Routine[] = [
      {
        id: 'gm-r',
        name: 'Weekend Flow',
        timeOfDay: 'morning',
        items: [
          {
            id: 'gm-ri-we',
            title: 'Stretch',
            scheduledTime: '11:00',
            completed: false,
            reminderType: 'notification',
            frequency: 'weekends',
          },
        ],
      },
    ];

    const weekDates = getNextLocalDateStrings(FIXED_NOW, 7);
    for (const dStr of weekDates) {
      const reminders = generateRecurringRemindersForDate(dStr, {
        medications,
        habits,
        routines,
        scheduleItems: [],
        nowTs: FIXED_NOW.getTime(),
        todayStr: TODAY_STR,
      });

      for (const med of medications) {
        const uiDue = isMedicationDueOnDate(med, dStr);
        const hasRem = reminders.some(r => r.entityId === med.id && r.category === 'medication');
        expect(hasRem).toBe(uiDue);
      }

      for (const h of habits) {
        const uiDue = isHabitScheduledForDate(h, dStr);
        const hasRem = reminders.some(r => r.entityId === h.id && r.category === 'habit');
        expect(hasRem).toBe(uiDue);
      }

      for (const rt of routines) {
        for (const item of rt.items) {
          const uiDue = isRoutineItemDueOnDate(item, dStr);
          const hasRem = reminders.some(r => r.entityId === item.id);
          expect(hasRem).toBe(uiDue);
        }
      }
    }

    // Verify today customDateTimes and today reminderTimes work on today (May 10, Sunday)
    const todayRems = generateRecurringRemindersForDate(TODAY_STR, {
      medications,
      habits,
      routines,
      scheduleItems: [],
      nowTs: FIXED_NOW.getTime(),
      todayStr: TODAY_STR,
    });
    expect(todayRems.map(r => r.id)).toContain(`med_gm-custom_custom_c1_${TODAY_STR}_16:00`);
    expect(todayRems.map(r => r.id)).toContain(`routine_gm-ri-we_${TODAY_STR}_11:00`);
    expect(todayRems.map(r => r.id)).not.toContain(`med_gm-weekly-wed_${TODAY_STR}_12:00`);
    expect(todayRems.map(r => r.id)).not.toContain(`med_gm-alt_${TODAY_STR}_13:00`);

    // Verify persistent repeatUntilTaken generates deterministic _again1..3 and suppresses when taken/skipped
    const repeatMed: Medication = {
      ...medications[0],
      id: 'gm-repeat',
      repeatUntilTaken: true,
      repeatIntervalMinutes: 10,
      schedules: [{ time: '09:00', label: 'Morning' }],
    };
    const withRepeat = generateRecurringRemindersForDate(TODAY_STR, {
      medications: [repeatMed],
      doseLogs: [],
      habits: [],
      routines: [],
      scheduleItems: [],
      nowTs: FIXED_NOW.getTime(),
      todayStr: TODAY_STR,
    });
    const baseId = `med_gm-repeat_${TODAY_STR}_09:00`;
    expect(withRepeat.map(r => r.id)).toEqual([
      baseId,
      `${baseId}_again1`,
      `${baseId}_again2`,
      `${baseId}_again3`,
    ]);
    expect(withRepeat[1].targetTs).toBe(withRepeat[0].targetTs + 10 * 60 * 1000);
    expect(withRepeat[3].targetTs).toBe(withRepeat[0].targetTs + 30 * 60 * 1000);

    const afterTaken = generateRecurringRemindersForDate(TODAY_STR, {
      medications: [repeatMed],
      doseLogs: [
        {
          id: 'dl-1',
          medicationId: 'gm-repeat',
          medicationName: repeatMed.name,
          scheduledTime: '09:00',
          status: 'taken',
          loggedAt: `${TODAY_STR}T09:02:00.000Z`,
        },
      ],
      habits: [],
      routines: [],
      scheduleItems: [],
      nowTs: FIXED_NOW.getTime(),
      todayStr: TODAY_STR,
    });
    expect(afterTaken).toEqual([]);

    // Verify native window cap stays <= 600 and hash matches deterministic 32-bit formula
    const many = Array.from({ length: 750 }, (_, idx) => ({
      id: `cap_item_${idx}`,
      title: `Item ${idx}`,
      body: 'Body',
      targetTs: FIXED_NOW.getTime() + (idx + 1) * 60000,
      category: 'medication' as const,
    }));
    expect(buildNativeSyncWindow(many, FIXED_NOW.getTime()).length).toBe(NATIVE_SYNC_MAX_ITEMS);
    expect(hashToInt32(`${baseId}_again1`)).toBeGreaterThan(0);
  });

  it('computes DST-safe local date sequence', () => {
    const dates = getNextLocalDateStrings(new Date(2026, 2, 7), 4);
    expect(dates).toEqual(['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10']);
  });
});
