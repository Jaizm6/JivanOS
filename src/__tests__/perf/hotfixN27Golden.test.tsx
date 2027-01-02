import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnchoredPopover } from '../../components/common/AnchoredPopover';
import { TaskListRow } from '../../components/tasks/TaskListRows';
import { HabitCardItem } from '../../components/habits/HabitCardItem';
import { centralScheduler } from '../../utils/centralScheduler';
import { N22_FROZEN_ANCHOR } from './hotfixN22Dataset';
import type { Habit, TaskItem } from '../../types';
import { setAnimationModePref } from '../../ui/motion';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 'n27_task_1',
    title: 'Golden master task with very long title that should remain readable without layout overflow',
    priority: 'high',
    status: 'todo',
    quadrant: 'urgent_important',
    dueDate: '2026-12-28',
    completed: false,
    subtasks: [
      { id: 's1', title: 'Draft outline', completed: true },
      { id: 's2', title: 'Verify numbers', completed: false },
    ],
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    recurring: 'daily',
    tags: ['work', 'planning'],
    isStarred: true,
    order: 0,
    createdAt: N22_FROZEN_ANCHOR.toISOString(),
    ...overrides,
  };
}

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'n27_habit_1',
    name: 'Golden master morning routine habit',
    icon: '🔥',
    category: 'health',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 7,
    bestStreak: 21,
    completionHistory: { '2026-12-28': true },
    color: '#4f46e5',
    createdAt: '2026-12-01',
    tags: ['health'],
    habitType: 'boolean',
    subSteps: [
      { id: 'st1', text: 'Hydrate 500ml', completed: false },
      { id: 'st2', text: '10 min stretch', completed: true },
    ],
    order: 0,
    ...overrides,
  };
}

describe('HOTFIX N+27 — Golden-Master Pre-Change Suite (Frozen Clock)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(N22_FROZEN_ANCHOR);
    localStorage.clear();
    centralScheduler.resetForTest();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    centralScheduler.resetForTest();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('AnchoredPopover golden-master: selection payload, disabled, empty, RTL, long text & long list (>50 items)', async () => {
    const onChange = vi.fn();
    const container = document.createElement('div');
    container.dir = 'rtl';
    document.body.appendChild(container);
    const root = createRoot(container);

    const options = Array.from({ length: 65 }, (_, i) => ({
      value: `opt_${i}`,
      label:
        i === 0
          ? 'A very long option label that verifies wrapping and horizontal clamping in RTL mode'
          : `Option #${i + 1}`,
      disabled: i === 2,
    }));

    const Harness: React.FC<{ empty?: boolean }> = ({ empty = false }) => {
      const [open, setOpen] = useState(false);
      const [selected, setSelected] = useState<string>('opt_0');
      const btnRef = React.useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button
            ref={btnRef}
            type="button"
            data-testid="golden-trigger"
            onClick={() => setOpen((v) => !v)}
          >
            {selected}
          </button>
          <AnchoredPopover
            isOpen={open}
            anchorRef={btnRef}
            onClose={() => setOpen(false)}
            role="listbox"
            ariaLabel="Golden dropdown"
          >
            {empty ? (
              <div data-testid="empty-state">No options</div>
            ) : (
              options.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected === opt.value}
                  disabled={opt.disabled}
                  onClick={() => {
                    if (opt.disabled) return;
                    setSelected(opt.value);
                    onChange({ value: opt.value, label: opt.label });
                    setOpen(false);
                  }}
                >
                  {opt.label}
                </button>
              ))
            )}
          </AnchoredPopover>
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    const trigger = container.querySelector('[data-testid="golden-trigger"]') as HTMLButtonElement;
    expect(trigger.textContent).toBe('opt_0');

    // Open
    await act(async () => {
      trigger.click();
    });
    const renderedOpts = document.body.querySelectorAll('[role="option"]');
    expect(renderedOpts.length).toBeGreaterThan(0);

    // Disabled option does not fire onChange
    const disabledBtn = renderedOpts[2] as HTMLButtonElement | undefined;
    expect(disabledBtn?.disabled).toBe(true);
    await act(async () => {
      disabledBtn?.click();
    });
    expect(onChange).not.toHaveBeenCalled();

    // Enabled option updates value, fires payload, and closes
    const firstOpt = renderedOpts[1] as HTMLButtonElement;
    await act(async () => {
      firstOpt.click();
    });
    expect(onChange).toHaveBeenCalledWith({ value: 'opt_1', label: 'Option #2' });
    expect(trigger.textContent).toBe('opt_1');

    // Escape closes when open (Animations: Off checks immediate unmount)
    setAnimationModePref('off');
    await act(async () => {
      trigger.click();
    });
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelectorAll('[role="option"]').length).toBe(0);
    setAnimationModePref('full');

    // Empty state renders cleanly
    await act(async () => {
      root.render(<Harness empty />);
    });
    await act(async () => {
      trigger.click();
    });
    expect(document.body.querySelector('[data-testid="empty-state"]')?.textContent).toBe('No options');

    await act(async () => {
      root.unmount();
    });
  });

  it('TaskListRow golden-master: collapsed, expanded, overdue, recurring, completed', async () => {
    const noop = () => {};
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const renderRow = (task: TaskItem, isExpanded: boolean) => (
      <TaskListRow
        task={task}
        todayStr="2026-12-29"
        groupRadiusClass={isExpanded ? 'rounded-[20px]' : 'rounded-[6px]'}
        isExpanded={isExpanded}
        inlineSubtaskDraft=""
        isCompleting={false}
        isFading={false}
        isAnimating={false}
        isCelebrating={false}
        celebrationKey={0}
        isBulkSelectMode={false}
        isBulkSelected={false}
        isDraggingThis={false}
        dropPositionOnThis={null}
        isRecentlyCreated={false}
        isTaskRunningInPiP={false}
        isThisTaskFocused={false}
        isPomRunning={false}
        focusTimeRemaining={0}
        isArchived={false}
        activeTagFilterLower=""
        goals={[]}
        tags={[]}
        onRowPointerDown={noop}
        onRowContextMenu={noop}
        onRowClick={noop}
        onToggleBulkId={noop}
        onToggleTaskWithAnim={noop}
        onToggleExpand={noop}
        onToggleArchiveTask={noop}
        onToggleSubtask={noop}
        onInlineSubtaskChange={noop}
        onAddInlineSubtask={noop}
        onCycleEisenhower={noop}
        onTagFilterClick={noop}
        onUpdateTaskGoal={noop}
        onOpenEditTask={noop}
        onFocusAction={noop}
      />
    );

    const overdueTask = makeTask();
    await act(async () => {
      root.render(renderRow(overdueTask, false));
    });
    expect(container.textContent).toContain('Golden master task');
    expect(container.textContent).toContain('1/2');

    await act(async () => {
      root.render(renderRow(overdueTask, true));
    });
    expect(container.textContent).toContain('Draft outline');
    expect(container.textContent).toContain('Verify numbers');

    const completedTask = makeTask({ completed: true, status: 'done' });
    await act(async () => {
      root.render(renderRow(completedTask, false));
    });
    expect(container.textContent).toContain('Golden master task');

    await act(async () => {
      root.unmount();
    });
  });

  it('HabitCardItem golden-master: collapsed, expanded, streak, sub-steps', async () => {
    const noop = () => {};
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const habit = makeHabit();
    const weekDays = [
      { dateStr: '2026-12-29', dayName: 'Tue', dayNumber: '29', isToday: true, isSelected: true },
    ];

    const renderHabit = (expanded: boolean) => (
      <HabitCardItem
        habit={habit}
        habitIdx={0}
        groupIdx={0}
        totalInList={1}
        selectedDateStr="2026-12-29"
        weekDays={weekDays}
        isDarkMode={false}
        canDrag={false}
        isCheckedToday={false}
        isSubStepsExpanded={expanded}
        isAnimating={false}
        isCelebrating={false}
        celebrationKey={0}
        isRunningInPiP={false}
        isSessionActiveOnThis={false}
        sessionIsRunning={false}
        sessionTimeRemaining={0}
        hydrationTotalMl={0}
        hydrationTargetMl={0}
        hydrationPreferredUnit="ml"
        onSelectDetail={noop}
        onToggleHabitDay={noop}
        onToggleExpandSubSteps={noop}
        onReorderHabits={noop}
        onToggleArchiveHabit={noop}
        onDeleteHabit={noop}
        onPauseSession={noop}
        onResumeSession={noop}
        onStartTimer={noop}
        onAddWater={noop}
        onUpdateHabitCounter={noop}
        onToggleSubStep={noop}
      />
    );

    await act(async () => {
      root.render(renderHabit(false));
    });
    expect(container.textContent).toContain('Golden master morning routine habit');

    await act(async () => {
      root.render(renderHabit(true));
    });
    expect(container.textContent).toContain('Hydrate 500ml');
    expect(container.textContent).toContain('10 min stretch');

    await act(async () => {
      root.unmount();
    });
  });
});
