import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  buildDeepLinkUrl,
  buildNotificationPayload,
  buildNotificationTapKey,
  clearDirtyForms,
  clearPendingDeepLink,
  consumePendingDeepLink,
  createDeepLinkDetail,
  DEEP_LINK_EVENT,
  hasDirtyForms,
  normalizeNotificationType,
  NOTIFICATION_ACTION_EVENT,
  NOTIFICATION_OPEN_EVENT,
  parseDeepLinkUrl,
  parseNotificationPayload,
  publishDeepLinkDetail,
  registerDirtyForm,
  resetNotificationTapDedupe,
  resolveNotificationTarget,
  scrollAndHighlightElement,
  shouldHandleNotificationTap,
} from '../utils/notificationDeepLink';
import { generateUpcomingReminders } from '../utils/reminderScheduler';
import { collectMissedRemindersLast12Hours } from '../utils/missedReminders';
import { AppProvider, useAppActions, useAppSelector } from '../context/AppContext';
import { NotificationDrawer } from '../components/notifications/NotificationDrawer';
import type { Bill, Goal, Habit, Medication, Routine, ScheduleItem, TaskItem } from '../types';

const FIXED_NOW = new Date(2026, 4, 10, 10, 0, 0, 0);

const baseTasks: TaskItem[] = [
  {
    id: 'task-1',
    title: 'Prepare Deck',
    completed: false,
    priority: 'high',
    status: 'todo',
    quadrant: 'urgent_important',
    category: 'work',
    tags: ['work'],
    dueDate: '2026-05-10',
    dueTime: '14:00',
    reminderType: 'alarm',
    subtasks: [{ id: 'sub-99', title: 'Add chart slide', completed: false }],
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    recurring: 'none',
    createdAt: '2026-05-01T00:00:00.000Z',
  },
  {
    id: 'task-done',
    title: 'Finished Task',
    completed: true,
    priority: 'low',
    status: 'done',
    quadrant: 'not_urgent_not_important',
    category: 'personal',
    tags: [],
    dueDate: '2026-05-09',
    subtasks: [],
    estimatedPomodoros: 1,
    completedPomodoros: 1,
    recurring: 'none',
    createdAt: '2026-05-01T00:00:00.000Z',
  },
  {
    id: 'task-arch',
    title: 'Archived Task',
    completed: false,
    archived: true,
    priority: 'low',
    status: 'archived',
    quadrant: 'not_urgent_not_important',
    category: 'personal',
    tags: [],
    dueDate: '2026-05-08',
    subtasks: [],
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    createdAt: '2026-05-01T00:00:00.000Z',
  },
];

const baseSchedule: ScheduleItem[] = [
  {
    id: 'sched-1',
    date: '2026-05-10',
    startTime: '11:00',
    endTime: '11:30',
    title: 'Design Review',
    category: 'work',
    priority: 'high',
    completed: false,
    repeatType: 'daily',
    reminderType: 'notification',
    reminderTiming: 'on_time',
    createdAt: '2026-05-01T00:00:00.000Z',
  },
];

const baseHabits: Habit[] = [
  {
    id: 'habit-1',
    name: 'Morning Walk',
    category: 'health',
    tags: [],
    frequency: 'daily',
    targetDaysPerWeek: 7,
    reminderType: 'notification',
    reminderTime: '07:00',
    currentStreak: 4,
    bestStreak: 10,
    completionHistory: {},
    createdAt: '2026-05-01T00:00:00.000Z',
    color: '#10b981',
  },
  {
    id: 'habit-arch',
    name: 'Old Habit',
    category: 'health',
    tags: [],
    archived: true,
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 0,
    bestStreak: 2,
    completionHistory: {},
    createdAt: '2026-05-01T00:00:00.000Z',
    color: '#94a3b8',
  },
];

const baseRoutines: Routine[] = [
  {
    id: 'r-1',
    name: 'Evening Routine',
    timeOfDay: 'evening',
    items: [
      {
        id: 'ri-1',
        title: 'Journal',
        scheduledTime: '21:30',
        completed: false,
        reminderType: 'notification',
        frequency: 'daily',
      },
    ],
  },
];

const baseMeds: Medication[] = [
  {
    id: 'med-1',
    name: 'Vitamin D3',
    dosage: '1000 IU',
    frequency: 'daily',
    schedules: [
      { time: '08:00', label: 'Morning' },
      { time: '20:00', label: 'Night' },
    ],
    totalPills: 30,
    remainingPills: 20,
    refillThreshold: 5,
    startDate: '2026-05-01',
    reminderType: 'alarm',
    active: true,
    color: '#6366f1',
    instructions: 'Take after meal',
    iconType: 'pill',
  },
];

const baseBills: Bill[] = [
  {
    id: 'bill-1',
    title: 'Internet',
    amount: 999,
    currency: '₹',
    dueDate: '2026-05-12',
    category: 'utilities',
    status: 'pending',
    isPaid: false,
    recurring: 'monthly',
    autoPay: false,
    paymentHistory: [],
    color: '#10b981',
    reminderType: 'alarm',
    reminderDaysBefore: 1,
    createdAt: '2026-05-01T00:00:00.000Z',
  } as unknown as Bill,
  {
    id: 'bill-paid',
    title: 'Water Utility',
    amount: 300,
    currency: '₹',
    dueDate: '2026-05-08',
    category: 'utilities',
    status: 'paid',
    isPaid: true,
    recurring: 'monthly',
    autoPay: false,
    paymentHistory: [],
    color: '#10b981',
    createdAt: '2026-05-01T00:00:00.000Z',
  } as unknown as Bill,
];

const baseGoals: Goal[] = [
  {
    id: 'goal-1',
    title: 'Run 100 km',
    category: 'health',
    progress: 40,
    status: 'in_progress',
    targetDate: '2026-08-01',
    milestones: [],
    color: '#6366f1',
    createdAt: '2026-05-01T00:00:00.000Z',
  } as unknown as Goal,
];

const routingData = {
  tasks: baseTasks,
  scheduleItems: baseSchedule,
  habits: baseHabits,
  routines: baseRoutines,
  medications: baseMeds,
  bills: baseBills,
  goals: baseGoals,
  quotes: [{ id: 'q-1', text: 'Focus on the step in front of you.', author: 'Anon', category: 'wisdom' }],
};

describe('HOTFIX N+13 — notification deep links', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    resetNotificationTapDedupe();
    clearDirtyForms();
    clearPendingDeepLink();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.useRealTimers();
    clearDirtyForms();
    clearPendingDeepLink();
    resetNotificationTapDedupe();
  });

  it('builds versioned v1 payloads and normalizes aliases across all 10 notification types', () => {
    expect(normalizeNotificationType('bills')).toBe('bill');
    expect(normalizeNotificationType('calendar')).toBe('schedule');
    expect(normalizeNotificationType('meds')).toBe('medication');
    expect(normalizeNotificationType('pomodoro')).toBe('focus');
    expect(normalizeNotificationType('hydration')).toBe('water');
    expect(normalizeNotificationType('unknown_xyz')).toBeNull();

    const p = buildNotificationPayload({
      type: 'bills',
      id: 'bill-1',
      occurrenceDate: '2026-05-12T10:00:00.000Z',
      scheduledTime: '9:05',
      subtaskId: 'sub-1',
      action: 'paid',
    });
    expect(p).toEqual({
      v: 1,
      type: 'bill',
      id: 'bill-1',
      occurrenceDate: '2026-05-12',
      scheduledTime: '09:05',
      subtaskId: 'sub-1',
      action: 'paid',
    });

    const allTypes = [
      'task',
      'schedule',
      'habit',
      'medication',
      'bill',
      'goal',
      'focus',
      'water',
      'quote',
      'system',
    ] as const;
    for (const type of allTypes) {
      const built = buildNotificationPayload({ type, id: `${type}-id` });
      expect(built.v).toBe(1);
      expect(built.type).toBe(type);
      expect(built.id).toBe(`${type}-id`);
    }
  });

  it('parses v1, nested, compact, and legacy payloads safely while rejecting malformed inputs', () => {
    expect(
      parseNotificationPayload({
        v: 1,
        type: 'task',
        id: 'task-1',
        occurrenceDate: '2026-05-10',
      })
    ).toEqual({
      v: 1,
      type: 'task',
      id: 'task-1',
      occurrenceDate: '2026-05-10',
    });

    // Nested payload (SW/Capacitor extra)
    expect(
      parseNotificationPayload({
        action: 'done',
        payload: { v: 1, type: 'habit', id: 'habit-1', occurrenceDate: '2026-05-10' },
      })
    ).toEqual({
      v: 1,
      type: 'habit',
      id: 'habit-1',
      occurrenceDate: '2026-05-10',
      action: 'done',
    });

    // Compact format
    expect(parseNotificationPayload('bill:bill-1')).toEqual({
      v: 1,
      type: 'bill',
      id: 'bill-1',
    });

    // Legacy flat object (no v: 1)
    expect(
      parseNotificationPayload({ category: 'medication', entityId: 'med-1', scheduledTime: '20:00' })
    ).toEqual({
      v: 1,
      type: 'medication',
      id: 'med-1',
      scheduledTime: '20:00',
    });

    // Unknown version / malformed payloads return null and never throw
    expect(parseNotificationPayload({ v: 99, type: 'task', id: 'x' })).toBeNull();
    expect(parseNotificationPayload('not-json-or-compact')).toBeNull();
    expect(parseNotificationPayload('{bad json')).toBeNull();
    expect(parseNotificationPayload(null)).toBeNull();
    expect(parseNotificationPayload(42)).toBeNull();
  });

  it('round-trips deep-link URLs and remains compatible with legacy ?notifAction URLs', () => {
    const payload = buildNotificationPayload({
      type: 'task',
      id: 'task-1',
      occurrenceDate: '2026-05-10',
      subtaskId: 'sub-99',
      scheduledTime: '14:00',
    });
    const url = buildDeepLinkUrl(payload);
    expect(url).toBe('/?open=task%3Atask-1&date=2026-05-10&subtask=sub-99&time=14%3A00');
    expect(parseDeepLinkUrl(url)).toEqual(payload);

    const legacy = parseDeepLinkUrl('/?notifAction=taken&category=medication&entityId=med-1&time=08:00');
    expect(legacy).toEqual({
      v: 1,
      type: 'medication',
      id: 'med-1',
      scheduledTime: '08:00',
      action: 'taken',
    });
  });

  it('resolves every notification type, recurring occurrences, subtasks, routine items, and missing/archived/completed fallbacks', () => {
    // Subtask parent lookup
    const subTarget = resolveNotificationTarget({ v: 1, type: 'task', id: 'sub-99' }, routingData);
    expect(subTarget).toMatchObject({
      tab: 'tasks',
      itemType: 'task',
      itemId: 'task-1',
      subtaskId: 'sub-99',
      status: 'found',
      highlight: true,
    });

    // Completed & archived tasks
    expect(resolveNotificationTarget({ v: 1, type: 'task', id: 'task-done' }, routingData)).toMatchObject({
      tab: 'tasks',
      status: 'completed',
      openView: 'completed',
      toastMessage: 'That item is already completed',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'task', id: 'task-arch' }, routingData)).toMatchObject({
      tab: 'tasks',
      status: 'archived',
      openView: 'archived',
      toastMessage: 'That item is archived',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'task', id: 'deleted-id' }, routingData)).toMatchObject({
      tab: 'tasks',
      status: 'missing',
      highlight: false,
      toastMessage: 'That item is no longer available',
    });

    // Schedule recurring occurrence
    expect(
      resolveNotificationTarget(
        { v: 1, type: 'schedule', id: 'sched-1', occurrenceDate: '2026-05-12' },
        routingData
      )
    ).toMatchObject({
      tab: 'planner',
      itemId: 'sched-1',
      occurrenceDate: '2026-05-12',
      scheduledTime: '11:00',
      status: 'found',
    });

    // Habit & routine item
    expect(
      resolveNotificationTarget({ v: 1, type: 'habit', id: 'habit-arch' }, routingData)
    ).toMatchObject({
      tab: 'habits',
      openView: 'archived',
      status: 'archived',
      toastMessage: 'That item is archived',
    });
    expect(
      resolveNotificationTarget(
        { v: 1, type: 'habit', id: 'ri-1', occurrenceDate: '2026-05-10' },
        routingData
      )
    ).toMatchObject({
      tab: 'habits',
      itemId: 'ri-1',
      isRoutineItem: true,
      routineId: 'r-1',
      status: 'found',
    });

    // Medication exact dose time
    expect(
      resolveNotificationTarget(
        { v: 1, type: 'medication', id: 'med-1', occurrenceDate: '2026-05-10', scheduledTime: '20:00' },
        routingData
      )
    ).toMatchObject({
      tab: 'medications',
      itemId: 'med-1',
      scheduledTime: '20:00',
      status: 'found',
    });

    // Bill unpaid vs paid
    expect(resolveNotificationTarget({ v: 1, type: 'bill', id: 'bill-1' }, routingData)).toMatchObject({
      tab: 'bills',
      occurrenceDate: '2026-05-12',
      status: 'found',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'bill', id: 'bill-paid' }, routingData)).toMatchObject({
      tab: 'bills',
      openView: 'completed',
      status: 'completed',
      toastMessage: 'That item is already completed',
    });

    // Goal, focus, water, quote, system
    expect(resolveNotificationTarget({ v: 1, type: 'goal', id: 'goal-1' }, routingData)).toMatchObject({
      tab: 'goals',
      status: 'found',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'focus', id: 'sess-1' }, routingData)).toMatchObject({
      tab: 'focus',
      itemId: 'sess-1',
      status: 'found',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'water', id: 'hydration' }, routingData)).toMatchObject({
      tab: 'habits',
      status: 'list',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'quote', id: 'q-1' }, routingData)).toMatchObject({
      tab: 'quotes',
      status: 'found',
    });
    expect(resolveNotificationTarget({ v: 1, type: 'system', id: 'sys-1' }, routingData)).toMatchObject({
      tab: 'tasks',
      status: 'list',
    });
  });

  it('dedupes double taps, manages dirty forms, and highlights elements respecting prefers-reduced-motion', () => {
    const key = buildNotificationTapKey(buildNotificationPayload({ type: 'task', id: 'task-1' }));
    expect(shouldHandleNotificationTap(key, 1000)).toBe(true);
    expect(shouldHandleNotificationTap(key, 1500)).toBe(false);
    expect(shouldHandleNotificationTap(key, 3000)).toBe(true);

    expect(hasDirtyForms()).toBe(false);
    registerDirtyForm('task-form', true);
    expect(hasDirtyForms()).toBe(true);
    registerDirtyForm('task-form', false);
    expect(hasDirtyForms()).toBe(false);

    // Pending deep link queue
    const detail = createDeepLinkDetail(
      resolveNotificationTarget({ v: 1, type: 'bill', id: 'bill-1' }, routingData)!
    );
    const seen: any[] = [];
    const listener = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener(DEEP_LINK_EVENT, listener);
    publishDeepLinkDetail(detail);
    window.removeEventListener(DEEP_LINK_EVENT, listener);
    expect(seen).toHaveLength(1);
    expect(consumePendingDeepLink('task')).toBeNull();
    expect(consumePendingDeepLink('bill')?.id).toBe('bill-1');
    expect(consumePendingDeepLink('bill')).toBeNull();

    // Highlight respects reduced motion
    const el = document.createElement('div');
    const scrollSpy = vi.fn();
    el.scrollIntoView = scrollSpy;
    document.body.appendChild(el);
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as any;
    scrollAndHighlightElement(el, 1500);
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
    expect(el.classList.contains('jivanos-deeplink-highlight')).toBe(true);
    vi.advanceTimersByTime(1500);
    expect(el.classList.contains('jivanos-deeplink-highlight')).toBe(false);
    window.matchMedia = originalMatchMedia;
    el.remove();
  });

  it('attaches structured v1 payloads to every scheduled and missed catch-up reminder', () => {
    const upcoming = generateUpcomingReminders({
      tasks: baseTasks,
      medications: baseMeds,
      doseLogs: [],
      habits: baseHabits,
      routines: baseRoutines,
      scheduleItems: baseSchedule,
      bills: baseBills,
      now: FIXED_NOW,
      horizonDays: 2,
    });
    expect(upcoming.length).toBeGreaterThan(0);
    for (const item of upcoming) {
      expect(item.payload?.v).toBe(1);
      expect(item.payload?.id).toBeTruthy();
      expect(item.occurrenceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    const missed = collectMissedRemindersLast12Hours({
      tasks: [
        {
          ...baseTasks[0],
          id: 't-missed',
          dueDate: '2026-05-10',
          dueTime: '08:30',
        },
      ],
      medications: baseMeds,
      doseLogs: [],
      habits: baseHabits,
      routines: baseRoutines,
      scheduleItems: baseSchedule,
      bills: baseBills,
      now: FIXED_NOW,
    });
    expect(missed.missedNotifications.length).toBeGreaterThan(0);
    for (const n of missed.missedNotifications) {
      expect(n.payload?.v).toBe(1);
      expect(n.payload?.id).toBeTruthy();
    }
  });

  it('handles service worker notificationclick for body tap, action tap, and cold-start openWindow', async () => {
    const swCode = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    const listeners: Record<string, (event: any) => void> = {};
    const postMessage = vi.fn();
    const focus = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    let existingClients: any[] = [{ url: 'http://localhost:3000/', focus, postMessage }];

    const sandbox: any = {
      self: {
        location: {
          origin: 'http://localhost:3000',
          hostname: 'localhost',
          protocol: 'http:',
        },
        addEventListener: (type: string, cb: (event: any) => void) => {
          listeners[type] = cb;
        },
        skipWaiting: vi.fn(),
        clients: {
          claim: vi.fn(),
          matchAll: vi.fn(async () => existingClients),
          openWindow,
        },
        registration: { showNotification: vi.fn() },
      },
      caches: { open: vi.fn(), keys: vi.fn(async () => []), delete: vi.fn(), match: vi.fn() },
      URL,
      URLSearchParams,
      console,
      fetch: vi.fn(),
    };
    vm.runInNewContext(swCode, sandbox);

    const notificationData = {
      category: 'bill',
      entityId: 'bill-1',
      occurrenceDate: '2026-05-12',
      payload: { v: 1, type: 'bill', id: 'bill-1', occurrenceDate: '2026-05-12' },
    };

    // 1. Background body tap -> focuses existing client + NOTIFICATION_OPEN
    const waits1: Promise<any>[] = [];
    listeners.notificationclick({
      action: '',
      notification: { tag: 'bill-tag-1', data: notificationData, close: vi.fn() },
      waitUntil: (p: Promise<any>) => waits1.push(p),
    });
    await Promise.all(waits1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'NOTIFICATION_OPEN',
        tag: 'bill-tag-1',
        payload: expect.objectContaining({ v: 1, type: 'bill', id: 'bill-1' }),
      })
    );

    // 2. Action button tap -> NOTIFICATION_ACTION
    postMessage.mockClear();
    const waits2: Promise<any>[] = [];
    listeners.notificationclick({
      action: 'paid',
      notification: { tag: 'bill-tag-1', data: notificationData, close: vi.fn() },
      waitUntil: (p: Promise<any>) => waits2.push(p),
    });
    await Promise.all(waits2);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'NOTIFICATION_ACTION',
        action: 'paid',
        payload: expect.objectContaining({ v: 1, type: 'bill', id: 'bill-1', action: 'paid' }),
      })
    );

    // 3. Cold start (no open clients) -> clients.openWindow with deep-link URL
    existingClients = [];
    const waits3: Promise<any>[] = [];
    listeners.notificationclick({
      action: '',
      notification: { tag: 'bill-tag-2', data: notificationData, close: vi.fn() },
      waitUntil: (p: Promise<any>) => waits3.push(p),
    });
    await Promise.all(waits3);
    expect(openWindow).toHaveBeenCalledWith('/?open=bill%3Abill-1&date=2026-05-12');
  });

  it('handles cold-start deep link URL, dirty-form confirmation, and NotificationDrawer body vs action taps inside AppProvider', async () => {
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(baseTasks));
    localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(baseBills));

    // Cold start URL
    window.history.replaceState(null, '', '/?open=bill%3Abill-1&date=2026-05-12');
    const replaceSpy = vi.spyOn(window.history, 'replaceState');

    const Probe: React.FC = () => {
      const activeTab = useAppSelector(s => s.activeTab);
      const confirm = useAppSelector(s => s.pendingDeepLinkConfirm);
      const bills = useAppSelector(s => s.bills);
      const { confirmPendingDeepLink, cancelPendingDeepLink, pushNotification } = useAppActions();
      React.useEffect(() => {
        pushNotification('Bill Due: Internet', 'Due on 2026-05-12', 'bills', {
          entityId: 'bill-1',
          source: 'bill',
          occurrenceDate: '2026-05-12',
          payload: buildNotificationPayload({
            type: 'bill',
            id: 'bill-1',
            occurrenceDate: '2026-05-12',
          }),
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <div>
          <span data-testid="active-tab">{activeTab}</span>
          <span data-testid="bill-paid-state">{String(bills.find(b => b.id === 'bill-1')?.isPaid)}</span>
          {confirm && (
            <div data-testid="confirm-box">
              <span>{confirm.title}</span>
              <button onClick={cancelPendingDeepLink}>Stay</button>
              <button onClick={confirmPendingDeepLink}>Leave</button>
            </div>
          )}
          <NotificationDrawer isOpen={true} onClose={() => {}} />
        </div>
      );
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    const byTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`);
    const clickButtonByText = (label: string) => {
      const btn = Array.from(container.querySelectorAll('button')).find(
        b => (b.textContent || '').trim() === label
      );
      if (!btn) throw new Error(`Button "${label}" not found`);
      act(() => {
        btn.click();
      });
    };

    try {
      await act(async () => {
        root.render(
          <AppProvider>
            <Probe />
          </AppProvider>
        );
      });

      expect(byTestId('active-tab')?.textContent).toBe('bills');
      expect(replaceSpy).toHaveBeenCalled();

      // Foreground dirty-form guard on NOTIFICATION_OPEN
      registerDirtyForm('editor-1', true);
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_OPEN_EVENT, {
            detail: {
              payload: buildNotificationPayload({
                type: 'task',
                id: 'task-1',
                occurrenceDate: '2026-05-10',
              }),
            },
          })
        );
      });
      expect(byTestId('confirm-box')).toBeTruthy();
      clickButtonByText('Stay');
      expect(byTestId('active-tab')?.textContent).toBe('bills');

      // Advance past dedupe window, trigger again, and confirm Leave
      vi.advanceTimersByTime(1500);
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_OPEN_EVENT, {
            detail: {
              payload: buildNotificationPayload({
                type: 'task',
                id: 'task-1',
                occurrenceDate: '2026-05-10',
              }),
            },
          })
        );
      });
      clickButtonByText('Leave');
      expect(byTestId('active-tab')?.textContent).toBe('tasks');
      clearDirtyForms();

      // NotificationDrawer action button stops propagation and pays exact bill
      const actionEvents: any[] = [];
      const onAction = (e: Event) => actionEvents.push((e as CustomEvent).detail);
      window.addEventListener(NOTIFICATION_ACTION_EVENT, onAction);
      clickButtonByText('Mark Paid');
      window.removeEventListener(NOTIFICATION_ACTION_EVENT, onAction);

      expect(actionEvents).toHaveLength(1);
      expect(actionEvents[0].payload).toMatchObject({
        v: 1,
        type: 'bill',
        id: 'bill-1',
        action: 'paid',
      });
      // Action button must NOT have navigated away to 'bills'
      expect(byTestId('active-tab')?.textContent).toBe('tasks');
      expect(byTestId('bill-paid-state')?.textContent).toBe('true');

      // Missing item action does not throw or corrupt state
      act(() => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_ACTION_EVENT, {
            detail: {
              action: 'done',
              payload: buildNotificationPayload({ type: 'task', id: 'nonexistent-task' }),
            },
          })
        );
      });
      expect(byTestId('active-tab')?.textContent).toBe('tasks');
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      replaceSpy.mockRestore();
    }
  });
});
