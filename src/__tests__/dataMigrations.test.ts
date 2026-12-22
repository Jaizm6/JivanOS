import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INSTALLED_VERSION_STORAGE_KEY,
  SCHEMA_VERSION_STORAGE_KEY,
  runStartupDataSafety,
} from '../utils/dataMigrations';
import { getAllSnapshotsSummary } from '../utils/localBackupEngine';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';

describe('dataMigrations (runStartupDataSafety)', () => {
  let idb: MockIndexedDbControls;

  beforeEach(() => {
    localStorage.clear();
    idb = installMockIndexedDb();
  });

  afterEach(() => {
    idb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
  });

  it('takes a pre-update IndexedDB snapshot before upgrading build version and bumps version keys on success', async () => {
    localStorage.setItem(INSTALLED_VERSION_STORAGE_KEY, '3.0.0+old');
    localStorage.setItem(SCHEMA_VERSION_STORAGE_KEY, '1');
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([{ id: 't1', title: 'Keep me' }]));

    const res = await runStartupDataSafety({
      buildVersion: '3.1.0+test',
      migrations: [],
      targetSchemaVersion: 1,
    });

    expect(res.ok).toBe(true);
    expect(res.snapshotTaken).toBe(true);
    expect(res.didUpgradeVersion).toBe(true);
    expect(localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY)).toBe('3.1.0+test');
    expect(localStorage.getItem(SCHEMA_VERSION_STORAGE_KEY)).toBe('1');

    const summary = await getAllSnapshotsSummary();
    expect(summary.preUpdateCount).toBe(1);
  });

  it('rolls back localStorage snapshot and does NOT bump version when a migration throws', async () => {
    localStorage.setItem(INSTALLED_VERSION_STORAGE_KEY, '3.0.0+prev');
    localStorage.setItem(SCHEMA_VERSION_STORAGE_KEY, '1');
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([{ id: 't1', title: 'Original' }]));

    const res = await runStartupDataSafety({
      buildVersion: '3.1.0+next',
      targetSchemaVersion: 2,
      migrations: [
        {
          fromVersion: 1,
          toVersion: 2,
          name: 'failing-migration',
          run: () => {
            localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([{ id: 't1', title: 'Corrupted mid-migration' }]));
            throw new Error('Simulated migration crash');
          },
        },
      ],
    });

    expect(res.ok).toBe(false);
    expect(res.snapshotTaken).toBe(true);
    expect(res.didUpgradeVersion).toBe(false);
    expect(res.error).toContain('Simulated migration crash');

    // Original data restored and version NOT bumped
    expect(localStorage.getItem('jivanos_state_v1_tasks')).toBe(
      JSON.stringify([{ id: 't1', title: 'Original' }])
    );
    expect(localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY)).toBe('3.0.0+prev');
    expect(localStorage.getItem(SCHEMA_VERSION_STORAGE_KEY)).toBe('1');
  });

  it('rejects with timeout when IndexedDB hangs and respects AbortSignal without bumping version', async () => {
    localStorage.setItem(INSTALLED_VERSION_STORAGE_KEY, '3.0.0+prev');
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([{ id: 't1', title: 'Safe' }]));

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    idb.setHangOpen(true);

    const promise = runStartupDataSafety({
      buildVersion: '3.1.0+hang',
      migrations: [],
    });

    // Advance past 3000ms IDB_OPEN_TIMEOUT_MS
    await vi.advanceTimersByTimeAsync(3200);
    const res = await promise;

    expect(res.ok).toBe(false);
    expect(res.snapshotTaken).toBe(false);
    expect(res.error).toMatch(/timed out/i);
    expect(localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY)).toBe('3.0.0+prev');

    vi.useRealTimers();
    idb.setHangOpen(false);

    // AbortSignal abort path
    const controller = new AbortController();
    controller.abort();
    const aborted = await runStartupDataSafety({
      signal: controller.signal,
      buildVersion: '3.1.0+aborted',
      migrations: [],
    });

    expect(aborted.ok).toBe(false);
    expect(aborted.error).toMatch(/aborted/i);
    expect(localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY)).toBe('3.0.0+prev');
  });
});
