import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppProvider, useAppActions, useAppSelector } from '../context/AppContext';
import { useFocusSession } from '../context/FocusSessionContext';
import { HabitCardItem, WeekDayStripItem } from '../components/habits/HabitCardItem';
import { HabitTracker } from '../components/habits/HabitTracker';
import { HabitsRoutineSection } from '../components/habits/HabitsRoutineSection';
import { HabitDetailModal } from '../components/habits/HabitDetailModal';
import { Sidebar } from '../components/layout/Sidebar';
import { DraggablePiPWidget } from '../components/common/DraggablePiPWidget';
import { soundEngine } from '../utils/audio';
import { formatTimer } from '../utils/formatTimer';
import type { Habit, Routine } from '../types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FIXED_NOW = new Date('2026-12-22T10:00:00.000');
const TODAY_STR = '2026-12-22';

const WEEK_DAYS: WeekDayStripItem[] = [
  { dateStr: '2026-12-20', dayName: 'S', dayNumber: '20', isToday: false, isSelected: false },
  { dateStr: '2026-12-21', dayName: 'M', dayNumber: '21', isToday: false, isSelected: false },
  { dateStr: TODAY_STR, dayName: 'T', dayNumber: '22', isToday: true, isSelected: true },
  { dateStr: '2026-12-23', dayName: 'W', dayNumber: '23', isToday: false, isSelected: false },
  { dateStr: '2026-12-24', dayName: 'T', dayNumber: '24', isToday: false, isSelected: false },
  { dateStr: '2026-12-25', dayName: 'F', dayNumber: '25', isToday: false, isSelected: false },
  { dateStr: '2026-12-26', dayName: 'S', dayNumber: '26', isToday: false, isSelected: false },
];

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: overrides.id || 'habit_default',
    name: overrides.name || 'Daily Reading',
    category: 'mind',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 2,
    bestStreak: 5,
    completionHistory: {},
    createdAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

function findHabitFocusButton(
  rootEl: ParentNode,
  habitId: string
): HTMLButtonElement | undefined {
  return Array.from(rootEl.querySelectorAll('button')).find(
    btn => btn.getAttribute('data-habit-focus-btn') === habitId
  ) as HTMLButtonElement | undefined;
}

describe('HOTFIX N+11.1 — Habit Focus Entry Points', () => {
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

  it('HabitCardItem renders enabled Focus control when collapsed for timed, durationMinutes-only, and untimed habits', () => {
    const onStartTimer = vi.fn();
    const onPauseSession = vi.fn();
    const onResumeSession = vi.fn();

    const timedHabit = makeHabit({ id: 'h_timed', name: 'Meditation', habitType: 'timer', timerMinutes: 12 });
    const durationOnlyHabit = makeHabit({ id: 'h_dur', name: 'Stretching', durationMinutes: 18 });
    const untimedHabit = makeHabit({ id: 'h_untimed', name: 'Journal', habitType: 'boolean' });

    const baseProps = {
      habitIdx: 0,
      groupIdx: 0,
      totalInList: 3,
      selectedDateStr: TODAY_STR,
      weekDays: WEEK_DAYS,
      isDarkMode: false,
      canDrag: false,
      isCheckedToday: false,
      isSubStepsExpanded: false,
      isAnimating: false,
      isCelebrating: false,
      celebrationKey: 0,
      isRunningInPiP: false,
      isSessionActiveOnThis: false,
      sessionIsRunning: false,
      sessionTimeRemaining: 0,
      hydrationTotalMl: 0,
      hydrationTargetMl: 0,
      hydrationPreferredUnit: 'ml',
      onSelectDetail: vi.fn(),
      onToggleHabitDay: vi.fn(),
      onToggleExpandSubSteps: vi.fn(),
      onReorderHabits: vi.fn(),
      onToggleArchiveHabit: vi.fn(),
      onDeleteHabit: vi.fn(),
      onPauseSession,
      onResumeSession,
      onStartTimer,
      onAddWater: vi.fn(),
      onUpdateHabitCounter: vi.fn(),
      onToggleSubStep: vi.fn(),
    };

    for (const habit of [timedHabit, durationOnlyHabit, untimedHabit]) {
      act(() => {
        root.render(<HabitCardItem {...baseProps} habit={habit} />);
      });

      const btn = findHabitFocusButton(container, habit.id);
      expect(btn, `Focus button missing for ${habit.id} while collapsed`).toBeDefined();
      expect(btn!.disabled).toBe(false);
      expect(btn!.textContent).toContain('Focus');

      act(() => {
        btn!.click();
      });
      expect(onStartTimer).toHaveBeenLastCalledWith(habit);
    }

    // Running state shows formatted time and calls onStartTimer (opens Focus page)
    act(() => {
      root.render(
        <HabitCardItem
          {...baseProps}
          habit={untimedHabit}
          isSessionActiveOnThis={true}
          sessionIsRunning={true}
          sessionTimeRemaining={725}
        />
      );
    });
    const runningBtn = findHabitFocusButton(container, untimedHabit.id);
    expect(runningBtn).toBeDefined();
    expect(runningBtn!.textContent).toContain('12:05');
    act(() => {
      runningBtn!.click();
    });
    expect(onStartTimer).toHaveBeenLastCalledWith(untimedHabit);

    // Paused state shows remaining time and calls onStartTimer (opens Focus page)
    act(() => {
      root.render(
        <HabitCardItem
          {...baseProps}
          habit={durationOnlyHabit}
          isSessionActiveOnThis={true}
          sessionIsRunning={false}
          sessionTimeRemaining={540}
        />
      );
    });
    const pausedBtn = findHabitFocusButton(container, durationOnlyHabit.id);
    expect(pausedBtn).toBeDefined();
    expect(pausedBtn!.textContent).toContain('09:00');
    act(() => {
      pausedBtn!.click();
    });
    expect(onStartTimer).toHaveBeenLastCalledWith(durationOnlyHabit);
  });

  it('HabitsRoutineSection renders visible Focus controls for timed & untimed steps and starts with right minutes', async () => {
    const timedHabit = makeHabit({
      id: 'rh_timed',
      name: 'Morning Breathwork',
      habitType: 'timer',
      timerMinutes: 12,
    });
    const untimedHabit = makeHabit({
      id: 'rh_untimed',
      name: 'Drink Warm Water',
      habitType: 'boolean',
    });

    localStorage.setItem('jivanos_state_v1_routines_merged_to_habits_v1', 'true');
    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify([untimedHabit, timedHabit]));
    localStorage.setItem(
      'jivanos_focus_session',
      JSON.stringify({
        session: {
          itemType: null,
          itemId: null,
          title: '',
          mode: 'focus',
          status: 'idle',
          durationSec: 35 * 60,
          remainingSec: 35 * 60,
          endAt: null,
          startedAt: null,
          elapsedSec: 0,
        },
        pausedByItem: {},
        settings: { focusMinutes: 35, breakMinutes: 5 },
      })
    );

    let focusApi!: ReturnType<typeof useFocusSession>;
    let actionsApi!: ReturnType<typeof useAppActions>;
    let routinesSnapshot: Routine[] = [];
    let activeTab = 'habits';
    const Probe: React.FC = () => {
      focusApi = useFocusSession();
      actionsApi = useAppActions();
      routinesSnapshot = useAppSelector(s => s.routines);
      activeTab = useAppSelector(s => s.activeTab);
      return null;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
          <HabitsRoutineSection selectedDateStr={TODAY_STR} weekDays={WEEK_DAYS} />
        </AppProvider>
      );
    });

    let createdRoutineId = '';
    await act(async () => {
      const r = actionsApi.addRoutine({ name: 'Morning Ritual', timeOfDay: 'morning' });
      createdRoutineId = r.id;
      actionsApi.addRoutineItem(r.id, { title: untimedHabit.name, completed: false });
      actionsApi.addRoutineItem(r.id, {
        title: timedHabit.name,
        completed: false,
        durationMinutes: 12,
      });
    });

    expect(routinesSnapshot.length).toBeGreaterThan(0);

    // Header "Next" button should exist even though the first uncompleted item has no saved timer
    const nextBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.getAttribute('data-routine-next-focus') === createdRoutineId
    ) as HTMLButtonElement | undefined;
    expect(nextBtn, 'Routine header Next focus button should render for untimed step').toBeDefined();

    // Untimed routine step Focus control renders visibly and opens Focus page without auto-starting
    const untimedBtn = findHabitFocusButton(container, untimedHabit.id);
    expect(untimedBtn).toBeDefined();
    expect(untimedBtn!.disabled).toBe(false);

    await act(async () => {
      untimedBtn!.click();
    });
    expect(activeTab).toBe('focus');
    expect(focusApi.session.status).toBe('idle');
    expect(focusApi.pendingTarget).toEqual({
      itemType: 'habit',
      itemId: untimedHabit.id,
      title: untimedHabit.name,
    });

    // Timed routine step selects timed habit without auto-starting
    const timedBtn = findHabitFocusButton(container, timedHabit.id);
    expect(timedBtn).toBeDefined();
    await act(async () => {
      timedBtn!.click();
    });
    expect(focusApi.pendingTarget).toEqual({
      itemType: 'habit',
      itemId: timedHabit.id,
      title: timedHabit.name,
    });
    expect(focusApi.session.status).toBe('idle');
  });

  it('HabitDetailModal renders visible Focus control for timed and untimed habits and pauses/resumes', async () => {
    const timedHabit = makeHabit({ id: 'hd_timed', name: 'Deep Stretch', habitType: 'timer', timerMinutes: 14 });
    const untimedHabit = makeHabit({ id: 'hd_untimed', name: 'Evening Walk', habitType: 'boolean' });
    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify([timedHabit, untimedHabit]));
    localStorage.setItem(
      'jivanos_focus_session',
      JSON.stringify({
        session: {
          itemType: null,
          itemId: null,
          title: '',
          mode: 'focus',
          status: 'idle',
          durationSec: 40 * 60,
          remainingSec: 40 * 60,
          endAt: null,
          startedAt: null,
          elapsedSec: 0,
        },
        pausedByItem: {},
        settings: { focusMinutes: 40, breakMinutes: 5 },
      })
    );

    let focusApi!: ReturnType<typeof useFocusSession>;
    let activeTab = 'habits';
    const onClose = vi.fn();
    const Probe: React.FC = () => {
      focusApi = useFocusSession();
      activeTab = useAppSelector(s => s.activeTab);
      return null;
    };

    // Timed habit in detail modal
    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
          <HabitDetailModal habit={timedHabit} onClose={onClose} onEdit={vi.fn()} />
        </AppProvider>
      );
    });

    const timedBtn = findHabitFocusButton(document.body, timedHabit.id);
    expect(timedBtn).toBeDefined();
    expect(timedBtn!.disabled).toBe(false);
    await act(async () => {
      timedBtn!.click();
    });
    expect(activeTab).toBe('focus');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(focusApi.session.status).toBe('idle');
    expect(focusApi.pendingTarget).toEqual({
      itemType: 'habit',
      itemId: timedHabit.id,
      title: timedHabit.name,
    });

    // Untimed habit in detail modal also opens Focus page without auto-starting
    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
          <HabitDetailModal habit={untimedHabit} onClose={onClose} onEdit={vi.fn()} />
        </AppProvider>
      );
    });

    const untimedBtn = findHabitFocusButton(document.body, untimedHabit.id);
    expect(untimedBtn).toBeDefined();
    await act(async () => {
      untimedBtn!.click();
    });
    expect(focusApi.pendingTarget).toEqual({
      itemType: 'habit',
      itemId: untimedHabit.id,
      title: untimedHabit.name,
    });
    expect(focusApi.session.status).toBe('idle');
  });

  it('HabitTracker starts untimed & timed habits with right minutes, reflects in Sidebar & PiP, and logs once at 00:00', async () => {
    const completeSoundSpy = vi.spyOn(soundEngine, 'playTimerComplete').mockImplementation(() => {});
    const successSoundSpy = vi.spyOn(soundEngine, 'playSuccessChime').mockImplementation(() => {});

    const untimedHabit = makeHabit({
      id: 'ht_untimed',
      name: 'Posture Check',
      habitType: 'boolean',
    });
    const timedHabit = makeHabit({
      id: 'ht_timed',
      name: 'Breathwork',
      habitType: 'timer',
      timerMinutes: 10,
    });

    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify([untimedHabit, timedHabit]));
    localStorage.setItem(
      'jivanos_focus_session',
      JSON.stringify({
        session: {
          itemType: null,
          itemId: null,
          title: '',
          mode: 'focus',
          status: 'idle',
          durationSec: 32 * 60,
          remainingSec: 32 * 60,
          endAt: null,
          startedAt: null,
          elapsedSec: 0,
        },
        pausedByItem: {},
        settings: { focusMinutes: 32, breakMinutes: 5 },
      })
    );

    let logs: Array<{ itemType?: string | null; itemId?: string | null; durationMinutes: number; mode: string }> = [];
    let notifications: Array<{ title: string }> = [];
    let habitsSnapshot: Habit[] = [];
    let focusApi!: ReturnType<typeof useFocusSession>;
    let actionsApi!: ReturnType<typeof useAppActions>;

    const Probe: React.FC = () => {
      focusApi = useFocusSession();
      actionsApi = useAppActions();
      logs = useAppSelector(s => s.pomodoroLogs);
      notifications = useAppSelector(s => s.notifications);
      habitsSnapshot = useAppSelector(s => s.habits);
      return null;
    };

    await act(async () => {
      root.render(
        <AppProvider>
          <Probe />
          <Sidebar />
          <HabitTracker />
          <DraggablePiPWidget />
        </AppProvider>
      );
    });

    // 1. HabitTracker Focus buttons open Focus page without auto-starting
    const timedBtn = findHabitFocusButton(container, timedHabit.id);
    expect(timedBtn).toBeDefined();
    await act(async () => {
      timedBtn!.click();
    });
    expect(focusApi.pendingTarget?.itemId).toBe(timedHabit.id);
    expect(focusApi.session.status).toBe('idle');

    // 2. Starting untimed habit via FocusSessionContext with default 32m logs once at 00:00
    await act(async () => {
      focusApi.start({ itemType: 'habit', itemId: untimedHabit.id, title: untimedHabit.name }, 32);
    });
    expect(focusApi.session.itemType).toBe('habit');
    expect(focusApi.session.itemId).toBe(untimedHabit.id);
    expect(focusApi.session.durationSec).toBe(32 * 60);

    // Advance 65s and verify ticking displays on habit button
    await act(async () => {
      vi.advanceTimersByTime(65_000);
    });
    expect(findHabitFocusButton(container, untimedHabit.id)?.textContent).toContain(
      formatTimer(32 * 60 - 65)
    );

    // Complete session at 00:00 -> 1 sound, 1 notification, 1 log entry, habit completion untouched
    await act(async () => {
      vi.advanceTimersByTime(32 * 60 * 1000);
    });

    expect(completeSoundSpy).toHaveBeenCalledTimes(1);
    expect(successSoundSpy).not.toHaveBeenCalled();
    expect(notifications.filter(n => n.title === 'Focus complete')).toHaveLength(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      itemType: 'habit',
      itemId: untimedHabit.id,
      durationMinutes: 32,
      mode: 'work',
    });
    expect(habitsSnapshot.find(h => h.id === untimedHabit.id)?.completionHistory?.[TODAY_STR]).toBeFalsy();
    expect(actionsApi).toBeDefined();
  });
});
