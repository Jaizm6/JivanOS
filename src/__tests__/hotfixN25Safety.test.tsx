import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppProvider,
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
  useAppActions,
  useAppSelector,
} from '../context/AppContext';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { SafetyBanners } from '../components/common/SafetyBanners';
import {
  SAFE_MODE_STORAGE_KEY,
  SAFE_MODE_THRESHOLD,
  STARTUP_CRASH_COUNT_KEY,
  applyPendingSwUpdate,
  appendSafetyLog,
  buildRecoverableExportJson,
  checkStorageQuota,
  clearSafetyLog,
  clearStorageWriteFailure,
  exitSafeMode,
  getSafetyLog,
  getStartupIntegrityReport,
  getStorageHealthState,
  isKeyWriteBlocked,
  isQuotaExceededError,
  isSafeModeActive,
  markStartupHealthy,
  recordStartupAttempt,
  reportStorageWriteFailure,
  requestPersistentStorageOnce,
  resetSafetyStateForTest,
  runStartupIntegrityCheck,
  setPendingSwUpdate,
  startFreshPreservingRecoveryCopies,
} from '../utils/appSafety';
import {
  MAX_AUTO_DAILY_SNAPSHOTS,
  getNewestValidAutoSafetySnapshot,
  listAutoSafetySnapshots,
  restorePreUpdateSnapshot,
  saveDailySafetySnapshotIfNeeded,
  validateBackupPayload,
} from '../utils/localBackupEngine';
import {
  hydrateBillsFromStorage,
  hydrateHabitsFromStorage,
  hydrateHydrationFromStorage,
  hydrateTasksFromStorage,
} from '../utils/appHydration';
import { runStartupDataSafety } from '../utils/dataMigrations';
import {
  createTaskFromExternal,
  encodeExternalCreatePayload,
  openExternalSourceUrl,
  parseExternalCreateUrl,
} from '../utils/externalIntake';
import {
  SOURCE_KEY_NOT_FOUND_TOAST,
  buildNotificationPayload,
  parseDeepLinkUrl,
  resolveNotificationTarget,
} from '../utils/notificationDeepLink';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';

describe('HOTFIX N+25 — Stability & Data Safety (JivanOS)', () => {
  let idb: MockIndexedDbControls;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0, 0));
    localStorage.clear();
    __resetStorageWriteCacheForTest();
    resetSafetyStateForTest();
    clearSafetyLog();
    idb = installMockIndexedDb();
  });

  afterEach(() => {
    idb.uninstall();
    vi.useRealTimers();
    vi.restoreAllMocks();
    __resetStorageWriteCacheForTest();
    resetSafetyStateForTest();
  });

  describe('1. Startup integrity check & non-destructive recovery', () => {
    it('copies corrupt JSON and wrong shapes to <key>_recovery_<ts>, blocks writes, and preserves recovery on Start fresh', () => {
      const brokenTasksRaw = '{not valid json[';
      const wrongShapeBillsRaw = JSON.stringify({ not: 'an-array' });
      localStorage.setItem('jivanos_state_v1_tasks', brokenTasksRaw);
      localStorage.setItem('jivanos_state_v1_bills', wrongShapeBillsRaw);
      localStorage.setItem('jivanos_schema_version', 'abc');

      const nowMs = Date.now();
      const report = runStartupIntegrityCheck(nowMs);

      expect(report.hasCorruption).toBe(true);
      expect(report.schemaValid).toBe(false);
      expect(report.corruptEntries).toHaveLength(2);
      expect(isKeyWriteBlocked('jivanos_state_v1_tasks')).toBe(true);
      expect(isKeyWriteBlocked('jivanos_state_v1_bills')).toBe(true);

      // Original corrupt keys untouched AND exact recovery copies created
      expect(localStorage.getItem('jivanos_state_v1_tasks')).toBe(brokenTasksRaw);
      expect(localStorage.getItem(`jivanos_state_v1_tasks_recovery_${nowMs}`)).toBe(brokenTasksRaw);
      expect(localStorage.getItem(`jivanos_state_v1_bills_recovery_${nowMs}`)).toBe(wrongShapeBillsRaw);
      expect(localStorage.getItem(`jivanos_schema_version_recovery_${nowMs}`)).toBe('abc');

      const exportObj = JSON.parse(buildRecoverableExportJson());
      expect(exportObj.recoveryCopies[`jivanos_state_v1_tasks_recovery_${nowMs}`]).toBe(brokenTasksRaw);

      // Start fresh removes broken active key but KEEPS recovery copy intact
      startFreshPreservingRecoveryCopies();
      expect(getStartupIntegrityReport().hasCorruption).toBe(false);
      expect(isKeyWriteBlocked('jivanos_state_v1_tasks')).toBe(false);
      expect(localStorage.getItem('jivanos_state_v1_tasks')).toBeNull();
      expect(localStorage.getItem(`jivanos_state_v1_tasks_recovery_${nowMs}`)).toBe(brokenTasksRaw);
    });

    it('renders SafetyBanners with the three required recovery buttons and restores from latest backup', async () => {
      localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([{ id: 'snap_t1', title: 'Saved Task' }]));
      await saveDailySafetySnapshotIfNeeded(new Date(2026, 11, 28, 8, 0, 0));

      // Simulate corruption after snapshot
      localStorage.setItem('jivanos_state_v1_tasks', 'CORRUPT!');
      runStartupIntegrityCheck(Date.now());

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root: Root = createRoot(container);
      const onFlush = vi.fn();
      const onReload = vi.fn();

      try {
        await act(async () => {
          root.render(<SafetyBanners onFlushUnsaved={onFlush} onReloadState={onReload} />);
        });

        const text = container.textContent || '';
        expect(text).toContain('Restore latest backup');
        expect(text).toContain("Export what's recoverable");
        expect(text).toContain('Start fresh');

        const restoreBtn = Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Restore latest backup')
        )!;
        await act(async () => {
          restoreBtn.click();
          await Promise.resolve();
        });

        expect(JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]')[0].title).toBe(
          'Saved Task'
        );
        expect(onReload).toHaveBeenCalledTimes(1);
        expect(getStartupIntegrityReport().hasCorruption).toBe(false);
      } finally {
        await act(async () => root.unmount());
        container.remove();
      }
    });
  });

  describe('2. Automatic safety snapshots (1/day, keep newest 7, restore round trip)', () => {
    it('creates one snapshot per day, rotates cleanly to 7, and restores exact data', async () => {
      expect(MAX_AUTO_DAILY_SNAPSHOTS).toBe(7);

      for (let day = 1; day <= 9; day += 1) {
        const dt = new Date(2026, 11, day, 10, 0, 0);
        localStorage.setItem(
          'jivanos_state_v1_tasks',
          JSON.stringify([{ id: `day_${day}`, title: `Task Day ${day}` }])
        );
        const first = await saveDailySafetySnapshotIfNeeded(dt);
        expect(first).not.toBeNull();
        // Second call on the same day must be a no-op
        const second = await saveDailySafetySnapshotIfNeeded(dt);
        expect(second).toBeNull();
      }

      const list = await listAutoSafetySnapshots();
      expect(list).toHaveLength(7);

      const newest = await getNewestValidAutoSafetySnapshot();
      expect(newest).not.toBeNull();
      expect(newest!.label).toContain('2026-12-09');

      // Overwrite live data and restore from automatic snapshot
      localStorage.setItem('jivanos_state_v1_tasks', '[]');
      restorePreUpdateSnapshot(newest!);
      const restored = JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]');
      expect(restored[0].title).toBe('Task Day 9');
    });
  });

  describe('3. Crash containment & safe mode', () => {
    it('renders ErrorBoundary fallback with Reload and Export my data and logs sanitized error', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const Boom: React.FC = () => {
        throw new Error('Test render boom');
      };

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root: Root = createRoot(container);

      try {
        await act(async () => {
          root.render(
            <ErrorBoundary fallbackTitle="Something went wrong on this screen">
              <Boom />
            </ErrorBoundary>
          );
        });

        expect(container.textContent).toContain('Something went wrong on this screen');
        const buttons = Array.from(container.querySelectorAll('button')).map((b) =>
          b.textContent?.trim()
        );
        expect(buttons.some((t) => t === 'Reload')).toBe(true);
        expect(buttons.some((t) => t === 'Export my data')).toBe(true);

        const logs = getSafetyLog();
        expect(logs.some((l) => l.level === 'error')).toBe(true);
      } finally {
        await act(async () => root.unmount());
        container.remove();
        consoleErrorSpy.mockRestore();
      }
    });

    it('enters safe mode after 3 consecutive startup crashes and exits on confirmation', () => {
      expect(SAFE_MODE_THRESHOLD).toBe(3);
      expect(recordStartupAttempt().safeMode).toBe(false);
      expect(recordStartupAttempt().safeMode).toBe(false);
      expect(recordStartupAttempt().safeMode).toBe(true);
      expect(isSafeModeActive()).toBe(true);
      expect(localStorage.getItem(SAFE_MODE_STORAGE_KEY)).toBeTruthy();

      exitSafeMode();
      expect(isSafeModeActive()).toBe(false);
      expect(localStorage.getItem(STARTUP_CRASH_COUNT_KEY)).toBe('0');

      recordStartupAttempt();
      markStartupHealthy();
      expect(localStorage.getItem(STARTUP_CRASH_COUNT_KEY)).toBe('0');
    });
  });

  describe('4. Storage health & quota warnings', () => {
    it('detects quota errors, warns at 80% quota, clears on retry success, and calls persist once', async () => {
      expect(isQuotaExceededError({ name: 'QuotaExceededError' })).toBe(true);
      expect(isQuotaExceededError({ name: 'TypeError', message: 'oops' })).toBe(false);

      reportStorageWriteFailure('jivanos_state_v1_tasks', { name: 'QuotaExceededError' });
      expect(getStorageHealthState().quotaExceeded).toBe(true);
      expect(getStorageHealthState().failedKeys).toContain('jivanos_state_v1_tasks');
      expect(getStorageHealthState().lastError).toMatch(/storage is full/i);

      clearStorageWriteFailure('jivanos_state_v1_tasks');
      expect(getStorageHealthState().failedKeys).toHaveLength(0);
      expect(getStorageHealthState().quotaExceeded).toBe(false);

      const persistMock = vi.fn().mockResolvedValue(true);
      const estimateMock = vi.fn().mockResolvedValue({ usage: 850, quota: 1000 });
      vi.stubGlobal('navigator', {
        ...navigator,
        storage: { persist: persistMock, estimate: estimateMock },
      });

      const health = await checkStorageQuota();
      expect(health.isNearQuota).toBe(true);
      expect(health.quotaRatio).toBeCloseTo(0.85, 2);

      await requestPersistentStorageOnce();
      await requestPersistentStorageOnce();
      expect(persistMock).toHaveBeenCalledTimes(1);
      appendSafetyLog('info', 'test_note', 'line1\nline2');
      expect(getSafetyLog().at(-1)?.message).toBe('line1 line2');
    });
  });

  describe('5. Safe Service Worker updates', () => {
    it('keeps SW install non-disruptive, supports SKIP_WAITING, and flushes unsaved edits before applying update', () => {
      const swPath = path.resolve(process.cwd(), 'public/sw.js');
      const swSrc = fs.readFileSync(swPath, 'utf8');

      const installBlock = swSrc.slice(
        swSrc.indexOf("self.addEventListener('install'"),
        swSrc.indexOf("self.addEventListener('activate'")
      );
      expect(installBlock).toContain('IS_DISABLED_ORIGIN');
      expect(installBlock).toContain('SKIP_WAITING');
      expect(swSrc).toContain("msg.type === 'SKIP_WAITING'");
      expect(swSrc).toContain('keys.filter(k => k !== CACHE_NAME)');

      const callOrder: string[] = [];
      const postMessage = vi.fn(() => callOrder.push('postMessage'));
      setPendingSwUpdate({ waiting: { postMessage } } as unknown as ServiceWorkerRegistration);

      const applied = applyPendingSwUpdate(() => callOrder.push('flush'));
      expect(applied).toBe(true);
      expect(callOrder).toEqual(['flush', 'postMessage']);
      expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });
  });

  describe('6. Cross-app safety', () => {
    it('handles empty, unsafe, throwing, and offline external links safely without throwing', () => {
      expect(openExternalSourceUrl({ app: 'jivanlekh', url: '' }).ok).toBe(false);
      expect(openExternalSourceUrl({ app: 'jivanlekh', url: 'javascript:alert(1)' }).ok).toBe(false);
      expect(
        openExternalSourceUrl(
          { app: 'jivanlekh', url: 'https://jivanlekh.github.io/n/1' },
          {
            opener: () => {
              throw new Error('no handler');
            },
          }
        )
      ).toEqual({ ok: false, message: "Can't open JivanLekh" });

      vi.stubGlobal('navigator', { ...navigator, onLine: false });
      expect(
        openExternalSourceUrl({ app: 'jivanlekh', url: 'https://jivanlekh.github.io/n/1' })
      ).toEqual({ ok: false, message: "Offline — can't open JivanLekh" });

      // Malformed incoming links are safely rejected/ignored
      expect(parseExternalCreateUrl('?create=%%%not-base64%%%')?.ok).toBe(false);
      expect(parseExternalCreateUrl('?create=')?.ok).toBe(false);
      expect(parseDeepLinkUrl('?open=unknown_type:123')).toBeNull();
      expect(parseDeepLinkUrl('?open=source:invalid%20space%20key')).toBeNull();
    });
  });

  describe('7. Core smoke flows, deep-link routing, source intake, and 3+ legacy schema upgrades', () => {
    it('executes core JivanOS flows, export/import round trip, external intake, and source not-found toast', async () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root: Root = createRoot(container);

      let actions!: ReturnType<typeof useAppActions>;
      let stateSnap!: {
        tasks: ReturnType<typeof useAppSelector<any>>;
        scheduleItems: ReturnType<typeof useAppSelector<any>>;
        habits: ReturnType<typeof useAppSelector<any>>;
        bills: ReturnType<typeof useAppSelector<any>>;
        doseLogs: ReturnType<typeof useAppSelector<any>>;
        medications: ReturnType<typeof useAppSelector<any>>;
        goals: ReturnType<typeof useAppSelector<any>>;
      };

      const Probe = () => {
        actions = useAppActions();
        stateSnap = {
          tasks: useAppSelector((s) => s.tasks),
          scheduleItems: useAppSelector((s) => s.scheduleItems),
          habits: useAppSelector((s) => s.habits),
          bills: useAppSelector((s) => s.bills),
          doseLogs: useAppSelector((s) => s.doseLogs),
          medications: useAppSelector((s) => s.medications),
          goals: useAppSelector((s) => s.goals),
        };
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

        let createdTaskId = '';
        await act(async () => {
          const t = actions.addTask({
            title: 'Smoke Task',
            priority: 'high',
            status: 'todo',
            quadrant: 'urgent_important',
            dueDate: '2026-12-29',
            completed: false,
            subtasks: [{ id: 'sub_1', title: 'Step A', completed: false }],
            estimatedPomodoros: 1,
            recurring: 'daily',
          });
          createdTaskId = t.id;
        });

        // Edit + add & tick subtask + complete task
        await act(async () => {
          const existing = stateSnap.tasks.find((x: any) => x.id === createdTaskId);
          actions.updateTask({
            ...existing,
            title: 'Smoke Task Edited',
            subtasks: [
              { id: 'sub_1', title: 'Step A', completed: true },
              { id: 'sub_2', title: 'Step B', completed: true },
            ],
            completed: true,
            status: 'done',
          });

          actions.addScheduleItem({
            title: 'Planning Block',
            date: '2026-12-29',
            startTime: '11:00',
            endTime: '12:00',
            category: 'work',
            priority: 'medium',
            completed: false,
          });

          actions.addHabit({
            name: 'Journal',
            category: 'mindset',
            frequency: 'daily',
            currentStreak: 0,
            bestStreak: 0,
            completionHistory: {},
          } as any);

          actions.addBill({
            name: 'Power',
            amount: 1200,
            currency: '₹',
            dueDate: '2026-12-30',
            category: 'utility',
            isPaid: false,
            recurrence: 'monthly',
          } as any);

          actions.addMedication({
            name: 'Magnesium',
            dosage: '1 tab',
            unit: 'tab',
            schedules: [{ id: 'd1', time: '21:00', label: 'Night' }],
            remainingPills: 20,
            lowStockThreshold: 5,
            active: true,
          } as any);
        });

        // Tick habit, mark bill paid, log med dose
        await act(async () => {
          const habit = stateSnap.habits[0];
          const bill = stateSnap.bills[0];
          const med = stateSnap.medications[0];
          actions.toggleHabitDay(habit.id, '2026-12-29');
          actions.markBillPaid(bill.id);
          actions.logDose(med.id, '21:00', 'taken');
        });

        expect(stateSnap.tasks[0].title).toBe('Smoke Task Edited');
        expect(stateSnap.tasks[0].completed).toBe(true);
        expect(stateSnap.tasks[0].recurring).toBe('daily');
        expect(stateSnap.tasks[0].subtasks.every((s: any) => s.completed)).toBe(true);
        expect(stateSnap.scheduleItems[0].startTime).toBe('11:00');
        expect(stateSnap.scheduleItems[0].endTime).toBe('12:00');
        expect(stateSnap.habits[0].completionHistory['2026-12-29']).toBe(true);
        expect(stateSnap.bills[0].isPaid).toBe(true);
        expect(stateSnap.doseLogs.length).toBeGreaterThanOrEqual(1);

        // External ?create= source-link intake
        const encoded = encodeExternalCreatePayload({
          v: 1,
          idempotencyKey: 'jivanlekh:note-1:blk-1',
          title: 'Linked Task from Note',
          source: {
            v: 1,
            app: 'jivanlekh',
            kind: 'note',
            refId: 'note-1',
            subRefId: 'blk-1',
            title: 'Weekly Review',
            url: 'https://jivanlekh.github.io/?note=note-1',
          },
        });
        const parsedIntake = parseExternalCreateUrl(`?create=${encoded}`);
        expect(parsedIntake?.ok).toBe(true);
        if (parsedIntake && parsedIntake.ok) {
          await act(async () => {
            const res = createTaskFromExternal(parsedIntake.value.payload, {
              tasks: stateSnap.tasks,
              scheduleItems: stateSnap.scheduleItems,
              addTask: actions.addTask,
              updateTask: actions.updateTask,
              addScheduleItem: actions.addScheduleItem,
              updateScheduleItem: actions.updateScheduleItem,
            });
            expect(res.ok).toBe(true);
          });
        }

        // Notification payload build + deep-link router per type
        const routingData = {
          tasks: stateSnap.tasks,
          scheduleItems: stateSnap.scheduleItems,
          habits: stateSnap.habits,
          medications: stateSnap.medications,
          bills: stateSnap.bills,
          goals: stateSnap.goals,
        };
        const cases: Array<[string, string, string]> = [
          ['task', stateSnap.tasks[0].id, 'tasks'],
          ['schedule', stateSnap.scheduleItems[0].id, 'planner'],
          ['habit', stateSnap.habits[0].id, 'habits'],
          ['medication', stateSnap.medications[0].id, 'medications'],
          ['bill', stateSnap.bills[0].id, 'bills'],
          ['focus', 'timer', 'focus'],
          ['water', 'hydrate', 'habits'],
          ['quote', 'daily', 'quotes'],
        ];
        for (const [type, id, expectedTab] of cases) {
          const payload = buildNotificationPayload({ type, id });
          const target = resolveNotificationTarget(payload, routingData);
          expect(target?.tab).toBe(expectedTab);
        }

        // ?open=source: missing key shows not-found toast
        const missingSource = resolveNotificationTarget(
          { v: 1, type: 'source', id: 'jivanlekh:missing:999' },
          routingData
        );
        expect(missingSource?.toastMessage).toBe(SOURCE_KEY_NOT_FOUND_TOAST);

        // Export / import round trip
        act(() => {
          flushPendingStorageWrites();
        });
        const exportedJson = actions.exportEncryptedJSON();
        const validation = validateBackupPayload(exportedJson);
        expect(validation.valid).toBe(true);

        await act(async () => {
          const imported = actions.replaceAllAppDataFromBackup(exportedJson);
          expect(imported).toBe(true);
        });
        expect(stateSnap.tasks.some((t: any) => t.title === 'Smoke Task Edited')).toBe(true);
        expect(stateSnap.tasks.some((t: any) => t.title === 'Linked Task from Note')).toBe(true);
      } finally {
        await act(async () => root.unmount());
        container.remove();
      }
    });

    it('loads 3 older schema version fixtures without losing user data', async () => {
      // Fixture 1 (v0): legacy task using `checklist` instead of `subtasks`
      localStorage.setItem(
        'jivanos_state_v1_tasks',
        JSON.stringify([
          {
            id: 'legacy_v0_1',
            title: 'Old Task Format',
            completed: false,
            checklist: [{ id: 'c1', title: 'Legacy sub', completed: true }],
          },
        ])
      );
      const tasks = hydrateTasksFromStorage(localStorage, 'jivanos_state_v1');
      expect(tasks[0].title).toBe('Old Task Format');
      expect(tasks[0].subtasks).toEqual([{ id: 'c1', title: 'Legacy sub', completed: true }]);

      // Fixture 2 (v0.5): legacy bill currency '$' + legacy 'Morning Hydration' habit name
      localStorage.setItem(
        'jivanos_state_v1_bills',
        JSON.stringify([{ id: 'b_old', name: 'Fiber', amount: 500, currency: '$', isPaid: false }])
      );
      localStorage.setItem(
        'jivanos_state_v1_habits',
        JSON.stringify([
          {
            id: 'h_old',
            name: 'Morning Hydration',
            category: 'health',
            completionHistory: { '2026-12-28': true },
          },
        ])
      );
      const bills = hydrateBillsFromStorage(localStorage, 'jivanos_state_v1');
      expect(bills[0].currency).toBe('₹');
      expect(bills[0].amount).toBe(500);
      const habits = hydrateHabitsFromStorage(localStorage, 'jivanos_state_v1');
      expect(habits[0].name).toBe('Drink Water');
      expect(habits[0].completionHistory['2026-12-28']).toBe(true);

      // Fixture 3 (v0.9): legacy sync settings v2 key + hydration targetMl=2500 with existing logs
      const v2Settings = JSON.stringify({ activeProvider: 'webdav', autoSync: true });
      localStorage.setItem('jivanos_unified_sync_settings_v2', v2Settings);
      localStorage.setItem('jivanos_installed_app_version', '4.4.0+old');
      localStorage.setItem(
        'jivanos_state_v1_hydration',
        JSON.stringify({ targetMl: 2500, todayLogs: [{ id: 'w1', amountMl: 500, time: '08:00' }] })
      );

      const migrationResult = await runStartupDataSafety({ buildVersion: '4.5.0+new' });
      expect(migrationResult.ok).toBe(true);
      expect(migrationResult.snapshotTaken).toBe(true);
      expect(localStorage.getItem('jivanos_unified_sync_settings_v1')).toBe(v2Settings);
      expect(localStorage.getItem('jivanos_unified_sync_settings_v2')).toBe(v2Settings);

      const hydration = hydrateHydrationFromStorage(localStorage, 'jivanos_state_v1');
      expect(hydration.targetMl).toBe(3000);
      expect(hydration.todayLogs).toHaveLength(1);
      expect(hydration.todayLogs[0].amountMl).toBe(500);
    });
  });
});
