import { describe, expect, it } from 'vitest';
import {
  buildDeepLinkUrl,
  parseDeepLinkUrl,
  resolveNotificationTarget,
  type NotificationRoutingData,
} from '../utils/notificationDeepLink';

const BASE_DATA: NotificationRoutingData = {
  tasks: [
    {
      id: 't-active',
      title: 'Active task',
      priority: 'high',
      status: 'todo',
      quadrant: 'urgent_important',
      dueDate: '2026-05-15',
      dueTime: '14:00',
      completed: false,
      subtasks: [{ id: 'sub-1', title: 'Step 1', completed: false }],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
    },
    {
      id: 't-done',
      title: 'Completed task',
      priority: 'medium',
      status: 'done',
      quadrant: 'not_urgent_important',
      dueDate: '2026-05-14',
      completed: true,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
    },
    {
      id: 't-arch',
      title: 'Archived task',
      priority: 'low',
      status: 'todo',
      quadrant: 'neither',
      dueDate: '2026-05-10',
      completed: false,
      archived: true,
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
    },
  ],
  scheduleItems: [
    {
      id: 's-active',
      title: 'Team sync',
      date: '2026-05-15',
      startTime: '10:00',
      endTime: '11:00',
      category: 'work',
      priority: 'high',
      completed: false,
      createdAt: '2026-05-15T08:00:00.000Z',
    },
  ],
  habits: [
    {
      id: 'h-active',
      name: 'Morning stretch',
      category: 'health',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      currentStreak: 5,
      bestStreak: 12,
      completionHistory: {},
      color: '#4f46e5',
      createdAt: '2026-05-01T06:00:00.000Z',
    },
  ],
  routines: [],
  medications: [
    {
      id: 'm-active',
      name: 'Vitamin D',
      dosage: '1000 IU',
      instructions: 'After breakfast',
      frequency: 'daily',
      schedules: [{ time: '08:00', label: 'Morning' }],
      color: '#4f46e5',
      iconType: 'pill',
      totalPills: 30,
      remainingPills: 20,
      refillThreshold: 5,
      startDate: '2026-05-01',
      active: true,
    },
  ],
  bills: [
    {
      id: 'b-active',
      title: 'Electricity',
      amount: 1200,
      currency: 'INR',
      dueDate: '2026-05-20',
      category: 'electricity',
      status: 'unpaid',
      isPaid: false,
      autoPay: false,
      reminderDaysBefore: 2,
      paymentHistory: [],
      color: '#4f46e5',
      recurring: 'monthly',
    },
  ],
  goals: [],
  quotes: [],
};

describe('Golden master: existing N+13 deep-link router outputs', () => {
  it('keeps buildDeepLinkUrl / parseDeepLinkUrl unchanged for task, habit, schedule, medication, bill', () => {
    const cases = [
      { v: 1 as const, type: 'task' as const, id: 't-active', occurrenceDate: '2026-05-15', scheduledTime: '14:00' },
      { v: 1 as const, type: 'habit' as const, id: 'h-active', occurrenceDate: '2026-05-15' },
      { v: 1 as const, type: 'schedule' as const, id: 's-active', occurrenceDate: '2026-05-15', scheduledTime: '10:00' },
      { v: 1 as const, type: 'medication' as const, id: 'm-active', occurrenceDate: '2026-05-15', scheduledTime: '08:00' },
      { v: 1 as const, type: 'bill' as const, id: 'b-active', occurrenceDate: '2026-05-20' },
    ];
    for (const payload of cases) {
      const url = buildDeepLinkUrl(payload);
      expect(url.startsWith('/?open=')).toBe(true);
      expect(parseDeepLinkUrl(url)).toEqual(payload);
    }
  });

  it('keeps resolveNotificationTarget outputs unchanged for task, habit, schedule, medication, bill', () => {
    expect(resolveNotificationTarget({ v: 1, type: 'task', id: 't-active', occurrenceDate: '2026-05-15' }, BASE_DATA)).toEqual({
      tab: 'tasks',
      itemType: 'task',
      itemId: 't-active',
      occurrenceDate: '2026-05-15',
      subtaskId: undefined,
      scheduledTime: undefined,
      action: undefined,
      status: 'found',
      openView: 'active',
      highlight: true,
    });

    expect(resolveNotificationTarget({ v: 1, type: 'task', id: 't-done' }, BASE_DATA)).toMatchObject({
      tab: 'tasks',
      itemType: 'task',
      itemId: 't-done',
      status: 'completed',
      openView: 'completed',
      highlight: true,
      toastMessage: 'That item is already completed',
    });

    expect(resolveNotificationTarget({ v: 1, type: 'task', id: 't-arch' }, BASE_DATA)).toMatchObject({
      tab: 'tasks',
      itemType: 'task',
      itemId: 't-arch',
      status: 'archived',
      openView: 'archived',
      highlight: true,
      toastMessage: 'That item is archived',
    });

    expect(resolveNotificationTarget({ v: 1, type: 'habit', id: 'h-active', occurrenceDate: '2026-05-15' }, BASE_DATA)).toEqual({
      tab: 'habits',
      itemType: 'habit',
      itemId: 'h-active',
      occurrenceDate: '2026-05-15',
      scheduledTime: undefined,
      action: undefined,
      status: 'found',
      openView: 'active',
      highlight: true,
    });

    expect(resolveNotificationTarget({ v: 1, type: 'schedule', id: 's-active' }, BASE_DATA)).toEqual({
      tab: 'planner',
      itemType: 'schedule',
      itemId: 's-active',
      occurrenceDate: '2026-05-15',
      scheduledTime: '10:00',
      action: undefined,
      status: 'found',
      openView: 'active',
      highlight: true,
    });

    expect(resolveNotificationTarget({ v: 1, type: 'medication', id: 'm-active', scheduledTime: '08:00' }, BASE_DATA)).toEqual({
      tab: 'medications',
      itemType: 'medication',
      itemId: 'm-active',
      occurrenceDate: undefined,
      scheduledTime: '08:00',
      action: undefined,
      status: 'found',
      openView: 'active',
      highlight: true,
    });

    expect(resolveNotificationTarget({ v: 1, type: 'bill', id: 'b-active' }, BASE_DATA)).toEqual({
      tab: 'bills',
      itemType: 'bill',
      itemId: 'b-active',
      occurrenceDate: '2026-05-20',
      scheduledTime: undefined,
      action: undefined,
      status: 'found',
      openView: 'active',
      highlight: true,
    });
  });
});
