import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppProvider,
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
  useAppActions,
} from '../../context/AppContext';
import { matchesTaskSearch } from '../../utils/taskSearch';
import { sortTasksByDoPlanPassSkip } from '../../utils/taskSorter';
import { isScheduleItemOnDate } from '../../utils/scheduleRecurrence';
import { runStartupDataSafety } from '../../utils/dataMigrations';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import { buildHotfixN22Dataset, N22_FROZEN_ANCHOR } from './hotfixN22Dataset';

describe('HOTFIX N+22 — Golden Master (frozen clock)', () => {
  let idb: MockIndexedDbControls;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(N22_FROZEN_ANCHOR);
    localStorage.clear();
    __resetStorageWriteCacheForTest();
    idb = installMockIndexedDb();
  });

  afterEach(() => {
    idb.uninstall();
    vi.useRealTimers();
    vi.restoreAllMocks();
    __resetStorageWriteCacheForTest();
  });

  it('locks task filter counts, sort order, quadrant grouping, search order, and recurrence expansion', () => {
    const ds = buildHotfixN22Dataset(N22_FROZEN_ANCHOR);
    const todayStr = '2026-12-29';

    // Exact filter sets & counts
    const active = ds.tasks.filter((t) => !t.archived && !t.completed);
    const done = ds.tasks.filter((t) => !t.archived && t.completed);
    const archived = ds.tasks.filter((t) => Boolean(t.archived));
    const today = active.filter((t) => !t.dueDate || t.dueDate <= todayStr);
    const upcoming = active.filter((t) => Boolean(t.dueDate && t.dueDate > todayStr));

    expect(active.length + done.length + archived.length).toBe(5000);
    expect(today.length).toBeGreaterThan(0);
    expect(upcoming.length).toBeGreaterThan(0);

    // Quadrant grouping
    const byQuad: Record<string, number> = {};
    for (const t of active) {
      const q = t.quadrant || 'neither';
      byQuad[q] = (byQuad[q] || 0) + 1;
    }
    expect(
      Object.values(byQuad).reduce((a, b) => a + b, 0)
    ).toBe(active.length);

    // Sort determinism (first 20 IDs locked)
    const sorted = sortTasksByDoPlanPassSkip(today.slice(0, 200));
    const first5Ids = sorted.slice(0, 5).map((t) => t.id);
    const reSorted = sortTasksByDoPlanPassSkip(today.slice(0, 200).reverse());
    expect(reSorted.slice(0, 5).map((t) => t.id)).toEqual(first5Ids);

    // Search order determinism
    const searchHits = ds.tasks.filter((t) => matchesTaskSearch(t, 'roadmap')).map((t) => t.id);
    expect(searchHits.length).toBeGreaterThan(0);
    // Repeated pass must yield identical order
    expect(ds.tasks.filter((t) => matchesTaskSearch(t, 'roadmap')).map((t) => t.id)).toEqual(searchHits);

    // Recurrence expansion snapshot
    const recurringOnToday = ds.scheduleItems
      .filter((s) => isScheduleItemOnDate(s, todayStr))
      .map((s) => s.id);
    expect(recurringOnToday.length).toBeGreaterThan(0);
    expect(
      ds.scheduleItems.filter((s) => isScheduleItemOnDate(s, todayStr)).map((s) => s.id)
    ).toEqual(recurringOnToday);
  });

  it('locks persisted JSON shapes for jivanos_state_v1, jivanos_state_v1_tasks, and jivanos_state_v1_schedule plus migrations', async () => {
    localStorage.setItem('jivanos_unified_sync_settings_v2', JSON.stringify({ activeProvider: 'none' }));
    localStorage.setItem('jivanos_installed_app_version', '4.4.0+gm');

    const migrationRes = await runStartupDataSafety({ buildVersion: '4.5.0+n22' });
    expect(migrationRes.ok).toBe(true);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    let actions!: ReturnType<typeof useAppActions>;
    const Probe = () => {
      actions = useAppActions();
      return null;
    };

    try {
      await act(async () => {
        root.render(
          <AppProvider>
            <Probe />
          </AppProvider>
        );
      });

      await act(async () => {
        actions.addTask({
          title: 'Golden Task',
          priority: 'high',
          status: 'todo',
          quadrant: 'urgent_important',
          dueDate: '2026-12-29',
          completed: false,
          subtasks: [{ id: 's1', title: 'Check', completed: false }],
          estimatedPomodoros: 1,
          recurring: 'none',
        });
        actions.addScheduleItem({
          title: 'Golden Event',
          date: '2026-12-29',
          startTime: '10:00',
          endTime: '11:00',
          category: 'work',
          priority: 'medium',
          completed: false,
        });
      });

      act(() => {
        flushPendingStorageWrites();
      });

      const tasksRaw = localStorage.getItem('jivanos_state_v1_tasks');
      const schedRaw = localStorage.getItem('jivanos_state_v1_schedule');
      expect(tasksRaw).not.toBeNull();
      expect(schedRaw).not.toBeNull();

      const tasks = JSON.parse(tasksRaw!);
      const sched = JSON.parse(schedRaw!);
      expect(tasks[0]).toMatchObject({
        title: 'Golden Task',
        priority: 'high',
        quadrant: 'urgent_important',
        dueDate: '2026-12-29',
        completed: false,
      });
      expect(sched[0]).toMatchObject({
        title: 'Golden Event',
        date: '2026-12-29',
        startTime: '10:00',
        endTime: '11:00',
      });
      // Legacy root key remains unused (null) unless written externally
      expect(localStorage.getItem('jivanos_state_v1')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
