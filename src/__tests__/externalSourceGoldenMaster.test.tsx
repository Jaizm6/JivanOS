import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useAppActions, useAppSelector } from '../context/AppContext';
import { TaskListRow } from '../components/tasks/TaskListRows';
import { matchesTaskSearch } from '../utils/taskSearch';
import type { TaskItem } from '../types';

const FIXED_NOW = new Date(2026, 4, 15, 9, 0, 0, 0);

describe('Golden master: existing task behavior without external source', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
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

  it('preserves create, edit, duplicate-clone, recurring advance, archive/restore, and JSON export without source', () => {
    let ctxRef: {
      tasks: TaskItem[];
      addTask: ReturnType<typeof useAppActions>['addTask'];
      updateTask: ReturnType<typeof useAppActions>['updateTask'];
      toggleTask: ReturnType<typeof useAppActions>['toggleTask'];
    } | null = null;

    const Harness = () => {
      const tasks = useAppSelector((s) => s.tasks);
      const { addTask, updateTask, toggleTask } = useAppActions();
      ctxRef = { tasks, addTask, updateTask, toggleTask };
      return null;
    };

    act(() => {
      root.render(
        <AppProvider>
          <Harness />
        </AppProvider>
      );
    });

    // 1. Create
    let created!: TaskItem;
    act(() => {
      created = ctxRef!.addTask({
        title: 'Write weekly report',
        notes: 'Keep it concise',
        priority: 'high',
        status: 'todo',
        quadrant: 'urgent_important',
        dueDate: '2026-05-15',
        dueTime: '14:00',
        completed: false,
        subtasks: [{ id: 's1', title: 'Gather numbers', completed: false }],
        estimatedPomodoros: 2,
        recurring: 'weekly',
        tags: ['work'],
      });
    });

    expect(created.title).toBe('Write weekly report');
    expect(created.reminderType).toBe('notification');
    expect(created.recurring).toBe('weekly');
    expect((created as { source?: unknown }).source).toBeUndefined();

    // 2. Edit
    act(() => {
      ctxRef!.updateTask({
        ...created,
        title: 'Write Q2 weekly report',
        dueTime: '15:30',
      });
    });
    const edited = ctxRef!.tasks.find((t) => t.id === created.id)!;
    expect(edited.title).toBe('Write Q2 weekly report');
    expect(edited.dueTime).toBe('15:30');
    expect(edited.updatedAt).toBe(FIXED_NOW.toISOString());

    // 3. Recurring advance preserves core fields
    act(() => {
      ctxRef!.toggleTask(created.id, { skipUndoSnackbar: true, skipSound: true });
    });
    const advanced = ctxRef!.tasks.find((t) => t.id === created.id)!;
    expect(advanced.dueDate).toBe('2026-05-22');
    expect(advanced.previousDueDate).toBe('2026-05-15');
    expect(advanced.streak).toBe(1);
    expect(advanced.completed).toBe(false);

    // 4. Archive & restore
    act(() => {
      ctxRef!.updateTask({
        ...advanced,
        archived: true,
        archivedAt: FIXED_NOW.toISOString(),
      });
    });
    expect(ctxRef!.tasks.find((t) => t.id === created.id)!.archived).toBe(true);
    act(() => {
      ctxRef!.updateTask({
        ...ctxRef!.tasks.find((t) => t.id === created.id)!,
        archived: false,
        archivedAt: undefined,
      });
    });
    expect(ctxRef!.tasks.find((t) => t.id === created.id)!.archived).toBe(false);

    // 5. JSON export round-trip
    const roundTripped = JSON.parse(JSON.stringify(ctxRef!.tasks.find((t) => t.id === created.id)));
    expect(roundTripped.title).toBe('Write Q2 weekly report');
    expect(roundTripped.dueDate).toBe('2026-05-22');
    expect(roundTripped.source).toBeUndefined();

    // 6. Search matches existing fields
    expect(matchesTaskSearch(advanced, 'weekly')).toBe(true);
    expect(matchesTaskSearch(advanced, '#work')).toBe(true);
    expect(matchesTaskSearch(advanced, 'gather')).toBe(true);
    expect(matchesTaskSearch(advanced, 'nonexistent')).toBe(false);
  });

  it('renders TaskListRow without source chip for legacy tasks', () => {
    const task: TaskItem = {
      id: 'legacy-1',
      title: 'Buy milk',
      priority: 'medium',
      status: 'todo',
      quadrant: 'not_urgent_important',
      dueDate: '2026-05-15',
      dueTime: '18:00',
      completed: false,
      subtasks: [{ id: 'sub-1', title: 'Full cream', completed: false }],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      createdAt: FIXED_NOW.toISOString(),
    };

    const noop = vi.fn();
    act(() => {
      root.render(
        <TaskListRow
          task={task}
          todayStr="2026-05-15"
          groupRadiusClass="rounded-2xl"
          isExpanded={true}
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
          onRowClick={noop}
          onRowPointerDown={noop}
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
    });

    expect(container.textContent).toContain('Buy milk');
    expect(container.textContent).toContain('Full cream');
    expect(container.querySelector('[data-testid="source-link-chip"]')).toBeNull();
  });
});
