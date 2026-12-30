// @vitest-environment happy-dom
import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleEventListRow, TaskListRow } from '../../components/tasks/TaskListRows';
import { HabitCardItem } from '../../components/habits/HabitCardItem';
import { GoalCardItem } from '../../components/goals/GoalCardItem';
import { FocusSessionProvider } from '../../context/FocusSessionContext';
import type { AppTag, Goal, Habit, ScheduleItem, TaskItem } from '../../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FROZEN_NOW = new Date(2026, 11, 29, 9, 0, 0, 0);
const TODAY_STR = '2026-12-29';

const SAMPLE_GOALS: Goal[] = [
  {
    id: 'goal_1',
    title: 'Launch v5',
    targetDate: '2027-01-31',
    category: 'work',
    progress: 40,
    status: 'on_track',
    color: '#4f46e5',
    milestones: [],
    createdAt: FROZEN_NOW.toISOString(),
  },
];

const SAMPLE_TAGS: AppTag[] = [
  { id: 'tag_work', name: 'work', color: '#4f46e5' },
];

function makeBaseTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 'task_n28_1',
    title: 'Ship one-piece card',
    priority: 'high',
    status: 'todo',
    quadrant: 'urgent_important',
    dueDate: TODAY_STR,
    dueTime: '14:00',
    completed: false,
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    recurring: 'none',
    tags: ['work'],
    goalId: 'goal_1',
    isStarred: false,
    subtasks: [],
    order: 0,
    createdAt: FROZEN_NOW.toISOString(),
    ...overrides,
  };
}

function makeTaskProps(task: TaskItem, isExpanded: boolean, extra: Record<string, unknown> = {}) {
  return {
    task,
    todayStr: TODAY_STR,
    groupRadiusClass: 'rounded-2xl',
    isExpanded,
    inlineSubtaskDraft: '',
    isCompleting: false,
    isFading: false,
    isAnimating: false,
    isCelebrating: false,
    celebrationKey: 0,
    isBulkSelectMode: false,
    isBulkSelected: false,
    isDraggingThis: false,
    dropPositionOnThis: null,
    isRecentlyCreated: false,
    isTaskRunningInPiP: false,
    isThisTaskFocused: false,
    isPomRunning: false,
    focusTimeRemaining: 0,
    isArchived: Boolean(task.archived),
    activeTagFilterLower: '',
    goals: SAMPLE_GOALS,
    tags: SAMPLE_TAGS,
    uiMode: 'minimal' as const,
    onRowPointerDown: vi.fn(),
    onRowClick: vi.fn(),
    onToggleBulkId: vi.fn(),
    onToggleTaskWithAnim: vi.fn(),
    onToggleExpand: vi.fn(),
    onToggleArchiveTask: vi.fn(),
    onToggleSubtask: vi.fn(),
    onInlineSubtaskChange: vi.fn(),
    onAddInlineSubtask: vi.fn(),
    onCycleEisenhower: vi.fn(),
    onTagFilterClick: vi.fn(),
    onUpdateTaskGoal: vi.fn(),
    onOpenEditTask: vi.fn(),
    onFocusAction: vi.fn(),
    ...extra,
  };
}

function makeBaseEvent(overrides: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: 'evt_n28_1',
    title: 'Design sync',
    date: TODAY_STR,
    startTime: '11:00',
    endTime: '12:00',
    category: 'work',
    priority: 'medium',
    completed: false,
    notes: 'Walk through final frames',
    repeatType: 'none',
    source: {
      v: 1,
      app: 'jivanlekh',
      kind: 'note',
      refId: 'jl_evt_1',
      title: 'Meeting notes',
      url: 'https://jivanlekh.github.io/#note/jl_evt_1',
    },
    createdAt: FROZEN_NOW.toISOString(),
    ...overrides,
  };
}

function makeHabit(): Habit {
  return {
    id: 'hab_n28_1',
    name: 'Morning Mobility',
    icon: '🧘',
    category: 'health',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 4,
    bestStreak: 12,
    completionHistory: { '2026-12-28': true },
    notes: 'Focus on hips and shoulders',
    color: '#10b981',
    createdAt: '2026-12-01',
    tags: ['health'],
    habitType: 'boolean',
    subSteps: [
      { id: 'hs_1', text: 'Cat-cow 60s', completed: true },
      { id: 'hs_2', text: 'Thoracic twist', completed: false },
    ],
    order: 0,
  };
}

describe('HOTFIX N+28 — Golden-Master Card States & Behavior', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('renders exact golden-master content for all TaskListRow states (notes, checklist, subtasks, all three, recurring, overdue, completed, archived, source)', async () => {
    const cases: Array<{ name: string; task: TaskItem; expanded: boolean; expectText: string[] }> = [
      {
        name: 'collapsed',
        task: makeBaseTask({ notes: 'Hidden note', subtasks: [{ id: 's1', title: 'Hidden step', completed: false }] }),
        expanded: false,
        expectText: ['Ship one-piece card'],
      },
      {
        name: 'notes_only',
        task: makeBaseTask({ notes: 'Important context note', subtasks: [], checklist: [] }),
        expanded: true,
        expectText: ['Important context note', 'Goal: None', 'Edit', 'Focus'],
      },
      {
        name: 'checklist_only',
        task: makeBaseTask({
          notes: '',
          subtasks: [],
          checklist: [
            { id: 'c1', title: 'Check A', completed: true },
            { id: 'c2', title: 'Check B', completed: false },
          ],
        }),
        expanded: true,
        expectText: ['Checklist (1/2)', 'Check A', 'Check B'],
      },
      {
        name: 'subtasks_only',
        task: makeBaseTask({
          notes: '',
          subtasks: [
            { id: 'st1', title: 'Subtask Alpha', completed: false },
            { id: 'st2', title: 'Subtask Beta', completed: true },
          ],
          checklist: [],
        }),
        expanded: true,
        expectText: ['Checklist (1/2)', 'Subtask Alpha', 'Subtask Beta'],
      },
      {
        name: 'all_three_plus_recurring_source',
        task: makeBaseTask({
          notes: 'Detailed architecture notes',
          recurring: 'daily',
          subtasks: [
            { id: 'st1', title: 'First step', completed: true },
            { id: 'st2', title: 'Second step', completed: false },
          ],
          checklist: [{ id: 'c1', title: 'Fallback check', completed: false }],
          source: {
            v: 1,
            app: 'jivanlekh',
            kind: 'note',
            refId: 'jl_src_1',
            title: 'Spec doc',
            url: 'https://jivanlekh.github.io/#note/jl_src_1',
          },
        }),
        expanded: true,
        expectText: ['Detailed architecture notes', 'First step', 'Second step', 'daily', 'Spec doc'],
      },
      {
        name: 'overdue',
        task: makeBaseTask({ dueDate: '2026-12-20', dueTime: '08:00' }),
        expanded: true,
        expectText: ['20/Dec/2026, 08:00'],
      },
      {
        name: 'completed',
        task: makeBaseTask({ completed: true, status: 'done', completedAt: FROZEN_NOW.toISOString() }),
        expanded: true,
        expectText: ['Ship one-piece card', 'Archive'],
      },
      {
        name: 'archived',
        task: makeBaseTask({ archived: true }),
        expanded: true,
        expectText: ['Restore'],
      },
    ];

    for (const c of cases) {
      await act(async () => {
        root.render(<TaskListRow {...makeTaskProps(c.task, c.expanded)} />);
      });
      const text = container.textContent || '';
      for (const expected of c.expectText) {
        expect(text, `case=${c.name} should contain "${expected}"`).toContain(expected);
      }
      if (c.expanded) {
        expect(container.querySelector('input[placeholder="Add step or subtask..."]')).not.toBeNull();
      }
      if (c.name === 'overdue') {
        expect(container.querySelector('[data-overdue="true"]')).not.toBeNull();
      }
    }
  });

  it('renders ScheduleEventListRow distinctly from TaskListRow with notes, source chip, and Edit/Delete actions', async () => {
    await act(async () => {
      root.render(
        <ScheduleEventListRow
          sched={makeBaseEvent()}
          todayStr={TODAY_STR}
          groupRadiusClass="rounded-2xl"
          isExpanded={true}
          isCompletingSched={false}
          isFadingSched={false}
          isAnimating={false}
          isCelebrating={false}
          celebrationKey={0}
          onToggleScheduleWithAnim={vi.fn()}
          onToggleExpand={vi.fn()}
          onOpenEditEvent={vi.fn()}
          onDeleteScheduleItem={vi.fn()}
        />
      );
    });

    const text = container.textContent || '';
    expect(text).toContain('Design sync');
    expect(text).toContain('Walk through final frames');
    expect(text).toContain('Time Block');
    expect(text).toContain('Meeting notes');
    expect(text).toContain('Edit');
    expect(text).toContain('Delete');
    expect(container.querySelector('[data-drag-kind="event"][data-task-id="evt_n28_1"]')).not.toBeNull();
  });

  it('preserves expansion state across list re-renders and supports tick/untick inside expanded task & habit cards', async () => {
    const initialTask = makeBaseTask({
      notes: 'Keep me open',
      subtasks: [
        { id: 's1', title: 'Step 1', completed: false },
        { id: 's2', title: 'Step 2', completed: false },
      ],
    });
    const STORAGE_KEY = 'jivanos_state_v1_tasks';

    const Harness: React.FC = () => {
      const [tasks, setTasks] = useState<TaskItem[]>([initialTask]);
      const [expanded, setExpanded] = useState<Record<string, boolean>>({});
      const [, setForceTick] = useState(0);

      const toggleExpand = (id: string) => {
        setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
      };

      const toggleSubtask = (taskId: string, subId: string) => {
        setTasks((prev) => {
          const next = prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  subtasks: (t.subtasks || []).map((s) =>
                    s.id === subId ? { ...s, completed: !s.completed } : s
                  ),
                }
              : t
          );
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      };

      return (
        <div>
          <button type="button" data-testid="rerender-btn" onClick={() => setForceTick((n) => n + 1)}>
            Rerender
          </button>
          <TaskListRow
            {...makeTaskProps(tasks[0], Boolean(expanded[tasks[0].id]), {
              onToggleExpand: toggleExpand,
              onToggleSubtask: toggleSubtask,
            })}
          />
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    // Expand card
    const expandBtn = container.querySelector('button[title="Expand details"]') as HTMLButtonElement;
    await act(async () => {
      expandBtn.click();
    });
    expect(container.textContent).toContain('Keep me open');
    expect(container.textContent).toContain('Checklist (0/2)');

    // Re-render list parent — expansion state stays restored
    await act(async () => {
      (container.querySelector('[data-testid="rerender-btn"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Keep me open');

    // Tick and untick subtask
    const subBtn = container.querySelector('button[data-subtask-id="s1"]') as HTMLButtonElement;
    await act(async () => {
      subBtn.click();
    });
    expect(container.textContent).toContain('Checklist (1/2)');

    const afterTick = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as TaskItem[];
    expect(afterTick[0].subtasks?.[0].completed).toBe(true);
    expect(afterTick[0].id).toBe('task_n28_1');
    expect(Object.keys(afterTick[0]).sort()).toEqual(Object.keys(initialTask).sort());

    await act(async () => {
      (container.querySelector('button[data-subtask-id="s1"]') as HTMLButtonElement).click();
    });
    expect(container.textContent).toContain('Checklist (0/2)');
    const afterUntick = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as TaskItem[];
    expect(afterUntick).toEqual([initialTask]);
  });

  it('renders HabitCardItem & GoalCardItem expanded content accurately', async () => {
    const onToggleSubStep = vi.fn();
    const habit = makeHabit();

    await act(async () => {
      root.render(
        <HabitCardItem
          habit={habit}
          habitIdx={0}
          groupIdx={0}
          totalInList={1}
          selectedDateStr={TODAY_STR}
          weekDays={[]}
          isDarkMode={false}
          canDrag={false}
          isCheckedToday={false}
          isSubStepsExpanded={true}
          isAnimating={false}
          isCelebrating={false}
          celebrationKey={0}
          isRunningInPiP={false}
          isSessionActiveOnThis={false}
          sessionIsRunning={false}
          sessionTimeRemaining={0}
          hydrationTotalMl={0}
          hydrationTargetMl={2000}
          hydrationPreferredUnit="ml"
          uiMode="minimal"
          onSelectDetail={vi.fn()}
          onToggleHabitDay={vi.fn()}
          onToggleExpandSubSteps={vi.fn()}
          onReorderHabits={vi.fn()}
          onToggleArchiveHabit={vi.fn()}
          onDeleteHabit={vi.fn()}
          onPauseSession={vi.fn()}
          onResumeSession={vi.fn()}
          onStartTimer={vi.fn()}
          onAddWater={vi.fn()}
          onUpdateHabitCounter={vi.fn()}
          onToggleSubStep={onToggleSubStep}
        />
      );
    });

    expect(container.textContent).toContain('Focus on hips and shoulders');
    expect(container.textContent).toContain('Thoracic twist');
    const stepBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Thoracic twist')
    ) as HTMLButtonElement;
    await act(async () => {
      stepBtn.click();
    });
    expect(onToggleSubStep).toHaveBeenCalledWith(habit, 'hs_2');

    await act(async () => {
      root.render(
        <FocusSessionProvider>
          <GoalCardItem
            goal={SAMPLE_GOALS[0]}
            goalIdx={0}
            colTotal={1}
            metrics={{
              linkedTasks: [makeBaseTask()],
              linkedHabits: [habit],
              totalCount: 2,
              completedCount: 0,
              calculatedProgress: 0,
              isCompleted: false,
              hasLinkedItems: true,
            }}
            todayStr={TODAY_STR}
            isExpanded={true}
            isDarkMode={false}
            tags={SAMPLE_TAGS}
            uiMode="minimal"
            onToggleArchive={vi.fn()}
            onEditGoal={vi.fn()}
            onToggleExpanded={vi.fn()}
            onToggleTask={vi.fn()}
            onToggleHabitDay={vi.fn()}
            onOpenLinkEntities={vi.fn()}
          />
        </FocusSessionProvider>
      );
    });

    expect(container.textContent).toContain('Launch v5');
    expect(container.textContent).toContain('Ship one-piece card');
    expect(container.textContent).toContain('Morning Mobility');
  });
});
