import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateUpcomingReminders } from '../utils/reminderScheduler';
import { collectMissedRemindersLast12Hours } from '../utils/missedReminders';
import { Bill, Habit, Medication, Routine, ScheduleItem, TaskItem } from '../types';

describe('notificationSchedulingBaseline (golden master before HOTFIX N+13)', () => {
  // Sunday 2026-05-10 10:00:00 local
  const FIXED_NOW = new Date(2026, 4, 10, 10, 0, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const tasks: TaskItem[] = [
    {
      id: 't-due',
      title: 'Submit Tax Form',
      completed: false,
      priority: 'high',
      status: 'todo',
      quadrant: 'urgent_important',
      category: 'finance',
      tags: ['finance'],
      dueDate: '2026-05-10',
      dueTime: '14:00',
      reminderType: 'alarm',
      subtasks: [{ id: 'st-1', title: 'Attach W2', completed: false }],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      createdAt: '2026-05-01T00:00:00.000Z',
    },
    {
      id: 't-alert',
      title: 'Client Call',
      completed: false,
      priority: 'medium',
      status: 'todo',
      quadrant: 'urgent_important',
      category: 'work',
      tags: ['work'],
      dueDate: '2026-05-10',
      dueTime: '16:00',
      reminderType: 'notification',
      alerts: [
        { id: 'a1', type: '15_min_before' as any, label: '15 min before', triggered: false },
      ],
      dateSchedules: [
        {
          id: 'ds1',
          date: '2026-05-12',
          dueTime: '11:30',
          alerts: [{ id: 'dsa1', type: '30_min_before' as any, label: '30m early', triggered: false }],
        } as any,
      ],
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      createdAt: '2026-05-01T00:00:00.000Z',
    },
    {
      id: 't-missed',
      title: 'Morning Standup Notes',
      completed: false,
      priority: 'low',
      status: 'todo',
      quadrant: 'not_urgent_important',
      category: 'work',
      tags: ['work'],
      dueDate: '2026-05-10',
      dueTime: '08:30',
      reminderType: 'notification',
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      createdAt: '2026-05-01T00:00:00.000Z',
    },
  ];

  const medications: Medication[] = [
    {
      id: 'm-daily',
      name: 'Vitamin D3',
      dosage: '1000 IU',
      frequency: 'daily',
      schedules: [
        { time: '08:00', label: 'Morning' },
        { time: '20:00', label: 'Night' },
      ],
      customDateTimes: [{ id: 'mcd1', date: '2026-05-11', time: '15:00', label: 'Booster' }],
      totalPills: 30,
      remainingPills: 25,
      refillThreshold: 5,
      startDate: '2026-05-01',
      reminderType: 'alarm',
      repeatUntilTaken: true,
      repeatIntervalMinutes: 10,
      active: true,
      color: '#6366f1',
      instructions: 'With meal',
      iconType: 'pill',
    },
  ];

  const habits: Habit[] = [
    {
      id: 'h-daily',
      name: 'Meditate',
      category: 'mindfulness' as any,
      tags: ['wellness'],
      frequency: 'daily',
      targetDaysPerWeek: 7,
      reminderType: 'notification',
      reminderTime: '07:00',
      reminderTimes: ['21:00'],
      customDateTimes: [{ id: 'hcd1', date: '2026-05-10', time: '19:30' }],
      currentStreak: 3,
      bestStreak: 7,
      completionHistory: {},
      createdAt: '2026-05-01T00:00:00.000Z',
      color: '#10b981',
    },
  ];

  const routines: Routine[] = [
    {
      id: 'r-1',
      name: 'Night Wind Down',
      timeOfDay: 'evening',
      items: [
        {
          id: 'ri-read',
          title: 'Read 10 pages',
          scheduledTime: '22:00',
          completed: false,
          reminderType: 'notification',
          frequency: 'daily',
        },
      ],
    },
  ];

  const scheduleItems: ScheduleItem[] = [
    {
      id: 's-1',
      date: '2026-05-10',
      startTime: '09:00',
      endTime: '09:30',
      title: 'Sync Meeting',
      category: 'work',
      priority: 'high',
      completed: false,
      repeatType: 'daily',
      reminderType: 'notification',
      reminderTiming: 'on_time',
      createdAt: '2026-05-01T00:00:00.000Z',
    },
  ];

  const bills: Bill[] = [
    {
      id: 'b-upcoming',
      title: 'Internet Bill',
      amount: 999,
      dueDate: '2026-05-12',
      category: 'utilities',
      status: 'pending',
      isPaid: false,
      isRecurring: true,
      frequency: 'monthly',
      reminderType: 'alarm',
      reminderDaysBefore: 1,
      createdAt: '2026-05-01T00:00:00.000Z',
    } as unknown as Bill,
    {
      id: 'b-missed',
      title: 'Electric Bill',
      amount: 1450,
      dueDate: '2026-05-10',
      category: 'utilities',
      status: 'pending',
      isPaid: false,
      isRecurring: true,
      frequency: 'monthly',
      reminderType: 'notification',
      reminderDaysBefore: 0,
      createdAt: '2026-05-01T00:00:00.000Z',
    } as unknown as Bill,
  ];

  it('locks upcoming reminder counts, titles, bodies, targetTs, sounds, and isAlarm flags', () => {
    const upcoming = generateUpcomingReminders({
      tasks,
      medications,
      doseLogs: [],
      habits,
      routines,
      scheduleItems,
      bills,
      now: FIXED_NOW,
      horizonDays: 3, // May 10, May 11, May 12
    });

    const countByCat = upcoming.reduce<Record<string, number>>((acc, item) => {
      acc[item.category] = (acc[item.category] || 0) + 1;
      return acc;
    }, {});

    expect(countByCat).toEqual({
      task: 5, // t-due due, t-alert due, t-alert 15m before, t-alert ds1 due, t-alert ds1 30m before
      medication: 24, // 6 regular doses across 3 days * 4 (base+3 repeats) - 1 past (May 10 08:00 base+3 all <= 08:30) + 1 custom * 4 = 5*4 + 4 = 24
      habit: 9, // daily (May 10: 21:00 + 19:30 custom = 2; May 11: 07:00+21:00 = 2; May 12: 07:00+21:00 = 2) + routine (3 days) = 9
      schedule: 2, // May 11 09:00, May 12 09:00
      bill: 1, // b-upcoming reminder on May 11 09:00
    });

    const byId = new Map(upcoming.map(r => [r.id, r]));

    expect(byId.get('task_due_t-due_2026-05-10_14:00')).toMatchObject({
      title: '🚨 Submit Tax Form',
      body: 'Due at 14:00 • finance',
      category: 'task',
      isAlarm: true,
      sound: 'alarm',
      scheduledTime: '14:00',
      targetTs: new Date(2026, 4, 10, 14, 0, 0, 0).getTime(),
    });

    expect(byId.get('task_alert_t-alert_a1_2026-05-10_16:00')).toMatchObject({
      title: '🔔 Client Call',
      body: '15 min before • Due at 16:00',
      category: 'task',
      isAlarm: false,
      sound: 'drop',
      targetTs: new Date(2026, 4, 10, 15, 45, 0, 0).getTime(),
    });

    expect(byId.get('task_ds_alert_t-alert_dsa1_2026-05-12_11:30')).toMatchObject({
      title: '🔔 Client Call',
      body: '30m early • Due at 11:30',
      targetTs: new Date(2026, 4, 12, 11, 0, 0, 0).getTime(),
    });

    expect(byId.get('med_m-daily_2026-05-10_20:00')).toMatchObject({
      title: '💊 Medication: Vitamin D3',
      body: 'Night • 1000 IU',
      category: 'medication',
      isAlarm: true,
      sound: 'pill',
      targetTs: new Date(2026, 4, 10, 20, 0, 0, 0).getTime(),
    });

    expect(byId.get('med_m-daily_2026-05-10_20:00_again1')).toMatchObject({
      title: '💊 Medication: Vitamin D3 (Repeat 1/3)',
      targetTs: new Date(2026, 4, 10, 20, 10, 0, 0).getTime(),
    });

    expect(byId.get('habit_h-daily_2026-05-10_21:00')).toMatchObject({
      title: '🔥 Habit: Meditate',
      body: 'Time to complete your daily habit!',
      category: 'habit',
      isAlarm: false,
      sound: 'water',
      targetTs: new Date(2026, 4, 10, 21, 0, 0, 0).getTime(),
    });

    expect(byId.get('routine_ri-read_2026-05-10_22:00')).toMatchObject({
      title: '🔥 Read 10 pages',
      body: 'Night Wind Down • Routine',
      category: 'habit',
      sound: 'water',
      targetTs: new Date(2026, 4, 10, 22, 0, 0, 0).getTime(),
    });

    expect(byId.get('sched_s-1_2026-05-11_09:00')).toMatchObject({
      title: '📅 Sync Meeting',
      body: '09:00 - 09:30 • work',
      category: 'schedule',
      sound: 'task',
      targetTs: new Date(2026, 4, 11, 9, 0, 0, 0).getTime(),
    });

    expect(byId.get('bill_b-upcoming_2026-05-11')).toMatchObject({
      title: '💳 Bill Due: Internet Bill',
      body: 'Due on 2026-05-12 • ₹999',
      category: 'bill',
      isAlarm: true,
      sound: 'task',
      targetTs: new Date(2026, 4, 11, 9, 0, 0, 0).getTime(),
    });
  });

  it('locks 12-hour missed reminder catch-up output (counts, titles, bodies, categories, timestamps)', () => {
    const result = collectMissedRemindersLast12Hours({
      tasks,
      medications,
      doseLogs: [],
      habits,
      routines,
      scheduleItems,
      bills,
      now: FIXED_NOW,
    });

    const summary = result.missedNotifications.map(n => ({
      id: n.id,
      title: n.title,
      body: n.body,
      category: n.category,
      source: n.source,
      timestamp: n.timestamp,
      scheduledTime: n.scheduledTime,
      entityId: n.entityId,
    }));

    expect(summary).toEqual([
      {
        id: 'missed_sched_s-1_2026-05-10_09:00',
        title: 'Missed: Sync Meeting',
        body: '09:00 - 09:30 • work',
        category: 'calendar',
        source: 'schedule',
        timestamp: new Date(2026, 4, 10, 9, 0, 0, 0).toISOString(),
        scheduledTime: '09:00',
        entityId: 's-1',
      },
      {
        id: 'missed_bill_b-missed_2026-05-10',
        title: 'Missed: Electric Bill',
        body: 'Bill due 2026-05-10 • ₹1450',
        category: 'bills',
        source: 'bill',
        timestamp: new Date(2026, 4, 10, 9, 0, 0, 0).toISOString(),
        scheduledTime: '09:00',
        entityId: 'b-missed',
      },
      {
        id: 'missed_task_due_t-missed_2026-05-10_08:30',
        title: 'Missed: Morning Standup Notes',
        body: 'Was due at 08:30 • work',
        category: 'task',
        source: 'task',
        timestamp: new Date(2026, 4, 10, 8, 30, 0, 0).toISOString(),
        scheduledTime: '08:30',
        entityId: 't-missed',
      },
      {
        id: 'missed_med_m-daily_2026-05-10_08:00',
        title: 'Missed: Medication: Vitamin D3',
        body: 'Morning • 1000 IU',
        category: 'medication',
        source: 'medication',
        timestamp: new Date(2026, 4, 10, 8, 0, 0, 0).toISOString(),
        scheduledTime: '08:00',
        entityId: 'm-daily',
      },
      {
        id: 'missed_habit_h-daily_2026-05-10_07:00',
        title: 'Missed: Habit: Meditate',
        body: 'Time to complete your daily habit!',
        category: 'habit',
        source: 'habit',
        timestamp: new Date(2026, 4, 10, 7, 0, 0, 0).toISOString(),
        scheduledTime: '07:00',
        entityId: 'h-daily',
      },
      {
        id: 'missed_routine_ri-read_2026-05-09_22:00',
        title: 'Missed: Read 10 pages',
        body: 'Night Wind Down • Routine',
        category: 'habit',
        source: 'habit',
        timestamp: new Date(2026, 4, 9, 22, 0, 0, 0).toISOString(),
        scheduledTime: '22:00',
        entityId: 'ri-read',
      },
    ]);
  });
});
