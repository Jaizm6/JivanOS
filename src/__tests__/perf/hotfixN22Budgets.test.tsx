import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance as realPerf } from 'node:perf_hooks';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DerivedTaskIndex,
  MAX_RENDERED_SEARCH_ROWS,
  foldSearchText,
} from '../../data/derivedIndex';
import { matchesTaskSearch } from '../../utils/taskSearch';
import { centralScheduler } from '../../utils/centralScheduler';
import {
  WRITE_BEHIND_DEBOUNCE_MS,
  WRITE_BEHIND_MAX_WAIT_MS,
  mergeCollectionById,
  readStoredRevision,
} from '../../utils/writeBehindPersistence';
import {
  loadSessionSnapshot,
  parseCollectionsInChunks,
  saveSessionSnapshot,
} from '../../utils/sessionRestore';
import {
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
  scheduleStorageWrite,
} from '../../context/AppContext';
import {
  clearStorageWriteFailure,
  getStorageHealthState,
} from '../../utils/appSafety';
import { ClockCard } from '../../components/layout/ClockCard';
import { buildHotfixN22Dataset, N22_FROZEN_ANCHOR } from './hotfixN22Dataset';

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('HOTFIX N+22 — Speed, Indexes, Write-Behind, Idle & Budget Tests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(N22_FROZEN_ANCHOR);
    localStorage.clear();
    __resetStorageWriteCacheForTest();
    centralScheduler.resetForTest();
    setVisibility('visible');
  });

  afterEach(() => {
    centralScheduler.resetForTest();
    __resetStorageWriteCacheForTest();
    localStorage.clear();
    setVisibility('visible');
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('DerivedTaskIndex: incremental upsert/remove (< 2 ms), O(1) counts, NFD search & 200-row cap', () => {
    const ds = buildHotfixN22Dataset(N22_FROZEN_ANCHOR);
    const index = new DerivedTaskIndex();
    index.syncFromArray(ds.tasks);

    // Exact O(1) badge counter parity
    const counts = index.getCounts();
    const expectedDone = ds.tasks.filter((t) => !t.archived && (t.completed || t.status === 'done')).length;
    const expectedArchived = ds.tasks.filter((t) => Boolean(t.archived)).length;
    const expectedActive = ds.tasks.length - expectedDone - expectedArchived;
    expect(counts.total).toBe(ds.tasks.length);
    expect(counts.done).toBe(expectedDone);
    expect(counts.archived).toBe(expectedArchived);
    expect(counts.active).toBe(expectedActive);

    // NFD accent-stripped folding (café matches cafe, notes & source title indexed)
    const cafeTask = {
      ...ds.tasks[0],
      id: 'n22_nfd_probe',
      title: 'Meet at Café Lumière',
      notes: 'Bring résumé draft',
      source: {
        v: 1 as const,
        app: 'jivanlekh',
        kind: 'note',
        refId: 'note-1',
        title: 'Naïve Plan Notes',
        url: 'https://jivanlekh.github.io/#/note/note-1',
        idempotencyKey: 'key-1',
        linkedAt: '2026-12-29T09:00:00.000Z',
      },
    };
    const u0 = realPerf.now();
    index.upsert(cafeTask);
    const upsertMs = realPerf.now() - u0;
    expect(upsertMs).toBeLessThan(2);

    expect(foldSearchText('Café Résumé Naïve')).toBe('cafe resume naive');
    expect(matchesTaskSearch(cafeTask, 'cafe lumiere')).toBe(true);
    expect(matchesTaskSearch(cafeTask, 'resume draft')).toBe(true);
    expect(matchesTaskSearch(cafeTask, 'naive plan')).toBe(true);
    expect(index.search('cafe lumiere', MAX_RENDERED_SEARCH_ROWS).items.some((t) => t.id === 'n22_nfd_probe')).toBe(true);

    // Single-pass search with broad query caps returned rows at 200 while preserving true total count
    index.search('task', MAX_RENDERED_SEARCH_ROWS); // JIT warmup
    const searchTimes: number[] = [];
    let broad = index.search('task', MAX_RENDERED_SEARCH_ROWS);
    for (let i = 0; i < 5; i += 1) {
      const s0 = realPerf.now();
      broad = index.search('task', MAX_RENDERED_SEARCH_ROWS);
      searchTimes.push(realPerf.now() - s0);
    }
    searchTimes.sort((a, b) => a - b);
    const medianSearchMs = searchTimes[2];
    expect(broad.total).toBeGreaterThan(MAX_RENDERED_SEARCH_ROWS);
    expect(broad.items.length).toBe(MAX_RENDERED_SEARCH_ROWS);
    expect(medianSearchMs).toBeLessThan(16);

    // Incremental remove (< 2 ms)
    const r0 = realPerf.now();
    index.remove('n22_nfd_probe');
    const removeMs = realPerf.now() - r0;
    expect(removeMs).toBeLessThan(2);
    expect(index.search('cafe lumiere', MAX_RENDERED_SEARCH_ROWS).items.some((t) => t.id === 'n22_nfd_probe')).toBe(false);
  });

  it('write-behind persistence: 350ms debounce, 2s max-wait, quota failure keeps data, cross-tab revision merges', () => {
    const KEY = 'jivanos_state_v1_tasks_n22_test';
    const setItemSpy = vi.spyOn(window.localStorage, 'setItem');

    // Initialize key (skip mount write)
    scheduleStorageWrite(KEY, []);
    const editStart = realPerf.now();
    scheduleStorageWrite(KEY, [{ id: 'a', title: 'One', updatedAt: '2026-12-29T09:00:00.000Z' }]);
    const scheduleCallMs = realPerf.now() - editStart;
    expect(scheduleCallMs).toBeLessThan(5);

    // Debounce coalescing: keep editing every 250ms; max-wait (2000ms) forces flush
    for (let i = 1; i <= 7; i += 1) {
      vi.advanceTimersByTime(250);
      scheduleStorageWrite(KEY, [{ id: 'a', title: `Edit ${i}`, updatedAt: '2026-12-29T09:00:01.000Z' }]);
    }
    expect(setItemSpy.mock.calls.filter(([k]) => k === KEY).length).toBe(0);
    vi.advanceTimersByTime(WRITE_BEHIND_MAX_WAIT_MS - 1750 + 10);
    expect(setItemSpy.mock.calls.filter(([k]) => k === KEY).length).toBe(1);
    expect(readStoredRevision(KEY)).toBe(1);

    // Wait past quiet debounce with no further edits
    scheduleStorageWrite(KEY, [{ id: 'a', title: 'Final', updatedAt: '2026-12-29T09:00:02.000Z' }]);
    vi.advanceTimersByTime(WRITE_BEHIND_DEBOUNCE_MS + 10);
    expect(readStoredRevision(KEY)).toBe(2);

    // Cross-tab conflict: another tab writes revision 3 containing item 'remote'
    const remoteItems = [
      { id: 'a', title: 'Final', updatedAt: '2026-12-29T09:00:02.000Z' },
      { id: 'remote', title: 'From Other Tab', updatedAt: '2026-12-29T09:05:00.000Z' },
    ];
    localStorage.setItem(KEY, JSON.stringify(remoteItems));
    localStorage.setItem(`jivanos_rev_v1_${KEY}`, '3');
    window.dispatchEvent(new StorageEvent('storage', { key: `jivanos_rev_v1_${KEY}`, newValue: '3' }));

    // Local tab writes item 'local' — must MERGE, never overwrite 'remote'
    scheduleStorageWrite(KEY, [
      { id: 'a', title: 'Local Newer', updatedAt: '2026-12-29T09:06:00.000Z' },
      { id: 'local', title: 'From This Tab', updatedAt: '2026-12-29T09:06:00.000Z' },
    ]);
    flushPendingStorageWrites();
    const merged = JSON.parse(localStorage.getItem(KEY) || '[]');
    const mergedIds = merged.map((x: { id: string }) => x.id).sort();
    expect(mergedIds).toEqual(['a', 'local', 'remote']);
    expect(merged.find((x: { id: string }) => x.id === 'a').title).toBe('Local Newer');
    expect(readStoredRevision(KEY)).toBe(4);

    // Failing storage mock (quota error): keeps data in memory, reports visible failure, retries cleanly
    setItemSpy.mockImplementationOnce(() => {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    });
    const retryPayload = [{ id: 'safe', title: 'Never Lost', updatedAt: '2026-12-29T09:07:00.000Z' }];
    scheduleStorageWrite(KEY, retryPayload);
    flushPendingStorageWrites();
    expect(getStorageHealthState().failedKeys.includes(KEY)).toBe(true);

    // Once storage recovers, flushing writes the retained in-memory value and clears failure
    clearStorageWriteFailure(KEY);
    flushPendingStorageWrites();
    expect(JSON.parse(localStorage.getItem(KEY) || '[]').some((x: { id: string }) => x.id === 'safe')).toBe(true);

    // Direct merge helper sanity check
    const m = mergeCollectionById(
      [{ id: '1', updatedAt: '2026-12-29T10:00:00.000Z' }],
      [{ id: '1', updatedAt: '2026-12-29T11:00:00.000Z' }, { id: '2', updatedAt: '2026-12-29T09:00:00.000Z' }]
    );
    expect(m.merged.length).toBe(2);
    expect(m.remoteWins).toBe(1);
  });

  it('centralScheduler & ClockCard: 0 active timers while hidden, resume on visible', () => {
    let ticks = 0;
    const cancel = centralScheduler.scheduleInterval('test_job', () => { ticks += 1; }, 1000, { runOnResume: true });
    expect(centralScheduler.getActiveTimerCount()).toBe(1);
    vi.advanceTimersByTime(2100);
    expect(ticks).toBe(2);

    // Hide document -> 0 active timers, zero ticks while hidden
    setVisibility('hidden');
    expect(centralScheduler.getActiveTimerCount()).toBe(0);
    vi.advanceTimersByTime(10000);
    expect(ticks).toBe(2);

    // Visible again -> resumes and triggers runOnResume immediately
    setVisibility('visible');
    expect(centralScheduler.getActiveTimerCount()).toBe(1);
    expect(ticks).toBe(3);
    cancel();
    expect(centralScheduler.getActiveTimerCount()).toBe(0);

    // ClockCard pauses its own 1s tick interval while hidden
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const setIntervalSpy = vi.spyOn(window, 'setInterval');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(<ClockCard />);
    });
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    const intervalsStartedVisible = setIntervalSpy.mock.calls.length;
    expect(intervalsStartedVisible).toBeGreaterThanOrEqual(1);

    act(() => {
      setVisibility('hidden');
    });
    expect(clearIntervalSpy).toHaveBeenCalled();

    const callsBeforeHiddenAdvance = setIntervalSpy.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(setIntervalSpy.mock.calls.length).toBe(callsBeforeHiddenAdvance);
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('sessionRestore & parseCollectionsInChunks: restores lastTab/scroll and keeps parse blocks < 50 ms', async () => {
    saveSessionSnapshot({ lastTab: 'goals', scrollByTab: { goals: 240 } });
    const snap = loadSessionSnapshot();
    expect(snap.lastTab).toBe('goals');
    expect(snap.scrollByTab?.goals).toBe(240);

    const ds = buildHotfixN22Dataset(N22_FROZEN_ANCHOR);
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(ds.tasks));
    localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(ds.scheduleItems));

    const seen: string[] = [];
    const chunkPromise = parseCollectionsInChunks(
      ['jivanos_state_v1_tasks', 'jivanos_state_v1_schedule'],
      (key) => seen.push(key)
    );
    await vi.runAllTimersAsync();
    const res = await chunkPromise;
    expect(seen).toEqual(['jivanos_state_v1_tasks', 'jivanos_state_v1_schedule']);
    expect(res.keysParsed).toBe(2);
    expect(res.maxBlockMs).toBeLessThan(50);
  });

  it('production bundle excludes dev-only perf readout overlay', () => {
    const assetsDir = join(process.cwd(), 'dist', 'assets');
    if (!existsSync(assetsDir)) return;
    const jsFiles = readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThan(0);
    for (const file of jsFiles) {
      const content = readFileSync(join(assetsDir, file), 'utf8');
      expect(content).not.toContain('__N22_DEV_PERF_MARKER__');
      expect(content).not.toContain('DevPerfOverlay');
    }
  });
});
