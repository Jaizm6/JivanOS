import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  applyChecklistTick,
  buildChecklistNotificationContent,
  buildChecklistSnapshotKey,
  buildInPlaceUpdateOptions,
  checkStaleChecklistAction,
  formatChecklistRow,
  resolveChecklistActions,
  resolveItemChecklist,
  truncateChecklistText,
} from '../utils/notificationChecklist';
import {
  enqueueChecklistOutboxAction,
  flushChecklistOutbox,
  getChecklistSnapshot,
  listChecklistOutboxActions,
  saveChecklistSnapshot,
} from '../utils/notificationChecklistOutbox';
import {
  buildNotificationPayload,
  NOTIFICATION_ACTION_EVENT,
} from '../utils/notificationDeepLink';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';
import { AppProvider, useAppSelector } from '../context/AppContext';
import type { Bill, DoseLog, Goal, Habit, Medication, Routine, ScheduleItem, TaskItem } from '../types';

const FIXED_NOW = new Date(2026, 4, 10, 10, 0, 0, 0);

function makeTask(id: string, subtaskCount: number, overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id,
    title: `Task ${id}`,
    completed: false,
    priority: 'high',
    status: 'todo',
    quadrant: 'urgent_important',
    category: 'health',
    dueDate: '2026-05-10',
    dueTime: '14:00',
    reminderType: 'notification',
    subtasks: Array.from({ length: subtaskCount }, (_, i) => ({
      id: `${id}-sub-${i + 1}`,
      title: `Step ${i + 1}`,
      completed: false,
    })),
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-10T08:00:00.000Z',
    ...overrides,
  };
}

function makeHabit(id: string, overrides: Partial<Habit> = {}): Habit {
  return {
    id,
    name: `Habit ${id}`,
    category: 'health',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    reminderType: 'notification',
    reminderTime: '08:00',
    currentStreak: 2,
    bestStreak: 5,
    completionHistory: {},
    color: '#10b981',
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-10T08:00:00.000Z',
    ...overrides,
  };
}

function makeMed(id: string, scheduleCount: number, overrides: Partial<Medication> = {}): Medication {
  const times = ['08:00', '14:00', '20:00'];
  const labels = ['Morning', 'Afternoon', 'Night'];
  return {
    id,
    name: `Drops ${id}`,
    dosage: '15 drops',
    instructions: 'Wait 5 mins between drops',
    frequency: 'daily',
    schedules: Array.from({ length: scheduleCount }, (_, i) => ({
      time: times[i] || `0${i}:00`,
      label: labels[i] || `Dose ${i + 1}`,
    })),
    color: '#6366f1',
    iconType: 'drop',
    totalPills: 30,
    remainingPills: 20,
    refillThreshold: 5,
    startDate: '2026-05-01',
    active: true,
    reminderType: 'notification',
    updatedAt: '2026-05-10T08:00:00.000Z',
    ...overrides,
  };
}

function makeGoal(id: string, milestones: Goal['milestones']): Goal {
  return {
    id,
    title: `Goal ${id}`,
    targetDate: '2026-09-01',
    progress: 0,
    status: 'on_track',
    milestones,
    color: '#6366f1',
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-10T08:00:00.000Z',
  };
}

describe('HOTFIX N+14 — expandable notification checklists', () => {
  let idbControls: MockIndexedDbControls;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    idbControls = installMockIndexedDb();
  });

  afterEach(() => {
    idbControls.uninstall();
    vi.useRealTimers();
  });

  it('leaves non-checklist items completely unchanged (0 items, single-dose med, bill, schedule)', () => {
    const data = {
      tasks: [makeTask('t0', 0)],
      scheduleItems: [
        {
          id: 's1',
          title: 'Standup',
          date: '2026-05-10',
          startTime: '09:00',
          endTime: '09:15',
          category: 'work',
          priority: 'medium',
          completed: false,
          createdAt: '2026-05-01T00:00:00.000Z',
        } as ScheduleItem,
      ],
      habits: [makeHabit('h0')],
      routines: [] as Routine[],
      medications: [makeMed('m1', 1)],
      doseLogs: [] as DoseLog[],
      bills: [
        {
          id: 'b1',
          title: 'Fiber',
          category: 'internet',
          amount: 999,
          currency: '₹',
          dueDate: '2026-05-12',
          recurring: 'monthly',
          autoPay: false,
          isPaid: false,
          reminderDaysBefore: 1,
          paymentHistory: [],
          color: '#10b981',
        } as Bill,
      ],
      goals: [makeGoal('g0', [])],
    };

    const defaultActions = [{ action: 'done', title: '✓ Done' }, { action: 'snooze_5', title: '⏱ Snooze 5m' }];
    for (const payload of [
      { v: 1, type: 'task', id: 't0' },
      { v: 1, type: 'habit', id: 'h0' },
      { v: 1, type: 'medication', id: 'm1' },
      { v: 1, type: 'bill', id: 'b1' },
      { v: 1, type: 'schedule', id: 's1' },
      { v: 1, type: 'goal', id: 'g0' },
    ]) {
      const checklist = resolveItemChecklist(payload, data, FIXED_NOW);
      expect(checklist).toBeNull();
      const content = buildChecklistNotificationContent({
        title: 'Original Title',
        baseBody: 'Original Body',
        checklist,
        defaultActions,
      });
      expect(content.hasChecklist).toBe(false);
      expect(content.title).toBe('Original Title');
      expect(content.body).toBe('Original Body');
      expect(content.actions).toEqual(defaultActions);
    }
  });

  it('builds expanded checklist content for 1, 3, 5, and 8 items including +N more', () => {
    const mk = (count: number, doneIndices: number[] = []) => ({
      itemType: 'task' as const,
      itemId: `t-${count}`,
      rows: Array.from({ length: count }, (_, i) => ({
        id: `s-${i + 1}`,
        text: i === 0 ? '15drop for vertigo' : i === 1 ? '5 drop for ear itch' : `Item ${i + 1}`,
        completed: doneIndices.includes(i),
      })),
      autoCompleteRule: 'none' as const,
    });

    const c1 = buildChecklistNotificationContent({
      title: 'Ear Drops',
      baseBody: 'Stay consistent',
      checklist: mk(1),
      maxActions: 2,
    });
    expect(c1.body).toBe('Stay consistent • 0/1 done\n☐ 15drop for vertigo');
    expect(c1.hiddenCount).toBe(0);

    const c3 = buildChecklistNotificationContent({
      title: 'Ear Drops',
      baseBody: 'Stay consistent',
      checklist: mk(3, [0]),
      maxActions: 2,
    });
    expect(c3.body).toBe(
      'Stay consistent • 1/3 done\n☑ 15drop for vertigo\n☐ 5 drop for ear itch\n☐ Item 3'
    );
    expect(c3.progressText).toBe('1/3 done');
    expect(c3.hiddenCount).toBe(0);

    const c5 = buildChecklistNotificationContent({
      title: 'Checklist 5',
      baseBody: 'Due now',
      checklist: mk(5, [0, 2]),
      maxActions: 2,
    });
    expect(c5.body.split('\n')).toHaveLength(6); // header + 5 rows
    expect(c5.body).not.toContain('more');

    const c8 = buildChecklistNotificationContent({
      title: 'Checklist 8',
      baseBody: 'Due now',
      checklist: mk(8, [0]),
      maxActions: 2,
    });
    const lines8 = c8.body.split('\n');
    expect(lines8).toHaveLength(7); // header + 5 rows + "+3 more"
    expect(lines8[6]).toBe('+3 more');
    expect(c8.hiddenCount).toBe(3);
  });

  it('truncates long text safely with emoji and isolates RTL text', () => {
    const longEmoji = `${'💧'.repeat(20)} ${'long step text '.repeat(6)}`;
    const truncated = truncateChecklistText(longEmoji, 30);
    expect(truncated.endsWith('…')).toBe(true);
    expect(Array.from(truncated).length).toBeLessThanOrEqual(30);
    // Ensure zero unpaired surrogates
    expect(() => encodeURIComponent(truncated)).not.toThrow();

    const rtlRow = formatChecklistRow({ id: 'rtl1', text: 'شرب الماء', completed: false });
    expect(rtlRow).toBe('☐ \u2068شرب الماء\u2069');
  });

  it('respects Notification.maxActions priority order (Tick next ✓ > Done > Snooze)', () => {
    expect(resolveChecklistActions({ maxActions: 0, category: 'task', allDone: false })).toEqual([]);
    expect(resolveChecklistActions({ maxActions: 1, category: 'task', allDone: false })).toEqual([
      { action: 'tick_next', title: 'Tick next ✓' },
    ]);
    expect(resolveChecklistActions({ maxActions: 2, category: 'task', allDone: false })).toEqual([
      { action: 'tick_next', title: 'Tick next ✓' },
      { action: 'done', title: 'Done' },
    ]);
    expect(resolveChecklistActions({ maxActions: 3, category: 'task', allDone: false })).toEqual([
      { action: 'tick_next', title: 'Tick next ✓' },
      { action: 'done', title: 'Done' },
      { action: 'snooze_5', title: 'Snooze 5m' },
    ]);
    expect(resolveChecklistActions({ maxActions: 3, category: 'medication', allDone: false })).toEqual([
      { action: 'tick_next', title: 'Tick next ✓' },
      { action: 'taken', title: 'Done' },
      { action: 'snooze_10', title: 'Snooze 10m' },
    ]);
    expect(resolveChecklistActions({ maxActions: 2, category: 'task', allDone: true })).toEqual([
      { action: 'done', title: 'Done' },
      { action: 'snooze_5', title: 'Snooze 5m' },
    ]);
  });

  it('ticks first, middle, last, and all-done without inventing new auto-complete rules', () => {
    const startRows = [
      { id: 'r1', text: 'First', completed: false },
      { id: 'r2', text: 'Middle', completed: false },
      { id: 'r3', text: 'Last', completed: false },
    ];

    // Task rule ('none'): ticking last subtask MUST NOT auto-complete parent
    const t1 = applyChecklistTick(startRows, 'none');
    expect(t1.tickedRowId).toBe('r1');
    expect(t1.completedCount).toBe(1);
    expect(t1.shouldAutoCompleteParent).toBe(false);
    expect(t1.shouldDismissNotification).toBe(false);

    const t2 = applyChecklistTick(t1.nextRows, 'none');
    expect(t2.tickedRowId).toBe('r2');
    expect(t2.completedCount).toBe(2);
    expect(t2.shouldAutoCompleteParent).toBe(false);
    expect(t2.shouldDismissNotification).toBe(false);

    const t3 = applyChecklistTick(t2.nextRows, 'none');
    expect(t3.tickedRowId).toBe('r3');
    expect(t3.completedCount).toBe(3);
    expect(t3.allDoneAfter).toBe(true);
    expect(t3.shouldAutoCompleteParent).toBe(false);
    expect(t3.shouldDismissNotification).toBe(true);

    // All-done is a safe no-op
    const t4 = applyChecklistTick(t3.nextRows, 'none');
    expect(t4.changed).toBe(false);
    expect(t4.tickedRowId).toBeNull();

    // Habit 'any' rule auto-completes parent on first tick; 'all' waits for last
    expect(applyChecklistTick(startRows, 'any').shouldAutoCompleteParent).toBe(true);
    expect(applyChecklistTick(startRows, 'all').shouldAutoCompleteParent).toBe(false);
    expect(applyChecklistTick(t2.nextRows, 'all').shouldAutoCompleteParent).toBe(true);
  });

  it('builds silent in-place update options (same tag, renotify=false, no sound or vibration)', () => {
    const content = buildChecklistNotificationContent({
      title: 'Ear Care',
      baseBody: 'Evening',
      checklist: {
        itemType: 'task',
        itemId: 't1',
        rows: [
          { id: '1', text: '15drop for vertigo', completed: true },
          { id: '2', text: '5 drop for ear itch', completed: false },
        ],
        autoCompleteRule: 'none',
      },
      maxActions: 2,
    });
    const opts = buildInPlaceUpdateOptions({ tag: 'task_t1' }, content);
    expect(opts.tag).toBe('task_t1');
    expect(opts.renotify).toBe(false);
    expect(opts.silent).toBe(true);
    expect(opts.vibrate).toBeUndefined();
    expect(opts.body).toContain('1/2 done');
  });

  it('handles recurring habit occurrences and multi-dose medications via occurrenceDate', () => {
    const data = {
      tasks: [] as TaskItem[],
      scheduleItems: [] as ScheduleItem[],
      habits: [
        makeHabit('h1', {
          subSteps: [
            { id: 'hs1', text: 'Stretch neck', completed: false },
            { id: 'hs2', text: 'Deep breaths', completed: true },
          ],
          doneWhen: 'all',
          completionHistory: { '2026-05-09': true },
        }),
      ],
      routines: [] as Routine[],
      medications: [makeMed('m2', 2)],
      doseLogs: [
        {
          id: 'l1',
          medicationId: 'm2',
          medicationName: 'Drops m2',
          scheduledTime: '08:00',
          loggedAt: '2026-05-09T08:05:00.000Z', // yesterday ONLY
          status: 'taken' as const,
        },
        {
          id: 'l2',
          medicationId: 'm2',
          medicationName: 'Drops m2',
          scheduledTime: '08:00',
          loggedAt: '2026-05-10T08:02:00.000Z', // today morning taken
          status: 'taken' as const,
        },
      ] as DoseLog[],
      bills: [] as Bill[],
      goals: [] as Goal[],
    };

    const habitToday = resolveItemChecklist(
      { v: 1, type: 'habit', id: 'h1', occurrenceDate: '2026-05-10' },
      data,
      FIXED_NOW
    );
    expect(habitToday?.parentCompleted).toBe(false);
    expect(habitToday?.occurrenceDate).toBe('2026-05-10');
    expect(habitToday?.autoCompleteRule).toBe('all');

    const medToday = resolveItemChecklist(
      { v: 1, type: 'medication', id: 'm2', occurrenceDate: '2026-05-10' },
      data,
      FIXED_NOW
    );
    expect(medToday?.rows).toEqual([
      { id: '08:00', text: 'Morning (08:00)', completed: true },
      { id: '14:00', text: 'Afternoon (14:00)', completed: false },
    ]);

    const medTomorrow = resolveItemChecklist(
      { v: 1, type: 'medication', id: 'm2', occurrenceDate: '2026-05-11' },
      data,
      FIXED_NOW
    );
    expect(medTomorrow?.rows.every(r => !r.completed)).toBe(true);
  });

  it('persists durable outbox with ordering, idempotency, and stale/deleted conflict skipping', async () => {
    const payload = buildNotificationPayload({ type: 'task', id: 't1', occurrenceDate: '2026-05-10' });
    const e1 = await enqueueChecklistOutboxAction({
      opId: 'op-1',
      action: 'tick_item',
      payload,
      subItemId: 't1-sub-1',
      expectedUpdatedAt: '2026-05-10T08:00:00.000Z',
    });
    // Duplicate opId is idempotent
    const e1Dup = await enqueueChecklistOutboxAction({
      opId: 'op-1',
      action: 'tick_item',
      payload,
      subItemId: 't1-sub-1',
    });
    expect(e1Dup?.seq).toBe(e1?.seq);

    const e2 = await enqueueChecklistOutboxAction({
      opId: 'op-2',
      action: 'tick_item',
      payload,
      subItemId: 't1-sub-2',
      expectedUpdatedAt: '2026-05-10T08:00:00.000Z',
    });
    expect((e2?.seq || 0) > (e1?.seq || 0)).toBe(true);

    const queued = await listChecklistOutboxActions();
    expect(queued.map(q => q.opId)).toEqual(['op-1', 'op-2']);

    const seen: string[] = [];
    await flushChecklistOutbox(entry => {
      seen.push(entry.opId);
    });
    expect(seen).toEqual(['op-1', 'op-2']);

    // Re-enqueuing already applied opId is skipped on flush
    await enqueueChecklistOutboxAction({ opId: 'op-1', action: 'tick_item', payload, subItemId: 't1-sub-1' });
    await flushChecklistOutbox(entry => {
      seen.push(entry.opId);
    });
    expect(seen).toEqual(['op-1', 'op-2']);

    // Conflict checks
    const live = resolveItemChecklist(payload, {
      tasks: [makeTask('t1', 2, { updatedAt: '2026-05-10T09:00:00.000Z' })],
      scheduleItems: [],
      habits: [],
      medications: [],
      bills: [],
      goals: [],
    });
    expect(checkStaleChecklistAction({ action: 'tick_item', subItemId: 't1-sub-1', expectedUpdatedAt: '2026-05-10T08:00:00.000Z' }, live)).toEqual({ skip: true, reason: 'changed' });
    expect(checkStaleChecklistAction({ action: 'tick_item', subItemId: 'deleted-sub' }, live)).toEqual({ skip: true, reason: 'missing_subitem' });
    expect(checkStaleChecklistAction({ action: 'tick_item', subItemId: 't1-sub-1' }, null)).toEqual({ skip: true, reason: 'missing' });
  });

  it('handles SW notificationclick: action buttons never open/focus app, queue offline & update in place, body tap opens item', async () => {
    const swCode = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    const listeners: Record<string, (event: any) => void> = {};
    const postMessage = vi.fn();
    const focus = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const showNotification = vi.fn().mockResolvedValue(undefined);
    let existingClients: any[] = [];

    const sandbox: any = {
      self: {
        location: { origin: 'http://localhost:3000', hostname: 'localhost', protocol: 'http:' },
        addEventListener: (type: string, cb: (event: any) => void) => {
          listeners[type] = cb;
        },
        skipWaiting: vi.fn(),
        clients: {
          claim: vi.fn(),
          matchAll: vi.fn(async () => existingClients),
          openWindow,
        },
        registration: { showNotification },
      },
      caches: { open: vi.fn(), keys: vi.fn(async () => []), delete: vi.fn(), match: vi.fn() },
      indexedDB: globalThis.indexedDB,
      Notification: { maxActions: 2 },
      URL,
      URLSearchParams,
      console,
      fetch: vi.fn(),
    };
    vm.runInNewContext(swCode, sandbox);

    const snapKey = buildChecklistSnapshotKey('task', 't-sw', '2026-05-10');
    await saveChecklistSnapshot({
      key: snapKey,
      title: 'Ear Drops',
      baseBody: 'Take both drops',
      tag: 'task_t-sw',
      category: 'task',
      itemId: 't-sw',
      occurrenceDate: '2026-05-10',
      autoCompleteRule: 'none',
      parentUpdatedAt: '2026-05-10T08:00:00.000Z',
      rows: [
        { id: 'd1', text: '15drop for vertigo', completed: false },
        { id: 'd2', text: '5 drop for ear itch', completed: false },
      ],
      updatedAt: FIXED_NOW.getTime(),
    });

    const notifData = {
      category: 'task',
      entityId: 't-sw',
      occurrenceDate: '2026-05-10',
      payload: { v: 1, type: 'task', id: 't-sw', occurrenceDate: '2026-05-10' },
    };

    // 1. App CLOSED: first "Tick next ✓" updates in-place silently and queues to IDB outbox without opening app
    const close1 = vi.fn();
    const w1: Promise<any>[] = [];
    listeners.notificationclick({
      action: 'tick_next',
      notification: { tag: 'task_t-sw', data: notifData, close: close1 },
      waitUntil: (p: Promise<any>) => w1.push(p),
    });
    await Promise.all(w1);

    expect(openWindow).not.toHaveBeenCalled();
    expect(close1).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0][0]).toBe('Ear Drops');
    expect(showNotification.mock.calls[0][1]).toMatchObject({
      tag: 'task_t-sw',
      renotify: false,
      silent: true,
      vibrate: undefined,
      actions: [
        { action: 'tick_next', title: 'Tick next ✓' },
        { action: 'done', title: 'Done' },
      ],
    });
    expect(showNotification.mock.calls[0][1].body).toContain('1/2 done');
    expect(showNotification.mock.calls[0][1].body).toContain('☑ 15drop for vertigo');

    // 2. App CLOSED: second "Tick next ✓" (last item) closes notification & deletes snapshot without opening app
    const close2 = vi.fn();
    const w2: Promise<any>[] = [];
    listeners.notificationclick({
      action: 'tick_next',
      notification: { tag: 'task_t-sw', data: notifData, close: close2 },
      waitUntil: (p: Promise<any>) => w2.push(p),
    });
    await Promise.all(w2);

    expect(openWindow).not.toHaveBeenCalled();
    expect(close2).toHaveBeenCalledTimes(1);
    expect(await getChecklistSnapshot(snapKey)).toBeNull();
    const outbox = await listChecklistOutboxActions();
    expect(outbox.map(o => o.subItemId)).toEqual(['d1', 'd2']);

    // 3. App OPEN: action button posts NOTIFICATION_ACTION silently WITHOUT calling client.focus()
    existingClients = [{ url: 'http://localhost:3000/', focus, postMessage }];
    const w3: Promise<any>[] = [];
    listeners.notificationclick({
      action: 'tick_next',
      notification: { tag: 'task_t-sw', data: notifData, close: vi.fn() },
      waitUntil: (p: Promise<any>) => w3.push(p),
    });
    await Promise.all(w3);
    expect(focus).not.toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'NOTIFICATION_ACTION', action: 'tick_next' })
    );

    // 4. Body tap STILL focuses client + NOTIFICATION_OPEN
    postMessage.mockClear();
    const w4: Promise<any>[] = [];
    listeners.notificationclick({
      action: '',
      notification: { tag: 'task_t-sw', data: notifData, close: vi.fn() },
      waitUntil: (p: Promise<any>) => w4.push(p),
    });
    await Promise.all(w4);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'NOTIFICATION_OPEN' })
    );
  });

  it('flushes queued outbox ticks in order on app open and keeps parent task uncompleted (no new auto-complete)', async () => {
    const seededTask = makeTask('t-open', 2, { updatedAt: '2026-05-10T08:00:00.000Z' });
    const seededHabit = makeHabit('h-open', {
      subSteps: [
        { id: 'hs1', text: 'Warm up', completed: false },
        { id: 'hs2', text: 'Walk', completed: false },
      ],
      doneWhen: 'all',
    });
    const seededMed = makeMed('m-open', 2);

    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([seededTask]));
    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify([seededHabit]));
    localStorage.setItem('jivanos_state_v1_meds', JSON.stringify([seededMed]));

    // Simulate app being closed while user ticked BOTH subtasks from the notification
    const tPayload = buildNotificationPayload({ type: 'task', id: 't-open', occurrenceDate: '2026-05-10' });
    await enqueueChecklistOutboxAction({
      opId: 'offline-1',
      action: 'tick_item',
      payload: tPayload,
      subItemId: 't-open-sub-1',
      expectedUpdatedAt: '2026-05-10T08:00:00.000Z',
    });
    await enqueueChecklistOutboxAction({
      opId: 'offline-2',
      action: 'tick_item',
      payload: tPayload,
      subItemId: 't-open-sub-2',
      expectedUpdatedAt: '2026-05-10T08:00:00.000Z',
    });

    const Probe: React.FC = () => {
      const task = useAppSelector(s => s.tasks.find(t => t.id === 't-open'));
      const habit = useAppSelector(s => s.habits.find(h => h.id === 'h-open'));
      const med = useAppSelector(s => s.medications.find(m => m.id === 'm-open'));
      const logs = useAppSelector(s => s.doseLogs);
      return (
        <div>
          <span data-testid="task-done">{String(task?.completed)}</span>
          <span data-testid="task-subs">{task?.subtasks.map(st => `${st.id}:${st.completed}`).join(',')}</span>
          <span data-testid="habit-today">{String(Boolean(habit?.completionHistory?.['2026-05-10']))}</span>
          <span data-testid="med-pills">{String(med?.remainingPills)}</span>
          <span data-testid="med-logs">{logs.map(l => `${l.scheduledTime}:${l.status}`).join(',')}</span>
        </div>
      );
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <AppProvider>
            <Probe />
          </AppProvider>
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      // Both subtasks ticked from outbox, parent task MUST remain completed=false!
      expect(container.querySelector('[data-testid="task-subs"]')?.textContent).toBe(
        't-open-sub-1:true,t-open-sub-2:true'
      );
      expect(container.querySelector('[data-testid="task-done"]')?.textContent).toBe('false');
      expect((await listChecklistOutboxActions()).length).toBe(0);

      // Foreground live tick_next on habit updates today's occurrence
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_ACTION_EVENT, {
            detail: {
              action: 'tick_next',
              opId: 'live-h1',
              payload: buildNotificationPayload({ type: 'habit', id: 'h-open', occurrenceDate: '2026-05-10' }),
            },
          })
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector('[data-testid="habit-today"]')?.textContent).toBe('false');

      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_ACTION_EVENT, {
            detail: {
              action: 'tick_next',
              opId: 'live-h2',
              payload: buildNotificationPayload({ type: 'habit', id: 'h-open', occurrenceDate: '2026-05-10' }),
            },
          })
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector('[data-testid="habit-today"]')?.textContent).toBe('true');

      // Foreground live tick_next on multi-dose med logs exact dose & decrements remainingPills
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(NOTIFICATION_ACTION_EVENT, {
            detail: {
              action: 'tick_next',
              opId: 'live-m1',
              payload: buildNotificationPayload({ type: 'medication', id: 'm-open', occurrenceDate: '2026-05-10' }),
            },
          })
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector('[data-testid="med-pills"]')?.textContent).toBe('19');
      expect(container.querySelector('[data-testid="med-logs"]')?.textContent).toBe('08:00:taken');
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
