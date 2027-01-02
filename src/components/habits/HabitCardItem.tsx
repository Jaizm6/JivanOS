import React from 'react';
import {
  Check,
  Timer,
  Trash2,
  Moon,
  ChevronDown,
  FileText,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { Habit } from '../../types';
import { formatTimer } from '../../utils/formatTimer';
import {
  DEFAULT_FOCUS_MINUTES,
  resolveHabitFocusMinutes,
} from '../../context/FocusSessionContext';
import {
  getCardThemeStyles,
  getFontInlineStyle,
  isWhiteColor,
  isBlackColor,
  getSafeFontColor,
} from '../../utils/activityStyles';
import { IconRenderer } from '../common/IconRenderer';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import {
  SmoothCollapse,
  PetalShapeBadge,
  getHabitExpressiveShape,
  getPetalGroupRadiusClass,
} from '../common/PetalExpressive';
import { registerWarmExpandable } from '../../hooks/useOnePieceExpand';
import {
  isHabitScheduledForDate,
  getNextScheduledDayInfo,
} from '../../utils/habitSchedule';
import { CheckmarkCelebration, AnimatedCheckIcon } from '../common/CheckmarkCelebration';
import { SubtaskBranchIcon } from '../common/SubtaskBranchIcon';
import { isMinimalUiMode } from '../../ui/uiMode';
import { CompletionPop } from '../../ui/MotionPrimitives';
import { getProgressScaleStyle } from '../../utils/motion';
import { captureCardExpandOrigin } from '../../ui/cardExpandOrigin';

export interface WeekDayStripItem {
  dateStr: string;
  dayName: string;
  dayNumber: string;
  isToday: boolean;
  isSelected: boolean;
}

export interface HabitCardItemProps {
  habit: Habit;
  habitIdx: number;
  groupIdx: number;
  totalInList: number;
  isRestShelfCard?: boolean;
  selectedDateStr: string;
  weekDays: WeekDayStripItem[];
  isDarkMode: boolean;
  canDrag: boolean;
  isCheckedToday: boolean;
  isSubStepsExpanded: boolean;
  isAnimating: boolean;
  isCelebrating: boolean;
  celebrationKey: number;
  isRunningInPiP: boolean;
  isSessionActiveOnThis: boolean;
  sessionIsRunning: boolean;
  sessionTimeRemaining: number;
  hydrationTotalMl: number;
  hydrationTargetMl: number;
  hydrationPreferredUnit: string;
  rowPerfClass?: string;
  defaultFocusMinutes?: number;
  uiMode?: 'funky' | 'minimal';
  onSelectDetail: (habit: Habit) => void;
  onToggleHabitDay: (habitId: string, dateStr: string) => void;
  onToggleExpandSubSteps: (habitId: string) => void;
  onReorderHabits: (draggedId: string, targetId: string) => void;
  onToggleArchiveHabit: (habit: Habit) => void;
  onDeleteHabit: (habitId: string) => void;
  onPauseSession: () => void;
  onResumeSession: () => void;
  onStartTimer: (habit: Habit) => void;
  onAddWater: (amount: number, unit?: string) => void;
  onUpdateHabitCounter: (habitId: string, delta: number) => void;
  onToggleSubStep: (habit: Habit, stepId: string) => void;
}

const HabitSubStepRow: React.FC<{
  habit: Habit;
  step: { id: string; text: string; completed?: boolean };
  onToggleSubStep: (habit: Habit, stepId: string) => void;
}> = React.memo(({ habit, step, onToggleSubStep }) => (
  <button
    type="button"
    onClick={() => onToggleSubStep(habit, step.id)}
    className={`w-full p-1.5 rounded-[10px] flex items-center gap-2 transition text-[11px] text-left cursor-pointer ${
      step.completed
        ? 'bg-indigo-50/90 dark:bg-indigo-950/35 text-indigo-700 dark:text-indigo-300'
        : 'bg-[#f3f6fc] dark:bg-zinc-900/75 text-slate-700 dark:text-zinc-300'
    }`}
  >
    <div className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
      step.completed ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 dark:border-zinc-700'
    }`}>
      {step.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
    </div>
    <span className={step.completed ? 'line-through opacity-75' : ''}>{step.text}</span>
  </button>
));
HabitSubStepRow.displayName = 'HabitSubStepRow';

export const HabitCardItem: React.FC<HabitCardItemProps> = React.memo(({
  habit,
  habitIdx,
  groupIdx,
  totalInList,
  isRestShelfCard = false,
  selectedDateStr,
  weekDays,
  isDarkMode,
  canDrag,
  isCheckedToday,
  isSubStepsExpanded,
  isAnimating,
  isCelebrating,
  celebrationKey,
  isRunningInPiP,
  isSessionActiveOnThis,
  sessionIsRunning,
  sessionTimeRemaining,
  hydrationTotalMl,
  hydrationTargetMl,
  hydrationPreferredUnit,
  rowPerfClass,
  defaultFocusMinutes = DEFAULT_FOCUS_MINUTES,
  uiMode,
  onSelectDetail,
  onToggleHabitDay,
  onToggleExpandSubSteps,
  onReorderHabits,
  onToggleArchiveHabit,
  onDeleteHabit,
  onPauseSession,
  onResumeSession,
  onStartTimer,
  onAddWater,
  onUpdateHabitCounter,
  onToggleSubStep,
}) => {
  const [isWarm, setIsWarm] = React.useState(false);
  const handleWarm = () => {
    if (!isSubStepsExpanded && !isWarm) {
      setIsWarm(true);
      registerWarmExpandable(`habit_${habit.id}`, () => setIsWarm(false));
    }
  };
  const isSyncedWaterHabit =
    Boolean(habit.syncHydration) &&
    (habit.habitType === 'counter' || habit.habitType === 'measurement');
  const cleanHabitName = habit.name;
  const isQuit = habit.habitType === 'quit';
  const isCounter = habit.habitType === 'counter' || habit.habitType === 'measurement';
  const habitAccent = habit.accentColor || habit.color || '#10b981';
  const themeStyles = getCardThemeStyles(habitAccent, 'clean');
  const fontInlineStyle = getFontInlineStyle({
    fontColor: habit.fontColor,
    fallbackColor: habit.fontColor ? habit.fontColor : undefined,
    isBold: habit.isBold,
  }, isDarkMode);
  const hasSubSteps = Boolean(habit.subSteps && habit.subSteps.length > 0);
  const completedStepsCount = habit.subSteps ? habit.subSteps.filter(s => s.completed).length : 0;
  const nextScheduledInfo = isRestShelfCard
    ? getNextScheduledDayInfo(habit, selectedDateStr)
    : null;

  // Smart 7-day math: count scheduled days in the visible 7-day strip
  const weekScheduledCount = weekDays.filter(d => isHabitScheduledForDate(habit, d.dateStr)).length || 7;
  const weekCompletedCount = weekDays.filter(d => Boolean(habit.completionHistory?.[d.dateStr])).length;
  const petalRadius = getPetalGroupRadiusClass(habitIdx, totalInList, true);
  const doneCheckBg = isWhiteColor(habitAccent)
    ? isDarkMode ? '#f8fafc' : '#4f46e5'
    : isBlackColor(habitAccent)
      ? isDarkMode ? '#6366f1' : '#0f172a'
      : habitAccent;
  const doneCheckFg = isWhiteColor(doneCheckBg) ? '#090d16' : '#ffffff';

  const resolvedUiMode = uiMode ?? (isMinimalUiMode() ? 'minimal' : 'funky');
  const isMinimalCard = resolvedUiMode === 'minimal';
  const popIncrementLabel = `+${isCounter || isQuit ? (habit.incrementStep || 1) : 1}`;

  return (
    <div
      id={`habit-${habit.id}`}
      data-habit-id={habit.id}
      data-habit-type={isQuit ? 'quit' : 'normal'}
      data-ui-mode={resolvedUiMode}
      data-m3-tonal-card="true"
      data-tonal-tone="neutral"
      onPointerDown={handleWarm}
      draggable={canDrag}
      onDragStart={(e) => e.dataTransfer.setData('text/plain', habit.id)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const draggedId = e.dataTransfer.getData('text/plain');
        onReorderHabits(draggedId, habit.id);
      }}
      onClick={() => onToggleExpandSubSteps(habit.id)}
      style={{
        ...themeStyles.cardStyle,
        borderLeftWidth: '1.5px',
        borderStyle: 'var(--task-card-border-style, solid)',
        backgroundColor: isDarkMode ? '#161a24' : '#ffffff',
      }}
      className={`group relative w-full min-w-0 max-w-full overflow-visible ${petalRadius} ui-list-card transition-[border-color,box-shadow] duration-150 px-2 pt-1.5 pb-1.5 sm:px-3 sm:pt-2 sm:pb-2 flex flex-col cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-xs opacity-100 ${
        isCelebrating ? 'z-40' : ''
      } ${
        isRunningInPiP
          ? 'ring-2 ring-amber-400/70'
          : ''
      } ${canDrag ? 'cursor-grab active:cursor-grabbing' : ''} ${rowPerfClass || ''}`}
    >
      {/* Two-Column Card Body: Left (Header + Sequence 1→2 from extreme left) | Right (Big Squircle Action Button / Progress + Counter) */}
      <div className="flex items-stretch justify-between gap-2 sm:gap-2.5 min-w-0 w-full">
        {/* Left Column: Header + Thin Divider + [1: Smart 7-day strip] then [2: 7D · x/scheduled] */}
        <div className="flex flex-col justify-between min-w-0 flex-1">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 overflow-hidden">
            <div className="shrink-0">
              <PetalShapeBadge
                shape={getHabitExpressiveShape(habit.id, groupIdx * 3 + habitIdx)}
                sizeClass="w-7 h-7 sm:w-8 sm:h-8 lg:w-9 lg:h-9"
                fillColor={themeStyles.iconBox.backgroundColor as string | undefined}
                strokeColor={themeStyles.iconBox.borderColor as string | undefined}
              >
                <span style={{ color: themeStyles.iconBox.color }}>
                  <IconRenderer icon={habit.icon} className="w-3.5 h-3.5 sm:w-4 sm:h-4" fallback="🎯" />
                </span>
              </PetalShapeBadge>
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-center gap-1.5 min-w-0 w-full">
                <h4
                  onClick={(e) => {
                    e.stopPropagation();
                    captureCardExpandOrigin(e.currentTarget, habit.id);
                    onSelectDetail(habit);
                  }}
                  className={`font-bold text-[13px] sm:text-[13.5px] lg:text-[14.5px] font-sans tracking-tight truncate min-w-0 leading-tight transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                    isCheckedToday
                      ? 'text-slate-500 dark:text-zinc-400 line-through decoration-slate-400/50'
                      : getSafeFontColor(habit.fontColor, isDarkMode) ? '' : 'text-slate-900 dark:text-white'
                  }`}
                  style={isCheckedToday ? undefined : fontInlineStyle}
                >
                  {cleanHabitName}
                </h4>
                {isRunningInPiP && (
                  <span className="inline-flex items-center gap-0.5 text-[8.5px] font-bold text-amber-600 dark:text-amber-400 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping inline-block" />
                    PiP
                  </span>
                )}
                {isQuit ? (
                  <span
                    data-habit-type-badge="quit"
                    className="text-[8.5px] font-extrabold uppercase px-1.5 py-[1px] rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800/60 shrink-0"
                  >
                    Quit
                  </span>
                ) : (
                  <span
                    data-habit-type-badge="normal"
                    className="text-[8.5px] font-extrabold uppercase px-1.5 py-[1px] rounded-full bg-[var(--ui-sage)] text-[var(--ui-ink)] border border-[var(--ui-stitch-border)] shrink-0"
                  >
                    Normal
                  </span>
                )}
                {isRestShelfCard && isCheckedToday && (
                  <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 shrink-0">
                    Bonus ✓
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[10.5px] lg:text-[11px] leading-none font-medium text-slate-500 dark:text-zinc-400 pt-0.5 flex-nowrap overflow-hidden min-w-0">
                <AnimatedStreakBadgeProxy
                  streak={habit.currentStreak || 0}
                  isCompleted={isCheckedToday}
                  isAnimating={isAnimating}
                />
                {habit.reminderTime && (
                  <>
                    <span aria-hidden="true" className="opacity-45 shrink-0">·</span>
                    <span className="font-mono text-[10px] tabular-nums shrink-0">{habit.reminderTime}</span>
                  </>
                )}
                {(habit.durationMinutes || habit.timerMinutes) && (
                  <>
                    <span aria-hidden="true" className="opacity-45 shrink-0">·</span>
                    <span className="tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">
                      {habit.durationMinutes || habit.timerMinutes}m
                    </span>
                  </>
                )}
                {isRestShelfCard && nextScheduledInfo && (
                  <>
                    <span aria-hidden="true" className="opacity-45 shrink-0">·</span>
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 text-[9.5px] font-bold shrink-0 whitespace-nowrap">
                      <Moon className="w-2.5 h-2.5 shrink-0" />
                      <span>{nextScheduledInfo.compactLabel}</span>
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="opacity-45 shrink-0">·</span>
                <button
                  type="button"
                  aria-expanded={isSubStepsExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleExpandSubSteps(habit.id);
                  }}
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition cursor-pointer shrink-0"
                  title={isSubStepsExpanded ? 'Hide details' : 'Show actions, sub-steps & notes'}
                >
                  {hasSubSteps && (
                    <>
                      <SubtaskBranchIcon className="w-2.5 h-2.5 shrink-0" />
                      <span className="tabular-nums">{completedStepsCount}/{habit.subSteps?.length}</span>
                    </>
                  )}
                  <ChevronDown className={`w-3 h-3 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${isSubStepsExpanded ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Left Row: Sequence 1 (Smart 7-day strip encoding scheduled vs. rest days) → 2 (7D · done/scheduled) */}
          <div
            className="mt-1.5 pt-1 border-t border-slate-200/70 dark:border-zinc-800/80 flex items-center gap-1.5 min-w-0"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-[2.5px] sm:gap-1 shrink-0">
              {weekDays.map(d => {
                const isDoneOnDay = Boolean(habit.completionHistory?.[d.dateStr]);
                const isSelectedDay = d.dateStr === selectedDateStr;
                const isSunday = d.dayName === 'Sun';
                const isDayScheduled = isHabitScheduledForDate(habit, d.dateStr);
                return (
                  <button
                    key={d.dateStr}
                    type="button"
                    onClick={() => onToggleHabitDay(habit.id, d.dateStr)}
                    title={`${d.dayName} (${d.dateStr}): ${
                      isDoneOnDay
                        ? isDayScheduled
                          ? 'Completed'
                          : 'Bonus completed on rest day'
                        : isDayScheduled
                          ? 'Scheduled · Tap to complete'
                          : 'Rest day · Tap to log bonus'
                    }`}
                    className={`w-[18px] h-[18px] sm:w-5 sm:h-5 rounded-full text-[8px] sm:text-[8.5px] font-mono flex items-center justify-center transition-transform cursor-pointer active:scale-90 ${
                      isDoneOnDay
                        ? isSunday
                          ? 'text-white font-black ring-1 ring-rose-400/70'
                          : 'text-white font-bold'
                        : !isDayScheduled
                          ? isSelectedDay
                            ? 'bg-transparent border border-dashed border-slate-400/80 dark:border-zinc-500 text-slate-400 dark:text-zinc-400 font-semibold hover:bg-slate-100/70 dark:hover:bg-zinc-800/60'
                            : 'bg-transparent border border-dashed border-slate-200/90 dark:border-zinc-800 text-slate-300 dark:text-zinc-600 font-medium hover:border-slate-300 dark:hover:border-zinc-600 hover:text-slate-500'
                          : isSelectedDay
                            ? isSunday
                              ? 'bg-rose-100/90 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 font-black ring-1 ring-rose-400/80'
                              : 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white font-extrabold ring-1 ring-slate-400/80 dark:ring-zinc-500'
                            : isSunday
                              ? 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-500 dark:text-rose-400 font-bold hover:bg-rose-100/80'
                              : 'bg-slate-100/90 dark:bg-zinc-800/70 text-slate-500 dark:text-zinc-400 font-bold hover:bg-slate-200/70 dark:hover:bg-zinc-700'
                    }`}
                    style={isDoneOnDay ? { backgroundColor: isSunday ? '#e11d48' : habitAccent } : undefined}
                  >
                    {d.dayName.charAt(0)}
                  </button>
                );
              })}
            </div>
            <span className="text-[8.5px] sm:text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 tabular-nums shrink-0 whitespace-nowrap">
              7D · {weekCompletedCount}/{weekScheduledCount}
            </span>
          </div>
        </div>

        {/* Right Column: Full-height Big Squircle Action Box (preserves counter progress bar intact) */}
        <div className="flex flex-col items-end justify-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {habit.archived ? (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleArchiveHabit(habit)}
                className="h-8 px-2.5 rounded-[12px] bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                title="Restore habit"
              >
                <ArchiveRestore className="w-3.5 h-3.5 shrink-0" />
                <span>Restore</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteHabit(habit.id)}
                className="w-8 h-8 rounded-[12px] inline-flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0"
                title="Delete habit permanently"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <>
              {(() => {
                const targetMins = resolveHabitFocusMinutes(habit, defaultFocusMinutes);
                const formattedFocusTimer = isSessionActiveOnThis
                  ? formatTimer(sessionTimeRemaining)
                  : null;
                return (
                  <button
                    type="button"
                    data-habit-focus-btn={habit.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartTimer(habit);
                    }}
                    className={`h-5.5 inline-flex items-center justify-center rounded-md transition cursor-pointer shrink-0 shadow-2xs ${
                      isSessionActiveOnThis && sessionIsRunning
                        ? 'px-1.5 gap-1 bg-rose-500 hover:bg-rose-600 text-white border border-rose-400 font-mono text-[10px] font-bold'
                        : isSessionActiveOnThis
                        ? 'px-1.5 gap-1 bg-amber-500 hover:bg-amber-600 text-white border border-amber-400 font-mono text-[10px] font-bold'
                        : 'px-1.5 gap-1 bg-white dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-600 hover:text-indigo-600 dark:text-zinc-300 dark:hover:text-indigo-400 border border-slate-200 dark:border-zinc-700 text-[10px] font-semibold'
                    }`}
                    aria-label={
                      isSessionActiveOnThis
                        ? `Open focus timer for ${habit.name}`
                        : `Focus on ${habit.name} (${targetMins}m)`
                    }
                    title={
                      isSessionActiveOnThis && sessionIsRunning
                        ? `Focus active: ${formattedFocusTimer} (tap to open)`
                        : isSessionActiveOnThis
                        ? `Focus paused: ${formattedFocusTimer} (tap to open)`
                        : `Open ${targetMins}m Focus timer`
                    }
                  >
                    <Timer
                      className={`w-3 h-3 shrink-0 ${
                        isSessionActiveOnThis && sessionIsRunning ? 'animate-pulse text-white' : ''
                      }`}
                    />
                    <span className="tabular-nums">
                      {isSessionActiveOnThis ? formattedFocusTimer : 'Focus'}
                    </span>
                  </button>
                );
              })()}

              {isSyncedWaterHabit ? (() => {
                const rawUnit = (habit.unit || hydrationPreferredUnit || 'ml').toLowerCase().trim();
                const isLitre = rawUnit === 'l' || rawUnit === 'litre' || rawUnit === 'litres';
                const isGlasses = rawUnit === 'glasses' || rawUnit === 'glass' || rawUnit === 'gl';

                let currentDisplay = `${hydrationTotalMl}`;
                let targetDisplay = `${hydrationTargetMl}`;
                let unitDisplay = 'ml';
                let stepVal = habit.incrementStep && habit.incrementStep > 0 ? habit.incrementStep : 250;
                let stepUnit = 'ml';

                if (isLitre) {
                  currentDisplay = (hydrationTotalMl / 1000).toFixed(1).replace(/\.0$/, '');
                  targetDisplay = (hydrationTargetMl / 1000).toFixed(1).replace(/\.0$/, '');
                  unitDisplay = 'L';
                  stepVal = stepVal >= 50 ? stepVal / 1000 : stepVal;
                  stepUnit = 'litres';
                } else if (isGlasses) {
                  currentDisplay = hydrationTotalMl % 250 === 0
                    ? String(Math.round(hydrationTotalMl / 250))
                    : (hydrationTotalMl / 250).toFixed(1).replace(/\.0$/, '');
                  targetDisplay = String(Math.round(hydrationTargetMl / 250));
                  unitDisplay = 'gl';
                  stepVal = stepVal >= 50 ? Math.round(stepVal / 250) : (stepVal > 0 ? stepVal : 1);
                  stepUnit = 'glasses';
                }

                const waterProgressRatio = Math.min(1, Math.max(0, hydrationTargetMl > 0 ? hydrationTotalMl / hydrationTargetMl : 0));
                const waterAccent = habit.accentColor || habit.color || '#06b6d4';

                return (
                  <div className="flex flex-col items-stretch gap-1 shrink-0">
                    <div data-ui-primitive="card-progress-bar" data-progress-size="sm" className="progress-track-sm mx-auto bg-cyan-200/80 dark:bg-zinc-700/80 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-transform duration-[220ms] ease-out"
                        style={getProgressScaleStyle(Math.round(waterProgressRatio * 100), 'x', {
                          backgroundColor: waterAccent,
                        })}
                      />
                    </div>
                    <div className="relative flex items-center gap-1 p-1 rounded-[15px] bg-cyan-50/90 dark:bg-zinc-800/95 border border-cyan-200/80 dark:border-cyan-800/80 select-none">
                      <button
                        type="button"
                        onClick={() => hydrationTotalMl > 0 && onAddWater(-stepVal, stepUnit)}
                        disabled={hydrationTotalMl <= 0}
                        className={`w-6 h-8 sm:h-9 rounded-[10px] flex items-center justify-center transition text-xs font-black active:scale-95 ${
                          hydrationTotalMl <= 0
                            ? 'opacity-40 cursor-not-allowed bg-slate-200/80 dark:bg-zinc-700/60 text-slate-500'
                            : 'bg-cyan-200/80 dark:bg-cyan-900/80 hover:bg-cyan-300 text-cyan-950 dark:text-cyan-100 cursor-pointer'
                        }`}
                        title={hydrationTotalMl <= 0 ? 'Minimum reached' : `Subtract ${stepVal} ${unitDisplay}`}
                      >
                        -
                      </button>
                      <div className="flex flex-col items-center justify-center min-w-[30px] sm:min-w-[36px] px-0.5 text-center">
                        <span className="text-[11px] sm:text-xs font-mono font-black text-cyan-900 dark:text-cyan-100 leading-none tabular-nums">
                          {currentDisplay}
                        </span>
                        <span className="text-[8px] font-mono font-bold text-cyan-700 dark:text-cyan-300 leading-tight tabular-nums">
                          /{targetDisplay}{unitDisplay ? `${unitDisplay}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddWater(stepVal, stepUnit)}
                        className="min-w-[30px] h-8 sm:h-9 px-1.5 rounded-[10px] flex items-center justify-center transition text-[11px] font-black cursor-pointer active:scale-95 text-white shadow-2xs"
                        style={{ backgroundColor: waterAccent }}
                        title={`Add ${stepVal} ${unitDisplay}`}
                      >
                        <span>+{stepVal}</span>
                      </button>
                    </div>
                  </div>
                );
              })() : isQuit || isCounter ? (() => {
                const countVal = habit.counterValue || 0;
                const targetVal = habit.targetCount || 100;
                const progressRatio = Math.min(1, Math.max(0, targetVal > 0 ? countVal / targetVal : 0));
                const unitStr = habit.unit || '';

                return (
                  <div className="flex flex-col items-stretch gap-1 shrink-0">
                    <div data-ui-primitive="card-progress-bar" data-progress-size="sm" className="progress-track-sm mx-auto bg-slate-200/90 dark:bg-zinc-700/80 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-transform duration-[220ms] ease-out"
                        style={getProgressScaleStyle(Math.round(progressRatio * 100), 'x', {
                          backgroundColor: habitAccent,
                        })}
                      />
                    </div>
                    <div className="relative flex items-center gap-1 p-1 rounded-[15px] bg-slate-100/90 dark:bg-zinc-800/95 border border-slate-300/80 dark:border-zinc-700/80 select-none">
                      <button
                        type="button"
                        onClick={() => countVal > 0 && onUpdateHabitCounter(habit.id, -(habit.incrementStep || 1))}
                        disabled={countVal <= 0}
                        className={`w-6 h-8 sm:h-9 rounded-[10px] flex items-center justify-center transition text-xs font-black active:scale-95 ${
                          countVal <= 0
                            ? 'opacity-40 cursor-not-allowed bg-slate-200/80 dark:bg-zinc-700/60 text-slate-500'
                            : 'bg-slate-200 dark:bg-zinc-700 hover:bg-slate-300 text-slate-900 dark:text-zinc-100 cursor-pointer'
                        }`}
                        title={`Subtract ${habit.incrementStep || 1} ${unitStr}`}
                      >
                        -
                      </button>
                      <div className="flex flex-col items-center justify-center min-w-[30px] sm:min-w-[38px] px-0.5 text-center">
                        <span className="text-[11px] sm:text-xs font-mono font-black text-slate-900 dark:text-white leading-none tabular-nums">
                          {countVal}
                        </span>
                        <span className="text-[8px] font-mono font-bold text-slate-600 dark:text-zinc-300 leading-tight tabular-nums max-w-[44px] truncate">
                          /{targetVal}{unitStr ? ` ${unitStr}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onUpdateHabitCounter(habit.id, habit.incrementStep || 1)}
                        className={`min-w-[30px] h-8 sm:h-9 px-1.5 rounded-[10px] flex items-center justify-center transition text-[11px] font-black cursor-pointer active:scale-95 shadow-2xs ${
                          isWhiteColor(habitAccent) ? 'text-slate-900 border border-slate-300 dark:border-zinc-600' : 'text-white'
                        }`}
                        style={{ backgroundColor: habitAccent }}
                        title={`Add ${habit.incrementStep || 1} ${unitStr}`}
                      >
                        <span>+{habit.incrementStep && habit.incrementStep > 1 ? habit.incrementStep : ''}</span>
                      </button>
                    </div>
                  </div>
                );
              })() : (
                <div className="relative flex items-center justify-center">
                  {isCelebrating && (
                    <CompletionPop
                      triggeredKey={celebrationKey}
                      className="pointer-events-none absolute -top-3 right-0 z-20 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[9.5px] font-extrabold tabular-nums shadow-sm"
                    >
                      <span data-habit-completion-pop="true">{popIncrementLabel}</span>
                    </CompletionPop>
                  )}
                  <CheckmarkCelebration
                    activeKey={isCelebrating ? celebrationKey : null}
                    badgeText={`Done🔥 ${Math.max(1, (habit.currentStreak || 0) + (isCheckedToday ? 0 : 1))}D`}
                    ringColor="border-emerald-500"
                    align="right"
                  />
                  <CompletionPop triggeredKey={isAnimating ? (celebrationKey || 1) : false}>
                    <button
                      type="button"
                      onClick={() => onToggleHabitDay(habit.id, selectedDateStr)}
                      style={
                        isCheckedToday
                          ? {
                              backgroundColor: doneCheckBg,
                              color: doneCheckFg,
                              boxShadow: `0 4px 12px -3px ${doneCheckBg}66`,
                            }
                          : undefined
                      }
                      className={`relative w-[52px] h-[52px] sm:w-[56px] sm:h-[56px] rounded-[16px] sm:rounded-[18px] flex items-center justify-center transition-[transform,background-color,border-color,color] duration-[160ms] active:scale-[0.92] cursor-pointer ${
                        isCheckedToday
                          ? ''
                          : 'bg-slate-100/95 dark:bg-zinc-800/90 hover:bg-slate-200/80 dark:hover:bg-zinc-700/80 text-slate-500 dark:text-zinc-300 border border-slate-200/90 dark:border-zinc-700/90'
                      }`}
                      title={isCheckedToday ? 'Completed! Click to uncheck' : 'Click to check off today'}
                    >
                      <AnimatedCheckIcon
                        className={`w-6 h-6 ${
                          isCheckedToday
                            ? ''
                            : 'opacity-50 dark:opacity-70 text-slate-500 dark:text-zinc-300'
                        }`}
                        strokeWidth={isCheckedToday ? 3 : 2.25}
                        animate={isAnimating}
                      />
                    </button>
                  </CompletionPop>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Expanded Progressive-Disclosure Drawer: Notes, Sub-steps & Secondary Actions */}
      <SmoothCollapse
        onePiece={true}
        isWarm={isWarm}
        warmId={`habit_${habit.id}`}
        onWarmEvict={() => setIsWarm(false)}
        isOpen={isSubStepsExpanded}
        path="card:habit"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mt-1 pt-1 border-t border-slate-200/60 dark:border-zinc-800/70 space-y-1" data-expanded-section="root">
          {habit.notes && habit.notes.trim().length > 0 && (
            <div className="py-1 px-2 rounded-[10px] bg-[#f3f6fc] dark:bg-zinc-900/75 text-[10.5px] font-medium text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
              <FileText className="w-3 h-3 shrink-0 text-slate-400" />
              <span className="truncate">{habit.notes}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <span className="text-[9.5px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
              {hasSubSteps ? `Checklist (${habit.doneWhen === 'any' ? 'any' : 'all'})` : 'Habit Actions'}
            </span>
            <div className="flex items-center gap-1 flex-wrap">
              <CardCalendarButton
                item={{
                  id: habit.id,
                  title: habit.name,
                  type: 'habit',
                  color: habit.color || habit.accentColor,
                  frequency: habit.frequency,
                  customDays: habit.customDays,
                  reminderType: habit.reminderType || (habit.reminderTime ? 'notification' : 'none'),
                  dueTime: habit.reminderTime,
                }}
                className="h-5.5 text-[9.5px] px-2 rounded-full"
              />
              <button
                type="button"
                onClick={() => onToggleArchiveHabit(habit)}
                className={`h-5.5 px-2 rounded-full text-[10px] font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0 ${
                  habit.archived
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
                    : 'bg-[#f3f6fc] dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300'
                }`}
                title={habit.archived ? 'Restore Habit' : 'Archive Habit'}
              >
                {habit.archived ? <ArchiveRestore className="w-2.5 h-2.5" /> : <Archive className="w-2.5 h-2.5" />}
                <span>{habit.archived ? 'Restore' : 'Archive'}</span>
              </button>
            </div>
          </div>

          {hasSubSteps && habit.subSteps?.map(step => (
            <HabitSubStepRow
              key={step.id}
              habit={habit}
              step={step}
              onToggleSubStep={onToggleSubStep}
            />
          ))}
        </div>
      </SmoothCollapse>
    </div>
  );
});

import { AnimatedStreakBadge } from '../common/AnimatedStreakBadge';

const AnimatedStreakBadgeProxy: React.FC<{
  streak: number;
  isCompleted: boolean;
  isAnimating: boolean;
}> = ({ streak, isCompleted, isAnimating }) => (
  <AnimatedStreakBadge
    streak={streak}
    isCompleted={isCompleted}
    isAnimating={isAnimating}
    size="xs"
    showZero={true}
  />
);
