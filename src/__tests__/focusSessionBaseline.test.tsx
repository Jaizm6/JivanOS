import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider, useAppActions, useAppSelector, shallowEqual } from '../context/AppContext';
import { ActiveSessionProvider } from '../context/ActiveSessionContext';
import { TasksWidget } from '../components/dashboard/widgets/TasksWidget';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';
import {
  EXPECTED_DEFAULT_BREAK_MINUTES,
  EXPECTED_DEFAULT_FOCUS_MINUTES,
  FROZEN_BASE_TIME,
  SAMPLE_TASK_A,
} from './focusSessionConstants';
import { TaskItem } from '../types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeTask(id: string, title: string): TaskItem {
  return {
    id,
    title,
    priority: 'high',
    quadrant: 'urgent_important',
    category: 'work',
    status: 'todo',
    completed: false,
    subtasks: [],
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    recurring: 'none',
    dueDate: '2026-12-22',
    listId: 'inbox',
  };
}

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

describe('Focus Timer Wrapper Baseline Regression', () => {
  let mockIdb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_BASE_TIME);
    installTestShims();
    localStorage.clear();
    localStorage.setItem(
      'jivanos_state_v1_tasks',
      JSON.stringify([makeTask(SAMPLE_TASK_A.id, SAMPLE_TASK_A.title)])
    );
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

  it('supports start, pause, reset, switch mode, complete, and displays task chip text', async () => {
    let captured: {
      pomodoro: ReturnType<typeof useAppSelector<any>>;
      tasks: TaskItem[];
      actions: ReturnType<typeof useAppActions>;
    } | null = null;

    const Probe: React.FC = () => {
      const { pomodoro, tasks } = useAppSelector(
        s => ({ pomodoro: s.pomodoro, tasks: s.tasks }),
        shallowEqual
      );
      const actions = useAppActions();
      captured = { pomodoro, tasks, actions };
      return <TasksWidget />;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <Probe />
          </ActiveSessionProvider>
        </AppProvider>
      );
    });

    expect(captured!.pomodoro.isRunning).toBe(false);
    expect(captured!.pomodoro.mode).toBe('work');
    expect(captured!.pomodoro.timeRemaining).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60);

    // Start on task A
    await act(async () => {
      captured!.actions.startPomodoro(SAMPLE_TASK_A.id, EXPECTED_DEFAULT_FOCUS_MINUTES);
    });
    expect(captured!.pomodoro.isRunning).toBe(true);
    expect(captured!.pomodoro.taskId).toBe(SAMPLE_TASK_A.id);
    expect(container.textContent).toContain('25:00');

    // Advance 65 seconds and verify chip updates
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
    });
    expect(captured!.pomodoro.timeRemaining).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 65);
    expect(container.textContent).toContain('23:55');

    // Pause stops ticking and preserves remaining time
    await act(async () => {
      captured!.actions.pausePomodoro();
    });
    expect(captured!.pomodoro.isRunning).toBe(false);
    const pausedAt = captured!.pomodoro.timeRemaining;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(captured!.pomodoro.timeRemaining).toBe(pausedAt);

    // Reset restores full duration for current mode
    await act(async () => {
      captured!.actions.resetPomodoro({ restart: false });
    });
    expect(captured!.pomodoro.isRunning).toBe(false);
    expect(captured!.pomodoro.timeRemaining).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60);
    expect(captured!.pomodoro.taskId).toBe(SAMPLE_TASK_A.id);

    // Switch mode to break loads break duration
    await act(async () => {
      captured!.actions.switchPomodoroMode('break');
    });
    expect(captured!.pomodoro.mode).toBe('break');
    expect(captured!.pomodoro.isRunning).toBe(false);
    expect(captured!.pomodoro.timeRemaining).toBe(EXPECTED_DEFAULT_BREAK_MINUTES * 60);

    // Switch back to work, start, advance 120s, and complete
    await act(async () => {
      captured!.actions.switchPomodoroMode('work');
    });
    await act(async () => {
      captured!.actions.startPomodoro(SAMPLE_TASK_A.id);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    await act(async () => {
      captured!.actions.completePomodoroSession();
    });

    expect(captured!.pomodoro.isRunning).toBe(false);
    expect(captured!.pomodoro.mode).toBe('break');
    const updatedTask = captured!.tasks.find(t => t.id === SAMPLE_TASK_A.id);
    expect(updatedTask?.completedPomodoros).toBe(1);
  });
});
