import { performance as realPerf } from 'node:perf_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchesTaskSearch } from '../../utils/taskSearch';
import { sortTasksByDoPlanPassSkip } from '../../utils/taskSorter';
import { buildHotfixN22Dataset, N22_FROZEN_ANCHOR } from './hotfixN22Dataset';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

describe('HOTFIX N+22 — 5,000-Task Seeded Benchmark Harness (Median of 5)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(N22_FROZEN_ANCHOR);
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('measures baseline/after metrics across 5 deterministic runs', () => {
    const ds = buildHotfixN22Dataset(N22_FROZEN_ANCHOR);
    const todayStr = '2026-12-29';

    // Pre-serialize storage keys
    const tasksJson = JSON.stringify(ds.tasks);
    const schedJson = JSON.stringify(ds.scheduleItems);
    const combinedObj = {
      tasks: ds.tasks,
      scheduleItems: ds.scheduleItems,
      habits: ds.habits,
      bills: ds.bills,
      medications: ds.medications,
    };
    const combinedJson = JSON.stringify(combinedObj);
    localStorage.setItem('jivanos_state_v1_tasks', tasksJson);
    localStorage.setItem('jivanos_state_v1_schedule', schedJson);

    const parseRuns: number[] = [];
    const searchRuns: number[] = [];
    const filterSortGroupRuns: number[] = [];
    const editRuns: number[] = [];
    const writeTasksRuns: number[] = [];
    const writeSchedRuns: number[] = [];
    const writeCombinedRuns: number[] = [];

    for (let r = 0; r < 5; r += 1) {
      // (a)/(b) longest single parse block during startup
      const p0 = realPerf.now();
      JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]');
      JSON.parse(localStorage.getItem('jivanos_state_v1_schedule') || '[]');
      parseRuns.push(realPerf.now() - p0);

      // (c) search per keystroke across 5,000 tasks
      const s0 = realPerf.now();
      const hits = ds.tasks.filter((t) => matchesTaskSearch(t, 'roadmap'));
      searchRuns.push(realPerf.now() - s0);
      expect(hits.length).toBeGreaterThan(0);

      // (d) filter / sort / group main list view
      const f0 = realPerf.now();
      const active = ds.tasks.filter((t) => !t.archived && !t.completed && (!t.dueDate || t.dueDate <= todayStr));
      const sorted = sortTasksByDoPlanPassSkip(active);
      const grouped = new Map<string, number>();
      for (const t of sorted) {
        const q = t.quadrant || 'neither';
        grouped.set(q, (grouped.get(q) || 0) + 1);
      }
      filterSortGroupRuns.push(realPerf.now() - f0);
      expect(grouped.size).toBeGreaterThan(0);

      // (e) add / edit / complete one task end-to-end (in-memory)
      const e0 = realPerf.now();
      const next = [...ds.tasks];
      next[0] = { ...next[0], completed: true, status: 'done', title: `${next[0].title}!` };
      editRuns.push(realPerf.now() - e0);

      // (f) persistence write cost per key (JSON.stringify + setItem)
      const wt0 = realPerf.now();
      localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(ds.tasks));
      writeTasksRuns.push(realPerf.now() - wt0);

      const ws0 = realPerf.now();
      localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(ds.scheduleItems));
      writeSchedRuns.push(realPerf.now() - ws0);

      const wc0 = realPerf.now();
      localStorage.setItem('jivanos_state_v1', JSON.stringify(combinedObj));
      writeCombinedRuns.push(realPerf.now() - wc0);
      localStorage.removeItem('jivanos_state_v1');
    }

    const heapMB =
      typeof process !== 'undefined' && process.memoryUsage
        ? process.memoryUsage().heapUsed / (1024 * 1024)
        : 0;

    console.log(
      '[N22_METRICS]',
      JSON.stringify({
        parseMs: Number(median(parseRuns).toFixed(2)),
        searchMs: Number(median(searchRuns).toFixed(2)),
        filterSortGroupMs: Number(median(filterSortGroupRuns).toFixed(2)),
        editMs: Number(median(editRuns).toFixed(2)),
        writeTasksMs: Number(median(writeTasksRuns).toFixed(2)),
        writeTasksBytes: tasksJson.length,
        writeSchedMs: Number(median(writeSchedRuns).toFixed(2)),
        writeSchedBytes: schedJson.length,
        writeCombinedMs: Number(median(writeCombinedRuns).toFixed(2)),
        writeCombinedBytes: combinedJson.length,
        heapUsedMB: Number(heapMB.toFixed(1)),
      })
    );

    expect(median(searchRuns)).toBeLessThan(100);
  });
});
