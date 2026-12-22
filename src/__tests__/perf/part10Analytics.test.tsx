import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildBillsMetric,
  buildFocusMetric,
  buildHabitsMetric,
  buildHydrationMetric,
  buildMedicationsMetric,
  buildTasksMetric,
  NOT_ENOUGH_DATA_MESSAGE,
} from '../../utils/analyticsData';
import {
  HYDRATION_HISTORY_STORAGE_KEY,
  loadHydrationHistory,
  recordHydrationDailyTotal,
} from '../../utils/hydrationHistory';
import { resetJankDetection, setUiModePreference, syncUiModeToDOM } from '../../ui/uiMode';
import { formatLocalDate } from '../../utils/date';
import { AnalyticsView } from '../../components/analytics/AnalyticsView';
import { AnalyticsSnapshotWidget } from '../../components/dashboard/widgets/AnalyticsSnapshotWidget';
import type { Bill, DoseLog, Habit, HydrationState, PomodoroSession, TaskItem } from '../../types';

const TODAY = '2026-12-18';
const FIXED_NOW = new Date(2026, 11, 18, 12, 0, 0, 0);
const TODAY_LIVE = formatLocalDate(FIXED_NOW);

function daysBefore(baseStr: string, offset: number): string {
  const [y, m, d] = baseStr.split('-').map(Number);
  return formatLocalDate(new Date(y, m - 1, d - offset));
}

let mockState: Record<string, any>;
const mockActions = {
  setActiveTab: vi.fn(),
};

vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext'
  );
  return {
    ...actual,
    useApp: () => ({ ...mockState, ...mockActions }),
    useAppSelector: (selector: (s: Record<string, any>) => unknown) => selector(mockState),
    useAppActions: () => mockActions,
  };
});

function makeTask(id: string, dateStr: string, completed = true): TaskItem {
  return {
    id,
    title: `Task ${id}`,
    priority: 'medium',
    status: completed ? 'done' : 'todo',
    quadrant: 'urgent_important',
    dueDate: dateStr,
    completed,
    completedAt: completed ? `${dateStr}T10:00:00.000Z` : undefined,
    subtasks: [],
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
  };
}

function makeHabit(id: string, history: Record<string, boolean>): Habit {
  return {
    id,
    name: `Habit ${id}`,
    category: 'health',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 0,
    bestStreak: 0,
    completionHistory: history,
    color: '#4f46e5',
    createdAt: '2025-01-01',
  };
}

function makeDoseLog(id: string, dateStr: string, status: 'taken' | 'skipped' | 'snoozed'): DoseLog {
  return {
    id,
    medicationId: 'med-1',
    medicationName: 'Vitamin D3',
    scheduledTime: '08:00',
    loggedAt: `${dateStr}T08:15:00`,
    status,
  };
}

function makePomodoro(id: string, dateStr: string, minutes: number, mode: 'work' | 'break' = 'work'): PomodoroSession {
  return {
    id,
    taskTitle: 'Deep work',
    durationMinutes: minutes,
    mode,
    completedAt: `${dateStr}T11:00:00`,
  };
}

function makeBill(overrides: Partial<Bill>): Bill {
  return {
    id: 'b-1',
    title: 'Internet',
    category: 'internet',
    amount: 1000,
    currency: '₹',
    dueDate: TODAY,
    recurring: 'monthly',
    autoPay: false,
    isPaid: false,
    reminderDaysBefore: 3,
    paymentHistory: [],
    color: '#6366f1',
    ...overrides,
  };
}

function fmtINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

describe('Part 10 — Hydration History Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('uses additive key jivanos_state_v1_hydration_history and never invents past days', () => {
    expect(HYDRATION_HISTORY_STORAGE_KEY).toBe('jivanos_state_v1_hydration_history');
    expect(loadHydrationHistory()).toEqual({});

    // Should not record a 0ml entry for an untouched day
    recordHydrationDailyTotal(TODAY, 0);
    expect(localStorage.getItem(HYDRATION_HISTORY_STORAGE_KEY)).toBeNull();

    // Records real daily total
    recordHydrationDailyTotal(TODAY, 1500);
    expect(loadHydrationHistory()).toEqual({ [TODAY]: 1500 });

    // Updates existing day cleanly including down to 0 if logs were cleared
    recordHydrationDailyTotal(TODAY, 0);
    expect(loadHydrationHistory()).toEqual({ [TODAY]: 0 });

    // Never invents prior days
    expect(Object.keys(loadHydrationHistory())).toEqual([TODAY]);
  });
});

describe('Part 10 — Real-Data Analytics Aggregations', () => {
  it('empty fixture: reports honest empty state with zero invented numbers', () => {
    const emptyHydration: HydrationState = {
      targetMl: 3000,
      preferredUnit: 'ml',
      todayLogs: [],
      reminderIntervalHours: 2,
      reminderEnabled: false,
    };

    const metrics = [
      buildTasksMetric([], 'week', TODAY),
      buildHabitsMetric([], 'week', TODAY),
      buildMedicationsMetric([], 'week', TODAY),
      buildFocusMetric([], 'week', TODAY),
      buildBillsMetric([], 'week', fmtINR, TODAY),
      buildHydrationMetric(emptyHydration, {}, 'week', TODAY),
    ];

    for (const m of metrics) {
      expect(m.hasEnoughData).toBe(false);
      expect(m.valueLabel).toBe('—');
      expect(m.emptyMessage).toBe(NOT_ENOUGH_DATA_MESSAGE);
      expect(m.bestDay).toBeNull();
      expect(m.worstDay).toBeNull();
      expect(m.dailyBreakdown).toHaveLength(0);
    }
  });

  it('1-day fixture: computes exact values; hydration without prior history stays "Not enough data yet"', () => {
    const tasks = [
      makeTask('t1', TODAY, true),
      makeTask('t2', TODAY, true),
      makeTask('t3', TODAY, false),
    ];
    const habits = [makeHabit('h1', { [TODAY]: true })];
    const doseLogs = [
      makeDoseLog('d1', TODAY, 'taken'),
      makeDoseLog('d2', TODAY, 'skipped'),
      makeDoseLog('d3', TODAY, 'snoozed'), // excluded from outcome ratio
    ];
    const pomoLogs = [
      makePomodoro('p1', TODAY, 25, 'work'),
      makePomodoro('p2', TODAY, 5, 'break'), // excluded
    ];
    const bills = [
      makeBill({
        id: 'b1',
        amount: 1200,
        isPaid: true,
        paidDate: TODAY,
        paymentHistory: [{ id: 'pay1', amount: 1200, paidAt: `${TODAY}T09:00:00` }],
      }),
    ];
    const hydrationTodayOnly: HydrationState = {
      targetMl: 3000,
      preferredUnit: 'ml',
      todayLogs: [{ id: 'w1', amount: 750, unit: 'ml', amountMl: 750, timestamp: '09:00' }],
      reminderIntervalHours: 2,
      reminderEnabled: false,
    };

    const tasksM = buildTasksMetric(tasks, 'week', TODAY);
    expect(tasksM.hasEnoughData).toBe(true);
    expect(tasksM.total).toBe(2);
    expect(tasksM.bestDay?.dateStr).toBe(TODAY);

    const habitsM = buildHabitsMetric(habits, 'week', TODAY);
    expect(habitsM.hasEnoughData).toBe(true);
    expect(habitsM.total).toBe(1);

    const medsM = buildMedicationsMetric(doseLogs, 'week', TODAY);
    expect(medsM.hasEnoughData).toBe(true);
    expect(medsM.valueLabel).toBe('50%');
    expect(medsM.total).toBe(1);

    const focusM = buildFocusMetric(pomoLogs, 'week', TODAY);
    expect(focusM.hasEnoughData).toBe(true);
    expect(focusM.total).toBe(25);

    const billsM = buildBillsMetric(bills, 'week', fmtINR, TODAY);
    expect(billsM.hasEnoughData).toBe(true);
    expect(billsM.total).toBe(1200); // not double-counted with paidDate

    const hydTodayOnly = buildHydrationMetric(hydrationTodayOnly, {}, 'week', TODAY);
    expect(hydTodayOnly.hasEnoughData).toBe(false);
    expect(hydTodayOnly.subtitle).toContain(NOT_ENOUGH_DATA_MESSAGE);

    const yesterday = daysBefore(TODAY, 1);
    const hydWithPrior = buildHydrationMetric(hydrationTodayOnly, { [yesterday]: 2200 }, 'week', TODAY);
    expect(hydWithPrior.hasEnoughData).toBe(true);
    expect(hydWithPrior.recordedDays).toBe(2);
    expect(hydWithPrior.bestDay?.dateStr).toBe(yesterday);
    expect(hydWithPrior.worstDay?.dateStr).toBe(TODAY);
  });

  it('1-year fixture: aggregates 365 days into 12 monthly chart buckets with accurate best/worst days', () => {
    const tasks: TaskItem[] = [];
    const habitHistory: Record<string, boolean> = {};
    const doseLogs: DoseLog[] = [];
    const pomoLogs: PomodoroSession[] = [];
    const bills: Bill[] = [];
    const hydHistory: Record<string, number> = {};

    for (let i = 0; i < 365; i++) {
      const d = daysBefore(TODAY, i);
      tasks.push(makeTask(`ty_${i}`, d, true));
      habitHistory[d] = i < 300;
      doseLogs.push(makeDoseLog(`dy_${i}`, d, i < 300 ? 'taken' : 'skipped'));
      pomoLogs.push(makePomodoro(`py_${i}`, d, i === 10 ? 90 : 25, 'work'));
      hydHistory[d] = i === 5 ? 3500 : i === 20 ? 800 : 2000;
      if (i === 0 || i === 100) {
        bills.push(makeBill({ id: `by_${i}`, amount: 500, isPaid: true, paidDate: d }));
      }
    }

    const tasksYear = buildTasksMetric(tasks, 'year', TODAY);
    expect(tasksYear.points).toHaveLength(12);
    expect(tasksYear.total).toBe(365);
    expect(tasksYear.recordedDays).toBe(365);

    const habitsYear = buildHabitsMetric([makeHabit('hy', habitHistory)], 'year', TODAY);
    expect(habitsYear.points).toHaveLength(12);
    expect(habitsYear.total).toBe(300);

    const medsYear = buildMedicationsMetric(doseLogs, 'year', TODAY);
    expect(medsYear.points).toHaveLength(12);
    expect(medsYear.valueLabel).toBe(`${Math.round((300 / 365) * 100)}%`);

    const focusYear = buildFocusMetric(pomoLogs, 'year', TODAY);
    expect(focusYear.bestDay?.value).toBe(90);
    expect(focusYear.worstDay?.value).toBe(25);
    expect(focusYear.total).toBe(364 * 25 + 90);

    const billsYear = buildBillsMetric(bills, 'year', fmtINR, TODAY);
    expect(billsYear.total).toBe(1000);
    expect(billsYear.recordedDays).toBe(2);

    const hydYear = buildHydrationMetric(
      { targetMl: 3000, preferredUnit: 'ml', todayLogs: [], reminderIntervalHours: 2, reminderEnabled: false },
      hydHistory,
      'year',
      TODAY
    );
    expect(hydYear.hasEnoughData).toBe(true);
    expect(hydYear.points).toHaveLength(12);
    expect(hydYear.bestDay?.value).toBe(3500);
    expect(hydYear.worstDay?.value).toBe(800);
  });
});

describe('Part 10 — Source Audit (No Invented Data, No Gradients/Glows)', () => {
  const files = [
    'src/utils/analyticsData.ts',
    'src/components/analytics/AnalyticsView.tsx',
    'src/components/dashboard/widgets/AnalyticsSnapshotWidget.tsx',
  ];

  it('contains no Math.random, modulo series, SVG gradients, or glow classes', () => {
    for (const relPath of files) {
      const src = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(src, `${relPath} must not use Math.random`).not.toMatch(/Math\.random/);
      expect(src, `${relPath} must not use modulo trend formulas`).not.toMatch(/[a-zA-Z0-9_)\]]\s*%\s+[a-zA-Z0-9_(]/);
      expect(src, `${relPath} must not use SVG gradients`).not.toMatch(/<linearGradient|<radialGradient|bg-gradient-/);
      expect(src, `${relPath} must not use glow effects`).not.toMatch(/jivan-glass-glow|drop-shadow|shadow-lg/);
    }
  });
});

describe('Part 10 — AnalyticsView & Widget Render Smoke Tests', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    resetJankDetection();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    const yesterday = daysBefore(TODAY_LIVE, 1);
    localStorage.setItem(
      HYDRATION_HISTORY_STORAGE_KEY,
      JSON.stringify({ [yesterday]: 2100 })
    );

    mockState = {
      tasks: [
        makeTask('rt1', TODAY_LIVE, true),
        makeTask('rt2', yesterday, true),
      ],
      habits: [makeHabit('rh1', { [TODAY_LIVE]: true, [yesterday]: true })],
      doseLogs: [
        makeDoseLog('rd1', TODAY_LIVE, 'taken'),
        makeDoseLog('rd2', yesterday, 'skipped'),
      ],
      pomodoroLogs: [makePomodoro('rp1', TODAY_LIVE, 30, 'work')],
      bills: [makeBill({ id: 'rb1', amount: 750, isPaid: true, paidDate: TODAY_LIVE })],
      hydration: {
        targetMl: 3000,
        preferredUnit: 'ml',
        todayLogs: [{ id: 'rw1', amount: 1200, unit: 'ml', amountMl: 1200, timestamp: '10:00' }],
        reminderIntervalHours: 2,
        reminderEnabled: false,
      },
      currencySymbol: '₹',
      formatCurrency: fmtINR,
    };
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.useRealTimers();
  });

  it('renders max 6 cards in funky mode, switches Week/Month/Year, and opens detail sheet on tap', async () => {
    setUiModePreference('funky');
    syncUiModeToDOM();

    await act(async () => {
      root.render(<AnalyticsView />);
    });

    const cards = container.querySelectorAll('[data-analytics-card]');
    expect(cards.length).toBeLessThanOrEqual(6);
    expect(cards.length).toBe(6);

    // Switch to Month then Year
    await act(async () => {
      (container.querySelector('#btn-range-month') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('last 30 days');

    await act(async () => {
      (container.querySelector('#btn-range-year') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('last 365 days');

    // Tap Tasks card to open detail sheet
    await act(async () => {
      (container.querySelector('[data-analytics-card="tasks"]') as HTMLButtonElement).click();
    });

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('Best day');
    expect(dialog?.textContent).toContain('Lowest day');
    expect(dialog?.textContent).toContain('Daily breakdown');

    await act(async () => {
      (dialog?.querySelector('button[aria-label="Close detail sheet"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('renders statically in minimal mode with no chart animation classes', async () => {
    setUiModePreference('minimal');
    syncUiModeToDOM();

    await act(async () => {
      root.render(<AnalyticsView />);
    });

    expect(container.querySelector('[data-analytics-view]')?.getAttribute('data-ui-mode')).toBe('minimal');
    expect(container.querySelectorAll('.ui-analytics-bar--animate').length).toBe(0);
    expect(container.querySelectorAll('.ui-analytics-line--animate').length).toBe(0);
  });

  it('AnalyticsSnapshotWidget displays honest real metrics and empty state', async () => {
    setUiModePreference('funky');
    syncUiModeToDOM();

    await act(async () => {
      root.render(<AnalyticsSnapshotWidget />);
    });

    expect(container.textContent).toContain('50%');
    expect(container.textContent).not.toContain('95.2%');
    expect(container.textContent).not.toContain('38 Tasks');

    mockState = { ...mockState, tasks: [], doseLogs: [] };
    await act(async () => {
      root.render(<AnalyticsSnapshotWidget key="empty" />);
    });
    expect(container.textContent).toContain(NOT_ENOUGH_DATA_MESSAGE);
  });
});
