import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Edit2,
  Trash2,
  Clock,
  Check,
  RefreshCw,
  Archive,
  ArchiveRestore,
  SkipForward,
  AlertTriangle,
  Flame,
} from 'lucide-react';
import { Medication, DoseLog } from '../../types';
import { useApp } from '../../context/AppContext';
import { MedIconRenderer } from './MedicationFormModal';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import { PetalShapeBadge, getPetalGroupRadiusClass } from '../common/PetalExpressive';
import { ArchiveConfirmModal } from '../common/ArchiveConfirmModal';
import {
  UNIFIED_MODAL_POSITION_CLASS,
  useModalScrollLock,
} from '../common/FormPrimitives';
import {
  MOTION_TOKENS,
  animateCompositor,
  createUnifiedGestureController,
  getProgressScaleStyle,
} from '../../utils/motion';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import { formatLocalDate } from '../../utils/date';
import { checkDoseSpacingWarning, formatMinutesCompact } from '../../utils/medicationSchedule';
import {
  computeMedAdherenceFromDoseLogs,
  getCurrentHm,
  getDoseStatusForToday,
} from '../../utils/medicationStats';
import { DashedDivider, SoftCard } from '../../ui';
import { useUiMode } from '../../ui/uiMode';
import { haptics } from '../../utils/haptics';

interface MedicationDetailModalProps {
  medication: Medication;
  doseLogs: DoseLog[];
  onClose: () => void;
  onEdit: (med: Medication) => void;
  onDelete: (medId: string) => void;
  onRefill: (medId: string) => void;
}

export const MedicationDetailModal: React.FC<MedicationDetailModalProps> = ({
  medication: initialMedication,
  doseLogs,
  onClose,
  onEdit,
  onDelete,
  onRefill,
}) => {
  const { medications, updateMedication, logDose, unlogDose, pushNotification } = useApp();
  const { isMinimal } = useUiMode();
  const medication = medications.find(m => m.id === initialMedication.id) || initialMedication;
  const todayStr = formatLocalDate(new Date());
  const nowHm = getCurrentHm();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [pendingSpacingConfirm, setPendingSpacingConfirm] = useState<{
    scheduledTime: string;
    elapsedMinutes: number;
    requiredGapMinutes: number;
  } | null>(null);

  const attemptTakeDose = (scheduledTime: string) => {
    const check = checkDoseSpacingWarning(medication, doseLogs);
    if (check.tooClose && check.elapsedMinutes !== null) {
      haptics.warning();
      setPendingSpacingConfirm({
        scheduledTime,
        elapsedMinutes: check.elapsedMinutes,
        requiredGapMinutes: check.requiredGapMinutes,
      });
      return;
    }
    setPendingSpacingConfirm(null);
    haptics.success();
    logDose(medication.id, scheduledTime, 'taken');
  };

  const scrimRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const gestureController = useMemo(
    () =>
      createUnifiedGestureController({
        axis: 'y',
        closeDirection: 1,
        fallbackSpanPx: 420,
        openDurationMs: MOTION_TOKENS.durations.sheetOpen,
        closeDurationMs: MOTION_TOKENS.durations.sheetClose,
        onOpenStateChange: next => {
          if (!next) onCloseRef.current();
        },
        onProgressFrame: p => {
          if (scrimRef.current) {
            scrimRef.current.style.opacity = String(Math.max(0, Math.min(1, p)));
          }
        },
      }),
    []
  );
  const dragHandlers = useMemo(() => gestureController.getDragHandlers(), [gestureController]);

  useModalScrollLock(true);
  useBackHandler(true, onClose, { priority: BACK_PRIORITY.MODAL });

  useLayoutEffect(() => {
    gestureController.attachElement(sheetRef.current);
    animateCompositor(
      scrimRef.current,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: MOTION_TOKENS.durations.micro, easing: MOTION_TOKENS.easings.standard }
    );
    gestureController.open();
    return () => gestureController.destroy();
  }, [gestureController]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const medLogs = useMemo(
    () => doseLogs.filter(d => d.medicationId === medication.id),
    [doseLogs, medication.id]
  );
  const todayMedLogs = useMemo(
    () => medLogs.filter(d => d.loggedAt.startsWith(todayStr)),
    [medLogs, todayStr]
  );
  const adherence = useMemo(
    () => computeMedAdherenceFromDoseLogs(medication.id, doseLogs, todayStr, 14),
    [medication.id, doseLogs, todayStr]
  );

  const stockPct =
    medication.totalPills > 0
      ? Math.min(100, Math.round((medication.remainingPills / medication.totalPills) * 100))
      : 0;
  const accent = medication.color || '#6366f1';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-unified-modal="true"
      className={`${UNIFIED_MODAL_POSITION_CLASS} z-[200]`}
    >
      {/* Separate GPU-light Opacity-Only Backdrop Scrim */}
      <div
        ref={scrimRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-black/55 dark:bg-black/75 touch-none overscroll-none"
        onClick={onClose}
      />

      {/* Separate Composited Sheet (critically damped [0, 1]) */}
      <div
        ref={sheetRef}
        data-unified-modal="true"
        onClick={e => e.stopPropagation()}
        className="relative z-10 w-full sm:max-w-lg h-[calc(var(--app-height,100dvh)-env(safe-area-inset-top,0px))] min-h-[82svh] max-h-[100dvh] sm:h-[min(90dvh,780px)] sm:min-h-0 sm:max-h-[92dvh] bg-[#f6f8fc] dark:bg-[#0d0d11] text-zinc-900 dark:text-zinc-100 rounded-t-[28px] sm:rounded-[28px] ring-1 ring-black/[0.06] dark:ring-white/[0.08] shadow-2xl flex flex-col overflow-hidden touch-auto"
      >
        {/* Mobile Drag Handle (1:1 Pointer Capture) */}
        <div
          {...dragHandlers}
          className="sm:hidden flex justify-center pt-2.5 pb-1 bg-white/95 dark:bg-[#141418]/95 shrink-0 touch-none cursor-grab active:cursor-grabbing"
        >
          <div className="w-10 h-1 rounded-full bg-zinc-300/90 dark:bg-zinc-700/90" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2.5 px-4 py-3 bg-white/95 dark:bg-[#141418]/95 border-b border-zinc-200/60 dark:border-zinc-800/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <PetalShapeBadge
              shape="cookie9"
              sizeClass="w-10 h-10"
              fillColor={`${accent}1c`}
              strokeColor={`${accent}40`}
            >
              <span style={{ color: accent }}>
                <MedIconRenderer
                  icon={medication.iconType}
                  className="w-4.5 h-4.5"
                />
              </span>
            </PetalShapeBadge>

            <div className="min-w-0 flex-1">
              <h3 className="text-[15.5px] sm:text-[17px] font-extrabold tracking-tight text-zinc-900 dark:text-white truncate">
                {medication.name}
              </h3>
              <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 font-medium truncate">
                {medication.dosage} · {medication.frequency.replace(/_/g, ' ')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <CardCalendarButton
              item={{
                id: medication.id,
                title: medication.name,
                type: 'medication',
                color: medication.color,
                reminderType: medication.reminderType || 'alarm',
                frequency: medication.frequency,
                customDays: medication.customDays,
                customDateTimes: medication.customDateTimes,
                schedules: medication.schedules,
                startDate: medication.startDate,
              }}
            />
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[#f1f4fa] dark:bg-zinc-800/80 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              title="Close (Esc)"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-3 custom-scrollbar">
          {/* Dose History Summary (strictly from doseLogs) */}
          <SoftCard
            tone={isMinimal ? 'default' : 'lavender'}
            className={`p-3.5 space-y-2.5 ${!isMinimal ? 'border-dashed' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-[var(--jivan-muted)] block">
                  Dose History (14 days)
                </span>
                <div className="flex items-baseline gap-2.5 mt-0.5 tabular-nums">
                  <span className="text-2xl font-extrabold text-[var(--jivan-ink)] leading-none">
                    {adherence.loggedTotal > 0 ? `${adherence.adherencePct}%` : '—'}
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--jivan-muted)]">
                    adherence
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-xs font-bold tabular-nums">
                <Flame className="w-3.5 h-3.5 text-amber-500" />
                <span>{adherence.streak}d streak</span>
              </div>
            </div>

            {/* 14-day taken / skipped / missed dot strip */}
            <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1" role="list" aria-label="14-day dose history">
              {adherence.strip.map(day => {
                const dotColor =
                  day.status === 'taken'
                    ? 'bg-emerald-500 border-emerald-600/40'
                    : day.status === 'skipped'
                    ? 'bg-amber-400 border-amber-500/50'
                    : day.status === 'missed'
                    ? 'bg-rose-500 border-rose-600/50'
                    : 'bg-[var(--jivan-surface-2)] border-[var(--jivan-border)]';
                return (
                  <div
                    key={day.dateStr}
                    role="listitem"
                    title={`${day.dateStr}: ${day.status} (${day.takenCount} taken, ${day.skippedCount} skipped, ${day.missedCount} missed)`}
                    className="flex flex-col items-center gap-1"
                  >
                    <span className={`w-3.5 h-3.5 rounded-full border ${dotColor}`} />
                    <span className="text-[9px] font-semibold text-[var(--jivan-muted)]">
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>

            <DashedDivider />

            <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-[var(--jivan-muted)] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Taken ({adherence.takenTotal})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Skipped ({adherence.skippedTotal})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                Missed ({adherence.missedTotal})
              </span>
            </div>
          </SoftCard>

          {/* Inventory Stock Card */}
          <div className="bg-white dark:bg-[#18181e] ring-1 ring-black/[0.045] dark:ring-white/[0.07] rounded-[22px] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-zinc-700 dark:text-zinc-200">Inventory Stock</span>
              <span className="font-mono font-bold text-zinc-900 dark:text-white tabular-nums">
                {medication.remainingPills} / {medication.totalPills} units
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
              <div
                className="w-full h-full rounded-full"
                style={{
                  ...getProgressScaleStyle(stockPct, 'x'),
                  backgroundColor:
                    stockPct < 20 ? '#ef4444' : stockPct < 40 ? '#f59e0b' : accent || '#10b981',
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              <span>Daily rate: {medication.schedules?.length || 1} units/day</span>
              <span className="font-semibold">{stockPct}% remaining</span>
            </div>
          </div>

          {/* Instructions & Notes */}
          {medication.instructions && (
            <div className="bg-white dark:bg-[#18181e] ring-1 ring-black/[0.045] dark:ring-white/[0.07] rounded-[22px] p-3.5 space-y-1">
              <span className="text-[11px] font-bold text-zinc-400 dark:text-zinc-500 block">
                Instructions &amp; Notes
              </span>
              <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 leading-relaxed">
                {medication.instructions}
              </p>
            </div>
          )}

          {/* Scheduled Doses */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 px-1 block">
              Scheduled Doses ({medication.schedules.length})
            </span>
            {medication.schedules.length === 0 ? (() => {
              const prnCountToday = todayMedLogs.filter(d => d.status === 'taken').length;
              return (
                <div className="bg-white dark:bg-[#18181e] ring-1 ring-black/[0.045] dark:ring-white/[0.07] rounded-[20px] px-3.5 py-2.5 text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between gap-2">
                  <span>Take as needed (PRN)</span>
                  <button
                    type="button"
                    onClick={() =>
                      prnCountToday > 0
                        ? unlogDose(medication.id, 'PRN', todayStr)
                        : attemptTakeDose('PRN')
                    }
                    title={prnCountToday > 0 ? 'Tap to untick last dose' : 'Log dose taken'}
                    className={`inline-flex items-center gap-1 px-3 min-h-[40px] rounded-full text-[11px] font-bold transition-colors cursor-pointer shrink-0 ${
                      prnCountToday > 0
                        ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    <Check className="w-3 h-3 stroke-[2.75]" />
                    <span>{prnCountToday > 0 ? `${prnCountToday} Taken` : 'Take'}</span>
                  </button>
                </div>
              );
            })() : (
              <div className="space-y-[3px]">
                {medication.schedules.map((sched, idx) => {
                  const radiusCls = getPetalGroupRadiusClass(idx, medication.schedules.length);
                  const status = getDoseStatusForToday(sched.time, todayMedLogs, nowHm);
                  const isTakenToday = status === 'taken';
                  const isSkippedToday = status === 'skipped';
                  const isMissedToday = status === 'missed';

                  return (
                    <div
                      key={`${sched.time}-${idx}`}
                      className={`${radiusCls} flex items-center justify-between px-3.5 py-2.5 bg-white dark:bg-[#18181e] ring-1 ring-black/[0.04] dark:ring-white/[0.06] text-xs gap-2`}
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-2 tabular-nums">
                          <Clock
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isTakenToday
                                ? 'text-emerald-500'
                                : isSkippedToday
                                ? 'text-amber-500'
                                : isMissedToday
                                ? 'text-rose-500'
                                : 'text-indigo-500'
                            }`}
                          />
                          <span>
                            {sched.time} ({sched.label})
                          </span>
                        </span>
                        {isMissedToday && (
                          <span className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 block mt-0.5 pl-5.5">
                            Missed dose — overdue since {sched.time}
                          </span>
                        )}
                      </div>

                      {isTakenToday ? (
                        <button
                          type="button"
                          onClick={() => unlogDose(medication.id, sched.time, todayStr)}
                          title="Tap to untick dose"
                          className="inline-flex items-center gap-1 px-3 min-h-[40px] rounded-full text-[11px] font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 transition-colors cursor-pointer shrink-0"
                        >
                          <Check className="w-3 h-3 stroke-[2.75]" />
                          <span>Taken</span>
                        </button>
                      ) : isSkippedToday ? (
                        <button
                          type="button"
                          onClick={() => unlogDose(medication.id, sched.time, todayStr)}
                          title="Skipped today — tap to undo"
                          className="inline-flex items-center gap-1 px-3 min-h-[40px] rounded-full text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 transition-colors cursor-pointer shrink-0"
                        >
                          <SkipForward className="w-3 h-3" />
                          <span>Skipped</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              haptics.warning();
                              logDose(medication.id, sched.time, 'skipped');
                            }}
                            className="inline-flex items-center px-2.5 min-h-[40px] rounded-full text-[11px] font-bold bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors cursor-pointer"
                          >
                            Skip
                          </button>
                          <button
                            type="button"
                            onClick={() => attemptTakeDose(sched.time)}
                            className="inline-flex items-center gap-1 px-3 min-h-[40px] rounded-full text-[11px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer"
                          >
                            <Check className="w-3 h-3 stroke-[2.75]" />
                            <span>Take</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {pendingSpacingConfirm && (
              <div className="p-3 rounded-[16px] bg-amber-50 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-700/60 space-y-2 mt-2">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Last dose was taken {formatMinutesCompact(pendingSpacingConfirm.elapsedMinutes)} ago (minimum spacing {formatMinutesCompact(pendingSpacingConfirm.requiredGapMinutes)}). Log this dose anyway?
                  </span>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptics.success();
                      logDose(medication.id, pendingSpacingConfirm.scheduledTime, 'taken');
                      setPendingSpacingConfirm(null);
                    }}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Log Anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingSpacingConfirm(null)}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-amber-200 dark:border-zinc-700 text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Adherence History & Logs List */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 px-1 block tabular-nums">
              Adherence History &amp; Logs ({medLogs.length})
            </span>
            {medLogs.length > 0 ? (
              <div className="space-y-[3px] max-h-48 overflow-y-auto custom-scrollbar pr-0.5">
                {medLogs.map((log, idx) => {
                  const radiusCls = getPetalGroupRadiusClass(idx, medLogs.length);
                  const isTaken = log.status === 'taken';
                  const isSkipped = log.status === 'skipped';
                  return (
                    <div
                      key={log.id}
                      className={`${radiusCls} flex items-center justify-between px-3.5 py-2.5 bg-white dark:bg-[#18181e] ring-1 ring-black/[0.04] dark:ring-white/[0.06] text-xs`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                            isTaken
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : isSkipped
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isTaken ? (
                            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                          ) : isSkipped ? (
                            <SkipForward className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-zinc-800 dark:text-white block truncate tabular-nums">
                            {isTaken ? 'Dose Taken' : isSkipped ? 'Dose Skipped' : 'Dose Missed'} ({log.scheduledTime})
                          </span>
                          <span className="text-[10.5px] text-zinc-400 block truncate tabular-nums">
                            {new Date(log.loggedAt).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-bold capitalize shrink-0 ${
                          isTaken
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isSkipped
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white dark:bg-[#18181e] ring-1 ring-black/[0.045] dark:ring-white/[0.07] rounded-[20px] py-5 text-center text-zinc-400 text-xs">
                No adherence logs recorded yet.
              </div>
            )}
          </div>
        </div>

        {/* Bottom Sticky Footer */}
        <div className="shrink-0 bg-white/95 dark:bg-[#141418]/95 border-t border-zinc-200/60 dark:border-zinc-800/70 px-4 py-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-1.5 z-10">
          <div>
            {confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onDelete(medication.id);
                    onClose();
                  }}
                  className="min-h-[48px] px-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer transition-colors inline-flex items-center justify-center whitespace-nowrap"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[48px] px-3 rounded-full bg-[#eff2f9] dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-semibold cursor-pointer inline-flex items-center justify-center"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[48px] px-3 sm:px-3.5 rounded-full font-bold text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
                title="Delete Medication"
              >
                <Trash2 size={13.5} />
                <span className="hidden sm:inline">Delete</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <button
              type="button"
              onClick={() => {
                if (medication.archived) {
                  updateMedication({
                    ...medication,
                    archived: false,
                    archivedAt: undefined,
                  });
                  pushNotification(
                    'Medication Restored',
                    `${medication.name} restored to your active schedule.`,
                    'medication'
                  );
                  onClose();
                } else {
                  setConfirmArchive(true);
                }
              }}
              className={`min-h-[48px] px-3 rounded-full text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                medication.archived
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
                  : 'bg-[#eff2f9] dark:bg-zinc-800/90 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700'
              }`}
              title={medication.archived ? 'Restore Medication' : 'Archive Medication'}
            >
              {medication.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
              <span>{medication.archived ? 'Restore' : 'Archive'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onEdit(medication);
                onClose();
              }}
              className="min-h-[48px] px-3 rounded-full text-xs font-bold bg-[#eff2f9] dark:bg-zinc-800/90 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Edit2 size={13} />
              <span>Edit</span>
            </button>

            {!medication.endDate && (
              <button
                type="button"
                onClick={() => onRefill(medication.id)}
                className="min-h-[48px] px-3.5 rounded-full bg-indigo-600 hover:bg-indigo-500 active:scale-[0.97] text-white text-xs font-bold shadow-sm transition-[transform,background-color] duration-[160ms] cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw size={13} />
                <span>+ Refill</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <ArchiveConfirmModal
        isOpen={confirmArchive}
        itemName={medication.name}
        itemType="Medication"
        onConfirm={() => {
          setConfirmArchive(false);
          updateMedication({
            ...medication,
            archived: true,
            archivedAt: new Date().toISOString(),
          });
          pushNotification(
            'Medication Archived',
            `${medication.name} moved to Archived Medications.`,
            'medication'
          );
          onClose();
        }}
        onCancel={() => setConfirmArchive(false)}
      />
    </div>,
    document.body
  );
};
