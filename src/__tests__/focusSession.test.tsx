import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BREAK_MINUTES,
  DEFAULT_FOCUS_MINUTES,
  FOCUS_MIN_MINUTES,
  FOCUS_MAX_MINUTES,
  FOCUS_SESSION_STORAGE_KEY,
  FocusSessionContextType,
  FocusSessionProvider,
  useFocusSession,
} from '../context/FocusSessionContext';
import {
  AppProvider,
  useAppActions,
  useAppSelector,
  shallowEqual,
} from '../context/AppContext';
import { ActiveSessionProvider, useActiveSession } from '../context/ActiveSessionContext';
import { UniformTaskCard } from '../components/tasks/UniformTaskCard';
import { formatTimer } from '../utils/formatTimer';
import { soundEngine } from '../utils/audio';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';
import {
  EXPECTED_DEBOUNCE_MS,
  EXPECTED_DEFAULT_BREAK_MINUTES,
  EXPECTED_DEFAULT_FOCUS_MINUTES,
  EXPECTED_MAX_MINUTES,
  EXPECTED_MIN_MINUTES,
  FOCUS_STORAGE_KEY,
  FROZEN_BASE_TIME,
  POMODORO_LOGS_STORAGE_KEY,
  SAMPLE_GOAL,
  SAMPLE_HABIT,
  SAMPLE_TASK_A,
  SAMPLE_TASK_B,
} from './focusSessionConstants';
import { Goal, Habit, PomodoroSession, TaskItem } from '../types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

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

function makeTask(id: string, title: string): TaskItem {
  return {
    id,
    title,
    priority: 'medium',
    quadrant: 'not_urgent_important',
    category: 'work',
    status: 'todo',
    completed: false,
    subtasks: [],
    estimatedPomodoros: 3,
    completedPomodoros: 0,
    recurring: 'none',
    dueDate: '2026-12-22',
    listId: 'inbox',
  };
}

function makeHabit(id: string, name: string): Habit {
  return {
    id,
    name,
    category: 'mind',
    color: '#10b981',
    icon: '🧘',
    targetDaysPerWeek: 7,
    frequency: 'daily',
    currentStreak: 0,
    bestStreak: 0,
    completionHistory: {},
    durationMinutes: 10,
    createdAt: '2026-12-22T10:00:00.000Z',
  };
}

function makeGoal(id: string, title: string): Goal {
  return {
    id,
    title,
    description: '',
    category: 'career',
    targetDate: '2027-01-31',
    progress: 0,
    status: 'on_track',
    color: '#6366f1',
    milestones: [],
    createdAt: '2026-12-22T10:00:00.000Z',
  };
}

describe('formatTimer', () => {
  it('formats MM:SS up to 60:00 and H:MM:SS strictly above 60 minutes', () => {
    expect(formatTimer(0)).toBe('00:00');
    expect(formatTimer(-10)).toBe('00:00');
    expect(formatTimer(5)).toBe('00:05');
    expect(formatTimer(1500)).toBe('25:00');
    expect(formatTimer(3599)).toBe('59:59');
    expect(formatTimer(3600)).toBe('60:00');
    expect(formatTimer(3601)).toBe('1:00:01');
    expect(formatTimer(5400)).toBe('1:30:00');
    expect(formatTimer(10800)).toBe('3:00:00');
  });
});

describe('FocusSessionContext unified store', () => {
  let container: HTMLDivElement;
  let root: Root;
  let mockIdb: MockIndexedDbControls;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_BASE_TIME);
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

  async function mountStandalone() {
    const logs: PomodoroSession[] = [];
    const bumpedTasks: string[] = [];
    const notifications: Array<{ title: string; body: string; category: string }> = [];
    let ctx!: FocusSessionContextType;

    const Probe: React.FC = () => {
      ctx = useFocusSession();
      return null;
    };

    const onAddLog = (entry: PomodoroSession) => logs.push(entry);
    const onIncrementTaskPomodoro = (taskId: string) => bumpedTasks.push(taskId);
    const onNotify = (title: string, body: string, category: string) =>
      notifications.push({ title, body, category });

    await act(async () => {
      root.render(
        <FocusSessionProvider
          onAddLog={onAddLog}
          onIncrementTaskPomodoro={onIncrementTaskPomodoro}
          onNotify={onNotify}
        >
          <Probe />
        </FocusSessionProvider>
      );
    });

    return {
      getCtx: () => ctx,
      logs,
      bumpedTasks,
      notifications,
    };
  }

  it('uses expected shared constants and storage key', () => {
    expect(DEFAULT_FOCUS_MINUTES).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES);
    expect(DEFAULT_BREAK_MINUTES).toBe(EXPECTED_DEFAULT_BREAK_MINUTES);
    expect(FOCUS_MIN_MINUTES).toBe(EXPECTED_MIN_MINUTES);
    expect(FOCUS_MAX_MINUTES).toBe(EXPECTED_MAX_MINUTES);
    expect(FOCUS_SESSION_STORAGE_KEY).toBe(FOCUS_STORAGE_KEY);
  });

  it('pause and resume are strictly idempotent', async () => {
    const playClickSpy = vi.spyOn(soundEngine, 'playClick').mockImplementation(() => {});
    const h = await mountStandalone();

    // Pause while idle does nothing
    await act(async () => {
      h.getCtx().pause();
    });
    expect(h.getCtx().session.status).toBe('idle');

    // Resume while idle does nothing
    await act(async () => {
      h.getCtx().resume();
    });
    expect(h.getCtx().session.status).toBe('idle');

    // Start, advance 30s, pause twice
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    expect(h.getCtx().session.status).toBe('running');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await act(async () => {
      h.getCtx().pause();
    });
    const pausedRemaining = h.getCtx().session.remainingSec;
    expect(h.getCtx().session.status).toBe('paused');
    expect(pausedRemaining).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 30);

    // Calling pause again while paused does NOT toggle back to running
    await act(async () => {
      h.getCtx().pause();
    });
    expect(h.getCtx().session.status).toBe('paused');
    expect(h.getCtx().session.remainingSec).toBe(pausedRemaining);

    // Resume once, then resume again (idempotent)
    playClickSpy.mockClear();
    await act(async () => {
      h.getCtx().resume();
    });
    const endAtAfterFirstResume = h.getCtx().session.endAt;
    expect(h.getCtx().session.status).toBe('running');
    expect(playClickSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    await act(async () => {
      h.getCtx().resume();
    });
    expect(h.getCtx().session.status).toBe('running');
    expect(h.getCtx().session.endAt).toBe(endAtAfterFirstResume);
    expect(playClickSpy).toHaveBeenCalledTimes(1);
    expect(h.notifications.filter(n => n.title === 'Focus started')).toHaveLength(1);
  });

  it('reset keeps the item and current mode configured minutes; 1..180 survive reset & mode switch', async () => {
    const h = await mountStandalone();

    for (let m = EXPECTED_MIN_MINUTES; m <= EXPECTED_MAX_MINUTES; m++) {
      await act(async () => {
        h.getCtx().setDuration(m, 'focus');
      });
      expect(h.getCtx().settings.focusMinutes).toBe(m);
      expect(h.getCtx().session.durationSec).toBe(m * 60);
    }

    // Clamps outside 1..180
    await act(async () => {
      h.getCtx().setDuration(0, 'focus');
    });
    expect(h.getCtx().settings.focusMinutes).toBe(EXPECTED_MIN_MINUTES);
    await act(async () => {
      h.getCtx().setDuration(250, 'focus');
    });
    expect(h.getCtx().settings.focusMinutes).toBe(EXPECTED_MAX_MINUTES);

    // Set 135m focus and 12m break, start task, advance, reset, switch modes
    await act(async () => {
      h.getCtx().setDuration(135, 'focus');
      h.getCtx().setDuration(12, 'break');
    });
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    // setDuration ignored while running
    await act(async () => {
      h.getCtx().setDuration(40);
    });
    expect(h.getCtx().session.durationSec).toBe(135 * 60);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await act(async () => {
      h.getCtx().pause();
    });
    // setDuration ignored while mid-session paused
    await act(async () => {
      h.getCtx().setDuration(40);
    });
    expect(h.getCtx().session.durationSec).toBe(135 * 60);

    // Reset keeps item and configured 135m
    await act(async () => {
      h.getCtx().reset();
    });
    expect(h.getCtx().session.status).toBe('idle');
    expect(h.getCtx().session.itemId).toBe(SAMPLE_TASK_A.id);
    expect(h.getCtx().session.durationSec).toBe(135 * 60);
    expect(h.getCtx().session.remainingSec).toBe(135 * 60);

    // Switch to break -> 12m, back to focus -> 135m
    await act(async () => {
      h.getCtx().switchMode('break');
    });
    expect(h.getCtx().session.mode).toBe('break');
    expect(h.getCtx().session.durationSec).toBe(12 * 60);
    expect(h.getCtx().session.itemId).toBe(SAMPLE_TASK_A.id);

    await act(async () => {
      h.getCtx().switchMode('focus');
    });
    expect(h.getCtx().session.mode).toBe('focus');
    expect(h.getCtx().session.durationSec).toBe(135 * 60);
    expect(h.getCtx().session.itemId).toBe(SAMPLE_TASK_A.id);
  });

  it('recomputes remaining time accurately after Date.now jumps 90s with no ticks', async () => {
    const h = await mountStandalone();
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    expect(h.getCtx().session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60);

    // Jump wall clock forward 90s without firing interval callbacks
    vi.setSystemTime(FROZEN_BASE_TIME + 90_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(h.getCtx().session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 90);
    expect(h.getCtx().getRemainingForItem('task', SAMPLE_TASK_A.id)).toBe(
      EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 90
    );
  });

  it('persists debounced (1500ms) and reloads accurately while running, after endAt passed, and while paused', async () => {
    const playTimerCompleteSpy = vi
      .spyOn(soundEngine, 'playTimerComplete')
      .mockImplementation(() => {});

    // 1. Save a running session
    const h1 = await mountStandalone();
    await act(async () => {
      h1.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    // Not written immediately before debounce
    expect(localStorage.getItem(FOCUS_STORAGE_KEY)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPECTED_DEBOUNCE_MS + 50);
    });
    const rawRunning = localStorage.getItem(FOCUS_STORAGE_KEY);
    expect(rawRunning).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    // 2. Reload while running (endAt still in future, 100s elapsed total)
    vi.setSystemTime(FROZEN_BASE_TIME + 100_000);
    const h2 = await mountStandalone();
    expect(h2.getCtx().session.status).toBe('running');
    expect(h2.getCtx().session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 100);
    expect(h2.logs).toHaveLength(0);

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    // 3. Reload after endAt already passed -> completes ONCE, NO sound
    localStorage.setItem(FOCUS_STORAGE_KEY, rawRunning!);
    vi.setSystemTime(FROZEN_BASE_TIME + 26 * 60 * 1000);
    const h3 = await mountStandalone();
    expect(h3.getCtx().session.status).toBe('idle');
    expect(h3.getCtx().session.mode).toBe('break');
    expect(h3.logs).toHaveLength(1);
    expect(h3.logs[0].durationMinutes).toBe(25);
    expect(h3.bumpedTasks).toEqual([SAMPLE_TASK_A.id]);
    expect(h3.notifications).toHaveLength(1);
    expect(h3.notifications[0].title).toBe('Focus complete');
    expect(playTimerCompleteSpy).not.toHaveBeenCalled();

    // 4. Reload while paused
    await act(async () => {
      h3.getCtx().setDuration(30, 'focus');
      h3.getCtx().switchMode('focus');
    });
    await act(async () => {
      h3.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_B.id, title: SAMPLE_TASK_B.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    await act(async () => {
      h3.getCtx().pause();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPECTED_DEBOUNCE_MS + 50);
    });
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    const h4 = await mountStandalone();
    expect(h4.getCtx().session.status).toBe('paused');
    expect(h4.getCtx().session.itemId).toBe(SAMPLE_TASK_B.id);
    expect(h4.getCtx().session.remainingSec).toBe(30 * 60 - 120);
  });

  it('completes at 00:00 exactly once with playTimerComplete (not playSuccessChime), bumps task only on focus', async () => {
    const playTimerCompleteSpy = vi
      .spyOn(soundEngine, 'playTimerComplete')
      .mockImplementation(() => {});
    const playSuccessChimeSpy = vi
      .spyOn(soundEngine, 'playSuccessChime')
      .mockImplementation(() => {});

    const h = await mountStandalone();
    await act(async () => {
      h.getCtx().setDuration(1, 'focus');
      h.getCtx().setDuration(1, 'break');
    });

    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });

    expect(playTimerCompleteSpy).toHaveBeenCalledTimes(1);
    expect(playSuccessChimeSpy).not.toHaveBeenCalled();
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toMatchObject({
      taskId: SAMPLE_TASK_A.id,
      taskTitle: SAMPLE_TASK_A.title,
      itemType: 'task',
      itemId: SAMPLE_TASK_A.id,
      durationMinutes: 1,
      mode: 'work',
    });
    expect(h.bumpedTasks).toEqual([SAMPLE_TASK_A.id]);
    expect(h.notifications.filter(n => n.title === 'Focus complete')).toHaveLength(1);
    expect(h.getCtx().session.status).toBe('idle');
    expect(h.getCtx().session.mode).toBe('break');
    expect(h.getCtx().session.remainingSec).toBe(60);

    // Run break to 00:00 -> must NOT bump completedPomodoros
    playTimerCompleteSpy.mockClear();
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    // Note: starting same idle item keeps current mode ('break')
    expect(h.getCtx().session.mode).toBe('break');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
    });
    expect(playTimerCompleteSpy).toHaveBeenCalledTimes(1);
    expect(h.bumpedTasks).toEqual([SAMPLE_TASK_A.id]);
    expect(h.logs).toHaveLength(2);
    expect(h.logs[1].mode).toBe('break');
    expect(h.notifications.filter(n => n.title === 'Break over')).toHaveLength(1);
    expect(h.getCtx().session.mode).toBe('focus');
  });

  it('pauses first item when starting second item and restores first when switching back', async () => {
    const h = await mountStandalone();
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });

    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_B.id, title: SAMPLE_TASK_B.title });
    });
    expect(h.getCtx().session.itemId).toBe(SAMPLE_TASK_B.id);
    expect(h.getCtx().pausedByItem[`task:${SAMPLE_TASK_A.id}`].remainingSec).toBe(
      EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 120
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });

    // Switch back to A -> restores A's paused remaining time and saves B
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    expect(h.getCtx().session.itemId).toBe(SAMPLE_TASK_A.id);
    expect(h.getCtx().session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 120);
    expect(h.getCtx().pausedByItem[`task:${SAMPLE_TASK_B.id}`].remainingSec).toBe(
      EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 45
    );
  });

  it('finish() logs elapsed minutes (min 1 if >=30s) and writes no log under 30s', async () => {
    const h = await mountStandalone();

    // Under 30s -> no log, no task bump
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    await act(async () => {
      h.getCtx().finish();
    });
    expect(h.logs).toHaveLength(0);
    expect(h.bumpedTasks).toHaveLength(0);
    expect(h.getCtx().session.status).toBe('idle');

    // 45s -> rounds to 1 min log + bump
    await act(async () => {
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    await act(async () => {
      h.getCtx().finish();
    });
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0].durationMinutes).toBe(1);
    expect(h.bumpedTasks).toEqual([SAMPLE_TASK_A.id]);

    // 250s (4m 10s) -> rounds to 4 min log
    await act(async () => {
      h.getCtx().switchMode('focus');
      h.getCtx().start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250_000);
    });
    await act(async () => {
      h.getCtx().finish();
    });
    expect(h.logs).toHaveLength(2);
    expect(h.logs[1].durationMinutes).toBe(4);
  });

  it('habit and goal sessions play playTimerComplete, notify, and log at 00:00 without bumping tasks', async () => {
    const playTimerCompleteSpy = vi
      .spyOn(soundEngine, 'playTimerComplete')
      .mockImplementation(() => {});
    const h = await mountStandalone();

    await act(async () => {
      h.getCtx().setDuration(1, 'focus');
    });

    // Habit session
    await act(async () => {
      h.getCtx().start({ itemType: 'habit', itemId: SAMPLE_HABIT.id, title: SAMPLE_HABIT.name });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(62_000);
    });
    expect(playTimerCompleteSpy).toHaveBeenCalledTimes(1);
    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toMatchObject({
      itemType: 'habit',
      itemId: SAMPLE_HABIT.id,
      taskId: undefined,
      taskTitle: SAMPLE_HABIT.name,
      durationMinutes: 1,
      mode: 'work',
    });
    expect(h.bumpedTasks).toHaveLength(0);

    // Goal session
    await act(async () => {
      h.getCtx().switchMode('focus');
      h.getCtx().start({ itemType: 'goal', itemId: SAMPLE_GOAL.id, title: SAMPLE_GOAL.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(62_000);
    });
    expect(playTimerCompleteSpy).toHaveBeenCalledTimes(2);
    expect(h.logs).toHaveLength(2);
    expect(h.logs[1]).toMatchObject({
      itemType: 'goal',
      itemId: SAMPLE_GOAL.id,
      taskId: undefined,
      taskTitle: SAMPLE_GOAL.title,
      durationMinutes: 1,
      mode: 'work',
    });
    expect(h.bumpedTasks).toHaveLength(0);
  });
});

describe('AppContext + ActiveSessionContext + UniformTaskCard integration', () => {
  let container: HTMLDivElement;
  let root: Root;
  let mockIdb: MockIndexedDbControls;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_BASE_TIME);
    installTestShims();
    localStorage.clear();
    localStorage.setItem(
      'jivanos_state_v1_tasks',
      JSON.stringify([
        makeTask(SAMPLE_TASK_A.id, SAMPLE_TASK_A.title),
        makeTask(SAMPLE_TASK_B.id, SAMPLE_TASK_B.title),
      ])
    );
    localStorage.setItem(
      'jivanos_state_v1_habits',
      JSON.stringify([makeHabit(SAMPLE_HABIT.id, SAMPLE_HABIT.name)])
    );
    localStorage.setItem(
      'jivanos_state_v1_goals',
      JSON.stringify([makeGoal(SAMPLE_GOAL.id, SAMPLE_GOAL.title)])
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

  it('does not seed default pomodoro logs when storage is empty', async () => {
    let logs: PomodoroSession[] = [];
    const Probe: React.FC = () => {
      logs = useAppSelector(s => s.pomodoroLogs);
      return null;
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

    expect(localStorage.getItem(POMODORO_LOGS_STORAGE_KEY)).toBeNull();
    expect(logs).toEqual([]);
  });

  it('stops active session and clears stored progress when task/habit/goal is deleted or task completed', async () => {
    let appState!: {
      pomodoro: ReturnType<typeof useAppSelector<any>>;
      actions: ReturnType<typeof useAppActions>;
      focus: FocusSessionContextType;
      activeSession: ReturnType<typeof useActiveSession>;
    };

    const Probe: React.FC = () => {
      const pomodoro = useAppSelector(s => s.pomodoro, shallowEqual);
      const actions = useAppActions();
      const focus = useFocusSession();
      const activeSession = useActiveSession();
      appState = { pomodoro, actions, focus, activeSession };
      return null;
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

    // Start task A, pause via switching to task B, verify both active & stored clear properly
    await act(async () => {
      appState.actions.startPomodoro(SAMPLE_TASK_A.id);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    await act(async () => {
      appState.actions.startPomodoro(SAMPLE_TASK_B.id);
    });
    expect(appState.pomodoro.taskId).toBe(SAMPLE_TASK_B.id);
    expect(appState.focus.pausedByItem[`task:${SAMPLE_TASK_A.id}`]).toBeDefined();

    // ActiveSessionContext reflects the SAME single timer
    expect(appState.activeSession.sessions).toHaveLength(1);
    expect(appState.activeSession.session.activeId).toBe(SAMPLE_TASK_B.id);
    expect(appState.activeSession.isPiPVisible).toBe(true);

    // Complete active task B -> stops session
    await act(async () => {
      appState.actions.toggleTask(SAMPLE_TASK_B.id);
    });
    expect(appState.focus.session.status).toBe('idle');
    expect(appState.focus.session.itemId).toBeNull();

    // Delete stored task A -> clears pausedByItem entry
    await act(async () => {
      appState.actions.deleteTask(SAMPLE_TASK_A.id);
    });
    expect(appState.focus.pausedByItem[`task:${SAMPLE_TASK_A.id}`]).toBeUndefined();

    // Start habit session, delete habit -> stops session
    await act(async () => {
      appState.activeSession.startSession(SAMPLE_HABIT.id, 'habit', SAMPLE_HABIT.name, 'focus', 600);
    });
    expect(appState.focus.session.itemType).toBe('habit');
    await act(async () => {
      appState.actions.deleteHabit(SAMPLE_HABIT.id);
    });
    expect(appState.focus.session.status).toBe('idle');
    expect(appState.focus.session.itemId).toBeNull();

    // Start goal session, delete goal -> stops session
    await act(async () => {
      appState.focus.start({ itemType: 'goal', itemId: SAMPLE_GOAL.id, title: SAMPLE_GOAL.title });
    });
    expect(appState.focus.session.itemType).toBe('goal');
    await act(async () => {
      appState.actions.deleteGoal(SAMPLE_GOAL.id);
    });
    expect(appState.focus.session.status).toBe('idle');
    expect(appState.focus.session.itemId).toBeNull();
  });

  it('task-card Focus click produces no duplicate sound or notification', async () => {
    const playClickSpy = vi.spyOn(soundEngine, 'playClick').mockImplementation(() => {});
    const playSuccessChimeSpy = vi
      .spyOn(soundEngine, 'playSuccessChime')
      .mockImplementation(() => {});

    let notifications: Array<{ title: string }> = [];
    const task = makeTask(SAMPLE_TASK_A.id, SAMPLE_TASK_A.title);

    const Harness: React.FC = () => {
      notifications = useAppSelector(s => s.notifications);
      return (
        <UniformTaskCard
          task={task}
          onToggleTask={() => {}}
          onToggleStar={() => {}}
          onOpenDetailTask={() => {}}
        />
      );
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <Harness />
          </ActiveSessionProvider>
        </AppProvider>
      );
    });

    const expandBtn = container.querySelector('button[title="Show subtasks & actions"]') as HTMLButtonElement | null;
    expect(expandBtn).not.toBeNull();
    await act(async () => {
      expandBtn!.click();
    });

    const focusBtn = Array.from(container.querySelectorAll('button')).find(btn =>
      btn.textContent?.includes('Focus')
    );
    expect(focusBtn).toBeDefined();

    const initialNotifCount = notifications.length;

    // Start
    await act(async () => {
      focusBtn!.click();
    });
    expect(playClickSpy).toHaveBeenCalledTimes(1);
    expect(playSuccessChimeSpy).not.toHaveBeenCalled();
    expect(notifications.filter(n => n.title === 'Focus started')).toHaveLength(1);
    expect(notifications).toHaveLength(initialNotifCount + 1);

    // Pause
    playClickSpy.mockClear();
    await act(async () => {
      focusBtn!.click();
    });
    expect(playClickSpy).not.toHaveBeenCalled();
    expect(notifications.filter(n => n.title === 'Focus started')).toHaveLength(1);
    expect(notifications).toHaveLength(initialNotifCount + 1);

    // Resume -> 1 click sound, NO new notification
    await act(async () => {
      focusBtn!.click();
    });
    expect(playClickSpy).toHaveBeenCalledTimes(1);
    expect(playSuccessChimeSpy).not.toHaveBeenCalled();
    expect(notifications.filter(n => n.title === 'Focus started')).toHaveLength(1);
    expect(notifications).toHaveLength(initialNotifCount + 1);
  });
});
