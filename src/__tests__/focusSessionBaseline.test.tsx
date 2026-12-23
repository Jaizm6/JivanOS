import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../context/AppContext';
import { useFocusSession } from '../context/FocusSessionContext';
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
    let focusApi!: ReturnType<typeof useFocusSession>;

    const Probe: React.FC = () => {
      focusApi = useFocusSession();
      return <TasksWidget />;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
        </AppProvider>
      );
    });

    expect(focusApi.session.status).toBe('idle');
    expect(focusApi.session.mode).toBe('focus');
    expect(focusApi.session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60);

    // Start on task A
    await act(async () => {
      focusApi.start(
        { itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title },
        EXPECTED_DEFAULT_FOCUS_MINUTES
      );
    });
    expect(focusApi.session.status).toBe('running');
    expect(focusApi.session.itemId).toBe(SAMPLE_TASK_A.id);
    expect(container.textContent).toContain('25:00');

    // Advance 65 seconds and verify chip updates
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
    });
    expect(focusApi.session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60 - 65);
    expect(container.textContent).toContain('23:55');

    // Pause stops ticking and preserves remaining time
    await act(async () => {
      focusApi.pause();
    });
    expect(focusApi.session.status).toBe('paused');
    const pausedAt = focusApi.session.remainingSec;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(focusApi.session.remainingSec).toBe(pausedAt);

    // Reset restores full duration for current mode
    await act(async () => {
      focusApi.reset({ restart: false });
    });
    expect(focusApi.session.status).toBe('idle');
    expect(focusApi.session.remainingSec).toBe(EXPECTED_DEFAULT_FOCUS_MINUTES * 60);
    expect(focusApi.session.itemId).toBe(SAMPLE_TASK_A.id);

    // Switch mode to break loads break duration
    await act(async () => {
      focusApi.switchMode('break');
    });
    expect(focusApi.session.mode).toBe('break');
    expect(focusApi.session.status).toBe('idle');
    expect(focusApi.session.remainingSec).toBe(EXPECTED_DEFAULT_BREAK_MINUTES * 60);

    // Switch back to focus, start, advance 120s, and complete
    await act(async () => {
      focusApi.switchMode('focus');
    });
    await act(async () => {
      focusApi.start({ itemType: 'task', itemId: SAMPLE_TASK_A.id, title: SAMPLE_TASK_A.title });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    await act(async () => {
      focusApi.finish();
    });

    expect(focusApi.session.status).toBe('idle');
    expect(focusApi.session.mode).toBe('break');
  });
});
