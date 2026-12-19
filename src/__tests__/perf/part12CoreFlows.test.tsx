import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppProvider,
  flushPendingStorageWrites,
  useApp,
} from '../../context/AppContext';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import {
  DEFAULT_JOPLIN_SYNC_SETTINGS,
  executeDriveSync,
  mergeSyncPayloads,
} from '../../utils/joplinSyncEngine';
import {
  INSTALLED_VERSION_STORAGE_KEY,
  SCHEMA_VERSION_STORAGE_KEY,
  runStartupDataSafety,
} from '../../utils/dataMigrations';
import { getAllSnapshotsSummary } from '../../utils/localBackupEngine';
import {
  MULTI_DAY_REMINDER_HORIZON_DAYS,
  formatLocalDateStr,
  generateUpcomingReminders,
} from '../../utils/reminderScheduler';

function installTestShims() {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  if (!window.scrollTo) {
    window.scrollTo = () => {};
  }
}

async function flushMicrotasks(rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  }
}

function addLocalDays(base: Date, delta: number): string {
  return formatLocalDateStr(new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta));
}

describe('PART 12 — Core Flows Integration Suite', () => {
  let mockIdb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;
  let apiRef: { current: ReturnType<typeof useApp> | null };
  const originalFetch = globalThis.fetch;

  const FIXED_NOW = new Date(2026, 11, 19, 8, 0, 0, 0); // Dec 19, 2026 08:00 local

  beforeEach(() => {
    installTestShims();
    localStorage.clear();
    mockIdb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    apiRef = { current: null };
    vi.spyOn(Date, 'now').mockImplementation(() => FIXED_NOW.getTime());
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    mockIdb.uninstall();
    localStorage.clear();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  async function mountProvider() {
    const Harness: React.FC = () => {
      apiRef.current = useApp();
      return null;
    };
    await act(async () => {
      root.render(
        <AppProvider>
          <Harness />
        </AppProvider>
      );
    });
    await flushMicrotasks();
    if (!apiRef.current) {
      throw new Error('AppProvider did not expose context');
    }
    return apiRef;
  }

  it('runs core CRUD, Eisenhower move, 3-day habit, med doses, bill paid, goal, timeline, and backup round-trip', async () => {
    const ref = await mountProvider();
    const todayStr = formatLocalDateStr(FIXED_NOW);
    const yesterdayStr = addLocalDays(FIXED_NOW, -1);
    const twoDaysAgoStr = addLocalDays(FIXED_NOW, -2);

    // 1. Create / complete / delete a task + move a second task in Eisenhower
    let createdTaskId = '';
    let eisenhowerTaskId = '';
    await act(async () => {
      const t1 = ref.current!.addTask({
        title: 'Core QA Task',
        priority: 'high',
        quadrant: 'urgent_important',
        status: 'todo',
        completed: false,
        dueDate: todayStr,
        dueTime: '10:30',
        reminderType: 'notification',
      } as any);
      createdTaskId = t1.id;

      const t2 = ref.current!.addTask({
        title: 'Quadrant Move Task',
        priority: 'medium',
        quadrant: 'not_urgent_not_important',
        status: 'todo',
        completed: false,
      } as any);
      eisenhowerTaskId = t2.id;
    });
    await flushMicrotasks();

    expect(ref.current!.tasks.some(t => t.id === createdTaskId && !t.completed)).toBe(true);

    await act(async () => {
      ref.current!.toggleTask(createdTaskId, { skipUndoSnackbar: true, skipSound: true });
    });
    await flushMicrotasks();
    expect(ref.current!.tasks.find(t => t.id === createdTaskId)?.completed).toBe(true);

    // Move task in Eisenhower from Q4 (not_urgent_not_important) -> Q1 (urgent_important)
    const beforeMove = ref.current!.tasks.find(t => t.id === eisenhowerTaskId)!;
    await act(async () => {
      ref.current!.updateTask({
        ...beforeMove,
        quadrant: 'urgent_important',
        priority: 'high',
      });
    });
    await flushMicrotasks();
    const afterMove = ref.current!.tasks.find(t => t.id === eisenhowerTaskId)!;
    expect(afterMove.quadrant).toBe('urgent_important');

    // Delete first task
    await act(async () => {
      ref.current!.deleteTask(createdTaskId);
    });
    await flushMicrotasks();
    expect(ref.current!.tasks.some(t => t.id === createdTaskId)).toBe(false);

    // 2. Add a habit and complete it for 3 consecutive days
    let habitId = '';
    await act(async () => {
      const h = ref.current!.addHabit({
        name: 'Morning Walk',
        icon: '🏃',
        category: 'health',
        color: '#10b981',
        frequency: 'daily',
        targetDaysPerWeek: 7,
        reminderTime: '07:30',
        reminderType: 'notification',
      } as any);
      habitId = h.id;
    });
    await flushMicrotasks();

    await act(async () => {
      ref.current!.toggleHabitDay(habitId, twoDaysAgoStr, { skipUndoSnackbar: true, skipSound: true });
      ref.current!.toggleHabitDay(habitId, yesterdayStr, { skipUndoSnackbar: true, skipSound: true });
      ref.current!.toggleHabitDay(habitId, todayStr, { skipUndoSnackbar: true, skipSound: true });
    });
    await flushMicrotasks();

    const habit = ref.current!.habits.find(h => h.id === habitId)!;
    expect(habit.completionHistory[twoDaysAgoStr]).toBe(true);
    expect(habit.completionHistory[yesterdayStr]).toBe(true);
    expect(habit.completionHistory[todayStr]).toBe(true);
    expect(habit.currentStreak).toBeGreaterThanOrEqual(3);

    // 3. Add a medication and log taken / skipped
    await act(async () => {
      ref.current!.addMedication({
        name: 'Vitamin D3',
        dosage: '1000 IU',
        frequency: 'twice_daily',
        schedules: [
          { time: '09:00', label: 'Morning', reminderType: 'notification' },
          { time: '21:00', label: 'Night', reminderType: 'notification' },
        ],
        pillsRemaining: 30,
        startDate: todayStr,
        reminderType: 'notification',
      } as any);
    });
    await flushMicrotasks();
    const med = ref.current!.medications.find(m => m.name === 'Vitamin D3')!;
    expect(med).toBeTruthy();

    await act(async () => {
      ref.current!.logDose(med.id, '09:00', 'taken');
      ref.current!.logDose(med.id, '21:00', 'skipped');
    });
    await flushMicrotasks();
    const logsForMed = ref.current!.doseLogs.filter(l => l.medicationId === med.id);
    expect(logsForMed.some(l => l.scheduledTime === '09:00' && l.status === 'taken')).toBe(true);
    expect(logsForMed.some(l => l.scheduledTime === '21:00' && l.status === 'skipped')).toBe(true);

    // 4. Add a bill and mark paid
    await act(async () => {
      ref.current!.addBill({
        title: 'Fiber Internet',
        amount: 999,
        currency: 'INR',
        category: 'internet',
        dueDate: addLocalDays(FIXED_NOW, 3),
        recurring: 'monthly',
        autoPay: false,
        isPaid: false,
        reminderDaysBefore: 2,
        color: '#55789b',
      } as any);
    });
    await flushMicrotasks();
    const bill = ref.current!.bills.find(b => b.title === 'Fiber Internet')!;
    expect(bill).toBeTruthy();
    await act(async () => {
      ref.current!.markBillPaid(bill.id, 999);
    });
    await flushMicrotasks();
    const paidBill = ref.current!.bills.find(b => b.id === bill.id)!;
    expect(paidBill.isPaid).toBe(true);
    expect(paidBill.paidDate).toBeTruthy();

    // 5. Create a goal
    let goalId = '';
    await act(async () => {
      const g = ref.current!.addGoal({
        title: 'Run 100 km',
        category: 'health',
        targetDate: addLocalDays(FIXED_NOW, 30),
        progress: 20,
        status: 'on_track',
        milestones: [],
        color: '#177e65',
      } as any);
      goalId = g.id;
    });
    await flushMicrotasks();
    expect(ref.current!.goals.some(g => g.id === goalId && g.title === 'Run 100 km')).toBe(true);

    // 6. Add a Timeline item
    await act(async () => {
      ref.current!.addScheduleItem({
        title: 'Deep Work Block',
        date: todayStr,
        startTime: '14:00',
        endTime: '15:30',
        color: '#55789b',
        reminderType: 'notification',
        completed: false,
      } as any);
    });
    await flushMicrotasks();
    expect(ref.current!.scheduleItems.some(s => s.title === 'Deep Work Block' && s.date === todayStr)).toBe(true);

    // 7. Backup export + import round-trip preserves state and strips appLock credentials
    await act(async () => {
      await ref.current!.updateAppLock({ isEnabled: true, passcode: '4826' });
    });
    await flushMicrotasks();

    const exportedJson = ref.current!.exportEncryptedJSON();
    const exportedParsed = JSON.parse(exportedJson);
    expect(exportedParsed.appLock?.passcode).toBeUndefined();
    expect(exportedParsed.appLock?.pinHash).toBeUndefined();
    expect(exportedParsed.appLock?.pinSalt).toBeUndefined();

    const expectedTaskTitles = ref.current!.tasks.map(t => t.title).sort();
    const expectedHabitNames = ref.current!.habits.map(h => h.name).sort();
    const expectedGoalTitles = ref.current!.goals.map(g => g.title).sort();
    const expectedSchedTitles = ref.current!.scheduleItems.map(s => s.title).sort();

    // Mutate state then restore from exported backup
    await act(async () => {
      ref.current!.deleteTask(eisenhowerTaskId);
    });
    await flushMicrotasks();
    expect(ref.current!.tasks.some(t => t.id === eisenhowerTaskId)).toBe(false);

    let importOk = false;
    await act(async () => {
      importOk = ref.current!.replaceAllAppDataFromBackup(exportedJson);
    });
    await flushMicrotasks();
    flushPendingStorageWrites();

    expect(importOk).toBe(true);
    expect(ref.current!.tasks.map(t => t.title).sort()).toEqual(expectedTaskTitles);
    expect(ref.current!.habits.map(h => h.name).sort()).toEqual(expectedHabitNames);
    expect(ref.current!.goals.map(g => g.title).sort()).toEqual(expectedGoalTitles);
    expect(ref.current!.scheduleItems.map(s => s.title).sort()).toEqual(expectedSchedTitles);
    expect(ref.current!.bills.find(b => b.id === bill.id)?.isPaid).toBe(true);
    expect(ref.current!.doseLogs.filter(l => l.medicationId === med.id)).toHaveLength(2);
  });

  it('merges sync payloads (push/pull/conflict/tombstone) and executes mocked provider sync', async () => {
    const localPayload = {
      exportedAt: '2026-12-19T08:00:00.000Z',
      tasks: [
        { id: 't_shared', title: 'Local newer title', updatedAt: '2026-12-19T08:00:00.000Z', completed: false },
        { id: 't_local_only', title: 'Local only', updatedAt: '2026-12-19T07:00:00.000Z', completed: false },
      ],
      deletedIds: ['t_deleted_locally'],
      routines: [
        { id: 'r1', title: 'Morning', items: [{ id: 'ri1', title: 'Stretch' }] },
      ],
    };

    const remotePayload = {
      exportedAt: '2026-12-19T07:30:00.000Z',
      tasks: [
        { id: 't_shared', title: 'Remote stale title', updatedAt: '2026-12-19T07:00:00.000Z', completed: false },
        { id: 't_remote_only', title: 'Remote only', updatedAt: '2026-12-19T07:30:00.000Z', completed: false },
        { id: 't_deleted_locally', title: 'Should stay deleted', updatedAt: '2026-12-19T06:00:00.000Z', completed: false },
      ],
      deletedIds: ['t_deleted_remotely'],
      routines: [
        { id: 'r1', title: 'Morning', items: [] },
      ],
    };

    const merged = mergeSyncPayloads(localPayload, remotePayload);
    const taskIds = (merged.tasks || []).map((t: any) => t.id);

    // Conflict resolves by newest updatedAt
    expect(merged.tasks.find((t: any) => t.id === 't_shared')?.title).toBe('Local newer title');
    // Push + pull items coexist
    expect(taskIds).toContain('t_local_only');
    expect(taskIds).toContain('t_remote_only');
    // Tombstones are preserved
    expect(taskIds).not.toContain('t_deleted_locally');
    expect(merged.deletedIds).toContain('t_deleted_locally');
    expect(merged.deletedIds).toContain('t_deleted_remotely');

    // Mocked WebDAV provider round-trip (GET remote -> merge -> PUT merged)
    let uploadedBody = '';
    let importedMerged = '';
    let statusChanges: string[] = [];
    let lastSyncSaved = '';
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'GET') {
        return new Response(JSON.stringify(remotePayload), { status: 200 });
      }
      if (method === 'PUT') {
        uploadedBody = String(init?.body || '');
        return new Response('', { status: 201 });
      }
      return new Response('', { status: 200 });
    }) as any;

    const settings = JSON.parse(JSON.stringify(DEFAULT_JOPLIN_SYNC_SETTINGS));
    settings.primaryTarget = 'webdav';
    settings.drives.webdav.enabled = true;
    settings.drives.webdav.serverUrl = 'https://dav.example.com/jivanos';
    settings.drives.webdav.username = 'tester';
    settings.drives.webdav.password = 'secret';

    const result = await executeDriveSync({
      joplinSyncSettings: settings,
      specificDriveId: 'webdav',
      compilePayload: () => JSON.stringify(localPayload),
      importBackupJSON: (jsonStr: string) => {
        importedMerged = jsonStr;
        return true;
      },
      setIsApplyingRemoteSync: () => {},
      updateDriveConfig: () => {},
      setSyncStatus: (st) => {
        statusChanges.push(st);
      },
      setLastSyncTime: (ts) => {
        lastSyncSaved = ts;
      },
      persistLastSyncTime: () => {},
    });

    expect(result.success).toBe(true);
    expect(statusChanges).toContain('synced');
    expect(lastSyncSaved.length).toBeGreaterThan(0);
    expect(importedMerged.length).toBeGreaterThan(0);
    expect(uploadedBody.length).toBeGreaterThan(0);
    const pushed = JSON.parse(uploadedBody);
    expect(pushed.tasks.some((t: any) => t.id === 't_local_only')).toBe(true);
    expect(pushed.tasks.some((t: any) => t.id === 't_remote_only')).toBe(true);
    expect(pushed.tasks.some((t: any) => t.id === 't_deleted_locally')).toBe(false);
  });

  it('simulates app update from old version storage fixture with pre-update snapshot and identical state', async () => {
    const legacyTasks = [{ id: 'old_t1', title: 'Survive upgrade', completed: false }];
    const legacyBills = [{ id: 'old_b1', title: 'Rent', amount: 15000, isPaid: false }];
    localStorage.setItem(INSTALLED_VERSION_STORAGE_KEY, '3.0.0+legacy');
    localStorage.setItem(SCHEMA_VERSION_STORAGE_KEY, '1');
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(legacyTasks));
    localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(legacyBills));

    const res = await runStartupDataSafety({
      buildVersion: '4.5.0+qa',
      migrations: [],
      targetSchemaVersion: 1,
    });

    expect(res.ok).toBe(true);
    expect(res.didUpgradeVersion).toBe(true);
    expect(res.snapshotTaken).toBe(true);
    expect(localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY)).toBe('4.5.0+qa');
    expect(JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]')).toEqual(legacyTasks);
    expect(JSON.parse(localStorage.getItem('jivanos_state_v1_bills') || '[]')).toEqual(legacyBills);

    const summary = await getAllSnapshotsSummary();
    expect(summary.preUpdateCount).toBe(1);
  });

  it('generates 14-day upcoming reminders across tasks, habits, meds, and bills', () => {
    const todayStr = formatLocalDateStr(FIXED_NOW);
    const tomorrowStr = addLocalDays(FIXED_NOW, 1);

    const upcoming = generateUpcomingReminders({
      now: FIXED_NOW,
      horizonDays: MULTI_DAY_REMINDER_HORIZON_DAYS,
      tasks: [
        {
          id: 'task_r1',
          title: 'Submit Report',
          completed: false,
          archived: false,
          dueDate: tomorrowStr,
          dueTime: '11:00',
          reminderType: 'notification',
        } as any,
      ],
      medications: [
        {
          id: 'med_r1',
          name: 'Omega 3',
          dosage: '1 cap',
          active: true,
          frequency: 'daily',
          schedules: [{ time: '09:30', label: 'Morning', reminderType: 'notification' }],
          startDate: todayStr,
          reminderType: 'notification',
          repeatUntilTaken: true,
          repeatIntervalMinutes: 5,
        } as any,
      ],
      doseLogs: [],
      habits: [
        {
          id: 'hab_r1',
          name: 'Read 20 pages',
          frequency: 'daily',
          reminderTime: '20:00',
          reminderType: 'notification',
          completionHistory: {},
        } as any,
      ],
      routines: [],
      scheduleItems: [],
      bills: [
        {
          id: 'bill_r1',
          title: 'Electricity',
          amount: 1200,
          currency: 'INR',
          dueDate: addLocalDays(FIXED_NOW, 5),
          reminderDaysBefore: 2,
          isPaid: false,
          reminderType: 'notification',
          reminderTime: '09:00',
        } as any,
      ],
    });

    const medReminders = upcoming.filter(r => r.category === 'medication' && !r.id.includes('_again'));
    const habitReminders = upcoming.filter(r => r.category === 'habit');
    const taskReminders = upcoming.filter(r => r.category === 'task');
    const billReminders = upcoming.filter(r => r.category === 'bill');
    const repeatReminders = upcoming.filter(r => r.id.includes('_again'));

    expect(medReminders).toHaveLength(14);
    expect(habitReminders).toHaveLength(14);
    expect(taskReminders.length).toBeGreaterThanOrEqual(1);
    expect(billReminders.length).toBeGreaterThanOrEqual(1);
    // 3 follow-up repeat reminders per unlogged med dose over 14 days
    expect(repeatReminders).toHaveLength(42);
  });
});
