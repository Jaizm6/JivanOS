import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NATIVE_CHECKLIST_ACTION_EVENT,
  dispatchNativeChecklistOpenAction,
  drainNativeOutboxSorted,
  getNotificationChecklistBridge,
  requestNotificationPermissionWithExplanation,
  validateNativeOutboxEntry,
  type NativeChecklistOutboxEntry,
  type NativeSystemChecklistPlugin,
} from '../utils/notificationChecklistBridge';
import { NOTIFICATION_OPEN_EVENT } from '../utils/notificationDeepLink';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';
import { AppProvider, useAppSelector } from '../context/AppContext';
import type { DoseLog, Medication, TaskItem } from '../types';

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

function makeMed(id: string, scheduleCount: number, overrides: Partial<Medication> = {}): Medication {
  const times = ['08:00', '14:00', '20:00'];
  const labels = ['Morning', 'Afternoon', 'Night'];
  return {
    id,
    name: `Drops ${id}`,
    dosage: '15 drops',
    instructions: 'Wait 5 mins',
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

function createFakeNativePlugin(initialEntries: unknown[] = []) {
  let queue = [...initialEntries];
  const applied = new Set<string>();
  const plugin: NativeSystemChecklistPlugin = {
    drainOutbox: vi.fn(async () => {
      const copy = [...queue];
      queue = [];
      return { entries: copy };
    }),
    markOutboxApplied: vi.fn(async ({ ids }) => {
      ids.forEach(id => applied.add(id));
      return { markedCount: ids.length };
    }),
    updateChecklistNotification: vi.fn(async () => ({ updated: true })),
    dismissChecklistNotification: vi.fn(async () => ({ dismissed: true })),
    checkNotificationPermission: vi.fn(async () => ({ enabled: true })),
    requestNotificationPermission: vi.fn(async () => ({ granted: true, state: 'granted' })),
  };
  return { plugin, applied, push: (entry: unknown) => queue.push(entry) };
}

describe('HOTFIX N+15 — native checklist bridge & outbox', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root | null = null;
  let prevCapacitor: unknown;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    idb = installMockIndexedDb();
    prevCapacitor = (window as unknown as { Capacitor?: unknown }).Capacitor;
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    idb.uninstall();
    if (prevCapacitor === undefined) {
      delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    } else {
      (window as unknown as { Capacitor?: unknown }).Capacitor = prevCapacitor;
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('selects native bridge when Capacitor.isNativePlatform() is true and web bridge otherwise', () => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    expect(getNotificationChecklistBridge().platform).toBe('web');

    const { plugin } = createFakeNativePlugin();
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      Plugins: { JivanSystemNotifications: plugin },
    };
    expect(getNotificationChecklistBridge().platform).toBe('native');

    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => false,
      Plugins: { JivanSystemNotifications: plugin },
    };
    expect(getNotificationChecklistBridge().platform).toBe('web');
  });

  it('validates native outbox entries strictly against allowlists', () => {
    const valid = validateNativeOutboxEntry({
      id: 'op-1',
      createdAt: FIXED_NOW.getTime(),
      action: 'toggle_row',
      type: 'medication',
      itemId: 'med_1',
      occurrenceDate: '2026-05-10',
      rowId: '08:00',
      targetChecked: true,
      parentUpdatedAt: 1000,
      snoozeMinutes: 15,
    });
    expect(valid).toEqual({
      id: 'op-1',
      createdAt: FIXED_NOW.getTime(),
      action: 'toggle_row',
      type: 'medication',
      itemId: 'med_1',
      occurrenceDate: '2026-05-10',
      rowId: '08:00',
      targetChecked: true,
      parentUpdatedAt: 1000,
      snoozeMinutes: 15,
    });

    // Unknown type
    expect(
      validateNativeOutboxEntry({ id: 'op-2', createdAt: 1, action: 'done', type: 'secret', itemId: 'a' })
    ).toBeNull();
    // Missing itemId
    expect(
      validateNativeOutboxEntry({ id: 'op-3', createdAt: 1, action: 'done', type: 'task', itemId: '   ' })
    ).toBeNull();
    // Malformed date
    expect(
      validateNativeOutboxEntry({
        id: 'op-4',
        createdAt: 1,
        action: 'done',
        type: 'task',
        itemId: 't1',
        occurrenceDate: '10/05/2026',
      })
    ).toBeNull();
    // Invalid action
    expect(
      validateNativeOutboxEntry({ id: 'op-5', createdAt: 1, action: 'nuke', type: 'task', itemId: 't1' })
    ).toBeNull();
    // toggle_row missing rowId
    expect(
      validateNativeOutboxEntry({ id: 'op-6', createdAt: 1, action: 'toggle_row', type: 'task', itemId: 't1' })
    ).toBeNull();
    // snoozeMinutes clamped
    const clamped = validateNativeOutboxEntry({
      id: 'op-7',
      createdAt: 100,
      action: 'snooze',
      type: 'task',
      itemId: 't1',
      snoozeMinutes: 99999,
    });
    expect(clamped?.snoozeMinutes).toBe(1440);
  });

  it('drains native outbox sorted by createdAt, removes duplicates, and skips applied UUIDs', async () => {
    const { plugin } = createFakeNativePlugin([
      { id: 'op-c', createdAt: 300, action: 'toggle_row', type: 'task', itemId: 't1', rowId: 'r3' },
      { id: 'op-applied', createdAt: 50, action: 'toggle_row', type: 'task', itemId: 't1', rowId: 'r0' },
      { id: 'bad-entry', createdAt: 10, action: 'invalid', type: 'task', itemId: 't1' },
      { id: 'op-a', createdAt: 100, action: 'toggle_row', type: 'task', itemId: 't1', rowId: 'r1' },
      { id: 'op-a', createdAt: 999, action: 'toggle_row', type: 'task', itemId: 't1', rowId: 'r1' },
      { id: 'op-b', createdAt: 200, action: 'toggle_row', type: 'task', itemId: 't1', rowId: 'r2' },
    ]);
    const bridge = getNotificationChecklistBridge(plugin);
    const sorted = await drainNativeOutboxSorted(bridge, new Set(['op-applied']));
    expect(sorted.map(e => e.id)).toEqual(['op-a', 'op-b', 'op-c']);
  });

  it('requests notification permission only after optional explanation approves', async () => {
    const { plugin } = createFakeNativePlugin();
    const bridge = getNotificationChecklistBridge(plugin);

    const declined = await requestNotificationPermissionWithExplanation(bridge, () => false);
    expect(declined).toEqual({ granted: false, state: 'denied' });
    expect(plugin.requestNotificationPermission).not.toHaveBeenCalled();

    const accepted = await requestNotificationPermissionWithExplanation(bridge, () => true);
    expect(accepted).toEqual({ granted: true, state: 'granted' });
    expect(plugin.requestNotificationPermission).toHaveBeenCalledTimes(1);
  });

  it('dispatches NOTIFICATION_OPEN_EVENT with v:1 payload for open_more and add_amount', () => {
    const received: Array<{ action: string; payload: { v: number; type: string; id: string; action?: string } }> = [];
    const listener = (ev: Event) => received.push((ev as CustomEvent).detail);
    window.addEventListener(NOTIFICATION_OPEN_EVENT, listener);

    dispatchNativeChecklistOpenAction({
      action: 'open_more',
      type: 'task',
      itemId: 'task-42',
      occurrenceDate: '2026-05-10',
    });
    dispatchNativeChecklistOpenAction({
      action: 'add_amount',
      type: 'medication',
      itemId: 'med-9',
      occurrenceDate: '2026-05-10',
      scheduledTime: '08:00',
    });

    window.removeEventListener(NOTIFICATION_OPEN_EVENT, listener);

    expect(received).toHaveLength(2);
    expect(received[0].payload).toMatchObject({ v: 1, type: 'task', id: 'task-42', action: 'open_more' });
    expect(received[1].payload).toMatchObject({ v: 1, type: 'medication', id: 'med-9', action: 'add_amount' });
  });

  it('AppProvider drains native outbox on cold boot in order, skips deleted/stale items, marks applied UUIDs, and rebuilds notifications', async () => {
    const task = makeTask('t1', 3);
    const staleTask = makeTask('t-stale', 2, { updatedAt: '2026-05-10T09:50:00.000Z' });
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([task, staleTask]));

    const entries: NativeChecklistOutboxEntry[] = [
      // Deleted item — must be skipped safely
      {
        id: 'uuid-deleted',
        createdAt: FIXED_NOW.getTime() - 4000,
        action: 'toggle_row',
        type: 'task',
        itemId: 'does-not-exist',
        occurrenceDate: '2026-05-10',
        rowId: 'r1',
        targetChecked: true,
        parentUpdatedAt: 0,
        snoozeMinutes: 10,
      },
      // Stale parent — notification snapshot older than parent updatedAt
      {
        id: 'uuid-stale',
        createdAt: FIXED_NOW.getTime() - 3000,
        action: 'toggle_row',
        type: 'task',
        itemId: 't-stale',
        occurrenceDate: '2026-05-10',
        rowId: 't-stale-sub-1',
        targetChecked: true,
        parentUpdatedAt: Date.parse('2026-05-10T08:00:00.000Z'),
        snoozeMinutes: 10,
      },
      // Out-of-order valid ticks on t1
      {
        id: 'uuid-tick-2',
        createdAt: FIXED_NOW.getTime() - 1000,
        action: 'toggle_row',
        type: 'task',
        itemId: 't1',
        occurrenceDate: '2026-05-10',
        rowId: 't1-sub-2',
        targetChecked: true,
        parentUpdatedAt: Date.parse('2026-05-10T08:00:00.000Z'),
        snoozeMinutes: 10,
      },
      {
        id: 'uuid-tick-1',
        createdAt: FIXED_NOW.getTime() - 2000,
        action: 'toggle_row',
        type: 'task',
        itemId: 't1',
        occurrenceDate: '2026-05-10',
        rowId: 't1-sub-1',
        targetChecked: true,
        parentUpdatedAt: Date.parse('2026-05-10T08:00:00.000Z'),
        snoozeMinutes: 10,
      },
    ];

    const { plugin } = createFakeNativePlugin(entries);
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      Plugins: { JivanSystemNotifications: plugin },
    };

    const openSpy = vi.fn();
    window.addEventListener(NOTIFICATION_OPEN_EVENT, openSpy);

    let latestTasks: TaskItem[] = [];
    const Probe: React.FC = () => {
      latestTasks = useAppSelector(s => s.tasks);
      return null;
    };

    await act(async () => {
      root = createRoot(container);
      root.render(
        <AppProvider>
          <Probe />
        </AppProvider>
      );
      await vi.advanceTimersByTimeAsync(200);
    });

    window.removeEventListener(NOTIFICATION_OPEN_EVENT, openSpy);

    const updatedT1 = latestTasks.find(t => t.id === 't1')!;
    expect(updatedT1.subtasks.map(s => s.completed)).toEqual([true, true, false]);
    expect(updatedT1.completed).toBe(false); // Task rule: subtasks do NOT auto-complete parent

    const untouchedStale = latestTasks.find(t => t.id === 't-stale')!;
    expect(untouchedStale.subtasks.map(s => s.completed)).toEqual([false, false]);

    expect(plugin.markOutboxApplied).toHaveBeenCalledWith({
      ids: ['uuid-deleted', 'uuid-stale', 'uuid-tick-1', 'uuid-tick-2'],
    });
    expect(plugin.updateChecklistNotification).toHaveBeenCalledTimes(1);
    expect(plugin.updateChecklistNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'task',
        entityId: 't1',
        checklistRows: [
          { id: 't1-sub-1', label: 'Step 1', checked: true },
          { id: 't1-sub-2', label: 'Step 2', checked: true },
          { id: 't1-sub-3', label: 'Step 3', checked: false },
        ],
      })
    );
    expect(openSpy).not.toHaveBeenCalled();

    // Verify idempotency: re-delivering already-applied UUID does NOT untick subtask
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(NATIVE_CHECKLIST_ACTION_EVENT, {
          detail: {
            id: 'uuid-tick-1',
            createdAt: FIXED_NOW.getTime(),
            action: 'toggle_row',
            type: 'task',
            itemId: 't1',
            occurrenceDate: '2026-05-10',
            rowId: 't1-sub-1',
            targetChecked: false,
          },
        })
      );
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(latestTasks.find(t => t.id === 't1')!.subtasks[0].completed).toBe(true);
  });

  it('AppProvider handles live foreground native ticks without opening app and dismisses medication notification when last dose ticked', async () => {
    const med = makeMed('m1', 2);
    const existingLog: DoseLog = {
      id: 'log-1',
      medicationId: 'm1',
      medicationName: med.name,
      scheduledTime: '08:00',
      loggedAt: '2026-05-10T08:05:00.000Z',
      status: 'taken',
      updatedAt: '2026-05-10T08:05:00.000Z',
    };
    localStorage.setItem('jivanos_state_v1_meds', JSON.stringify([med]));
    localStorage.setItem('jivanos_state_v1_doselogs', JSON.stringify([existingLog]));

    const { plugin } = createFakeNativePlugin([
      {
        id: 'uuid-med-last',
        createdAt: FIXED_NOW.getTime() - 500,
        action: 'toggle_row',
        type: 'medication',
        itemId: 'm1',
        occurrenceDate: '2026-05-10',
        rowId: '14:00',
        targetChecked: true,
        parentUpdatedAt: 0,
        snoozeMinutes: 10,
      },
    ]);
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      Plugins: { JivanSystemNotifications: plugin },
    };

    const openSpy = vi.fn();
    window.addEventListener(NOTIFICATION_OPEN_EVENT, openSpy);

    let latestLogs: DoseLog[] = [];
    const Probe: React.FC = () => {
      latestLogs = useAppSelector(s => s.doseLogs);
      return null;
    };

    await act(async () => {
      root = createRoot(container);
      root.render(
        <AppProvider>
          <Probe />
        </AppProvider>
      );
      await vi.advanceTimersByTimeAsync(200);
    });

    window.removeEventListener(NOTIFICATION_OPEN_EVENT, openSpy);

    expect(latestLogs.some(l => l.medicationId === 'm1' && l.scheduledTime === '14:00' && l.status === 'taken')).toBe(true);
    expect(plugin.dismissChecklistNotification).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('keeps web build behavior unchanged when native shell is absent or isNativePlatform() returns false', async () => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    const absentBridge = getNotificationChecklistBridge();
    expect(absentBridge.platform).toBe('web');
    expect(await absentBridge.updateChecklistNotification({
      id: 1,
      tag: 't1',
      title: 'Test',
      body: 'Body',
      category: 'task',
      entityId: 'task-1',
      checklistRows: [{ id: 'r1', label: 'Step 1', checked: false }],
    })).toBe(false);
    expect(await absentBridge.dismissChecklistNotification({ id: 1, tag: 't1' })).toBe(false);

    const { plugin } = createFakeNativePlugin([
      { id: 'native-ignored', createdAt: FIXED_NOW.getTime(), action: 'done', type: 'task', itemId: 't1' },
    ]);
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => false,
      Plugins: { JivanSystemNotifications: plugin },
    };
    const webBridge = getNotificationChecklistBridge();
    expect(webBridge.platform).toBe('web');
    expect(await webBridge.drainOutbox()).toEqual([]);
    expect(plugin.drainOutbox).not.toHaveBeenCalled();
  });
});
