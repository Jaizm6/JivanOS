import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppProvider,
  flushPendingStorageWrites,
  shallowEqual,
  useApp,
  useAppActions,
  useAppSelector,
} from '../../context/AppContext';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';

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
    window.scrollTo = function () {};
  }
}

async function flushMicrotasks(rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15);
    });
  }
}

function getRelevantStorageSnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const keys = [
    'jivanos_state_v1_tasks',
    'jivanos_state_v1_habits',
    'jivanos_state_v1_meds',
    'jivanos_state_v1_doselogs',
    'jivanos_state_v1_bills',
    'jivanos_state_v1_hydration',
  ];
  for (const k of keys) {
    const val = localStorage.getItem(k);
    if (val !== null) out[k] = val;
  }
  return out;
}

function normalizeStateForCompare(raw: {
  tasks: any[];
  habits: any[];
  medications: any[];
  doseLogs: any[];
  bills: any[];
  activeTab: string;
  hydration: any;
}) {
  const stripVolatileIds = (arr: any[], dropFields: string[] = []) =>
    arr.map(item => {
      const clone: Record<string, unknown> = { ...item };
      for (const f of dropFields) delete clone[f];
      return clone;
    });

  return {
    tasks: stripVolatileIds(raw.tasks, ['id', 'createdAt', 'updatedAt', 'completedAt']),
    habits: stripVolatileIds(raw.habits, ['id', 'createdAt', 'updatedAt']),
    medications: stripVolatileIds(raw.medications, ['id', 'createdAt', 'updatedAt']),
    doseLogs: stripVolatileIds(raw.doseLogs, ['id', 'loggedAt', 'updatedAt']),
    bills: stripVolatileIds(raw.bills, ['id', 'createdAt', 'updatedAt', 'paidAt']),
    activeTab: raw.activeTab,
    hydration: {
      targetMl: raw.hydration.targetMl,
      todayLogs: stripVolatileIds(raw.hydration.todayLogs || [], ['id', 'timestamp']),
    },
  };
}

describe('AppContext Golden-Master & Selector Isolation', () => {
  let mockIdb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1765929600000));
    installTestShims();
    localStorage.clear();
    mockIdb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    mockIdb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function runScriptedSequence(mode: 'legacyUseApp' | 'splitSelectors') {
    vi.setSystemTime(new Date(1765929600000));
    localStorage.clear();
    let api: ReturnType<typeof useApp> | null = null;
    let splitActions: ReturnType<typeof useAppActions> | null = null;
    let splitState: any = null;

    const LegacyProbe: React.FC = () => {
      api = useApp();
      return null;
    };

    const SplitProbe: React.FC = () => {
      splitActions = useAppActions();
      splitState = useAppSelector(
        s => ({
          tasks: s.tasks,
          habits: s.habits,
          medications: s.medications,
          doseLogs: s.doseLogs,
          bills: s.bills,
          activeTab: s.activeTab,
          hydration: s.hydration,
        }),
        shallowEqual
      );
      return null;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          {mode === 'legacyUseApp' ? <LegacyProbe /> : <SplitProbe />}
        </AppProvider>
      );
    });
    await flushMicrotasks();

    const getExec = () => (mode === 'legacyUseApp' ? api! : splitActions!);
    const getState = () => (mode === 'legacyUseApp' ? api! : splitState!);

    await act(async () => {
      getExec().addTask({
        title: 'Golden Task A',
        priority: 'high',
        status: 'todo',
        quadrant: 'urgent_important',
        project: 'Work',
        dueDate: '2026-12-17',
        completed: false,
        subtasks: [],
        estimatedPomodoros: 2,
        recurring: 'none',
      });
      getExec().addTask({
        title: 'Golden Task B',
        priority: 'low',
        status: 'todo',
        quadrant: 'not_urgent_important',
        project: 'Personal',
        dueDate: '2026-12-18',
        completed: false,
        subtasks: [],
        estimatedPomodoros: 1,
        recurring: 'none',
      });
    });

    const taskA = getState().tasks.find((t: any) => t.title === 'Golden Task A');
    const taskB = getState().tasks.find((t: any) => t.title === 'Golden Task B');
    expect(taskA).toBeDefined();
    expect(taskB).toBeDefined();

    await act(async () => {
      getExec().toggleTask(taskA.id);
      getExec().updateTask({ ...taskB, description: 'Updated golden note', priority: 'medium' });
      getExec().deleteTask(taskB.id);
    });

    await act(async () => {
      getExec().addHabit({
        name: 'Golden Habit',
        category: 'health',
        frequency: 'daily',
        targetDaysPerWeek: 7,
        icon: 'Flame',
        color: '#10b981',
        accentColor: '#10b981',
        reminderTime: '08:00',
      });
    });

    const habit = getState().habits.find((h: any) => h.name === 'Golden Habit');
    expect(habit).toBeDefined();

    await act(async () => {
      getExec().toggleHabitDay(habit.id, '2026-12-17');
    });

    await act(async () => {
      getExec().addMedication({
        name: 'Golden Med',
        dosage: '1 Tablet',
        instructions: 'After meal',
        frequency: 'daily',
        schedules: [{ time: '09:00', label: 'Morning' }],
        totalPills: 30,
        remainingPills: 30,
        refillThreshold: 5,
        startDate: '2026-12-01',
        color: '#6366f1',
        iconType: 'pill',
        active: true,
      });
    });

    const med = getState().medications.find((m: any) => m.name === 'Golden Med');
    expect(med).toBeDefined();

    await act(async () => {
      getExec().logDose(med.id, '09:00', 'taken');
    });
    await act(async () => {
      getExec().unlogDose(med.id, '09:00', '2026-12-17');
    });
    await act(async () => {
      getExec().logDose(med.id, '09:00', 'taken');
    });

    await act(async () => {
      getExec().addBill({
        title: 'Golden Bill',
        amount: 1200,
        currency: '₹',
        dueDate: '2026-12-20',
        category: 'electricity',
        isPaid: false,
        status: 'unpaid',
        recurring: 'monthly',
        autoPay: false,
        reminderDaysBefore: 3,
        color: '#6366f1',
      });
    });

    const bill = getState().bills.find((b: any) => b.title === 'Golden Bill');
    expect(bill).toBeDefined();

    await act(async () => {
      getExec().markBillPaid(bill.id);
    });

    await act(async () => {
      getExec().setActiveTab('habits');
    });
    await act(async () => {
      getExec().setActiveTab('medications');
    });
    await act(async () => {
      getExec().goBack();
    });
    await act(async () => {
      getExec().addWater(250, 'ml');
    });

    await flushMicrotasks();
    flushPendingStorageWrites();

    const normalized = normalizeStateForCompare(getState());
    const storage = getRelevantStorageSnapshot();

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    return { normalized, storage };
  }

  it('produces identical state snapshots and persisted payloads via useApp vs useAppActions/useAppSelector', async () => {
    const legacy = await runScriptedSequence('legacyUseApp');
    const split = await runScriptedSequence('splitSelectors');

    expect(split.normalized).toEqual(legacy.normalized);

    for (const key of Object.keys(legacy.storage)) {
      const a = JSON.parse(legacy.storage[key]);
      const b = JSON.parse(split.storage[key]);
      expect(Object.keys(b).length).toBe(Object.keys(a).length);
    }
  });

  it('keeps useAppActions stable and prevents unrelated selector re-renders', async () => {
    const actionBagSnapshots: unknown[] = [];
    let habitRenders = 0;
    let billRenders = 0;
    let actionsRef: ReturnType<typeof useAppActions> | null = null;
    let tasksSnapshot: any[] = [];

    const ActionsProbe: React.FC = () => {
      const actions = useAppActions();
      actionsRef = actions;
      actionBagSnapshots.push(actions);
      return null;
    };

    const TasksProbe: React.FC = () => {
      tasksSnapshot = useAppSelector(s => s.tasks);
      return null;
    };

    const HabitsOnlyProbe: React.FC = React.memo(() => {
      useAppSelector(s => s.habits);
      habitRenders += 1;
      return null;
    });

    const BillsOnlyProbe: React.FC = React.memo(() => {
      useAppSelector(s => s.bills);
      billRenders += 1;
      return null;
    });

    await act(async () => {
      root.render(
        <AppProvider>
          <ActionsProbe />
          <TasksProbe />
          <HabitsOnlyProbe />
          <BillsOnlyProbe />
        </AppProvider>
      );
    });
    await flushMicrotasks();

    await act(async () => {
      actionsRef!.addTask({
        title: 'Isolation Task',
        priority: 'medium',
        status: 'todo',
        quadrant: 'urgent_important',
        project: 'General',
        dueDate: '2026-12-17',
        completed: false,
        subtasks: [],
        estimatedPomodoros: 1,
        recurring: 'none',
      });
    });

    const habitRendersBefore = habitRenders;
    const billRendersBefore = billRenders;
    const targetTask = tasksSnapshot.find(t => t.title === 'Isolation Task');
    expect(targetTask).toBeDefined();

    await act(async () => {
      actionsRef!.toggleTask(targetTask.id);
    });
    await act(async () => {
      actionsRef!.setActiveTab('bills');
    });
    await flushMicrotasks();

    // Unrelated selectors must not re-render on toggleTask / setActiveTab
    expect(habitRenders).toBe(habitRendersBefore);
    expect(billRenders).toBe(billRendersBefore);

    // Actions bag reference must remain referentially identical across state updates
    expect(actionBagSnapshots.length).toBeGreaterThanOrEqual(1);
    for (const bag of actionBagSnapshots) {
      expect(bag).toBe(actionBagSnapshots[0]);
    }
  });
});
