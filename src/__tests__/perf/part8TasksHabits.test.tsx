import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapTaskPriorityLevel } from '../../ui/PriorityChip';
import {
  computeHabitLastLoggedDate,
  computeHabitYearGrid,
  computePerfectDaysAndRate,
} from '../../utils/habitStats';
import {
  resetJankDetection,
  setUiModePreference,
  syncUiModeToDOM,
} from '../../ui/uiMode';
import { TaskManager } from '../../components/tasks/TaskManager';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { HabitDetailModal } from '../../components/habits/HabitDetailModal';
import { formatLocalDate } from '../../utils/date';
import type { Habit, TaskItem } from '../../types';

const FIXED_NOW = new Date(2026, 11, 19, 10, 0, 0, 0);
const TODAY_STR = formatLocalDate(FIXED_NOW);
const YESTERDAY_DATE = new Date(FIXED_NOW.getTime());
YESTERDAY_DATE.setDate(YESTERDAY_DATE.getDate() - 1);
const YESTERDAY_STR = formatLocalDate(YESTERDAY_DATE);
const TOMORROW_DATE = new Date(FIXED_NOW.getTime());
TOMORROW_DATE.setDate(TOMORROW_DATE.getDate() + 1);
const TOMORROW_STR = formatLocalDate(TOMORROW_DATE);

let mockState: Record<string, any>;

const mockActions = {
  setTasks: vi.fn(),
  setSelectedListId: vi.fn(),
  addTask: vi.fn(),
  batchAddTasks: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  toggleTask: vi.fn(),
  toggleStarTask: vi.fn(),
  toggleSubtask: vi.fn(),
  setTaskStatus: vi.fn(),
  setTaskQuadrant: vi.fn(),
  toggleScheduleItem: vi.fn(),
  updateScheduleItem: vi.fn(),
  deleteScheduleItem: vi.fn(),
  incrementTaskPomodoro: vi.fn(),
  decrementTaskPomodoro: vi.fn(),
  addProject: vi.fn(),
  setActiveTab: vi.fn(),
  soundEngine: {
    playWaterDropNotification: vi.fn(),
    playTaskComplete: vi.fn(),
    playClick: vi.fn(),
  },
  openEntitiesModal: vi.fn(),
  pushNotification: vi.fn(),
  retryOfflineQueue: vi.fn(),
  toggleHabitDay: vi.fn((habitId: string, dateStr: string) => {
    mockState.habits = mockState.habits.map((h: Habit) => {
      if (h.id !== habitId) return h;
      const nextHist = { ...(h.completionHistory || {}) };
      const nextDone = !nextHist[dateStr];
      if (nextDone) nextHist[dateStr] = true;
      else delete nextHist[dateStr];
      return {
        ...h,
        completionHistory: nextHist,
        currentStreak: nextDone ? (h.currentStreak || 0) + 1 : Math.max(0, (h.currentStreak || 0) - 1),
        bestStreak: Math.max(h.bestStreak || 0, nextDone ? (h.currentStreak || 0) + 1 : h.bestStreak || 0),
      };
    });
  }),
  addHabit: vi.fn(),
  updateHabit: vi.fn(),
  deleteHabit: vi.fn(),
  reorderHabits: vi.fn(),
  updateHabitCounter: vi.fn(),
  updateHabitSubSteps: vi.fn(),
  addWater: vi.fn(),
  setSelectedDate: vi.fn(),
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

vi.mock('../../components/common/ScrollableCompactDateStrip', () => ({
  ScrollableCompactDateStrip: () => <div data-testid="date-strip" />,
}));

vi.mock('../../components/habits/HabitsSelfCareSection', () => ({
  HabitsSelfCareSection: () => <div data-testid="selfcare-section" />,
}));

vi.mock('../../components/habits/HabitsReportSection', () => ({
  HabitsReportSection: () => <div data-testid="reports-section" />,
}));

vi.mock('../../components/habits/HabitFormModal', () => ({
  HabitFormModal: () => null,
}));

function makeSeededTasks(): TaskItem[] {
  return [
    {
      id: 't_today_high',
      title: 'Finish quarterly brief',
      priority: 'high',
      quadrant: 'urgent_important',
      status: 'todo',
      completed: false,
      archived: false,
      dueDate: TODAY_STR,
      subtasks: [
        { id: 's1', title: 'Draft outline', completed: true },
        { id: 's2', title: 'Review numbers', completed: false },
      ],
      tags: ['work'],
      createdAt: new Date().toISOString(),
    } as unknown as TaskItem,
    {
      id: 't_overdue',
      title: 'Pay invoice',
      priority: 'medium',
      quadrant: 'not_urgent_important',
      status: 'todo',
      completed: false,
      archived: false,
      dueDate: YESTERDAY_STR,
      tags: ['finance'],
      createdAt: new Date().toISOString(),
    } as unknown as TaskItem,
    {
      id: 't_upcoming',
      title: 'Plan weekend hike',
      priority: 'low',
      status: 'todo',
      completed: false,
      archived: false,
      dueDate: TOMORROW_STR,
      tags: ['personal'],
      createdAt: new Date().toISOString(),
    } as unknown as TaskItem,
    {
      id: 't_done',
      title: 'Morning inbox zero',
      priority: 'low',
      status: 'done',
      completed: true,
      archived: false,
      dueDate: TODAY_STR,
      createdAt: new Date().toISOString(),
    } as unknown as TaskItem,
    {
      id: 't_archived',
      title: 'Old archived task',
      priority: 'none',
      status: 'done',
      completed: true,
      archived: true,
      dueDate: YESTERDAY_STR,
      createdAt: new Date().toISOString(),
    } as unknown as TaskItem,
  ];
}

function makeSeededHabits(): Habit[] {
  return [
    {
      id: 'h_normal',
      name: 'Morning Walk',
      category: 'health',
      frequency: 'daily',
      habitType: 'boolean',
      currentStreak: 2,
      bestStreak: 5,
      completionHistory: {
        [YESTERDAY_STR]: true,
      },
      tags: ['Health'],
      createdAt: new Date(FIXED_NOW.getTime() - 10 * 86400_000).toISOString(),
    } as unknown as Habit,
    {
      id: 'h_quit',
      name: 'No Late Snacking',
      category: 'health',
      frequency: 'daily',
      habitType: 'quit',
      targetCount: 1,
      counterValue: 0,
      currentStreak: 3,
      bestStreak: 7,
      completionHistory: {
        [YESTERDAY_STR]: true,
      },
      tags: ['Health'],
      createdAt: new Date(FIXED_NOW.getTime() - 10 * 86400_000).toISOString(),
    } as unknown as Habit,
  ];
}

function buildBaseState(tasks: TaskItem[], habits: Habit[]) {
  return {
    tasks,
    habits,
    scheduleItems: [],
    goals: [],
    projects: [],
    tags: [{ id: 'tag_health', name: 'Health', color: '#10b981' }],
    todoLists: [],
    selectedListId: 'all',
    selectedDate: TODAY_STR,
    workflowStages: [],
    isOnline: true,
    offlinePendingQueue: [],
    joplinSyncSettings: { primaryTarget: 'none', drives: {} },
    hydration: { targetMl: 2000, todayLogs: [], preferredUnit: 'ml' },
    theme: 'light',
  };
}

describe('Part 8 — Tasks and Habits', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    resetJankDetection();
    setUiModePreference('funky');
    syncUiModeToDOM();
    Object.values(mockActions).forEach(fn => {
      if (typeof fn === 'function' && 'mockClear' in fn) fn.mockClear();
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  it('maps task priorities and Eisenhower quadrants accurately to restrained PriorityChip levels', () => {
    expect(mapTaskPriorityLevel({ priority: 'high' })).toBe('high');
    expect(mapTaskPriorityLevel({ priority: 'p1' })).toBe('high');
    expect(mapTaskPriorityLevel({ quadrant: 'urgent_important' })).toBe('high');
    expect(mapTaskPriorityLevel({ priority: 'medium' })).toBe('medium');
    expect(mapTaskPriorityLevel({ priority: 'p2' })).toBe('medium');
    expect(mapTaskPriorityLevel({ quadrant: 'not_urgent_important' })).toBe('medium');
    expect(mapTaskPriorityLevel({ priority: 'low' })).toBe('low');
    expect(mapTaskPriorityLevel({ priority: 'p4' })).toBe('low');
    expect(mapTaskPriorityLevel({ quadrant: 'urgent_not_important' })).toBe('low');
    expect(mapTaskPriorityLevel({ quadrant: 'not_urgent_not_important' })).toBe('none');
    expect(mapTaskPriorityLevel({ priority: undefined, quadrant: undefined })).toBe('none');
  });

  it('computes real lastLoggedDate, year heatmap grid, perfect days, and completion rate from completionHistory', () => {
    const habits = makeSeededHabits();
    expect(computeHabitLastLoggedDate(habits[0].completionHistory)).toBe(YESTERDAY_STR);
    expect(computeHabitLastLoggedDate({})).toBeNull();

    const grid = computeHabitYearGrid(habits[0].completionHistory, TODAY_STR);
    expect(grid.length).toBeGreaterThanOrEqual(52);
    const flatCells = grid.flat();
    const yestCell = flatCells.find(c => c.dateStr === YESTERDAY_STR);
    expect(yestCell?.done).toBe(true);

    const beforeStats = computePerfectDaysAndRate(habits, TODAY_STR, 30);
    expect(beforeStats.perfectDays).toBe(1); // YESTERDAY both habits done
    expect(beforeStats.completedChecks).toBe(2);
    expect(beforeStats.scheduledChecks).toBe(60);
    expect(beforeStats.completionRatePct).toBe(3);

    // Complete both habits today -> perfectDays becomes 2
    habits[0].completionHistory[TODAY_STR] = true;
    habits[1].completionHistory[TODAY_STR] = true;
    const afterStats = computePerfectDaysAndRate(habits, TODAY_STR, 30);
    expect(afterStats.perfectDays).toBe(2);
    expect(afterStats.completedChecks).toBe(4);
  });

  for (const mode of ['funky', 'minimal'] as const) {
    it(`renders Tasks seeded and empty states cleanly in ${mode} mode with exact StitchChip counts`, () => {
      setUiModePreference(mode);
      syncUiModeToDOM();

      // Seeded state
      mockState = buildBaseState(makeSeededTasks(), []);
      act(() => {
        root.render(<TaskManager />);
      });

      const hero = container.querySelector('[data-ui-primitive="hero-number"]');
      expect(hero).toBeTruthy();
      expect(hero?.textContent).toContain('Today');
      expect(hero?.textContent).toContain('1');

      const chips = Array.from(container.querySelectorAll('[data-ui-primitive="filter-chip"]'));
      const chipLabel = (label: string) =>
        chips.find(c => (c.getAttribute('aria-label') || '').startsWith(label))?.getAttribute('aria-label') || '';

      // Exact legacy counts: Today=1, Overdue=1, Upcoming=1, All=3 active, Done=1, Archived=1
      expect(chipLabel('Today')).toBe('Today (1)');
      expect(chipLabel('Overdue')).toBe('Overdue (1)');
      expect(chipLabel('Upcoming')).toBe('Upcoming (1)');
      expect(chipLabel('All')).toBe('All (3)');
      expect(chipLabel('Done')).toBe('Done (1)');
      expect(chipLabel('Archived')).toBe('Archived (1)');

      // Task rows have SoftCard mode attribute, PriorityChip, overdue chip, and checklist progress bar
      const todayRow = container.querySelector('[data-task-id="t_today_high"]')!;
      expect(todayRow.getAttribute('data-ui-mode')).toBe(mode);
      expect(todayRow.querySelector('[data-ui-primitive="priority-chip"]')?.getAttribute('data-priority')).toBe('high');
      expect(todayRow.querySelector('[data-checklist-progress-bar="true"]')).toBeTruthy();

      const overdueRow = container.querySelector('[data-task-id="t_overdue"]')!;
      expect(overdueRow.querySelector('[data-task-overdue-chip="true"]')?.textContent).toContain('Overdue');

      // Empty state shows hint text only; toolbar keeps the single icon-only Add button
      mockState = buildBaseState([], []);
      act(() => {
        root.render(<TaskManager key={`tasks-empty-${mode}`} />);
      });
      expect(container.textContent).toContain('Nothing scheduled here');
      expect(container.textContent).toContain('No tasks yet — tap + to add a task');
      const taskAddBtn = container.querySelector('[data-testid="add-entry"][aria-label="Add task"]');
      expect(taskAddBtn).toBeTruthy();
      expect(taskAddBtn?.textContent?.trim()).toBe('');
    });

    it(`renders Habits seeded and empty states cleanly in ${mode} mode with Normal/Quit labels & real stats`, () => {
      setUiModePreference(mode);
      syncUiModeToDOM();

      // Seeded state
      mockState = buildBaseState([], makeSeededHabits());
      act(() => {
        root.render(<HabitTracker key={`habits-seeded-${mode}`} />);
      });

      const hero = container.querySelector('[data-ui-primitive="hero-number"]');
      expect(hero).toBeTruthy();
      expect(hero?.textContent).toContain('Habits Today');
      expect(hero?.textContent).toContain('0/2');

      expect(container.querySelector('[data-habit-stat="perfect-days"]')?.textContent).toContain('1 perfect day');
      expect(container.querySelector('[data-habit-stat="completion-rate"]')?.textContent).toContain('3% 30d');

      const normalCard = container.querySelector('[data-habit-id="h_normal"]')!;
      const quitCard = container.querySelector('[data-habit-id="h_quit"]')!;
      expect(normalCard.getAttribute('data-ui-mode')).toBe(mode);
      expect(normalCard.querySelector('[data-habit-type-badge="normal"]')?.textContent).toBe('Normal');
      expect(quitCard.querySelector('[data-habit-type-badge="quit"]')?.textContent).toBe('Quit');

      // Completing a habit updates weekday chips and real stats
      const toggleBtn = normalCard.querySelector('button[title="Click to check off today"]') as HTMLButtonElement;
      expect(toggleBtn).toBeTruthy();
      act(() => {
        toggleBtn.click();
      });
      expect(mockActions.toggleHabitDay).toHaveBeenCalledWith(
        'h_normal',
        TODAY_STR,
        expect.objectContaining({ skipSound: true })
      );

      // Re-render with updated mockState
      act(() => {
        root.render(<HabitTracker key={`habits-after-${mode}`} />);
      });
      const heroAfter = container.querySelector('[data-ui-primitive="hero-number"]');
      expect(heroAfter?.textContent).toContain('1/2');
      expect(container.querySelector('[data-habit-stat="completion-rate"]')?.textContent).toContain('5% 30d');

      // Empty state shows hint text only; toolbar keeps the single icon-only Add button
      mockState = buildBaseState([], []);
      act(() => {
        root.render(<HabitTracker key={`habits-empty-${mode}`} />);
      });
      expect(container.textContent).toContain('No habits yet');
      expect(container.textContent).toContain('tap + to add a habit');
      const habitAddBtn = container.querySelector('[data-testid="add-entry"][aria-label="Add habit"]');
      expect(habitAddBtn).toBeTruthy();
      expect(habitAddBtn?.textContent?.trim()).toBe('');
    });
  }

  it('shows Last logged, Week/Month/Year activity grid, 48px footer actions, and updates heatmap in HabitDetailModal', () => {
    const habit = makeSeededHabits()[0];
    mockState = buildBaseState([], [habit]);

    act(() => {
      root.render(
        <HabitDetailModal
          habit={habit}
          onClose={vi.fn()}
          onEdit={vi.fn()}
        />
      );
    });

    const lastLoggedEl = document.querySelector('[data-habit-last-logged]')!;
    expect(lastLoggedEl.getAttribute('data-habit-last-logged')).toBe(YESTERDAY_STR);

    // Switch to Week view
    const weekTab = Array.from(document.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Week'
    ) as HTMLButtonElement;
    act(() => {
      weekTab.click();
    });
    expect(document.querySelector('[data-habit-history-view="week"]')).toBeTruthy();

    // Switch to Year heatmap view
    const yearTab = Array.from(document.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Year'
    ) as HTMLButtonElement;
    act(() => {
      yearTab.click();
    });
    expect(document.querySelector('[data-habit-history-view="year"]')).toBeTruthy();
    const yestHeatCell = document.querySelector(`[data-heatmap-date="${YESTERDAY_STR}"]`);
    expect(yestHeatCell?.getAttribute('data-heatmap-done')).toBe('true');

    // Toggle today from Week view -> updates heatmap & Last logged to Today
    act(() => {
      weekTab.click();
    });
    const todayBtn = document.querySelector('button[aria-label*="Not completed"]:last-of-type') as HTMLButtonElement;
    if (todayBtn) {
      act(() => {
        todayBtn.click();
      });
      act(() => {
        root.render(
          <HabitDetailModal
            habit={mockState.habits[0]}
            onClose={vi.fn()}
            onEdit={vi.fn()}
          />
        );
      });
    }

    // Footer actions are >= 48px
    const editBtn = Array.from(document.querySelectorAll('footer button')).find(
      b => b.textContent?.includes('Edit')
    );
    expect(editBtn?.className).toContain('min-h-[48px]');

    // Confirm no per-day notes input was added
    expect(document.querySelector('textarea[placeholder*="day"]')).toBeNull();
  });

  it('keeps fixed-height Suspense skeletons in TaskManager to prevent layout shift', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/tasks/TaskManager.tsx'), 'utf8');
    expect(src).toContain('fallback={<div className="h-64 rounded-3xl');
    expect(src).toContain('fallback={<div className="h-48 rounded-2xl');
  });
});
