// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Calendar, Sun } from 'lucide-react';
import { AddIconButton, FilterChip } from '../../ui';
import { setUiModePreference, syncUiModeToDOM } from '../../ui/uiMode';
import { haptics } from '../../utils/haptics';
import { formatLocalDate } from '../../utils/date';
import type { Bill, Goal, Habit, Medication, TaskItem } from '../../types';

const FIXED_NOW = new Date(2026, 11, 19, 10, 0, 0, 0);
const TODAY_STR = formatLocalDate(FIXED_NOW);
const YESTERDAY_DATE = new Date(FIXED_NOW.getTime());
YESTERDAY_DATE.setDate(YESTERDAY_DATE.getDate() - 1);
const YESTERDAY_STR = formatLocalDate(YESTERDAY_DATE);
const TOMORROW_DATE = new Date(FIXED_NOW.getTime());
TOMORROW_DATE.setDate(TOMORROW_DATE.getDate() + 1);
const TOMORROW_STR = formatLocalDate(TOMORROW_DATE);

let mockState: any;
const mockActions: any = {
  toggleTask: vi.fn(),
  addTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  addScheduleItem: vi.fn(),
  updateScheduleItem: vi.fn(),
  deleteScheduleItem: vi.fn(),
  toggleScheduleItem: vi.fn(),
  toggleHabitDay: vi.fn(),
  addHabit: vi.fn(),
  updateHabit: vi.fn(),
  deleteHabit: vi.fn(),
  addMedication: vi.fn(),
  updateMedication: vi.fn(),
  deleteMedication: vi.fn(),
  logDose: vi.fn(),
  addBill: vi.fn(),
  updateBill: vi.fn(),
  deleteBill: vi.fn(),
  markBillPaid: vi.fn(),
  unmarkBillPaid: vi.fn(),
  addGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
  pushNotification: vi.fn(),
  openEntitiesModal: vi.fn(),
  setActiveTab: vi.fn(),
  setTaskFilter: vi.fn(),
  setPomodoro: vi.fn(),
  startFocusSession: vi.fn(),
  retryOfflineQueue: vi.fn(),
  updateUiPreferences: vi.fn(),
};

vi.mock('../../context/AppContext', () => ({
  shallowEqual: (a: any, b: any) => a === b,
  useAppSelector: (selector: (s: any) => any) => selector(mockState),
  useAppActions: () => mockActions,
  useApp: () => ({ ...mockState, ...mockActions }),
}));

vi.mock('../../context/FocusSessionContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/FocusSessionContext')>(
    '../../context/FocusSessionContext'
  );
  return {
    ...actual,
    useFocusSession: () => ({
      session: {
        itemType: null,
        itemId: null,
        title: '',
        mode: 'focus',
        status: 'idle',
        durationSec: 1500,
        remainingSec: 1500,
        endAt: null,
        startedAt: null,
        elapsedSec: 0,
      },
      pausedByItem: {},
      settings: { focusMinutes: 25, breakMinutes: 5 },
      pendingTarget: null,
      openFocus: vi.fn(),
      selectFocusTarget: vi.fn(),
      clearPendingFocusTarget: vi.fn(),
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      reset: vi.fn(),
      switchMode: vi.fn(),
      setDuration: vi.fn(),
      finish: vi.fn(),
      stop: vi.fn(),
      stopForItem: vi.fn(),
      setItem: vi.fn(),
      getRemainingForItem: vi.fn(() => null),
    }),
  };
});

vi.mock('../../utils/audio', () => ({
  soundEngine: { playTaskComplete: vi.fn(), playSuccess: vi.fn(), playClick: vi.fn(), playPop: vi.fn() },
}));

vi.mock('../../components/tasks/KanbanGoogleBoard', () => ({
  KanbanGoogleBoard: () => null,
}));

vi.mock('../../components/tasks/TaskReportSection', () => ({
  TaskReportSection: () => null,
}));

vi.mock('../../components/planner/PlannerPage', () => ({
  PlannerPage: () => null,
}));

import { TaskManager } from '../../components/tasks/TaskManager';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { MedicationManager } from '../../components/medications/MedicationManager';
import { BillsManager } from '../../components/bills/BillsManager';
import { GoalsManager } from '../../components/goals/GoalsManager';

function makeBaseState(overrides: Partial<any> = {}) {
  return {
    tasks: [] as TaskItem[],
    habits: [] as Habit[],
    routines: [],
    scheduleItems: [],
    medications: [] as Medication[],
    doseLogs: [],
    bills: [] as Bill[],
    goals: [] as Goal[],
    tags: [{ id: 't1', name: 'Health', color: '#10b981' }],
    projects: [],
    todoLists: [],
    theme: 'light',
    currencySymbol: '₹',
    joplinSyncSettings: { primaryTarget: 'none', drives: {} },
    isOnline: true,
    offlinePendingQueue: [],
    kanbanStages: [
      { id: 'todo', label: 'To Do', color: '#6366f1', order: 0 },
      { id: 'in-progress', label: 'Doing', color: '#f59e0b', order: 1 },
      { id: 'done', label: 'Done', color: '#10b981', order: 2 },
    ],
    taskViewMode: 'list',
    selectedDate: TODAY_STR,
    selectedTaskDate: TODAY_STR,
    ...overrides,
  };
}

function makeHabits29(completedCount: number, pausedCount = 0): Habit[] {
  const habits: Habit[] = [];
  for (let i = 0; i < 29; i++) {
    habits.push({
      id: `h_${i}`,
      name: `Habit ${i + 1}`,
      category: 'health',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      currentStreak: i < completedCount ? 2 : 0,
      bestStreak: 2,
      color: '#10b981',
      completionHistory: i < completedCount ? { [TODAY_STR]: true } : {},
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  }
  for (let j = 0; j < pausedCount; j++) {
    habits.push({
      id: `h_arch_${j}`,
      name: `Archived Habit ${j + 1}`,
      category: 'health',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      currentStreak: 0,
      bestStreak: 0,
      color: '#10b981',
      archived: true,
      completionHistory: { [TODAY_STR]: true },
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  }
  return habits;
}

function makeFixtureTasks(): TaskItem[] {
  return [
    {
      id: 'task_high_today',
      title: 'High priority today',
      completed: false,
      status: 'todo',
      priority: 'high',
      quadrant: 'urgent_important',
      dueDate: TODAY_STR,
      reminderType: 'notification',
      repeatType: 'daily',
      recurring: 'daily',
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      subtasks: [
        { id: 's1', title: 'Step 1', completed: true },
        { id: 's2', title: 'Step 2', completed: false },
      ],
      createdAt: '2026-01-01T08:00:00.000Z',
    },
    {
      id: 'task_med_overdue',
      title: 'Medium overdue task',
      completed: false,
      status: 'todo',
      priority: 'medium',
      quadrant: 'not_urgent_important',
      dueDate: YESTERDAY_STR,
      recurring: 'none',
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      subtasks: [],
      createdAt: '2026-01-01T09:00:00.000Z',
    },
    {
      id: 'task_low_upcoming',
      title: 'Low upcoming task',
      completed: false,
      status: 'todo',
      priority: 'low',
      quadrant: 'not_urgent_not_important',
      dueDate: TOMORROW_STR,
      recurring: 'none',
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      subtasks: [],
      createdAt: '2026-01-01T10:00:00.000Z',
    },
    {
      id: 'task_done',
      title: 'Completed task',
      completed: true,
      status: 'done',
      priority: 'medium',
      quadrant: 'not_urgent_important',
      dueDate: TODAY_STR,
      recurring: 'none',
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      subtasks: [],
      createdAt: '2026-01-01T07:00:00.000Z',
    },
  ];
}

describe('HOTFIX 2 (REVISED) & HOTFIX 3 — Add controls, compact cards, toolbar slots, FilterChip & uniform borders', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    setUiModePreference('funky');
    syncUiModeToDOM();
    mockState = makeBaseState();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('enforces AddIconButton contract (icon-only, aria-label, title, 44px hit area, haptics.select)', () => {
    const selectSpy = vi.spyOn(haptics, 'select');
    const onClick = vi.fn();
    act(() => {
      root.render(<AddIconButton label="Add habit" onClick={onClick} variant="emerald" />);
    });

    const btn = container.querySelector('[data-testid="add-entry"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.textContent?.trim()).toBe('');
    expect(btn.getAttribute('aria-label')).toBe('Add habit');
    expect(btn.getAttribute('title')).toBe('Add habit');
    expect(btn.className).toContain('min-w-[44px]');
    expect(btn.className).toContain('min-h-[44px]');

    act(() => {
      btn.click();
    });
    expect(selectSpy).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps exactly 1 toolbar add-entry button per main page and zero Add/Plus buttons in summary cards or empty states', () => {
    const pages: Array<{ name: string; node: React.ReactElement; summarySelector?: string }> = [
      { name: 'Tasks', node: <TaskManager />, summarySelector: '[data-tasks-summary]' },
      { name: 'Habits', node: <HabitTracker />, summarySelector: '[data-habits-summary]' },
      { name: 'Meds', node: <MedicationManager />, summarySelector: '[data-meds-summary]' },
      { name: 'Bills', node: <BillsManager />, summarySelector: '[data-bills-summary]' },
      { name: 'Goals', node: <GoalsManager />, summarySelector: '[data-goals-summary]' },
    ];

    for (const mode of ['funky', 'minimal'] as const) {
      setUiModePreference(mode);
      syncUiModeToDOM();

      for (const page of pages) {
        mockState = makeBaseState();
        act(() => {
          root.render(<div key={`${page.name}-empty-${mode}`}>{page.node}</div>);
        });
        const addButtons = Array.from(container.querySelectorAll('[data-testid="add-entry"]'));
        expect(addButtons.length, `${page.name} (${mode}) empty add-entry count`).toBe(1);
        const btn = addButtons[0];
        expect(btn.textContent?.trim()).toBe('');
        expect(btn.getAttribute('aria-label')).toBeTruthy();
        expect(btn.getAttribute('title')).toBeTruthy();
        expect(btn.className).toContain('min-w-[44px]');
        expect(btn.className).toContain('min-h-[44px]');

        if (page.summarySelector) {
          const summary = container.querySelector(page.summarySelector);
          expect(summary, `${page.name} summary card`).toBeTruthy();
          expect(summary!.querySelectorAll('button').length).toBe(0);
        }
      }
    }
  });

  it('preserves exact Habits summary card math across 0/29, 5/29, 29/29, paused/archived excluded, and empty', () => {
    const cases: Array<{ completed: number; archived: number; expected: string }> = [
      { completed: 0, archived: 0, expected: '0/29' },
      { completed: 5, archived: 3, expected: '5/29' },
      { completed: 29, archived: 2, expected: '29/29' },
    ];

    for (const c of cases) {
      mockState = makeBaseState({ habits: makeHabits29(c.completed, c.archived) });
      act(() => {
        root.render(<HabitTracker key={`habits-${c.completed}-${c.archived}`} />);
      });
      const card = container.querySelector('[data-habits-summary="compact"]');
      expect(card).toBeTruthy();
      expect(card!.className).toContain('px-[14px]');
      expect(card!.className).toContain('py-[12px]');
      expect(card!.querySelectorAll('button').length).toBe(0);
      expect(card!.querySelector('[role="progressbar"]')?.className).toContain('h-[4px]');
      const hero = card!.querySelector('[data-ui-primitive="hero-number"]');
      expect(hero?.getAttribute('data-ui-variant')).toBe('compact');
      expect(hero?.textContent).toContain(c.expected);
    }

    mockState = makeBaseState({ habits: [] });
    act(() => {
      root.render(<HabitTracker key="habits-zero" />);
    });
    const emptyCard = container.querySelector('[data-habits-summary="empty"]');
    expect(emptyCard).toBeTruthy();
    expect(emptyCard!.querySelectorAll('button').length).toBe(0);
    expect(emptyCard!.textContent).toContain('tap + to add a habit');
  });

  it('puts Search, Filter, Extra/Bulk, and + in exact order in Tasks toolbar and removes Search/Filter from chip row', () => {
    mockState = makeBaseState({ tasks: makeFixtureTasks() });
    act(() => {
      root.render(<TaskManager />);
    });

    const actions = container.querySelector('[data-testid="tasks-toolbar-actions"]')!;
    expect(actions).toBeTruthy();
    const orderedIds = Array.from(actions.querySelectorAll('[data-testid]'))
      .map(el => el.getAttribute('data-testid'))
      .filter(id => id && id !== 'toolbar-filter-dot');
    expect(orderedIds).toEqual(['toolbar-search', 'toolbar-filter', 'toolbar-bulk', 'add-entry']);

    const chipRow = container.querySelector('[data-testid="tasks-chip-row"]')!;
    expect(chipRow).toBeTruthy();
    expect(chipRow.querySelector('[data-testid="toolbar-search"]')).toBeNull();
    expect(chipRow.querySelector('[data-testid="toolbar-filter"]')).toBeNull();

    // Tapping Search expands the input and activates search ring
    const searchBtn = container.querySelector('[data-testid="toolbar-search"]') as HTMLButtonElement;
    expect(searchBtn.getAttribute('data-active')).toBe('false');
    act(() => {
      searchBtn.click();
    });
    expect(searchBtn.getAttribute('data-active')).toBe('true');
    expect(container.querySelector('#input-task-global-search')).toBeTruthy();

    // Tapping Filter opens the popover (portaled to document.body when native Popover API is unavailable)
    const filterBtn = container.querySelector('[data-testid="toolbar-filter"]') as HTMLButtonElement;
    act(() => {
      filterBtn.click();
    });
    expect(document.body.textContent).toContain('Filters & Sort');
  });

  it('enforces FilterChip contract: unselected icon-only, selected icon+label+count, aria-label, long-press tooltip, haptics.select()', () => {
    const selectSpy = vi.spyOn(haptics, 'select');
    const onSelect = vi.fn();

    act(() => {
      root.render(
        <div>
          <FilterChip icon={<Sun className="w-4 h-4" />} label="Today" count={4} selected={false} onSelect={onSelect} />
          <FilterChip icon={<Calendar className="w-4 h-4" />} label="Date" count={2} selected={true} onSelect={vi.fn()} />
        </div>
      );
    });

    const chips = Array.from(container.querySelectorAll('[data-testid="filter-chip"]')) as HTMLButtonElement[];
    expect(chips[0].textContent?.trim()).toBe('');
    expect(chips[0].getAttribute('aria-label')).toBe('Today (4)');
    expect(chips[0].className).toContain('min-h-[44px]');
    expect(chips[0].className).toContain('min-w-[44px]');

    expect(chips[1].textContent).toContain('Date');
    expect(chips[1].textContent).toContain('2');
    expect(chips[1].getAttribute('aria-label')).toBe('Date (2)');

    // Long press 400ms shows tooltip
    act(() => {
      chips[0].dispatchEvent(new Event('pointerdown', { bubbles: true }));
      vi.advanceTimersByTime(420);
    });
    expect(container.querySelector('[data-testid="filter-chip-tooltip"]')?.textContent).toBe('Today (4)');

    act(() => {
      chips[0].click();
    });
    expect(selectSpy).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('renders identical .ui-list-card border class across high/medium/low, overdue, recurring, reminder, and done task rows', () => {
    mockState = makeBaseState({ tasks: makeFixtureTasks() });
    act(() => {
      root.render(<TaskManager />);
    });

    const allChip = Array.from(container.querySelectorAll('[data-testid="filter-chip"]')).find(
      c => (c.getAttribute('aria-label') || '').startsWith('All')
    ) as HTMLButtonElement;
    expect(allChip).toBeTruthy();
    act(() => {
      allChip.click();
    });

    const rows = Array.from(container.querySelectorAll('[data-task-id]'));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) {
      expect(row.className).toContain('ui-list-card');
      expect(row.className).not.toContain('border-dashed');
    }
  });

  it('passes smoke render across main pages in both modes with zero console errors', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockState = makeBaseState({
      tasks: makeFixtureTasks(),
      habits: makeHabits29(2),
      medications: [
        {
          id: 'm1',
          name: 'Vitamin D3',
          dosage: '1000 IU',
          frequency: 'daily',
          schedules: [{ time: '08:00', label: 'Morning', reminderType: 'notification' }],
          remainingPills: 20,
          pillsPerDose: 1,
          lowStockThreshold: 5,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      bills: [
        {
          id: 'b1',
          title: 'Internet',
          amount: 999,
          dueDate: TOMORROW_STR,
          category: 'utilities',
          isPaid: false,
          recurring: 'monthly',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      goals: [
        {
          id: 'g1',
          title: 'Read 12 books',
          targetDate: TOMORROW_STR,
          progress: 25,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    for (const mode of ['funky', 'minimal'] as const) {
      act(() => {
        setUiModePreference(mode);
        syncUiModeToDOM();
        root.render(
          <div key={`smoke-${mode}`}>
            <TaskManager />
            <HabitTracker />
            <MedicationManager />
            <BillsManager />
            <GoalsManager />
          </div>
        );
      });
    }

    expect(errSpy).not.toHaveBeenCalled();
  });

  it('static guard: list-card components never apply border-dashed on card shells', () => {
    const listCardFiles = [
      'src/components/tasks/TaskListRows.tsx',
      'src/components/tasks/UniformTaskCard.tsx',
      'src/components/habits/HabitCardItem.tsx',
      'src/components/medications/MedicationCardItem.tsx',
      'src/components/bills/BillCardItem.tsx',
      'src/components/goals/GoalCardItem.tsx',
    ];
    for (const rel of listCardFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      const lines = content.split('\n');
      const cardDashed = lines.filter((line, idx) => {
        if (!line.includes('border-dashed') && !line.includes("'dashed'")) return false;
        // Allow dashed stitch strictly on inline subtask input box and small weekday chip buttons
        if (rel.endsWith('TaskListRows.tsx') && idx > 820) return false;
        if (rel.endsWith('HabitCardItem.tsx') && idx > 300) return false;
        return true;
      });
      expect(cardDashed, `${rel} should not use dashed borders on card shells`).toEqual([]);
    }
  });
});
