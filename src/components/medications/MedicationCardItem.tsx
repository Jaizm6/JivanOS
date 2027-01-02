import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Clock, AlertTriangle, Check, Bell, SkipForward, ChevronDown } from 'lucide-react';
import { Medication, MedicationFrequency } from '../../types';
import { MedIconRenderer } from './MedicationFormModal';
import { PetalShapeBadge, SmoothCollapse, getPetalGroupRadiusClass } from '../common/PetalExpressive';
import { formatMinutesCompact } from '../../utils/medicationSchedule';
import { DoseTodayStatus } from '../../utils/medicationStats';
import { EffectiveUiMode } from '../../ui/uiMode';
import { CompletionPop } from '../../ui/MotionPrimitives';
import { getProgressScaleStyle } from '../../utils/motion';
import { SoftCard } from '../../ui';
import { haptics } from '../../utils/haptics';
import { captureCardExpandOrigin } from '../../ui/cardExpandOrigin';

export interface MedConsumptionStatsView {
  dailyRate: number;
  daysRemaining: number;
  estimatedEmptyDateStr: string;
  needsRefillSoon: boolean;
  recommendedRefillDateStr: string;
}

export interface MedSpacingConfirmState {
  medId: string;
  scheduledTime: string;
  elapsedMinutes: number;
  requiredGapMinutes: number;
}

export interface MedTodaySummary {
  takenCountToday: number;
  prnTakenToday: number;
  takenKeySignature: string;
  takenByTime: Record<string, boolean>;
  skippedByTime?: Record<string, boolean>;
  statusByTime?: Record<string, DoseTodayStatus>;
  nextUntakenSchedTime: string | null;
  nextUntakenSchedLabel: string | null;
  allTakenToday: boolean;
  hasPartialTaken: boolean;
  isDueToday: boolean;
  stats: MedConsumptionStatsView;
}

const formatMedFrequencyLocal = (freq: MedicationFrequency, customDays?: string[]) => {
  switch (freq) {
    case 'daily':
      return 'Daily';
    case 'twice_daily':
      return '2x Daily';
    case 'thrice_daily':
      return '3x Daily';
    case 'alternate_days':
      return 'Alternate Days';
    case 'every_3_days':
      return 'Every 3 Days';
    case 'every_4_days':
      return 'Every 4 Days';
    case 'every_5_days':
      return 'Every 5 Days';
    case 'every_6_days':
      return 'Every 6 Days';
    case 'weekly':
    case 'weekly_days':
      return customDays && customDays.length > 0 ? customDays.join(', ') : 'Weekly';
    case 'custom_dates':
      return 'Specific Dates';
    case 'as_needed':
      return 'As Needed';
    default:
      return freq;
  }
};

export interface MedicationCardItemProps {
  med: Medication;
  medIdx: number;
  colTotal: number;
  todayStr: string;
  summary: MedTodaySummary;
  pendingSpacingConfirm: MedSpacingConfirmState | null;
  rowPerfClass?: string;
  uiMode?: EffectiveUiMode;
  isExpanded?: boolean;
  onToggleExpand?: (medId: string) => void;
  onSelectDetail: (med: Medication) => void;
  onAttemptTakeDose: (med: Medication, scheduledTime: string) => void;
  onSkipDose?: (med: Medication, scheduledTime: string) => void;
  onUnlogDose: (medId: string, scheduledTime: string, dateStr: string) => void;
  onConfirmSpacingLogAnyway: (medId: string, scheduledTime: string) => void;
  onCancelSpacingConfirm: () => void;
  onSendRefillReminder: (med: Medication) => void;
}

export const MedicationCardItem: React.FC<MedicationCardItemProps> = React.memo(({
  med,
  medIdx,
  colTotal,
  todayStr,
  summary,
  pendingSpacingConfirm,
  rowPerfClass,
  uiMode = 'funky',
  isExpanded,
  onToggleExpand,
  onSelectDetail,
  onAttemptTakeDose,
  onSkipDose,
  onUnlogDose,
  onConfirmSpacingLogAnyway,
  onCancelSpacingConfirm,
  onSendRefillReminder,
}) => {
  const {
    stats,
    takenCountToday,
    prnTakenToday,
    takenByTime,
    skippedByTime = {},
    statusByTime = {},
    nextUntakenSchedTime,
    nextUntakenSchedLabel,
    allTakenToday,
    hasPartialTaken,
    isDueToday,
  } = summary;

  const isMinimal = uiMode === 'minimal';
  const isEmptyStock = !med.endDate && med.remainingPills <= 0;
  const isLowStock = stats.needsRefillSoon;
  const stockPct = Math.min(100, Math.round((med.remainingPills / Math.max(1, med.totalPills)) * 100));
  const accent = med.color || '#3b82f6';
  const medRadius = getPetalGroupRadiusClass(medIdx, colTotal, false);
  const medSchedules = med.schedules || [];

  const [popActive, setPopActive] = useState(false);
  const popTimerRef = useRef<number | null>(null);
  const triggerPop = useCallback(() => {
    if (isMinimal) return;
    setPopActive(true);
    if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
    popTimerRef.current = window.setTimeout(() => setPopActive(false), 450);
  }, [isMinimal]);
  useEffect(() => () => {
    if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
  }, []);

  const handleQuickSquircleTake = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (allTakenToday) {
      haptics.select();
      onUnlogDose(med.id, medSchedules.length === 0 ? 'PRN' : 'ALL_TODAY', todayStr);
      return;
    }
    haptics.success();
    triggerPop();
    if (medSchedules.length === 0) {
      onAttemptTakeDose(med, 'PRN');
      return;
    }
    if (nextUntakenSchedTime) {
      onAttemptTakeDose(med, nextUntakenSchedTime);
    }
  };

  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = isExpanded ?? localExpanded;
  const handleToggleExpand = () => {
    if (onToggleExpand) {
      onToggleExpand(med.id);
    } else {
      setLocalExpanded(prev => !prev);
    }
  };

  return (
    <SoftCard
      tone={isMinimal ? 'default' : allTakenToday ? 'sage' : isEmptyStock ? 'pink' : 'default'}
      onClick={handleToggleExpand}
      data-med-id={med.id}
      data-deeplink-id={med.id}
      data-m3-tonal-card="true"
      data-tonal-tone="neutral"
      className={`p-2.5 sm:p-3 ${isMinimal ? 'rounded-[14px]' : medRadius} ui-list-card flex flex-col justify-between gap-2 cursor-pointer ${rowPerfClass || ''}`}
    >
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            {isMinimal ? (
              <span
                className="w-8 h-8 mt-0.5 rounded-xl flex items-center justify-center shrink-0 border border-[var(--jivan-border)] bg-[var(--jivan-surface-2)]"
                style={{ color: accent }}
              >
                <MedIconRenderer icon={med.iconType} className="w-4 h-4" />
              </span>
            ) : (
              <PetalShapeBadge
                shape={isLowStock ? 'scallop' : 'cookie9'}
                sizeClass="w-8 h-8 mt-0.5"
                fillColor={`${accent}1c`}
                strokeColor={`${accent}40`}
              >
                <span style={{ color: accent }}>
                  <MedIconRenderer
                    icon={med.iconType}
                    className="w-4 h-4"
                  />
                </span>
              </PetalShapeBadge>
            )}

            <div className="min-w-0 flex-1">
              <h3
                onClick={(e) => {
                  e.stopPropagation();
                  captureCardExpandOrigin(e.currentTarget, med.id);
                  onSelectDetail(med);
                }}
                className="text-[14.5px] font-bold text-slate-900 dark:text-white leading-snug tracking-tight hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors truncate w-fit max-w-full cursor-pointer"
              >
                {med.name}
              </h3>

              {/* Unboxed Metadata Line */}
              <div className="flex items-center gap-1 flex-wrap mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
                <span>{med.dosage}</span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  {formatMedFrequencyLocal(med.frequency, med.customDays)}
                </span>
                {med.instructions && (
                  <>
                    <span aria-hidden="true" className="opacity-50">·</span>
                    <span className="truncate">{med.instructions}</span>
                  </>
                )}
                <span aria-hidden="true" className="opacity-50">·</span>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleExpand();
                  }}
                  className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition cursor-pointer shrink-0"
                  title={expanded ? 'Hide details' : 'Show dosage & supply info'}
                >
                  <span>Info</span>
                  <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {/* Compact pills-left / days-left / refill chips */}
              {!med.endDate && (
                <div className="flex items-center gap-1 flex-wrap mt-1">
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums bg-[var(--jivan-surface-2)] text-[var(--jivan-muted)] border border-[var(--jivan-border)]">
                    {med.remainingPills} pills left
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums bg-[var(--jivan-surface-2)] text-[var(--jivan-muted)] border border-[var(--jivan-border)]">
                    ~{stats.daysRemaining}d left
                  </span>
                  {isEmptyStock ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                      Refill now
                    </span>
                  ) : isLowStock ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      Refill soon
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {/* Large Thumb-Friendly Squircle Take / Tick Box */}
          <div className="relative shrink-0">
            <CompletionPop triggeredKey={popActive ? 'pop' : false} className="inline-flex">
              <button
                type="button"
                onClick={handleQuickSquircleTake}
                className={`relative w-[50px] h-[50px] sm:w-[54px] sm:h-[54px] rounded-[16px] sm:rounded-[17px] flex flex-col items-center justify-center gap-0.5 shrink-0 transition-[transform,background-color,color] duration-[160ms] active:scale-[0.94] touch-manipulation cursor-pointer ${
                  allTakenToday
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_4px_12px_-3px_rgba(16,185,129,0.5)]'
                    : hasPartialTaken
                    ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-[0_4px_12px_-3px_rgba(79,70,229,0.45)]'
                    : 'bg-indigo-50/95 dark:bg-indigo-950/45 hover:bg-indigo-100/90 dark:hover:bg-indigo-900/55 text-indigo-600 dark:text-indigo-300 border-[1.75px] border-indigo-300/90 dark:border-indigo-700/80'
                }`}
                title={
                  allTakenToday
                    ? 'Taken today — tap to untick'
                    : nextUntakenSchedTime
                    ? `Take ${nextUntakenSchedTime} (${nextUntakenSchedLabel || ''})`
                    : 'Log dose taken'
                }
              >
                {allTakenToday ? (
                  <Check className="w-6 h-6 stroke-[3]" />
                ) : hasPartialTaken ? (
                  <>
                    <Check className="w-4 h-4 stroke-[2.75]" />
                    <span className="text-[9.5px] font-extrabold leading-none tabular-nums">
                      {takenCountToday}/{medSchedules.length}
                    </span>
                  </>
                ) : (
                  <>
                    <Check className="w-[18px] h-[18px] stroke-[2.5]" />
                    <span className="text-[9.5px] font-extrabold leading-none">
                      Take
                    </span>
                  </>
                )}
              </button>
            </CompletionPop>
          </div>
        </div>

        {/* Today's Scheduled Doses */}
        <div className="space-y-1">
          {medSchedules.length === 0 ? (
            <div className="px-2.5 py-1.5 rounded-[12px] bg-[#f5f7fb] dark:bg-[#171a24] border border-slate-200/80 dark:border-zinc-800 text-[11.5px] text-slate-500 dark:text-zinc-400 flex items-center justify-between">
              <span>Take as needed</span>
              {prnTakenToday > 0 && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onUnlogDose(med.id, 'PRN', todayStr);
                  }}
                  title="Tap to untick last dose"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 hover:bg-emerald-500/22 active:scale-95 text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums transition-colors cursor-pointer"
                >
                  <Check className="w-3 h-3 stroke-[2.5]" />
                  <span>{prnTakenToday} logged today</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-[3px]">
              {medSchedules.map((sched, idx) => {
                const isTaken = Boolean(takenByTime[sched.time]);
                const isSkipped = Boolean(skippedByTime[sched.time]);
                const slotStatus: DoseTodayStatus =
                  statusByTime[sched.time] ||
                  (isTaken ? 'taken' : isSkipped ? 'skipped' : 'pending');
                const isMissed = isDueToday && slotStatus === 'missed';
                const radiusCls = isMinimal
                  ? 'rounded-[10px]'
                  : getPetalGroupRadiusClass(idx, medSchedules.length, true);

                return (
                  <div
                    key={`${sched.time}-${idx}`}
                    className={`${radiusCls} px-2.5 py-1.5 flex items-center justify-between gap-2 border border-slate-200/80 dark:border-zinc-800/80 transition-colors ${
                      isTaken
                        ? 'bg-emerald-50/75 dark:bg-emerald-950/25'
                        : isSkipped
                        ? 'bg-amber-50/65 dark:bg-amber-950/20'
                        : isMissed
                        ? 'bg-rose-50/65 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/50'
                        : 'bg-[#f5f7fb] dark:bg-[#171a24]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Clock
                        className={`w-3 h-3 shrink-0 ${
                          isTaken
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isSkipped
                            ? 'text-amber-600 dark:text-amber-400'
                            : isMissed
                            ? 'text-rose-500'
                            : 'text-indigo-500'
                        }`}
                      />
                      <span className="font-mono font-bold text-[11.5px] text-slate-800 dark:text-zinc-100 tabular-nums">
                        {sched.time}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                        {sched.label}
                      </span>
                      {isMissed && (
                        <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 shrink-0">
                          Missed
                        </span>
                      )}
                    </div>

                    {isTaken ? (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          haptics.select();
                          onUnlogDose(med.id, sched.time, todayStr);
                        }}
                        title="Tap to untick dose"
                        className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-full bg-emerald-500/12 hover:bg-emerald-500/22 active:scale-95 text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400 transition-colors cursor-pointer shrink-0"
                      >
                        <Check className="w-3 h-3 stroke-[2.5]" />
                        <span>Taken</span>
                      </button>
                    ) : isSkipped ? (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          haptics.select();
                          onUnlogDose(med.id, sched.time, todayStr);
                        }}
                        title="Skipped today — tap to undo"
                        className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-full bg-amber-500/15 hover:bg-amber-500/25 active:scale-95 text-[10.5px] font-bold text-amber-700 dark:text-amber-300 transition-colors cursor-pointer shrink-0"
                      >
                        <SkipForward className="w-3 h-3" />
                        <span>Skipped</span>
                      </button>
                    ) : isDueToday ? (
                      <div className="flex items-center gap-1 shrink-0">
                        {onSkipDose && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              haptics.warning();
                              onSkipDose(med, sched.time);
                            }}
                            aria-label={`Skip ${med.name} ${sched.time}`}
                            className="px-2 min-h-[36px] rounded-full bg-white dark:bg-zinc-900 border border-slate-300/80 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:text-amber-700 dark:hover:text-amber-300 font-bold text-[10.5px] transition-colors cursor-pointer"
                          >
                            Skip
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            haptics.success();
                            triggerPop();
                            onAttemptTakeDose(med, sched.time);
                          }}
                          aria-label={`Take ${med.name} ${sched.time}`}
                          className="px-2.5 min-h-[36px] rounded-full bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-[10.5px] transition-colors cursor-pointer"
                        >
                          Take
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10.5px] font-semibold text-slate-400 dark:text-zinc-500 shrink-0">
                        Off today
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {pendingSpacingConfirm && pendingSpacingConfirm.medId === med.id && (
            <div
              onClick={e => e.stopPropagation()}
              className="p-2.5 rounded-[12px] bg-amber-50 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-700/60 space-y-2"
            >
              <div className="flex items-start gap-2 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Last taken {formatMinutesCompact(pendingSpacingConfirm.elapsedMinutes)} ago (min gap {formatMinutesCompact(pendingSpacingConfirm.requiredGapMinutes)}). Log anyway?
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    haptics.success();
                    onConfirmSpacingLogAnyway(pendingSpacingConfirm.medId, pendingSpacingConfirm.scheduledTime);
                  }}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                >
                  Log Anyway
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onCancelSpacingConfirm();
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-amber-200 dark:border-zinc-700 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Course Duration Block OR Compact Tonal Stock & Supply Block */}
      {med.endDate ? (() => {
        const startMs = new Date(`${med.startDate || todayStr}T00:00:00`).getTime();
        const endMs = new Date(`${med.endDate}T23:59:59`).getTime();
        const nowMs = Date.now();
        const totalCourseDays = Math.max(1, Math.ceil((endMs - startMs) / 86400000));
        const daysLeft = Math.max(0, Math.ceil((endMs - nowMs) / 86400000));
        const coursePct = Math.min(100, Math.max(5, Math.round(((totalCourseDays - daysLeft) / totalCourseDays) * 100)));
        return (
          <div
            data-m3-tonal-card="true"
            data-tonal-tone="subcard"
            className="px-2.5 py-1.5 rounded-[12px] space-y-1"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-violet-700 dark:text-violet-300">
                Course Deadline
              </span>
              <span className="font-bold tabular-nums text-slate-700 dark:text-zinc-200">
                Ends {med.endDate} · {daysLeft}d left
              </span>
            </div>
            <div className="w-full bg-slate-200/90 dark:bg-zinc-800 rounded-full h-1.5 overflow-hidden">
              <div
                className="h-full rounded-full transition-transform duration-[220ms]"
                style={getProgressScaleStyle(coursePct, 'x', {
                  backgroundColor: accent,
                })}
              />
            </div>
          </div>
        );
      })() : (
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="subcard"
          className="px-2.5 py-1.5 rounded-[12px] space-y-1"
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-slate-700 dark:text-zinc-200">
                Supply
              </span>
              {isEmptyStock ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full text-[9.5px] font-bold bg-rose-500/12 text-rose-600 dark:text-rose-400 border border-rose-500/25 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                  Empty
                </span>
              ) : isLowStock ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full text-[9.5px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  Low ≤{med.refillThreshold}
                </span>
              ) : null}
            </div>
            <span
              className={`font-bold tabular-nums shrink-0 ${
                isEmptyStock
                  ? 'text-rose-600 dark:text-rose-400'
                  : isLowStock
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-700 dark:text-zinc-200'
              }`}
            >
              {med.remainingPills}/{med.totalPills} pills · ~{stats.daysRemaining}d left
            </span>
          </div>

          <div className="w-full bg-slate-200/90 dark:bg-zinc-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="h-full rounded-full transition-transform duration-[220ms]"
              style={getProgressScaleStyle(stockPct, 'x', {
                backgroundColor: isEmptyStock ? '#ef4444' : isLowStock ? '#f59e0b' : accent,
              })}
            />
          </div>

          {isLowStock && (
            <div className="pt-1 border-t border-slate-200/70 dark:border-zinc-800/80 flex items-center justify-between gap-2">
              <span
                className={`text-[10.5px] font-semibold truncate ${
                  isEmptyStock
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {isEmptyStock
                  ? 'Out of stock — Refill now'
                  : `Reorder by ${stats.recommendedRefillDateStr}`}
              </span>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onSendRefillReminder(med);
                }}
                className={`px-2 py-0.5 rounded-full font-bold text-[10px] transition-colors cursor-pointer shrink-0 flex items-center gap-1 whitespace-nowrap border ${
                  isEmptyStock
                    ? 'bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/25'
                    : 'bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/25'
                }`}
                title="Send notification reminder to refill"
              >
                <Bell className="w-2.5 h-2.5" />
                <span>Remind</span>
              </button>
            </div>
          )}
        </div>
      )}

      <SmoothCollapse
        onePiece={true}
        warmId={`med_${med.id}`}
        isOpen={expanded}
        path="card:med"
        onClick={e => e.stopPropagation()}
      >
        <div className="pt-1.5" data-expanded-section="root">
          <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800/80 space-y-1.5 text-[11px] text-slate-600 dark:text-zinc-300">
            {med.instructions && (
              <div className="py-1 px-2.5 rounded-xl bg-white/75 dark:bg-zinc-900/75 border border-slate-200/70 dark:border-zinc-800/80">
                <span className="font-semibold">Instructions:</span> {med.instructions}
              </div>
            )}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="tabular-nums font-medium">
                Rate: {stats.dailyRate} units/day · Est. empty {stats.estimatedEmptyDateStr}
              </span>
              {(med.startDate || med.endDate) && (
                <span className="tabular-nums text-slate-500 dark:text-zinc-400">
                  {med.startDate ? `Start ${med.startDate}` : ''}
                  {med.startDate && med.endDate ? ' · ' : ''}
                  {med.endDate ? `End ${med.endDate}` : ''}
                </span>
              )}
            </div>
          </div>
        </div>
      </SmoothCollapse>
    </SoftCard>
  );
});
