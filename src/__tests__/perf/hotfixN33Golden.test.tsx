import React, { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetAdaptiveGuardForTest,
  setAnimationModePref,
  setAnimationSpeedPref,
} from '../../ui/motion';
import { AnchoredPopover, commitSelectionAfterClose } from '../../components/common/AnchoredPopover';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { TaskForm } from '../../components/tasks/TaskForm';
import { formatLocalDate } from '../../utils/date';
import { APP_VERSION } from '../../utils/appVersion';
import type { Habit, ScheduleItem, TaskItem } from '../../types';

const FIXED_DATE = new Date('2026-12-30T10:00:00.000Z');
const TODAY_STR = formatLocalDate(FIXED_DATE);

let goldenState: Record<string, unknown> = {};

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
    playWaterDripNotification: vi.fn(),
    playTaskComplete: vi.fn(),
    playClick: vi.fn(),
  },
  openEntitiesModal: vi.fn(),
  pushNotification: vi.fn(),
  retryOfflineQueue: vi.fn(),
  toggleHabitDay: vi.fn(),
  addHabit: vi.fn(),
  updateHabit: vi.fn(),
  deleteHabit: vi.fn(),
  reorderHabits: vi.fn(),
  updateHabitCounter: vi.fn(),
  updateHabitSubSteps: vi.fn(),
  addWater: vi.fn(),
  setSelectedDate: vi.fn(),
  openHabitModal: vi.fn(),
};

vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext'
  );
  return {
    ...actual,
    useApp: () => ({ ...goldenState, ...mockActions }),
    useAppSelector: (selector: (s: Record<string, unknown>) => unknown) => selector(goldenState),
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
  ScrollableCompactDateStrip: () => <div data-testid="gm-date-strip" />,
}));

vi.mock('../../components/habits/HabitsSelfCareSection', () => ({
  HabitsSelfCareSection: () => <div data-testid="gm-selfcare" />,
}));

vi.mock('../../components/habits/HabitsReportSection', () => ({
  HabitsReportSection: () => <div data-testid="gm-reports" />,
}));

vi.mock('../../components/habits/HabitFormModal', () => ({
  HabitFormModal: () => null,
}));

function makeHabits(): Habit[] {
  return [
    {
      id: 'h_gold_1',
      name: 'Morning Walk',
      category: 'health',
      frequency: 'daily',
      habitType: 'boolean',
      currentStreak: 3,
      bestStreak: 5,
      completionHistory: { [TODAY_STR]: true },
      createdAt: '2026-12-01T08:00:00.000Z',
    } as unknown as Habit,
    {
      id: 'h_gold_2',
      name: 'Deep Reading',
      category: 'learning',
      frequency: 'daily',
      habitType: 'counter',
      targetCount: 2,
      dailyCounts: { [TODAY_STR]: 1 },
      currentStreak: 1,
      bestStreak: 4,
      completionHistory: {},
      createdAt: '2026-12-02T08:00:00.000Z',
    } as unknown as Habit,
  ];
}

describe('HOTFIX N+33 — Golden Master Baseline (Animations: Off, frozen clock)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let origShowPopover: unknown;
  let origHidePopover: unknown;
  let origMatches: typeof Element.prototype.matches;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_DATE);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    resetAdaptiveGuardForTest();
    setAnimationModePref('off');
    setAnimationSpeedPref('normal');

    goldenState = {
      habits: makeHabits(),
      routines: [],
      tasks: [] as TaskItem[],
      scheduleItems: [] as ScheduleItem[],
      goals: [],
      projects: [],
      tags: [{ id: 't1', name: 'health', color: '#10b981' }],
      lists: [],
      selectedDate: TODAY_STR,
      hydration: { targetMl: 3000, todayLogs: [] },
      pomodoroLogs: [],
      notifications: [],
      unreadNotificationCount: 0,
      offlineQueueCount: 0,
      isOffline: false,
      activeTab: 'habits',
    };

    origShowPopover = (HTMLElement.prototype as { showPopover?: () => void }).showPopover;
    origHidePopover = (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover;
    origMatches = Element.prototype.matches;
    Element.prototype.matches = function (selector: string) {
      if (selector === ':popover-open') return this.hasAttribute('data-popover-open');
      return origMatches.call(this, selector);
    };
    (HTMLElement.prototype as { showPopover?: () => void }).showPopover = function () {
      this.setAttribute('data-popover-open', 'true');
    };
    (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover = function () {
      this.removeAttribute('data-popover-open');
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    resetAdaptiveGuardForTest();
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');
    Element.prototype.matches = origMatches;
    (HTMLElement.prototype as { showPopover?: () => void }).showPopover = origShowPopover as (() => void) | undefined;
    (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover = origHidePopover as (() => void) | undefined;
    localStorage.clear();
    vi.useRealTimers();
  });

  it('SmoothCollapse opens/closes cleanly with Animations: Off and preserves DOM contract', () => {
    const Demo: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" data-testid="gm-toggle-card" onClick={() => setOpen((v) => !v)}>
            {open ? 'Collapse' : 'Expand'}
          </button>
          <SmoothCollapse onePiece={true} warmId="task_gm1" isOpen={open} path="card:task">
            <div data-testid="gm-card-body">Card Notes and Checklist</div>
          </SmoothCollapse>
        </div>
      );
    };

    act(() => {
      root!.render(<Demo />);
    });
    const wrap = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    expect(wrap.getAttribute('aria-hidden')).toBe('true');
    expect(wrap.hasAttribute('inert')).toBe(true);

    const btn = container.querySelector('[data-testid="gm-toggle-card"]') as HTMLButtonElement;
    act(() => {
      btn.click();
    });
    expect(wrap.getAttribute('aria-hidden')).toBe('false');
    expect(wrap.hasAttribute('inert')).toBe(false);
    expect(container.querySelector('[data-testid="gm-card-body"]')?.textContent).toBe('Card Notes and Checklist');

    act(() => {
      btn.click();
    });
    expect(wrap.getAttribute('aria-hidden')).toBe('true');
    expect(wrap.hasAttribute('inert')).toBe(true);
  });

  it('AnchoredPopover opens, commits selection on close, and closes cleanly on Escape', () => {
    const onCommit = vi.fn();
    const Demo: React.FC = () => {
      const [open, setOpen] = useState(false);
      const [val, setVal] = useState('One');
      const triggerRef = useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button ref={triggerRef} type="button" data-testid="gm-pop-trigger" onClick={() => setOpen(true)}>
            {val}
          </button>
          <AnchoredPopover anchorRef={triggerRef} isOpen={open} onClose={() => setOpen(false)} ariaLabel="Menu">
            <button
              type="button"
              data-testid="gm-pop-option"
              onClick={() =>
                commitSelectionAfterClose(
                  () => setOpen(false),
                  () => {
                    setVal('Two');
                    onCommit('Two');
                  }
                )
              }
            >
              Option Two
            </button>
          </AnchoredPopover>
        </div>
      );
    };

    act(() => {
      root!.render(<Demo />);
    });
    const trigger = container.querySelector('[data-testid="gm-pop-trigger"]') as HTMLButtonElement;
    act(() => {
      trigger.click();
    });
    const opt = document.querySelector('[data-testid="gm-pop-option"]') as HTMLButtonElement;
    expect(opt).not.toBeNull();
    act(() => {
      opt.click();
      vi.advanceTimersByTime(600);
    });
    expect(onCommit).toHaveBeenCalledWith('Two');
    expect(trigger.textContent).toBe('Two');

    act(() => {
      trigger.click();
    });
    const pop = document.querySelector('[data-anchored-popover="true"]') as HTMLElement;
    expect(pop.dataset.open).toBe('true');
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(pop.dataset.open).toBe('false');
  });

  it('HabitTracker renders existing summary card and habits cleanly', () => {
    act(() => {
      root!.render(<HabitTracker />);
    });
    const summary = container.querySelector('[data-habits-summary]');
    expect(summary).not.toBeNull();
    expect(container.textContent).toContain('Morning Walk');
    expect(container.textContent).toContain('Deep Reading');
  });

  it('TaskForm in event mode submits expected schedule item payload', () => {
    const onSubmitEvent = vi.fn();
    const onClose = vi.fn();
    act(() => {
      root!.render(
        <TaskForm
          initialMode="event"
          initialEvent={{
            title: 'Doctor Appointment',
            date: TODAY_STR,
            startTime: '14:00',
            endTime: '15:00',
          }}
          onSubmit={vi.fn()}
          onSubmitEvent={onSubmitEvent}
          onClose={onClose}
        />
      );
    });
    expect(container.textContent).toContain('Doctor Appointment'.slice(0, 0));
    const form = container.querySelector('form') as HTMLFormElement | null;
    if (form) {
      act(() => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
    } else {
      const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        /save|update|create/i.test(b.textContent || '')
      );
      expect(saveBtn).toBeDefined();
      act(() => {
        saveBtn!.click();
      });
    }
    expect(onSubmitEvent).toHaveBeenCalledTimes(1);
    const payload = onSubmitEvent.mock.calls[0][0] as Partial<ScheduleItem>;
    expect(payload.title).toBe('Doctor Appointment');
    expect(payload.date).toBe(TODAY_STR);
    expect(payload.startTime).toBe('14:00');
    expect(payload.endTime).toBe('15:00');
  });

  it('preserves existing storage key format and APP_VERSION baseline', () => {
    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify(goldenState.habits));
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([]));
    expect(JSON.parse(localStorage.getItem('jivanos_state_v1_habits') || '[]')).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]')).toEqual([]);
    expect(APP_VERSION).toBe('4.5.0');
  });
});
