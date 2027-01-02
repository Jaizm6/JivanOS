import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Square,
  X,
} from 'lucide-react';
import { shallowEqual, useAppActions, useAppSelector } from '../../context/AppContext';
import {
  clampFocusMinutes,
  FOCUS_PRESETS_BREAK,
  FOCUS_PRESETS_WORK,
  FocusItemType,
  FocusMode,
  makeFocusItemKey,
  resolveHabitFocusMinutes,
  useFocusSession,
} from '../../context/FocusSessionContext';
import { formatTimer } from '../../utils/formatTimer';
import { Presence } from '../../ui/MotionPrimitives';

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isSameLocalDay(isoOrDate: string, todayKey: string): boolean {
  if (!isoOrDate) return false;
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return false;
  return getLocalDateKey(parsed) === todayKey;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return reduced;
}

function useFocusTrap(
  active: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  onClose: () => void
) {
  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const getFocusable = () => {
      if (!container) return [];
      return Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter(el => el.offsetParent !== null || el === document.activeElement);
    };

    const focusFirst = () => {
      const list = getFocusable();
      if (list.length > 0) list[0].focus();
      else container?.focus();
    };
    const raf = window.requestAnimationFrame(focusFirst);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !container) return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !container.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !container.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [active, containerRef, onClose]);
}

export const FocusPage: React.FC = () => {
  const focus = useFocusSession();
  const { activeTab, tasks, habits, goals, pomodoroLogs } = useAppSelector(
    s => ({
      activeTab: s.activeTab,
      tasks: s.tasks,
      habits: s.habits,
      goals: s.goals,
      pomodoroLogs: s.pomodoroLogs,
    }),
    shallowEqual
  );
  const { goBack, setActiveTab } = useAppActions();
  const reducedMotion = usePrefersReducedMotion();

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pendingMode, setPendingMode] = useState<FocusMode>('focus');
  const [pendingMinutes, setPendingMinutes] = useState<number>(focus.settings.focusMinutes);
  const [settingsFocusDraft, setSettingsFocusDraft] = useState<number>(focus.settings.focusMinutes);
  const [settingsBreakDraft, setSettingsBreakDraft] = useState<number>(focus.settings.breakMinutes);

  const menuRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => setIsMenuOpen(false), []);
  const closePicker = useCallback(() => setIsPickerOpen(false), []);
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  useFocusTrap(isMenuOpen, menuRef, closeMenu);
  useFocusTrap(isPickerOpen, pickerRef, closePicker);
  useFocusTrap(isSettingsOpen, settingsRef, closeSettings);

  const { session, pausedByItem, settings, pendingTarget } = focus;

  const isSwitching = Boolean(
    pendingTarget &&
      (pendingTarget.itemType !== session.itemType || pendingTarget.itemId !== session.itemId)
  );

  // Sync draft duration/mode whenever a new pendingTarget is selected
  useEffect(() => {
    if (!pendingTarget) return;
    if (pendingTarget.itemType && pendingTarget.itemId) {
      const saved = pausedByItem[makeFocusItemKey(pendingTarget.itemType, pendingTarget.itemId)];
      if (saved && saved.remainingSec > 0) {
        setPendingMode(saved.mode);
        setPendingMinutes(clampFocusMinutes(Math.round(saved.durationSec / 60)));
        return;
      }
      if (pendingTarget.itemType === 'habit') {
        const habit = habits.find(h => h.id === pendingTarget.itemId);
        const mins = habit
          ? resolveHabitFocusMinutes(habit, settings.focusMinutes)
          : settings.focusMinutes;
        setPendingMode('focus');
        setPendingMinutes(mins);
        return;
      }
    }
    setPendingMode('focus');
    setPendingMinutes(settings.focusMinutes);
  }, [pendingTarget, pausedByItem, habits, settings.focusMinutes]);

  const activeItemTitle = useMemo(() => {
    if (session.title) return session.title;
    if (session.itemType === 'task' && session.itemId) {
      return tasks.find(t => t.id === session.itemId)?.title || 'Task';
    }
    if (session.itemType === 'habit' && session.itemId) {
      return habits.find(h => h.id === session.itemId)?.name || 'Habit';
    }
    if (session.itemType === 'goal' && session.itemId) {
      return goals.find(g => g.id === session.itemId)?.title || 'Goal';
    }
    return 'Free focus';
  }, [session.title, session.itemType, session.itemId, tasks, habits, goals]);

  const displayedTarget = isSwitching && pendingTarget ? pendingTarget : null;
  const displayedItemType: FocusItemType = displayedTarget
    ? displayedTarget.itemType
    : session.itemType;
  const displayedItemId: string | null = displayedTarget
    ? displayedTarget.itemId
    : session.itemId;
  const displayedTitle = displayedTarget
    ? displayedTarget.title ||
      (displayedTarget.itemType === 'task' && displayedTarget.itemId
        ? tasks.find(t => t.id === displayedTarget.itemId)?.title
        : displayedTarget.itemType === 'habit' && displayedTarget.itemId
        ? habits.find(h => h.id === displayedTarget.itemId)?.name
        : displayedTarget.itemType === 'goal' && displayedTarget.itemId
        ? goals.find(g => g.id === displayedTarget.itemId)?.title
        : 'Free focus') ||
      'Free focus'
    : activeItemTitle;

  const displayedSaved =
    displayedTarget && displayedTarget.itemType && displayedTarget.itemId
      ? pausedByItem[makeFocusItemKey(displayedTarget.itemType, displayedTarget.itemId)]
      : undefined;

  const displayedMode: FocusMode = displayedTarget ? pendingMode : session.mode;
  const isBreak = displayedMode === 'break';
  const isPausedView = !displayedTarget && session.status === 'paused';
  const isRunningView = !displayedTarget && session.status === 'running';
  const isStoppedView = Boolean(displayedTarget) || session.status === 'idle';

  const displayedDurationSec = displayedTarget
    ? displayedSaved && displayedSaved.remainingSec > 0 && displayedSaved.mode === pendingMode
      ? displayedSaved.durationSec
      : clampFocusMinutes(pendingMinutes) * 60
    : session.durationSec;

  const displayedRemainingSec = displayedTarget
    ? displayedSaved && displayedSaved.remainingSec > 0 && displayedSaved.mode === pendingMode
      ? displayedSaved.remainingSec
      : displayedDurationSec
    : session.remainingSec;

  const displayedMinutes = Math.max(1, Math.round(displayedDurationSec / 60));
  const presetList = isBreak ? FOCUS_PRESETS_BREAK : FOCUS_PRESETS_WORK;

  const typeLabel =
    displayedItemType === 'task'
      ? 'TASK'
      : displayedItemType === 'habit'
      ? 'HABIT'
      : displayedItemType === 'goal'
      ? 'GOAL'
      : 'FREE FOCUS';

  const todayStats = useMemo(() => {
    const todayKey = getLocalDateKey(new Date());
    let sessions = 0;
    let minutes = 0;
    for (const log of pomodoroLogs) {
      const m = log.mode as string;
      if (m !== 'work' && m !== 'focus') continue;
      if (!isSameLocalDay(log.completedAt, todayKey)) continue;
      sessions += 1;
      minutes += Number.isFinite(log.durationMinutes) ? Math.max(0, log.durationMinutes) : 0;
    }
    return { sessions, minutes };
  }, [pomodoroLogs]);

  const handlePrimaryAction = useCallback(() => {
    if (displayedTarget) {
      if (displayedTarget.itemType && displayedTarget.itemId) {
        focus.start(
          {
            itemType: displayedTarget.itemType,
            itemId: displayedTarget.itemId,
            title: displayedTitle,
          },
          pendingMinutes
        );
      } else {
        if (session.status === 'running') {
          focus.pause();
        }
        focus.clearPendingFocusTarget();
        focus.setItem(null);
        focus.switchMode(pendingMode);
        focus.setDuration(pendingMinutes, pendingMode);
        focus.start(undefined, pendingMinutes);
      }
      return;
    }

    if (session.status === 'running') {
      focus.pause();
    } else if (session.status === 'paused') {
      focus.resume();
    } else {
      focus.start(
        session.itemType && session.itemId
          ? { itemType: session.itemType, itemId: session.itemId, title: session.title }
          : undefined,
        displayedMinutes
      );
    }
  }, [displayedTarget, displayedTitle, pendingMinutes, pendingMode, focus, session, displayedMinutes]);

  const handleModeSwitch = useCallback(
    (nextMode: FocusMode) => {
      if (displayedTarget) {
        setPendingMode(nextMode);
        setPendingMinutes(
          nextMode === 'break' ? settings.breakMinutes : settings.focusMinutes
        );
        return;
      }
      focus.switchMode(nextMode);
    },
    [displayedTarget, settings.breakMinutes, settings.focusMinutes, focus]
  );

  const handleSelectDuration = useCallback(
    (mins: number) => {
      const clamped = clampFocusMinutes(mins);
      if (displayedTarget) {
        setPendingMinutes(clamped);
        return;
      }
      focus.setDuration(clamped, session.mode);
    },
    [displayedTarget, focus, session.mode]
  );

  const handleStepDuration = useCallback(
    (delta: number) => {
      handleSelectDuration(displayedMinutes + delta);
    },
    [handleSelectDuration, displayedMinutes]
  );

  const handleGoToItem = useCallback(() => {
    setIsMenuOpen(false);
    if (!displayedItemType || !displayedItemId) return;
    if (displayedItemType === 'task') {
      setActiveTab('tasks');
      window.dispatchEvent(new CustomEvent('jivanos-jump-task', { detail: { id: displayedItemId } }));
    } else if (displayedItemType === 'habit') {
      setActiveTab('habits');
      window.dispatchEvent(new CustomEvent('jivanos-jump-habit', { detail: { id: displayedItemId } }));
    } else if (displayedItemType === 'goal') {
      setActiveTab('goals');
      window.dispatchEvent(new CustomEvent('jivanos-jump-goal', { detail: { id: displayedItemId } }));
    }
  }, [displayedItemType, displayedItemId, setActiveTab]);

  // Space shortcut: toggle Start/Pause ONLY when Focus page is open & no input focused
  useEffect(() => {
    if (activeTab !== 'focus') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isMenuOpen || isPickerOpen || isSettingsOpen) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      e.preventDefault();
      handlePrimaryAction();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, isMenuOpen, isPickerOpen, isSettingsOpen, handlePrimaryAction]);

  const handleBack = useCallback(() => {
    if (!goBack()) {
      setActiveTab('tasks');
    }
  }, [goBack, setActiveTab]);

  const filteredTasks = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return tasks
      .filter(t => !t.completed && (!q || t.title.toLowerCase().includes(q)))
      .slice(0, 40);
  }, [tasks, pickerQuery]);

  const filteredHabits = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return habits
      .filter(h => !q || h.name.toLowerCase().includes(q))
      .slice(0, 40);
  }, [habits, pickerQuery]);

  const filteredGoals = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return goals
      .filter(g => !q || g.title.toLowerCase().includes(q))
      .slice(0, 40);
  }, [goals, pickerQuery]);

  // SVG progress ring geometry (exact 128px diameter)
  const ringDiameter = 128;
  const ringStroke = 10;
  const ringRadius = (ringDiameter - ringStroke) / 2; // 59px -> outer diameter 128px
  const circumference = 2 * Math.PI * ringRadius;
  const progressRatio =
    displayedDurationSec > 0
      ? Math.max(0, Math.min(1, displayedRemainingSec / displayedDurationSec))
      : 0;
  const strokeDashoffset = circumference * (1 - progressRatio);

  const ringStrokeClass = isPausedView
    ? 'stroke-amber-500'
    : isBreak
    ? 'stroke-emerald-600'
    : 'stroke-indigo-600';

  const primaryBtnClass = isPausedView
    ? 'bg-amber-500 hover:bg-amber-600 text-white'
    : isBreak
    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
    : 'bg-indigo-600 hover:bg-indigo-700 text-white';

  const primaryLabel = isRunningView ? 'Pause' : isPausedView ? 'Resume' : 'Start';
  const showSwitchingHint = Boolean(isSwitching && session.status !== 'idle');

  const timerAriaLabel = `${formatTimer(displayedRemainingSec)} remaining, ${
    isBreak ? 'Break' : 'Focus'
  } mode${isPausedView ? ', paused' : isRunningView ? ', running' : ', stopped'}`;

  return (
    <div
      data-testid="focus-page"
      className="mx-auto w-full max-w-[420px] p-[20px] flex flex-col gap-[16px] text-zinc-900 dark:text-zinc-100 select-none"
    >
      {/* Header Row */}
      <header className="relative flex items-center justify-between h-[40px]">
        <button
          type="button"
          onClick={handleBack}
          aria-label="Go back"
          className="w-[40px] h-[40px] -ml-2 flex items-center justify-center rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-[20px] h-[20px]" />
        </button>

        <h1 className="text-[14px] font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
          Focus
        </h1>

        <div className="relative -mr-1.5">
          <button
            type="button"
            onClick={() => setIsMenuOpen(prev => !prev)}
            aria-label="Focus options"
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            className="w-[40px] h-[40px] flex items-center justify-center rounded-full cursor-pointer group"
          >
            <span className="w-[28px] h-[28px] rounded-full bg-zinc-100 dark:bg-zinc-800 group-hover:bg-zinc-200 dark:group-hover:bg-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-300 transition-colors">
              <MoreHorizontal className="w-[16px] h-[16px]" />
            </span>
          </button>

          <Presence
            show={isMenuOpen}
            preset="fadeScale"
            origin="top right"
            className="absolute right-0 top-[44px] z-50"
          >
            <div
              ref={menuRef}
              role="menu"
              aria-label="Focus menu"
              className="w-[196px] rounded-[16px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg p-1.5 flex flex-col gap-0.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMenuOpen(false);
                  setSettingsFocusDraft(settings.focusMinutes);
                  setSettingsBreakDraft(settings.breakMinutes);
                  setIsSettingsOpen(true);
                }}
                className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2.5 text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
              >
                <Settings className="w-[14px] h-[14px] text-zinc-500" />
                <span>Timer settings</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMenuOpen(false);
                  focus.reset({ restart: false, clearItem: false });
                }}
                className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2.5 text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
              >
                <RotateCcw className="w-[14px] h-[14px] text-zinc-500" />
                <span>Reset timer</span>
              </button>

              {displayedItemType && displayedItemId && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleGoToItem}
                  className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2.5 text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
                >
                  <ExternalLink className="w-[14px] h-[14px] text-zinc-500" />
                  <span>Go to item</span>
                </button>
              )}

              {session.status !== 'idle' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsMenuOpen(false);
                    focus.stop();
                  }}
                  className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2.5 text-[12px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
                >
                  <Square className="w-[14px] h-[14px] text-zinc-500" />
                  <span>Stop session</span>
                </button>
              )}
            </div>
          </Presence>
        </div>
      </header>

      {/* Item Type Chip + Title */}
      <div className="flex flex-col items-center gap-[6px]">
        <button
          type="button"
          onClick={() => {
            setPickerQuery('');
            setIsPickerOpen(true);
          }}
          aria-label={`Change focus item, current: ${typeLabel}`}
          className="min-h-[40px] px-2 -my-[9px] flex items-center justify-center cursor-pointer"
        >
          <span
            className={`h-[22px] px-[10px] rounded-full inline-flex items-center gap-1 text-[10px] font-extrabold tracking-[0.8px] uppercase ${
              isBreak
                ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
            }`}
          >
            <span>{typeLabel}</span>
            <ChevronDown className="w-[12px] h-[12px]" />
          </span>
        </button>

        <h2 className="max-w-full truncate text-[15px] font-extrabold text-zinc-900 dark:text-zinc-100 text-center px-2">
          {displayedTitle}
        </h2>

        {showSwitchingHint && (
          <p
            data-testid="focus-switching-hint"
            className="text-[11px] font-semibold text-amber-500 text-center truncate max-w-full"
          >
            Switching from {activeItemTitle}
          </p>
        )}
      </div>

      {/* Focus / Break Segmented Toggle (160x28 visual, 40px vertical hit area) */}
      <div className="flex justify-center">
        <div
          role="group"
          aria-label="Session mode"
          className="w-[160px] h-[28px] rounded-[14px] bg-zinc-100 dark:bg-zinc-800 p-[2px] flex items-center"
        >
          <button
            type="button"
            aria-pressed={!isBreak}
            onClick={() => handleModeSwitch('focus')}
            className={`relative flex-1 h-[24px] rounded-[12px] text-[11px] font-extrabold transition-colors cursor-pointer after:content-[''] after:absolute after:-inset-y-[8px] after:inset-x-0 ${
              !isBreak
                ? 'bg-indigo-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Focus
          </button>
          <button
            type="button"
            aria-pressed={isBreak}
            onClick={() => handleModeSwitch('break')}
            className={`relative flex-1 h-[24px] rounded-[12px] text-[11px] font-extrabold transition-colors cursor-pointer after:content-[''] after:absolute after:-inset-y-[8px] after:inset-x-0 ${
              isBreak
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Break
          </button>
        </div>
      </div>

      {/* Progress Ring (128px diameter) */}
      <div className="flex flex-col items-center py-[6px]">
        <div
          role="timer"
          aria-label={timerAriaLabel}
          data-testid="focus-progress-ring"
          data-ring-diameter={ringDiameter}
          className="relative w-[128px] h-[128px] flex items-center justify-center"
        >
          <svg
            width={ringDiameter}
            height={ringDiameter}
            viewBox={`0 0 ${ringDiameter} ${ringDiameter}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={ringDiameter / 2}
              cy={ringDiameter / 2}
              r={ringRadius}
              fill="none"
              strokeWidth={ringStroke}
              className="stroke-zinc-100 dark:stroke-zinc-800"
            />
            <circle
              cx={ringDiameter / 2}
              cy={ringDiameter / 2}
              r={ringRadius}
              fill="none"
              strokeWidth={ringStroke}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className={ringStrokeClass}
              style={
                reducedMotion
                  ? undefined
                  : { transition: 'stroke-dashoffset 1s linear' }
              }
            />
          </svg>
        </div>

        {/* Time & Planned Minutes */}
        <div className="mt-[12px] flex flex-col items-center">
          <div
            data-testid="focus-time-display"
            className="text-[38px] leading-[42px] font-extrabold tabular-nums tracking-tight text-zinc-900 dark:text-zinc-100"
          >
            {formatTimer(displayedRemainingSec)}
          </div>
          <div className="mt-[2px] text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            of {displayedMinutes} min
          </div>
        </div>
      </div>

      {/* Reserved 28px Row for Stopped-Only Controls (prevents layout jump) */}
      <div
        data-testid="focus-control-row"
        data-row-height="28"
        className="h-[28px] flex items-center justify-center gap-[6px]"
      >
        {isStoppedView && (
          <>
            {presetList.map(preset => {
              const selected = displayedMinutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSelectDuration(preset)}
                  aria-pressed={selected}
                  className={`relative w-[42px] h-[28px] rounded-[8px] text-[11px] font-extrabold tabular-nums transition-colors cursor-pointer after:content-[''] after:absolute after:-inset-y-[6px] after:inset-x-0 ${
                    selected
                      ? isBreak
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-[1.5px] border-emerald-600 text-emerald-600 dark:text-emerald-400'
                        : 'bg-indigo-50 dark:bg-indigo-500/15 border-[1.5px] border-indigo-600 text-indigo-600 dark:text-indigo-400'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
            <span className="w-[1px] h-[16px] bg-zinc-200 dark:bg-zinc-800 mx-[2px]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => handleStepDuration(-5)}
              aria-label="Decrease duration by 5 minutes"
              className="relative w-[28px] h-[28px] rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center justify-center cursor-pointer after:content-[''] after:absolute after:-inset-[6px]"
            >
              <Minus className="w-[12px] h-[12px]" />
            </button>
            <button
              type="button"
              onClick={() => handleStepDuration(5)}
              aria-label="Increase duration by 5 minutes"
              className="relative w-[28px] h-[28px] rounded-[8px] bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center justify-center cursor-pointer after:content-[''] after:absolute after:-inset-[6px]"
            >
              <Plus className="w-[12px] h-[12px]" />
            </button>
          </>
        )}
      </div>

      {/* Primary Action Controls */}
      <div className="flex items-center justify-center gap-[12px] pt-[4px]">
        <button
          type="button"
          onClick={() => focus.reset({ restart: false, clearItem: false })}
          aria-label="Reset session"
          className="w-[44px] h-[44px] rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer"
        >
          <RotateCcw className="w-[18px] h-[18px]" />
        </button>

        <button
          type="button"
          onClick={handlePrimaryAction}
          data-testid="focus-primary-button"
          className={`w-[200px] h-[44px] rounded-[22px] inline-flex items-center justify-center gap-2 text-[14px] font-extrabold transition-colors cursor-pointer ${primaryBtnClass}`}
        >
          {isRunningView ? (
            <Pause className="w-[16px] h-[16px] fill-current" />
          ) : (
            <Play className="w-[16px] h-[16px] fill-current" />
          )}
          <span>{primaryLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => focus.finish()}
          aria-label="Finish session"
          disabled={session.status === 'idle' && !displayedTarget}
          className="w-[44px] h-[44px] rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          <Check className="w-[18px] h-[18px]" />
        </button>
      </div>

      {/* Divider & Today Summary Footer */}
      <div className="mt-[8px] pt-[14px] border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
        <span className="text-[10px] font-extrabold tracking-[1px] text-zinc-500 dark:text-zinc-400 uppercase">
          TODAY
        </span>
        <span
          data-testid="focus-today-summary"
          className="text-[11px] font-extrabold tabular-nums text-zinc-900 dark:text-zinc-100"
        >
          {todayStats.sessions} sessions · {todayStats.minutes} min
        </span>
      </div>

      {/* Item Picker Bottom Sheet */}
      <Presence show={isPickerOpen} preset="sheetUp" className="fixed inset-0 z-[120] flex items-end justify-center">
        <div
          className="fixed inset-0 bg-zinc-900/50 flex items-end justify-center"
          onClick={closePicker}
        >
          <div
            ref={pickerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Select focus item"
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[420px] max-h-[60vh] bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 rounded-t-[20px] flex flex-col overflow-hidden"
          >
            <div className="px-[16px] pt-[12px] pb-[8px] flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800">
              <span className="text-[13px] font-extrabold text-zinc-900 dark:text-zinc-100">
                Choose focus item
              </span>
              <button
                type="button"
                onClick={closePicker}
                aria-label="Close item picker"
                className="w-[40px] h-[40px] -mr-2 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>

            <div className="px-[16px] py-[8px]">
              <div className="relative">
                <Search className="w-[14px] h-[14px] text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={e => setPickerQuery(e.target.value)}
                  placeholder="Search tasks, habits, or goals"
                  aria-label="Search focus items"
                  className="w-full h-[38px] pl-9 pr-3 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 text-[12px] font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-[12px] pb-[16px] flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  focus.selectFocusTarget(null);
                  closePicker();
                }}
                className="w-full min-h-[40px] px-3 rounded-[10px] text-left flex items-center justify-between text-[12px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 cursor-pointer"
              >
                <span>Free focus</span>
                <span className="text-[10px] font-extrabold tracking-[0.8px]">NONE</span>
              </button>

              {filteredTasks.length > 0 && (
                <section aria-label="Tasks">
                  <h3 className="px-2 pb-1 text-[10px] font-extrabold tracking-[0.8px] text-zinc-500 uppercase">
                    Tasks
                  </h3>
                  <div className="flex flex-col gap-0.5">
                    {filteredTasks.map(task => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => {
                          focus.selectFocusTarget({
                            itemType: 'task',
                            itemId: task.id,
                            title: task.title,
                          });
                          closePicker();
                        }}
                        className="w-full min-h-[40px] px-2.5 rounded-[10px] text-left text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 truncate cursor-pointer"
                      >
                        {task.title}
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {filteredHabits.length > 0 && (
                <section aria-label="Habits">
                  <h3 className="px-2 pb-1 text-[10px] font-extrabold tracking-[0.8px] text-zinc-500 uppercase">
                    Habits
                  </h3>
                  <div className="flex flex-col gap-0.5">
                    {filteredHabits.map(habit => (
                      <button
                        key={habit.id}
                        type="button"
                        onClick={() => {
                          focus.selectFocusTarget({
                            itemType: 'habit',
                            itemId: habit.id,
                            title: habit.name,
                          });
                          closePicker();
                        }}
                        className="w-full min-h-[40px] px-2.5 rounded-[10px] text-left flex items-center justify-between gap-2 text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <span className="truncate">{habit.name}</span>
                        <span className="text-[11px] font-medium text-zinc-500 tabular-nums shrink-0">
                          {resolveHabitFocusMinutes(habit, settings.focusMinutes)}m
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {filteredGoals.length > 0 && (
                <section aria-label="Goals">
                  <h3 className="px-2 pb-1 text-[10px] font-extrabold tracking-[0.8px] text-zinc-500 uppercase">
                    Goals
                  </h3>
                  <div className="flex flex-col gap-0.5">
                    {filteredGoals.map(goal => (
                      <button
                        key={goal.id}
                        type="button"
                        onClick={() => {
                          focus.selectFocusTarget({
                            itemType: 'goal',
                            itemId: goal.id,
                            title: goal.title,
                          });
                          closePicker();
                        }}
                        className="w-full min-h-[40px] px-2.5 rounded-[10px] text-left text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 truncate cursor-pointer"
                      >
                        {goal.title}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      </Presence>

      {/* Focus / Break Duration Settings Sheet */}
      <Presence show={isSettingsOpen} preset="sheetUp" className="fixed inset-0 z-[120] flex items-end justify-center">
        <div
          className="fixed inset-0 bg-zinc-900/50 flex items-end justify-center"
          onClick={closeSettings}
        >
          <div
            ref={settingsRef}
            role="dialog"
            aria-modal="true"
            aria-label="Timer settings"
            onClick={e => e.stopPropagation()}
            className="w-full max-w-[420px] bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 rounded-t-[20px] p-[20px] flex flex-col gap-[16px]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-extrabold text-zinc-900 dark:text-zinc-100">
                Timer settings
              </h3>
              <button
                type="button"
                onClick={closeSettings}
                aria-label="Close timer settings"
                className="w-[40px] h-[40px] -mr-2 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>

            <div className="flex flex-col gap-[12px]">
              <label className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-semibold text-zinc-600 dark:text-zinc-300">
                  Focus minutes
                </span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={settingsFocusDraft}
                  onChange={e => setSettingsFocusDraft(Number(e.target.value))}
                  aria-label="Default focus minutes"
                  className="w-[84px] h-[40px] px-3 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 text-[13px] font-extrabold tabular-nums text-right text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </label>

              <label className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-semibold text-zinc-600 dark:text-zinc-300">
                  Break minutes
                </span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={settingsBreakDraft}
                  onChange={e => setSettingsBreakDraft(Number(e.target.value))}
                  aria-label="Default break minutes"
                  className="w-[84px] h-[40px] px-3 rounded-[10px] bg-zinc-100 dark:bg-zinc-800 text-[13px] font-extrabold tabular-nums text-right text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => {
                focus.setDuration(clampFocusMinutes(settingsFocusDraft), 'focus');
                focus.setDuration(clampFocusMinutes(settingsBreakDraft), 'break');
                closeSettings();
              }}
              className="w-full h-[44px] rounded-[22px] bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-extrabold cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      </Presence>
    </div>
  );
};

export default FocusPage;
