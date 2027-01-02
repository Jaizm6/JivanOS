import React, { useState, useMemo, useRef, useLayoutEffect, useEffect, useContext, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Flame,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Trash2,
  Share2,
  Archive,
  ArchiveRestore,
  Minus,
  Plus,
  Timer,
} from 'lucide-react';
import { Habit } from '../../types';
import { useApp } from '../../context/AppContext';
import {
  FocusSessionContext,
  DEFAULT_FOCUS_MINUTES,
  resolveHabitFocusMinutes,
} from '../../context/FocusSessionContext';
import { formatTimer } from '../../utils/formatTimer';
import { formatLocalDate } from '../../utils/date';
import { haptics } from '../../utils/haptics';
import { CheckmarkCelebration, AnimatedCheckIcon } from '../common/CheckmarkCelebration';
import { AnimatedStreakBadge } from '../common/AnimatedStreakBadge';
import { SubtaskBranchIcon } from '../common/SubtaskBranchIcon';
import { IconRenderer } from '../common/IconRenderer';
import { getFontInlineStyle, getSafeFontColor } from '../../utils/activityStyles';
import { InlineTagMeta } from '../common/TagVisuals';
import { ArchiveConfirmModal } from '../common/ArchiveConfirmModal';
import { useModalScrollLock } from '../common/FormPrimitives';
import {
  MOTION_TOKENS,
  MotionTabContent,
  animateCompositor,
  getProgressScaleStyle,
} from '../../utils/motion';
import { showAndroidToast } from '../common/AndroidToast';
import { BackButton } from '../common/BackButton';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import {
  computeHabitLastLoggedDate,
  computeHabitWeekStrip,
  computeHabitYearGrid,
  computePeriodCompletionPct,
} from '../../utils/habitStats';
import {
  HERO_CARD_POSITION_CLASS,
  consumeCardExpandOrigin,
  runHeroCardEnter,
  runHeroCardExit,
} from '../../ui/cardExpandOrigin';

interface HabitDetailModalProps {
  habit: Habit;
  onClose: () => void;
  onEdit: (habit: Habit) => void;
}

export const HabitDetailModal: React.FC<HabitDetailModalProps> = ({
  habit: initialHabit,
  onClose,
  onEdit,
}) => {
  const {
    habits,
    tags = [],
    hydration,
    toggleHabitDay,
    updateHabitCounter,
    deleteHabit,
    updateHabit,
    updateHabitSubSteps,
    soundEngine,
    theme,
  } = useApp();
  const focusCtx = useContext(FocusSessionContext);
  const defaultFocusMinutes = focusCtx?.settings.focusMinutes ?? DEFAULT_FOCUS_MINUTES;
  const [historyTab, setHistoryTab] = useState<'week' | 'month' | '13weeks' | '12months' | 'year'>('month');
  const [currentCalendarMonth, setCurrentCalendarMonth] = useState(() => new Date());
  const [celebrationKey, setCelebrationKey] = useState<number>(0);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [notesExpanded, setNotesExpanded] = useState(false);

  const scrimRef = useRef<HTMLDivElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const heroOriginRef = useRef(consumeCardExpandOrigin(initialHabit.id));
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handleAnimatedClose = useCallback((afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    runHeroCardExit(
      modalRef.current,
      scrimRef.current,
      heroOriginRef.current,
      () => {
        if (afterClose) afterClose();
        else onCloseRef.current();
      },
      'modal:habit-detail'
    );
  }, []);

  useModalScrollLock(true);
  useBackHandler(true, handleAnimatedClose, { priority: BACK_PRIORITY.MODAL });
  useBackHandler(showDeleteConfirm, () => setShowDeleteConfirm(false), {
    priority: BACK_PRIORITY.SUB_MODAL,
  });

  const isDark =
    theme === 'dark' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  const themeStyles = useMemo(() => {
    if (isDark) {
      return {
        backdrop: '#050507',
        textColor: '#f4f4f5',
        titleColor: '#ffffff',
        sectionTitle: '#ffffff',
        subText: '#a1a1aa',
        cardBg: '#0c0c0f',
        cardBorder: '#27272a',
        cardInnerBg: '#141418',
        cardInnerBorder: '#27272a',
        notesText: '#e4e4e7',
        backBtnBg: '#18181b',
        backBtnColor: '#f4f4f5',
        backBtnBorder: '#27272a',
        progressTrack: '#1f1f25',
        progressFill: '#5c7cfa',
        numberColor: '#ffffff',
        flameBg: '#18181b',
        flameColor: '#f4f4f5',
        flameWarning: '#fca5a5',
        tabContainerBg: '#141418',
        tabContainerBorder: '#27272a',
        tabActiveBg: '#27272a',
        tabActiveText: '#ffffff',
        tabInactiveText: '#a1a1aa',
        calDayBg: '#141418',
        calDayBorder: '#27272a',
        calDayText: '#f4f4f5',
        calDayInactive: '#52525b',
        calDoneBg: '#4c6ef5',
        calDoneText: '#ffffff',
        calMissedBorder: '#3f3f46',
        toolbarBg: 'rgba(12, 12, 15, 0.96)',
        toolbarBorder: '#27272a',
        toolbarBtnBg: '#18181b',
        toolbarBtnColor: '#f4f4f5',
        btnCheckEmptyBg: '#141418',
        btnCheckEmptyBorder: '#3f3f46',
        btnCheckEmptyIcon: '#71717a',
        barChartTrack: '#18181b',
        barChartPct: '#e4e4e7',
      };
    } else {
      return {
        backdrop: '#f4f6fb',
        textColor: '#0f172a',
        titleColor: '#0f172a',
        sectionTitle: '#0f172a',
        subText: '#475569',
        cardBg: '#ffffff',
        cardBorder: '#e2e8f0',
        cardInnerBg: '#f8fafc',
        cardInnerBorder: '#e2e8f0',
        notesText: '#1e293b',
        backBtnBg: '#ffffff',
        backBtnColor: '#334155',
        backBtnBorder: '#e2e8f0',
        progressTrack: '#e2e8f0',
        progressFill: '#4361ee',
        numberColor: '#0f172a',
        flameBg: '#f1f5f9',
        flameColor: '#475569',
        flameWarning: '#dc2626',
        tabContainerBg: '#f1f5f9',
        tabContainerBorder: '#e2e8f0',
        tabActiveBg: '#ffffff',
        tabActiveText: '#0f172a',
        tabInactiveText: '#64748b',
        calDayBg: '#f8fafc',
        calDayBorder: '#e2e8f0',
        calDayText: '#334155',
        calDayInactive: '#94a3b8',
        calDoneBg: '#4361ee',
        calDoneText: '#ffffff',
        calMissedBorder: '#cbd5e1',
        toolbarBg: 'rgba(255, 255, 255, 0.96)',
        toolbarBorder: '#e2e8f0',
        toolbarBtnBg: '#f8fafc',
        toolbarBtnColor: '#334155',
        btnCheckEmptyBg: '#f1f5f9',
        btnCheckEmptyBorder: '#cbd5e1',
        btnCheckEmptyIcon: '#94a3b8',
        barChartTrack: '#f1f5f9',
        barChartPct: '#334155',
      };
    }
  }, [isDark]);

  const habit = habits.find(h => h.id === initialHabit.id) || initialHabit;
  const todayStr = formatLocalDate();
  const isSyncedWater =
    Boolean(habit.syncHydration) ||
    habit.name.toLowerCase().includes('water') ||
    habit.name.toLowerCase().includes('hydration') ||
    habit.id === 'hab_1';
  const isMeasurable =
    habit.habitType === 'counter' || habit.habitType === 'measurement' || isSyncedWater;

  const currentTotalMl = Math.max(
    0,
    (hydration?.todayLogs || []).reduce((acc, log) => acc + (log.amountMl || 0), 0)
  );
  const hydrationTargetMl = hydration?.targetMl || 3000;

  const currentMeasureVal = isSyncedWater ? currentTotalMl : habit.counterValue || 0;
  const targetMeasureVal = isSyncedWater ? hydrationTargetMl : habit.targetCount || 1;
  const measureStep =
    habit.incrementStep && habit.incrementStep > 0
      ? habit.incrementStep
      : isSyncedWater
      ? 250
      : 1;
  const measureUnit = habit.unit || (isSyncedWater ? 'ml' : 'times');

  const isCheckedToday =
    !!habit.completionHistory?.[todayStr] ||
    (isSyncedWater && currentMeasureVal >= targetMeasureVal);
  const completionHistory = habit.completionHistory || {};
  const completedTotal = Object.values(completionHistory).filter(Boolean).length;

  const handleMeasureAdjust = (delta: number, showStepToast = false) => {
    const prevVal = currentMeasureVal;
    const nextVal = Math.max(0, Math.round((prevVal + delta) * 100) / 100);
    const wasComplete = prevVal >= targetMeasureVal;
    const willComplete = nextVal >= targetMeasureVal;

    updateHabitCounter(habit.id, delta);

    if (willComplete && !wasComplete) {
      setCelebrationKey(prev => prev + 1);
      try {
        soundEngine?.playWaterDropNotification?.();
        haptics.complete();
      } catch {}
      showAndroidToast(`Done: ${habit.name} (${nextVal}/${targetMeasureVal} ${measureUnit})`, 1800);
    } else {
      haptics.toggle();
      if (showStepToast) {
        const remaining = Math.max(0, Math.round((targetMeasureVal - nextVal) * 100) / 100);
        showAndroidToast(
          remaining > 0
            ? `${nextVal}/${targetMeasureVal} ${measureUnit} · ${remaining} left`
            : `${nextVal}/${targetMeasureVal} ${measureUnit}`,
          1500
        );
      }
    }
  };

  const handleToggleDone = (dateStr: string = todayStr) => {
    if (isMeasurable && dateStr === todayStr) {
      if (isCheckedToday) {
        handleMeasureAdjust(-measureStep, true);
      } else {
        handleMeasureAdjust(measureStep, true);
      }
      return;
    }

    const wasChecked = !!completionHistory[dateStr];
    toggleHabitDay(habit.id, dateStr, { skipSound: true });
    if (!wasChecked) {
      setCelebrationKey(prev => prev + 1);
      try {
        soundEngine?.playWaterDropNotification?.();
        haptics.complete();
      } catch {}
    } else {
      haptics.toggle();
    }
  };

  const createdDate = new Date(habit.createdAt || Date.now());
  const todayMidnightRef = useMemo(() => {
    const [y, m, d] = todayStr.split('-').map(Number);
    return new Date(y || 2025, (m || 1) - 1, d || 1);
  }, [todayStr]);
  const daysActive = Math.max(1, Math.ceil((todayMidnightRef.getTime() - createdDate.getTime()) / (1000 * 3600 * 24)));
  const successRate = Math.min(100, Math.round((completedTotal / daysActive) * 100));
  const todayProgress = isMeasurable
    ? Math.min(100, Math.round((currentMeasureVal / Math.max(1, targetMeasureVal)) * 100))
    : isCheckedToday
    ? 100
    : 0;

  const lastLoggedDate = useMemo(
    () => computeHabitLastLoggedDate(completionHistory),
    [completionHistory]
  );
  const lastLoggedLabel = useMemo(() => {
    if (!lastLoggedDate) return 'Never';
    if (lastLoggedDate === todayStr) return 'Today';
    const [y, m, d] = lastLoggedDate.split('-').map(Number);
    if (!y || !m || !d) return lastLoggedDate;
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  }, [lastLoggedDate, todayStr]);

  const weekProgress = useMemo(() => computePeriodCompletionPct(completionHistory, todayStr, 7), [completionHistory, todayStr]);
  const monthProgress = useMemo(() => computePeriodCompletionPct(completionHistory, todayStr, 30), [completionHistory, todayStr]);
  const quarterProgress = useMemo(() => computePeriodCompletionPct(completionHistory, todayStr, 90), [completionHistory, todayStr]);
  const yearProgress = useMemo(() => computePeriodCompletionPct(completionHistory, todayStr, 365), [completionHistory, todayStr]);
  const weekStrip = useMemo(() => computeHabitWeekStrip(completionHistory, todayStr), [completionHistory, todayStr]);
  const yearHeatmapWeeks = useMemo(() => computeHabitYearGrid(completionHistory, todayStr), [completionHistory, todayStr]);

  const dayOfWeekStats = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    const totals = [0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < 84; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayIdx = d.getDay();
      totals[dayIdx]++;
      if (completionHistory[formatLocalDate(d)]) {
        counts[dayIdx]++;
      }
    }

    const percentages = counts.map((count, idx) => Math.round((count / (totals[idx] || 1)) * 100));
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    let lowestIdx = 0;
    let lowestVal = 101;
    percentages.forEach((pct, idx) => {
      if (pct < lowestVal) {
        lowestVal = pct;
        lowestIdx = idx;
      }
    });

    return {
      percentages,
      lowestDayName: dayNames[lowestIdx],
      lowestPct: lowestVal,
    };
  }, [completionHistory]);

  // Real 13-week historical breakdown
  const thirteenWeeksData = useMemo(() => {
    const weeks: { label: string; pct: number }[] = [];
    for (let w = 12; w >= 0; w--) {
      let done = 0;
      for (let dOffset = 0; dOffset < 7; dOffset++) {
        const d = new Date();
        d.setDate(d.getDate() - (w * 7 + dOffset));
        if (completionHistory[formatLocalDate(d)]) done++;
      }
      weeks.push({
        label: w === 0 ? 'Now' : `-${w}w`,
        pct: Math.round((done / 7) * 100),
      });
    }
    return weeks;
  }, [completionHistory]);

  // Real 12-month historical breakdown
  const twelveMonthsData = useMemo(() => {
    const months: { label: string; pct: number }[] = [];
    const base = new Date();
    for (let m = 11; m >= 0; m--) {
      const target = new Date(base.getFullYear(), base.getMonth() - m, 1);
      const year = target.getFullYear();
      const month = target.getMonth();
      const daysInM = new Date(year, month + 1, 0).getDate();
      let done = 0;
      for (let day = 1; day <= daysInM; day++) {
        const dStr = formatLocalDate(new Date(year, month, day));
        if (completionHistory[dStr]) done++;
      }
      months.push({
        label: target.toLocaleDateString('en-US', { month: 'short' }).slice(0, 1),
        pct: Math.round((done / daysInM) * 100),
      });
    }
    return months;
  }, [completionHistory]);

  // Calendar grid for selected month
  const calendarDays = useMemo(() => {
    const year = currentCalendarMonth.getFullYear();
    const month = currentCalendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    const days: {
      dateStr: string;
      dayNum: number;
      isCurrentMonth: boolean;
      isDone: boolean;
      isToday: boolean;
      isMissed: boolean;
    }[] = [];

    for (let i = 0; i < startingDayOfWeek; i++) {
      const prevDate = new Date(year, month, -startingDayOfWeek + i + 1);
      const dStr = formatLocalDate(prevDate);
      days.push({
        dateStr: dStr,
        dayNum: prevDate.getDate(),
        isCurrentMonth: false,
        isDone: !!completionHistory[dStr],
        isMissed: false,
        isToday: dStr === todayStr,
      });
    }

    const todayMidnight = todayMidnightRef;
    for (let i = 1; i <= daysInMonth; i++) {
      const curDate = new Date(year, month, i);
      const dStr = formatLocalDate(curDate);
      const isPast = curDate < todayMidnight;
      const isDone = dStr === todayStr ? isCheckedToday : !!completionHistory[dStr];
      days.push({
        dateStr: dStr,
        dayNum: i,
        isCurrentMonth: true,
        isDone,
        isMissed: isPast && !isDone,
        isToday: dStr === todayStr,
      });
    }

    return days;
  }, [currentCalendarMonth, completionHistory, todayStr, isCheckedToday, todayMidnightRef]);

  const calendarRowCount = Math.ceil(calendarDays.length / 7);

  const handleDelete = () => setShowDeleteConfirm(true);

  const handleConfirmDelete = () => {
    deleteHabit(habit.id);
    setShowDeleteConfirm(false);
    handleAnimatedClose();
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Habit Progress: ${habit.name}`,
          text: `I'm on a ${habit.currentStreak || 0} day streak for ${habit.name}! 🔥`,
        });
      } catch {}
    } else {
      navigator.clipboard?.writeText?.(`I'm on a ${habit.currentStreak || 0} day streak for ${habit.name}! 🔥`);
      setToastMessage('Copied streak summary to clipboard');
    }
  };

  const executeArchiveToggle = (nextArchived: boolean) => {
    updateHabit({
      ...habit,
      archived: nextArchived,
      archivedAt: nextArchived ? new Date().toISOString() : undefined,
    });
    setToastMessage(nextArchived ? 'Habit archived' : 'Habit restored');
  };

  const handleArchive = () => {
    if (habit.archived) {
      executeArchiveToggle(false);
    } else {
      setShowArchiveConfirm(true);
    }
  };

  React.useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 2500);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  const currentStreak = habit.currentStreak || 0;
  const milestoneMod = currentStreak % 7;
  const milestoneRemaining = 7 - milestoneMod;
  const milestonePct = Math.min(100, Math.round((milestoneMod / 7) * 100));

  const safeFontColor = getSafeFontColor(habit.fontColor, isDark);
  const fontInlineStyle = getFontInlineStyle(
    {
      fontColor: safeFontColor,
      fallbackColor: safeFontColor ? safeFontColor : undefined,
      isBold: habit.isBold,
    },
    isDark
  );

  const habitTypeLabel =
    habit.habitType === 'counter' ? 'Measurable' : habit.habitType === 'timer' ? 'Timed' : 'Daily';

  const checkBtnRef = useRef<HTMLButtonElement | null>(null);
  const deleteCardRef = useRef<HTMLDivElement | null>(null);
  const toastRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const handle = runHeroCardEnter(
      modalRef.current,
      scrimRef.current,
      heroOriginRef.current,
      'modal:habit-detail'
    );
    return () => handle.cancel();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showDeleteConfirm && !showArchiveConfirm) {
        e.stopPropagation();
        handleAnimatedClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleAnimatedClose, showDeleteConfirm, showArchiveConfirm]);

  useLayoutEffect(() => {
    if (!celebrationKey || !checkBtnRef.current) return;
    animateCompositor(
      checkBtnRef.current,
      [
        { transform: 'scale(0.92)' },
        { transform: 'scale(1)' },
      ],
      {
        duration: MOTION_TOKENS.durations.pop,
        easing: MOTION_TOKENS.easings.floatingOvershoot,
        floating: true,
      }
    );
  }, [celebrationKey]);

  useLayoutEffect(() => {
    if (!showDeleteConfirm || !deleteCardRef.current) return;
    animateCompositor(
      deleteCardRef.current,
      [
        { transform: 'scale(0.96)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      {
        duration: MOTION_TOKENS.durations.sheetOpen,
        easing: MOTION_TOKENS.easings.criticallyDamped,
      }
    );
  }, [showDeleteConfirm]);

  useLayoutEffect(() => {
    if (!toastMessage || !toastRef.current) return;
    animateCompositor(
      toastRef.current,
      [
        { transform: 'translate3d(-50%, 10px, 0)', opacity: 0 },
        { transform: 'translate3d(-50%, 0, 0)', opacity: 1 },
      ],
      {
        duration: MOTION_TOKENS.durations.toastOpen,
        easing: MOTION_TOKENS.easings.criticallyDamped,
      }
    );
  }, [toastMessage]);

  const hasSubSteps = Boolean(habit.subSteps && habit.subSteps.length > 0);
  const hasNotes = Boolean(habit.notes && habit.notes.trim().length > 0);

  const modalContent = (
    <div
      data-unified-modal="true"
      data-hero-card="true"
      className={`${HERO_CARD_POSITION_CLASS} z-[100]`}
    >
      <div
        ref={scrimRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-black/55 dark:bg-black/75 touch-none overscroll-none"
        onClick={() => handleAnimatedClose()}
      />
      <div
        ref={modalRef}
        data-unified-modal="true"
        data-habit-detail-modal="true"
        data-dark-modal={isDark ? 'true' : undefined}
        onClick={e => e.stopPropagation()}
        style={{ backgroundColor: themeStyles.backdrop, color: themeStyles.textColor }}
        className={`relative z-10 w-full max-w-5xl h-[min(88dvh,780px)] max-h-[calc(var(--app-height,100dvh)-env(safe-area-inset-top,0px)-1.25rem)] sm:h-[min(88dvh,800px)] sm:max-h-[90dvh] min-h-0 rounded-[28px] ring-1 ring-black/[0.08] dark:ring-white/[0.1] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.45)] flex flex-col overflow-hidden touch-auto ${
          isDark ? 'modal-dark' : 'modal-light'
        }`}
      >
      {/* Unified Sticky Top Bar: Back + Habit Icon & Title + Metadata + Complete Toggle */}
      <header
        className="shrink-0 w-full border-b px-3 sm:px-6 py-2 flex items-center justify-between gap-2.5"
        style={{
          backgroundColor: themeStyles.cardBg,
          borderColor: themeStyles.cardBorder,
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <BackButton
            onClick={() => handleAnimatedClose()}
            variant="custom"
            size="lg"
            ariaLabel="Back"
            title="Back"
            style={{
              backgroundColor: themeStyles.backBtnBg,
              color: themeStyles.backBtnColor,
              borderColor: themeStyles.backBtnBorder,
            }}
          />

          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: isDark ? 'rgba(59, 91, 219, 0.22)' : 'rgba(67, 97, 238, 0.1)',
              borderColor: isDark ? 'rgba(76, 110, 245, 0.35)' : 'rgba(67, 97, 238, 0.22)',
              color: isDark ? '#748ffc' : '#4361ee',
            }}
          >
            <IconRenderer icon={habit.icon} className="w-4.5 h-4.5" fallback="🔥" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h1
                className={`text-base sm:text-xl font-extrabold font-sans tracking-tight truncate ${
                  safeFontColor ? '' : 'text-slate-900 dark:text-white'
                }`}
                style={fontInlineStyle}
              >
                {habit.name}
              </h1>
              <div className="shrink-0">
                <AnimatedStreakBadge
                  streak={currentStreak}
                  isCompleted={isCheckedToday}
                  size="sm"
                  showZero={true}
                />
              </div>
            </div>

            <div
              className="flex items-center gap-1.5 text-[11px] font-medium truncate tabular-nums"
              style={{ color: themeStyles.subText }}
            >
              <span>{habitTypeLabel}</span>
              {!isMeasurable && (habit.targetCount || 1) > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Target {habit.targetCount}</span>
                </>
              )}
              {habit.reminderTime && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{habit.reminderTime}</span>
                </>
              )}
              {habit.tags && habit.tags.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 truncate">
                    {habit.tags.slice(0, 3).map(t => (
                      <InlineTagMeta key={t} tag={t} appTags={tags} className="text-[11px]" />
                    ))}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Focus Trigger + Today Check Toggle (or Live Measurable Stepper for Counter/Measurement Habits) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(() => {
            const isActiveOnThis = Boolean(
              focusCtx &&
                focusCtx.session.itemType === 'habit' &&
                focusCtx.session.itemId === habit.id
            );
            const isRunningOnThis = isActiveOnThis && focusCtx?.session.status === 'running';
            const targetMins = resolveHabitFocusMinutes(habit, defaultFocusMinutes);
            const formattedFocusTimer =
              isActiveOnThis && focusCtx ? formatTimer(focusCtx.session.remainingSec) : null;
            return (
              <button
                type="button"
                data-habit-focus-btn={habit.id}
                onClick={() => {
                  if (!focusCtx) return;
                  focusCtx.openFocus('habit', habit.id, habit.name);
                  onClose();
                }}
                className={`h-5.5 inline-flex items-center justify-center rounded-md transition cursor-pointer shrink-0 shadow-2xs ${
                  isRunningOnThis
                    ? 'px-1.5 gap-1 bg-rose-500 hover:bg-rose-600 text-white border border-rose-400 font-mono text-[10px] font-bold'
                    : isActiveOnThis
                    ? 'px-1.5 gap-1 bg-amber-500 hover:bg-amber-600 text-white border border-amber-400 font-mono text-[10px] font-bold'
                    : 'px-1.5 gap-1 bg-white dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-600 hover:text-indigo-600 dark:text-zinc-300 dark:hover:text-indigo-400 border border-slate-200 dark:border-zinc-700 text-[10px] font-semibold'
                }`}
                aria-label={
                  isActiveOnThis
                    ? `Open focus timer for ${habit.name}`
                    : `Focus on ${habit.name} (${targetMins}m)`
                }
                title={
                  isRunningOnThis
                    ? `Focus active: ${formattedFocusTimer} (tap to open)`
                    : isActiveOnThis
                    ? `Focus paused: ${formattedFocusTimer} (tap to open)`
                    : `Open ${targetMins}m Focus timer`
                }
              >
                <Timer
                  className={`w-3 h-3 shrink-0 ${isRunningOnThis ? 'animate-pulse text-white' : ''}`}
                />
                <span className="tabular-nums">
                  {isActiveOnThis ? formattedFocusTimer : 'Focus'}
                </span>
              </button>
            );
          })()}

          <div className="relative flex items-center justify-center shrink-0">
            <CheckmarkCelebration
              activeKey={celebrationKey}
              badgeText={`Done🔥 ${Math.max(1, currentStreak + (isCheckedToday ? 0 : 1))}D`}
              ringColor="border-[#4c6ef5]"
            />
          {isMeasurable ? (
            <div
              className="inline-flex items-center gap-1 rounded-full p-1 border"
              style={{
                backgroundColor: isCheckedToday
                  ? isDark
                    ? 'rgba(16, 185, 129, 0.16)'
                    : 'rgba(16, 185, 129, 0.10)'
                  : themeStyles.cardInnerBg,
                borderColor: isCheckedToday
                  ? isDark
                    ? 'rgba(16, 185, 129, 0.45)'
                    : 'rgba(16, 185, 129, 0.35)'
                  : themeStyles.cardBorder,
              }}
            >
              <button
                type="button"
                onClick={() => handleMeasureAdjust(-measureStep)}
                disabled={currentMeasureVal <= 0}
                aria-label={`Decrease ${habit.name} by ${measureStep}`}
                className="w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer active:scale-90 disabled:opacity-35 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: isDark ? '#27272a' : '#e2e8f0',
                  color: themeStyles.titleColor,
                }}
              >
                <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>

              <div className="px-1 text-center leading-none tabular-nums min-w-[44px]">
                <div
                  className="text-[11.5px] font-extrabold"
                  style={{
                    color: isCheckedToday
                      ? isDark
                        ? '#34d399'
                        : '#059669'
                      : themeStyles.numberColor,
                  }}
                >
                  {currentMeasureVal}/{targetMeasureVal}
                </div>
                <div
                  className="text-[8.5px] font-semibold truncate max-w-[54px]"
                  style={{ color: themeStyles.subText }}
                >
                  {measureUnit}
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleMeasureAdjust(measureStep)}
                aria-label={`Increase ${habit.name} by ${measureStep}`}
                className="h-7 min-w-7 px-1.5 rounded-full flex items-center justify-center text-white text-[10.5px] font-extrabold transition cursor-pointer active:scale-90 shadow-xs"
                style={{
                  backgroundColor: isCheckedToday ? '#10b981' : themeStyles.progressFill,
                }}
              >
                {measureStep > 1 ? `+${measureStep}` : <Plus className="w-3.5 h-3.5 stroke-[2.75]" />}
              </button>
            </div>
          ) : (
            <button
              ref={checkBtnRef}
              type="button"
              onClick={() => handleToggleDone(todayStr)}
              aria-label={isCheckedToday ? 'Mark incomplete for today' : 'Mark complete for today'}
              className="w-10 h-10 rounded-full border flex items-center justify-center transition-[transform,background-color,border-color] duration-[160ms] active:scale-[0.97] cursor-pointer relative overflow-hidden"
              style={{
                backgroundColor: isCheckedToday ? '#4c6ef5' : themeStyles.btnCheckEmptyBg,
                borderColor: isCheckedToday ? '#5c7cfa' : themeStyles.btnCheckEmptyBorder,
                color: isCheckedToday ? '#ffffff' : themeStyles.btnCheckEmptyIcon,
                boxShadow: isCheckedToday ? '0 8px 20px -4px rgba(76, 110, 245, 0.45)' : 'none',
              }}
            >
              {isCheckedToday ? (
                <AnimatedCheckIcon
                  className="w-5 h-5 text-white"
                  strokeWidth={3}
                  animate={celebrationKey > 0}
                />
              ) : (
                <div
                  className="w-4.5 h-4.5 rounded-full border-2"
                  style={{ borderColor: themeStyles.btnCheckEmptyIcon }}
                />
              )}
            </button>
          )}
          </div>
        </div>
      </header>

      {/* Main Single-Page Canvas: Fits 1 viewport on mobile & 2-col grid on desktop */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-2 sm:py-4 flex flex-col">
        <div className="w-full max-w-5xl mx-auto flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 lg:items-stretch gap-2 sm:gap-4">
          {/* LEFT COLUMN: Notes / Sub-habits + Stats & Consistency */}
          <div className="lg:col-span-5 flex flex-col gap-2 shrink-0">
            {/* Compact Notes & Sub-habits Row (Only shown when present) */}
            {(hasNotes || hasSubSteps) && (
              <div
                data-habit-card="true"
                data-dark-card={isDark ? 'true' : undefined}
                className="rounded-2xl px-3 py-2 border space-y-1.5"
                style={{
                  backgroundColor: themeStyles.cardBg,
                  borderColor: themeStyles.cardBorder,
                }}
              >
                {hasNotes && (
                  <div className="flex items-start justify-between gap-2">
                    <p
                      onClick={() => setNotesExpanded(prev => !prev)}
                      className={`text-[11.5px] leading-snug cursor-pointer ${
                        notesExpanded ? '' : 'line-clamp-1 sm:line-clamp-2'
                      }`}
                      style={{ color: themeStyles.notesText }}
                      title="Tap to expand/collapse note"
                    >
                      <span className="font-semibold mr-1.5" style={{ color: themeStyles.subText }}>
                        Note:
                      </span>
                      {habit.notes}
                    </p>
                  </div>
                )}

                {hasSubSteps && (
                  <div
                    className={`${hasNotes ? 'pt-1.5 border-t' : ''} space-y-1`}
                    style={{ borderColor: themeStyles.cardBorder }}
                  >
                    <div
                      className="flex items-center justify-between text-[10.5px] font-semibold"
                      style={{ color: themeStyles.subText }}
                    >
                      <span className="flex items-center gap-1">
                        <SubtaskBranchIcon className="w-3 h-3 text-indigo-500" />
                        <span>Sub-steps</span>
                      </span>
                      <span className="font-mono tabular-nums">
                        {habit.subSteps!.filter(s => s.completed).length}/{habit.subSteps!.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {habit.subSteps!.map(step => (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() => {
                            const updatedSteps =
                              habit.subSteps?.map(s =>
                                s.id === step.id ? { ...s, completed: !s.completed } : s
                              ) || [];
                            let shouldComplete = false;
                            if (habit.doneWhen === 'any') {
                              shouldComplete = updatedSteps.some(s => s.completed);
                            } else {
                              shouldComplete =
                                updatedSteps.length > 0 && updatedSteps.every(s => s.completed);
                            }
                            const wasChecked = !!habit.completionHistory?.[todayStr];
                            updateHabitSubSteps(habit.id, updatedSteps, todayStr);
                            if (shouldComplete && !wasChecked) {
                              setCelebrationKey(prev => prev + 1);
                            }
                            try {
                              soundEngine?.playWaterDropNotification?.();
                            } catch {}
                          }}
                          className="px-2 py-1 rounded-lg border flex items-center gap-1.5 transition text-[11px] text-left cursor-pointer max-w-full"
                          style={{
                            backgroundColor: step.completed
                              ? isDark
                                ? 'rgba(76, 110, 245, 0.16)'
                                : 'rgba(67, 97, 238, 0.08)'
                              : themeStyles.cardInnerBg,
                            borderColor: step.completed
                              ? isDark
                                ? 'rgba(76, 110, 245, 0.4)'
                                : 'rgba(67, 97, 238, 0.3)'
                              : themeStyles.cardInnerBorder,
                            color: step.completed
                              ? isDark
                                ? '#748ffc'
                                : '#4361ee'
                              : themeStyles.notesText,
                          }}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border"
                            style={{
                              backgroundColor: step.completed ? themeStyles.progressFill : 'transparent',
                              borderColor: step.completed
                                ? themeStyles.progressFill
                                : isDark
                                ? '#475569'
                                : '#cbd5e1',
                            }}
                          >
                            {step.completed && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                          </span>
                          <span className={`truncate ${step.completed ? 'line-through opacity-75' : ''}`}>
                            {step.text}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Compact Activity & Consistency Card */}
            <section
              data-habit-card="true"
              data-dark-card={isDark ? 'true' : undefined}
              className="rounded-2xl p-2.5 sm:p-3.5 space-y-2 border"
              style={{
                backgroundColor: themeStyles.cardBg,
                borderColor: themeStyles.cardBorder,
              }}
            >
              {/* Inline Streak + KPI Summary */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <div
                    className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: themeStyles.flameBg }}
                  >
                    <Flame
                      className={`w-3.5 h-3.5 fill-current ${
                        isCheckedToday ? 'text-amber-500' : 'text-slate-400'
                      }`}
                    />
                  </div>
                  <div className="flex items-baseline gap-1 tabular-nums">
                    <span className="text-sm sm:text-base font-extrabold" style={{ color: themeStyles.numberColor }}>
                      {currentStreak}
                    </span>
                    <span className="text-[11px] font-medium" style={{ color: themeStyles.subText }}>
                      day streak
                    </span>
                  </div>
                </div>

                <div
                  className="flex items-center gap-2 flex-wrap text-[11px] tabular-nums"
                  style={{ color: themeStyles.subText }}
                >
                  <span>
                    Best <strong style={{ color: themeStyles.numberColor }}>{habit.bestStreak || 0}d</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Done <strong style={{ color: themeStyles.numberColor }}>{completedTotal}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Rate <strong style={{ color: themeStyles.numberColor }}>{successRate}%</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span data-habit-last-logged={lastLoggedDate || 'never'}>
                    Last <strong style={{ color: themeStyles.numberColor }}>{lastLoggedLabel}</strong>
                  </span>
                </div>
              </div>

              {/* Slim 7-Day Milestone Bar */}
              <div className="flex items-center gap-2 text-[10px] tabular-nums" style={{ color: themeStyles.subText }}>
                <span className="shrink-0">{milestoneRemaining}d to 7-day goal</span>
                <div
                  className="flex-1 h-1 rounded-full overflow-hidden"
                  style={{ backgroundColor: themeStyles.progressTrack }}
                >
                  <div
                    className="w-full h-full rounded-full"
                    style={{ ...getProgressScaleStyle(milestonePct, 'x'), backgroundColor: themeStyles.progressFill }}
                  />
                </div>
                <span className="font-mono font-semibold shrink-0">{milestonePct}%</span>
              </div>

              {/* 5-Period Completion Row */}
              <div
                className="grid grid-cols-5 gap-1 p-1.5 rounded-xl border"
                style={{
                  backgroundColor: themeStyles.cardInnerBg,
                  borderColor: themeStyles.cardInnerBorder,
                }}
              >
                {[
                  { label: 'Today', val: todayProgress },
                  { label: 'Week', val: weekProgress },
                  { label: 'Month', val: monthProgress },
                  { label: 'Qtr', val: quarterProgress },
                  { label: 'Year', val: yearProgress },
                ].map(period => (
                  <div key={period.label} className="flex flex-col items-center justify-center py-0.5">
                    <span className="text-[9.5px] font-semibold" style={{ color: themeStyles.subText }}>
                      {period.label}
                    </span>
                    <span
                      className="text-xs font-extrabold tabular-nums leading-tight my-0.5"
                      style={{ color: themeStyles.numberColor }}
                    >
                      {period.val}%
                    </span>
                    <div
                      className="w-full h-1 rounded-full overflow-hidden"
                      style={{ backgroundColor: themeStyles.progressTrack }}
                    >
                      <div
                        className="w-full h-full rounded-full"
                        style={{ ...getProgressScaleStyle(period.val, 'x'), backgroundColor: themeStyles.progressFill }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Compact Horizontal By Day of Week Bars */}
              <div className="pt-1.5 border-t space-y-1.5" style={{ borderColor: themeStyles.cardBorder }}>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-bold" style={{ color: themeStyles.sectionTitle }}>
                    By day of week
                  </span>
                  <span className="font-medium tabular-nums" style={{ color: themeStyles.flameWarning }}>
                    {dayOfWeekStats.lowestDayName} lowest ({dayOfWeekStats.lowestPct}%)
                  </span>
                </div>

                <div
                  className="grid grid-cols-7 gap-1 p-1.5 rounded-xl border"
                  style={{
                    backgroundColor: themeStyles.cardInnerBg,
                    borderColor: themeStyles.cardInnerBorder,
                  }}
                >
                  {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((dayLabel, idx) => {
                    const pct = dayOfWeekStats.percentages[idx] || 0;
                    return (
                      <div key={idx} className="flex flex-col items-center justify-center py-0.5 gap-0.5 min-w-0">
                        <span
                          className={`text-[9.5px] leading-none ${idx === 0 ? 'font-black' : 'font-bold'}`}
                          style={{ color: idx === 0 ? '#ef4444' : themeStyles.subText }}
                        >
                          {dayLabel}
                        </span>
                        <span
                          className="text-[10px] font-extrabold font-mono tabular-nums leading-tight"
                          style={{ color: themeStyles.numberColor }}
                        >
                          {pct}%
                        </span>
                        <div
                          className="w-full h-1.5 rounded-full overflow-hidden"
                          style={{ backgroundColor: themeStyles.progressTrack }}
                        >
                          <div
                            className="w-full h-full rounded-full"
                            style={{
                              ...getProgressScaleStyle(pct, 'x'),
                              backgroundColor: themeStyles.progressFill,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN / BOTTOM FLEX CARD: History & Calendar */}
          <section
            data-habit-card="true"
            data-dark-card={isDark ? 'true' : undefined}
            className="lg:col-span-7 rounded-2xl p-2.5 sm:p-4 border flex flex-col justify-between min-h-0 flex-1"
            style={{
              backgroundColor: themeStyles.cardBg,
              borderColor: themeStyles.cardBorder,
            }}
          >
            {/* History Header + Segmented Filter on 1 single row */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold leading-tight" style={{ color: themeStyles.sectionTitle }}>
                  History
                </h2>
              </div>

              <div
                className="flex items-center gap-0.5 p-0.5 rounded-xl border shrink-0 overflow-x-auto no-scrollbar"
                style={{
                  backgroundColor: themeStyles.tabContainerBg,
                  borderColor: themeStyles.tabContainerBorder,
                }}
              >
                {[
                  { id: 'week' as const, label: 'Week' },
                  { id: 'month' as const, label: 'Month' },
                  { id: 'year' as const, label: 'Year' },
                  { id: '13weeks' as const, label: '13w' },
                  { id: '12months' as const, label: '12m' },
                ].map(tab => {
                  const active = historyTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryTab(tab.id)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                      style={{
                        backgroundColor: active ? themeStyles.tabActiveBg : 'transparent',
                        color: active ? themeStyles.tabActiveText : themeStyles.tabInactiveText,
                      }}
                    >
                      {active && <Check className="w-3 h-3" />}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Week Activity Strip (mounted in MotionTabContent: 160ms fade + 8px slide, never remounted) */}
            <MotionTabContent
              active={historyTab === 'week'}
              direction="left"
              className="flex-1 flex flex-col justify-center gap-3 pt-2 min-h-[160px]"
            >
              <div
                data-habit-history-view="week"
                className="flex-1 flex flex-col justify-center gap-3"
              >
                <div className="grid grid-cols-7 gap-2">
                  {weekStrip.map(day => (
                    <button
                      key={day.dateStr}
                      type="button"
                      onClick={() => handleToggleDone(day.dateStr)}
                      aria-label={`${day.dayLabel} ${day.dayNum}: ${day.done ? 'Completed' : 'Not completed'}`}
                      className={`flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-2xl border transition-[transform,background-color] duration-[140ms] cursor-pointer active:scale-[0.97] ${
                        day.isToday ? 'ring-2 ring-indigo-500/40' : ''
                      }`}
                      style={{
                        backgroundColor: day.done ? themeStyles.calDoneBg : themeStyles.calDayBg,
                        borderColor: day.done ? themeStyles.calDoneBg : themeStyles.calDayBorder,
                        color: day.done ? themeStyles.calDoneText : themeStyles.calDayText,
                      }}
                    >
                      <span className="text-[10px] font-bold uppercase opacity-80">{day.dayLabel}</span>
                      <span className="text-sm font-extrabold tabular-nums">{day.dayNum}</span>
                      <span className="w-4 h-4 rounded-full flex items-center justify-center">
                        {day.done ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <span className="w-1.5 h-1.5 rounded-full opacity-35 bg-current" />}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="text-[11px] text-center font-medium" style={{ color: themeStyles.subText }}>
                  Tap any day above to update this week
                </div>
              </div>
            </MotionTabContent>

            {/* Month Calendar View (keep-alive MotionTabContent) */}
            <MotionTabContent
              active={historyTab === 'month'}
              direction="right"
              className="flex-1 min-h-0 flex flex-col justify-between pt-1.5 gap-1"
            >
                {/* Month Nav + Compact Inline Legend */}
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
                      }
                      aria-label="Previous month"
                      className="w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer hover:opacity-80"
                      style={{ color: themeStyles.subText }}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-bold text-xs sm:text-sm tabular-nums" style={{ color: themeStyles.numberColor }}>
                      {currentCalendarMonth.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
                      }
                      aria-label="Next month"
                      className="w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer hover:opacity-80"
                      style={{ color: themeStyles.subText }}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Inline Legend */}
                  <div className="flex items-center gap-2.5 text-[10px] font-medium shrink-0" style={{ color: themeStyles.subText }}>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: themeStyles.calDoneBg }} />
                      Done
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full border" style={{ borderColor: themeStyles.calMissedBorder }} />
                      Miss
                    </span>
                    <span className="flex items-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full border"
                        style={{ backgroundColor: themeStyles.calDayBg, borderColor: themeStyles.calDayBorder }}
                      />
                      Rest
                    </span>
                  </div>
                </div>

                {/* Day Matrix */}
                <div className="grid grid-cols-7 gap-1 text-center my-auto">
                  {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                    <div
                      key={i}
                      className={`text-[10px] leading-tight py-0.5 ${i === 0 ? 'font-black' : 'font-semibold'}`}
                      style={{ color: i === 0 ? '#ef4444' : themeStyles.subText }}
                    >
                      {d}
                    </div>
                  ))}
                  {calendarDays.map((d, i) => {
                    const isPartialToday =
                      isMeasurable && d.isCurrentMonth && d.isToday && !d.isDone && todayProgress > 0;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          if (d.isCurrentMonth && d.dateStr === todayStr) {
                            handleToggleDone(d.dateStr);
                          }
                        }}
                        title={
                          d.isCurrentMonth && d.isToday && isMeasurable
                            ? `${currentMeasureVal}/${targetMeasureVal} ${measureUnit} — Tap to ${
                                d.isDone ? `-${measureStep}` : `+${measureStep}`
                              }`
                            : undefined
                        }
                        className={`${
                          calendarRowCount >= 6 ? 'w-7 h-7 sm:w-8 sm:h-8' : 'w-8 h-8 sm:w-9 sm:h-9'
                        } mx-auto rounded-full text-[11px] font-bold tabular-nums transition flex items-center justify-center border ${
                          d.isCurrentMonth && d.dateStr === todayStr
                            ? 'cursor-pointer ring-2 ring-indigo-500/40 active:scale-90'
                            : 'cursor-default'
                        }`}
                        style={{
                          backgroundColor: d.isDone
                            ? themeStyles.calDoneBg
                            : isPartialToday
                            ? isDark
                              ? 'rgba(76, 110, 245, 0.22)'
                              : 'rgba(67, 97, 238, 0.14)'
                            : d.isMissed
                            ? 'transparent'
                            : themeStyles.calDayBg,
                          borderColor: d.isDone
                            ? themeStyles.calDoneBg
                            : isPartialToday
                            ? themeStyles.calDoneBg
                            : d.isMissed
                            ? themeStyles.calMissedBorder
                            : themeStyles.calDayBorder,
                          color: d.isDone
                            ? themeStyles.calDoneText
                            : isPartialToday
                            ? themeStyles.calDoneBg
                            : d.isCurrentMonth
                            ? themeStyles.calDayText
                            : themeStyles.calDayInactive,
                          opacity: d.isCurrentMonth ? 1 : 0.35,
                        }}
                      >
                        {d.dayNum}
                      </button>
                    );
                  })}
                </div>
            </MotionTabContent>

            {/* Year 52-Week Activity Heatmap Grid (keep-alive MotionTabContent) */}
            <MotionTabContent
              active={historyTab === 'year'}
              direction="right"
              className="flex-1 flex flex-col justify-center gap-2 pt-2 min-h-[160px]"
            >
              <div
                data-habit-history-view="year"
                className="flex-1 flex flex-col justify-center gap-2"
              >
                <div className="overflow-x-auto pb-1">
                  <div className="inline-flex gap-[3px] min-w-full justify-start">
                    {yearHeatmapWeeks.map((week, wIdx) => (
                      <div key={wIdx} className="flex flex-col gap-[3px]">
                        {week.map(cell => (
                          <span
                            key={cell.dateStr}
                            data-heatmap-date={cell.dateStr}
                            data-heatmap-done={cell.done ? 'true' : 'false'}
                            title={`${cell.dateStr}: ${cell.isFuture ? 'Upcoming' : cell.done ? 'Completed' : 'Missed'}`}
                            className={`w-2.5 h-2.5 rounded-[3px] block ${
                              cell.isToday ? 'ring-1 ring-indigo-500' : ''
                            }`}
                            style={{
                              backgroundColor: cell.isFuture
                                ? 'transparent'
                                : cell.done
                                ? themeStyles.calDoneBg
                                : themeStyles.barChartTrack,
                              opacity: cell.isFuture ? 0 : cell.done ? 1 : 0.75,
                            }}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10.5px] font-medium tabular-nums" style={{ color: themeStyles.subText }}>
                  <span>Trailing 52 weeks</span>
                  <span>
                    {yearProgress}% year completion · Last logged: {lastLoggedLabel}
                  </span>
                </div>
              </div>
            </MotionTabContent>

            {/* 13 Weeks / 12 Months Real Completion Bars (keep-alive MotionTabContent, scaleY compositor bars) */}
            <MotionTabContent
              active={historyTab === '13weeks' || historyTab === '12months'}
              direction="right"
              className="flex-1 flex flex-col justify-center pt-2 space-y-2 min-h-[160px]"
            >
              <div className="h-32 sm:h-40 flex items-end justify-between gap-1.5 pt-2">
                {(historyTab === '13weeks' ? thirteenWeeksData : twelveMonthsData).map((bar, idx) => (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                    <span
                      className="text-[8.5px] font-mono tabular-nums"
                      style={{ color: themeStyles.subText }}
                    >
                      {bar.pct > 0 ? `${bar.pct}%` : ''}
                    </span>
                    <div
                      className="w-full flex-1 flex items-end rounded-t-md overflow-hidden"
                      style={{ backgroundColor: themeStyles.barChartTrack }}
                    >
                      <div
                        className="w-full h-full rounded-t-md"
                        style={{
                          ...getProgressScaleStyle(Math.max(4, bar.pct), 'y'),
                          backgroundColor: themeStyles.progressFill,
                          opacity: bar.pct > 0 ? 1 : 0.2,
                        }}
                      />
                    </div>
                    <span
                      className="text-[9px] font-semibold tabular-nums"
                      style={{ color: themeStyles.subText }}
                    >
                      {bar.label}
                    </span>
                  </div>
                ))}
              </div>
              <div className="text-[11px] text-center font-medium" style={{ color: themeStyles.subText }}>
                {historyTab === '13weeks' ? 'Weekly' : 'Monthly'} completion consistency
              </div>
            </MotionTabContent>
          </section>
        </div>
      </main>

      {/* Docked Bottom Action Bar (Never covers calendar) */}
      <footer
        className="shrink-0 w-full border-t px-3 sm:px-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex items-center justify-center"
        style={{
          backgroundColor: themeStyles.toolbarBg,
          borderColor: themeStyles.toolbarBorder,
        }}
      >
        <div className="w-full max-w-md grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => onEdit(habit)}
            className="min-h-[48px] rounded-2xl flex items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer border active:scale-95"
            style={{
              backgroundColor: themeStyles.toolbarBtnBg,
              color: themeStyles.toolbarBtnColor,
              borderColor: themeStyles.toolbarBorder,
            }}
            title="Edit Habit"
          >
            <Edit2 className="w-4 h-4" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="min-h-[48px] rounded-2xl flex items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer border active:scale-95"
            style={{
              backgroundColor: themeStyles.toolbarBtnBg,
              color: themeStyles.toolbarBtnColor,
              borderColor: themeStyles.toolbarBorder,
            }}
            title="Share Habit"
          >
            <Share2 className="w-4 h-4" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={handleArchive}
            className="min-h-[48px] rounded-2xl flex items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer border active:scale-95"
            style={{
              backgroundColor: themeStyles.toolbarBtnBg,
              color: themeStyles.toolbarBtnColor,
              borderColor: themeStyles.toolbarBorder,
            }}
            title={habit.archived ? 'Restore Habit' : 'Archive Habit'}
          >
            {habit.archived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
            <span>{habit.archived ? 'Restore' : 'Archive'}</span>
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="min-h-[48px] rounded-2xl flex items-center justify-center gap-1.5 text-xs font-semibold text-white transition cursor-pointer active:scale-95"
            style={{ backgroundColor: '#dc2626' }}
            title="Delete Habit"
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete</span>
          </button>
        </div>
      </footer>

      {showDeleteConfirm && (
        <div
          className="fixed inset-0 z-[200] bg-black/75 flex items-center justify-center p-4 animate-in fade-in duration-[140ms]"
        >
          <div
            ref={deleteCardRef}
            className="w-full max-w-sm rounded-3xl p-6 shadow-2xl border flex flex-col text-center animate-in fade-in zoom-in-95 duration-200"
            style={{
              backgroundColor: isDark ? '#18181b' : '#ffffff',
              borderColor: isDark ? '#27272a' : '#e2e8f0',
              color: isDark ? '#f4f4f5' : '#18181b',
            }}
          >
            <div className="w-14 h-14 rounded-2xl bg-red-100 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-black tracking-tight mb-2">Delete Habit?</h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed mb-6">
              Are you sure you want to permanently delete{' '}
              <strong className="text-slate-800 dark:text-zinc-200">"{habit.name}"</strong>?
              All completion history and streak progress will be removed.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="py-3 rounded-2xl text-xs font-bold transition cursor-pointer border hover:bg-slate-50 dark:hover:bg-zinc-800/80"
                style={{
                  backgroundColor: isDark ? '#27272a' : '#f8fafc',
                  borderColor: isDark ? '#3f3f46' : '#cbd5e1',
                  color: isDark ? '#d4d4d8' : '#334155',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="py-3 rounded-2xl text-xs font-bold text-white transition cursor-pointer hover:bg-red-700 shadow-md shadow-red-500/10 active:scale-[0.97]"
                style={{ backgroundColor: '#dc2626' }}
              >
                Delete Habit
              </button>
            </div>
          </div>
        </div>
      )}

      <ArchiveConfirmModal
        isOpen={showArchiveConfirm}
        itemName={habit.name}
        itemType="Habit"
        onConfirm={() => {
          setShowArchiveConfirm(false);
          executeArchiveToggle(true);
        }}
        onCancel={() => setShowArchiveConfirm(false)}
      />

      {toastMessage && (
        <div
          ref={toastRef}
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[210] px-4 py-2.5 rounded-2xl bg-slate-900/95 dark:bg-zinc-100/95 text-white dark:text-zinc-900 shadow-xl flex items-center gap-2 border border-white/10 dark:border-black/10 text-xs font-bold whitespace-nowrap animate-in fade-in slide-in-from-bottom-2 duration-[240ms]"
        >
          <Check className="w-4 h-4 text-emerald-500 dark:text-emerald-600" />
          <span>{toastMessage}</span>
        </div>
      )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
