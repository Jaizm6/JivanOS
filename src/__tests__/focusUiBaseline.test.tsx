import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppProvider } from '../context/AppContext';
import { useFocusSession } from '../context/FocusSessionContext';
import { UniformTaskCard } from '../components/tasks/UniformTaskCard';
import { formatTimer } from '../utils/formatTimer';
import type { TaskItem } from '../types';
import { FOCUS_UI_SAMPLE_TASK_A } from './focusUiConstants';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FIXED_NOW = new Date('2026-12-22T10:00:00.000');

function makeTask(id: string, title: string): TaskItem {
  return {
    id,
    title,
    status: 'todo',
    completed: false,
    priority: 'medium',
    quadrant: 'urgent_important',
    dueDate: '2026-12-22',
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    category: 'work',
    tags: [],
    subtasks: [],
    createdAt: '2026-12-22T08:00:00.000Z',
  };
}

describe('HOTFIX N+12 Baseline Regression (text & task-row chips)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorage.clear();
    localStorage.setItem('jivanos_welcome_shown', 'true');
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

  it('renders active task-row timer chip text and session fields accurately', async () => {
    const task = makeTask(FOCUS_UI_SAMPLE_TASK_A.id, FOCUS_UI_SAMPLE_TASK_A.title);
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([task]));

    let focusApi!: ReturnType<typeof useFocusSession>;
    const Probe: React.FC = () => {
      focusApi = useFocusSession();
      return null;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
          <UniformTaskCard
            task={task}
            onToggleTask={() => {}}
            onToggleStar={() => {}}
            onOpenDetailTask={() => {}}
          />
        </AppProvider>
      );
    });

    await act(async () => {
      focusApi.start({ itemType: 'task', itemId: task.id, title: task.title }, 15);
    });

    expect(focusApi.session.title).toBe(task.title);
    expect(focusApi.session.mode).toBe('focus');
    expect(formatTimer(focusApi.session.remainingSec)).toBe('15:00');
    expect(container.textContent).toContain('15:00');

    await act(async () => {
      vi.advanceTimersByTime(65_000);
    });
    expect(container.textContent).toContain('13:55');

    await act(async () => {
      focusApi.pause();
    });
    expect(focusApi.session.status).toBe('paused');
    expect(formatTimer(focusApi.session.remainingSec)).toBe('13:55');
  });
});
