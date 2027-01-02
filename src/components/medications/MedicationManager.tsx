import React, { useState, useMemo, useCallback, useRef, useLayoutEffect, useEffect } from 'react';
import {
  consumePendingDeepLink,
  DEEP_LINK_EVENT,
  DeepLinkEventDetail,
  scrollAndHighlightElement,
} from '../../utils/notificationDeepLink';
import { createPortal } from 'react-dom';
import {
  Pill,
  Plus,
  AlertTriangle,
  Check,
  History,
  Package,
  Bell,
  CheckCircle2,
  Trash2,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { useAppSelector, useAppActions, shallowEqual } from '../../context/AppContext';
import { DoseLog, Medication, MedicationFrequency } from '../../types';
import { soundEngine } from '../../utils/audio';
import { MedicationDetailModal } from './MedicationDetailModal';
import { MedicationFormModal, MedIconRenderer } from './MedicationFormModal';
import { MedicationCardItem, MedTodaySummary } from './MedicationCardItem';
import {
  PetalShapeBadge,
  getPetalGroupRadiusClass,
  useIsDesktopMd,
  distributeIntoTwoColumns,
} from '../common/PetalExpressive';
import { ArchiveConfirmModal } from '../common/ArchiveConfirmModal';
import {
  useModalScrollLock,
} from '../common/FormPrimitives';
import { CountUp } from '../../ui/MotionPrimitives';
import {
  MOTION_TOKENS,
  MotionTabContent,
  getProgressScaleStyle,
  useFirstRenderStagger,
  useUnifiedGestureSurface,
} from '../../utils/motion';
import { formatLocalDate } from '../../utils/date';
import { captureCardExpandOrigin } from '../../ui/cardExpandOrigin';
import {
  checkDoseSpacingWarning,
  formatMinutesCompact,
  isMedicationDueOnDate,
} from '../../utils/medicationSchedule';
import {
  DOSE_BUCKET_META,
  DOSE_BUCKET_ORDER,
  DoseTodayStatus,
  getCurrentHm,
  getDoseStatusForToday,
  groupTodayDosesByBucket,
} from '../../utils/medicationStats';
import {
  AddIconButton,
  DashedDivider,
  FilterChip,
  HeroNumber,
  SoftCard,
  StitchButton,
  StitchChip,
} from '../../ui';
import { useUiMode } from '../../ui/uiMode';
import { haptics } from '../../utils/haptics';
import { CompletionPop } from '../../ui/MotionPrimitives';
import { Clock, SkipForward } from 'lucide-react';

const MedRefillModal: React.FC<{
  refillMedId: string | null;
  refillTargetMed: Medication | null | undefined;
  refillAmount: string;
  setRefillAmount: (v: string) => void;
  isDarkMode: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}> = ({
  refillMedId,
  refillTargetMed,
  refillAmount,
  setRefillAmount,
  isDarkMode,
  onClose,
  onSubmit,
}) => {
  const lastMedNameRef = useRef<string | undefined>(refillTargetMed?.name);
  if (refillTargetMed?.name) lastMedNameRef.current = refillTargetMed.name;

  const scrimRef = useRef<HTMLDivElement | null>(null);
  const { shouldRender, attachRef, controller } = useUnifiedGestureSurface(
    Boolean(refillMedId),
    next => {
      if (!next) onClose();
    },
    {
      axis: 'y',
      closeDirection: 1,
      fallbackSpanPx: 320,
      openDurationMs: MOTION_TOKENS.durations.sheetOpen,
      closeDurationMs: MOTION_TOKENS.durations.sheetClose,
      onProgressFrame: p => {
        if (scrimRef.current) {
          scrimRef.current.style.opacity = String(Math.max(0, Math.min(1, p)));
        }
      },
    }
  );

  if (!shouldRender && !refillMedId) return null;

  return (
    <div
      key="med-refill-modal-root"
      data-unified-modal="true"
      className="fixed inset-0 z-[220] flex items-center justify-center p-4 overscroll-none"
    >
      <div
        ref={scrimRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-black/55 dark:bg-black/75 touch-none overscroll-none"
        onClick={() => controller.close()}
      />
      <div
        ref={attachRef}
        data-unified-modal="true"
        onClick={e => e.stopPropagation()}
        className="relative z-10 w-full max-w-sm rounded-[28px] bg-white dark:bg-[#0d0d11] ring-1 ring-black/[0.06] dark:ring-white/[0.08] shadow-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-3">
          <PetalShapeBadge
            shape="cookie9"
            sizeClass="w-11 h-11"
            fillColor={isDarkMode ? 'rgba(99, 102, 241, 0.2)' : 'rgba(79, 70, 229, 0.12)'}
            strokeColor={isDarkMode ? 'rgba(129, 140, 248, 0.35)' : 'rgba(79, 70, 229, 0.25)'}
          >
            <Package className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </PetalShapeBadge>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              Refill Supply
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {refillTargetMed?.name || lastMedNameRef.current || 'Add tablets or doses to stock'}
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-3.5">
          <div className="p-3.5 rounded-[20px] bg-[#f4f7fc] dark:bg-[#141418] space-y-2.5">
            <label className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 block">
              Quantity to add
            </label>
            <input
              type="number"
              value={refillAmount}
              onChange={e => setRefillAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-[14px] bg-white dark:bg-[#0d0d11] text-slate-900 dark:text-white font-mono font-extrabold text-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 tabular-nums"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {['15', '30', '60', '90'].map(qty => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setRefillAmount(qty)}
                  className={`py-1.5 text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                    refillAmount === qty
                      ? 'rounded-full bg-indigo-600 text-white'
                      : 'rounded-full bg-white dark:bg-[#0d0d11] text-slate-600 dark:text-zinc-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                  }`}
                >
                  +{qty}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => controller.close()}
              className="px-4 py-2 rounded-full text-xs font-bold text-slate-600 dark:text-zinc-400 hover:bg-[#eff2f9] dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-full bg-indigo-600 hover:bg-indigo-500 active:scale-[0.97] text-white text-xs font-bold transition-[transform,background-color] duration-[160ms] cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Confirm Refill</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export interface MedConsumptionStats {
  dailyRate: number;
  daysRemaining: number;
  estimatedEmptyDateStr: string;
  needsRefillSoon: boolean;
  recommendedRefillDateStr: string;
}

export const formatMedFrequency = (freq: MedicationFrequency, customDays?: string[]) => {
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

export const getMedConsumptionStats = (med: Medication, doseLogs: any[]): MedConsumptionStats => {
  let plannedDosesPerDay = med.schedules?.length || 1;
  if (med.frequency === 'weekly' || med.frequency === 'weekly_days') {
    const daysCount = med.customDays?.length || 1;
    plannedDosesPerDay = ((med.schedules?.length || 1) * daysCount) / 7;
  } else if (med.frequency === 'alternate_days') {
    plannedDosesPerDay = (med.schedules?.length || 1) / 2;
  } else if (med.frequency === 'every_3_days') {
    plannedDosesPerDay = (med.schedules?.length || 1) / 3;
  } else if (med.frequency === 'every_4_days') {
    plannedDosesPerDay = (med.schedules?.length || 1) / 4;
  } else if (med.frequency === 'every_5_days') {
    plannedDosesPerDay = (med.schedules?.length || 1) / 5;
  } else if (med.frequency === 'every_6_days') {
    plannedDosesPerDay = (med.schedules?.length || 1) / 6;
  } else if (med.frequency === 'twice_daily') {
    plannedDosesPerDay = Math.max(2, med.schedules?.length || 2);
  } else if (med.frequency === 'thrice_daily') {
    plannedDosesPerDay = Math.max(3, med.schedules?.length || 3);
  } else if (med.frequency === 'as_needed' || med.frequency === 'custom_dates') {
    plannedDosesPerDay = (med.schedules?.length || 1) * 0.5;
  }

  // Extract explicit unit count (e.g. "200 mg (2 Tablets)" -> 2, "2,000 IU (1 Softgel)" -> 1)
  // Avoid treating potency values like "200 mg" or "2,000 IU" as pill counts.
  const unitCountMatch = (med.dosage || '').match(
    /(\d+(?:\.\d+)?)\s*(?:tablets?|tabs?|capsules?|caps?|softgels?|pills?|gummies?|gummy|lozenges?|chews?|drops?|sprays?|puffs?|scoops?|sachets?|units?)\b/i
  );
  const unitsPerDose = unitCountMatch ? Math.max(0.25, parseFloat(unitCountMatch[1])) : 1;

  const now = new Date();
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const medLogs = doseLogs.filter(
    l =>
      l.medicationId === med.id &&
      l.status === 'taken' &&
      new Date(l.loggedAt) >= fourteenDaysAgo
  );

  let dailyRate = plannedDosesPerDay * unitsPerDose;
  if (medLogs.length >= 4) {
    const datesSet = new Set(medLogs.map(l => l.loggedAt.split('T')[0]));
    const daysCount = Math.max(1, datesSet.size);
    const totalUnitsTaken = medLogs.length * unitsPerDose;
    const empiricalRate = totalUnitsTaken / daysCount;
    dailyRate = Math.round((empiricalRate * 0.6 + dailyRate * 0.4) * 10) / 10;
  }

  dailyRate = Math.max(0.1, dailyRate);
  const daysRemaining = Math.max(0, Math.round((med.remainingPills / dailyRate) * 10) / 10);

  const emptyDate = new Date(now.getTime() + daysRemaining * 24 * 60 * 60 * 1000);
  const estimatedEmptyDateStr = emptyDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  const refillTargetDate = new Date(
    now.getTime() + Math.max(0, daysRemaining - 2) * 24 * 60 * 60 * 1000
  );
  const recommendedRefillDateStr = refillTargetDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  // Trigger refill alert strictly when active, not a fixed-end course med,
  // and remaining pills hit 0 (empty) or the user's configured refillThreshold.
  const threshold =
    typeof med.refillThreshold === 'number' && med.refillThreshold >= 0
      ? med.refillThreshold
      : 5;
  const isCourseMed = Boolean(med.endDate);
  const needsRefillSoon =
    (med.active ?? true) &&
    !isCourseMed &&
    (med.remainingPills <= 0 || med.remainingPills <= threshold);

  return {
    dailyRate,
    daysRemaining,
    estimatedEmptyDateStr,
    needsRefillSoon,
    recommendedRefillDateStr,
  };
};

export const MedicationManager: React.FC = React.memo(() => {
  const { medications, doseLogs, theme } = useAppSelector(
    s => ({
      medications: s.medications,
      doseLogs: s.doseLogs,
      theme: s.theme,
    }),
    shallowEqual
  );
  const {
    updateMedication,
    deleteMedication,
    logDose,
    unlogDose,
    refillPills,
    pushNotification,
  } = useAppActions();

  const isDarkMode = theme === 'dark';
  const { effectiveMode: uiMode, isMinimal } = useUiMode();
  const isDesktopMd = useIsDesktopMd();

  const [activeSubTab, setActiveSubTabState] = useState<'schedule' | 'inventory' | 'history' | 'archived'>('schedule');
  const [subTabDirection, setSubTabDirection] = useState<'left' | 'right'>('right');
  const scrollBySubTabRef = useRef<Record<'schedule' | 'inventory' | 'history' | 'archived', number>>({
    schedule: 0,
    inventory: 0,
    history: 0,
    archived: 0,
  });
  const setActiveSubTab = useCallback((nextTab: 'schedule' | 'inventory' | 'history' | 'archived') => {
    const order = { schedule: 0, inventory: 1, history: 2, archived: 3 } as const;
    setActiveSubTabState(prev => {
      if (prev === nextTab) return prev;
      if (typeof window !== 'undefined') {
        scrollBySubTabRef.current[prev] = window.scrollY || 0;
      }
      setSubTabDirection(order[nextTab] >= order[prev] ? 'right' : 'left');
      return nextTab;
    });
  }, []);
  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: scrollBySubTabRef.current[activeSubTab] || 0, behavior: 'auto' });
      } catch {
        // Ignore jsdom scrollTo errors
      }
    }
  }, [activeSubTab]);
  const [recentPopKey, setRecentPopKey] = useState<string | null>(null);
  const popTimerRef = useRef<number | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [selectedMedDetail, setSelectedMedDetail] = useState<Medication | null>(null);
  const [expandedMedId, setExpandedMedId] = useState<string | null>(null);
  const [refillMedId, setRefillMedId] = useState<string | null>(null);
  const [refillAmount, setRefillAmount] = useState('30');
  const [confirmDeleteInvId, setConfirmDeleteInvId] = useState<string | null>(null);
  const [pendingSpacingConfirm, setPendingSpacingConfirm] = useState<{
    medId: string;
    scheduledTime: string;
    elapsedMinutes: number;
    requiredGapMinutes: number;
  } | null>(null);

  useModalScrollLock(Boolean(refillMedId));

  const todayStr = useMemo(() => formatLocalDate(new Date()), []);
  const doseLogsRef = useRef(doseLogs);
  doseLogsRef.current = doseLogs;

  const applyMedicationDeepLink = useCallback(
    (detail: DeepLinkEventDetail | null) => {
      if (!detail || (detail.type !== 'medication' && detail.type !== 'water')) return;
      if (detail.type === 'water') {
        setActiveSubTab('schedule');
        return;
      }
      if (!detail.id) return;
      const target = medications.find(m => m.id === detail.id);
      if (!target) return;
      if (detail.openView === 'archived' || target.archived) {
        setActiveSubTab('archived');
      } else {
        setActiveSubTab('schedule');
      }
      setSelectedMedDetail(target);
      window.setTimeout(() => {
        if (detail.scheduledTime) {
          const doseEl = document.querySelector<HTMLElement>(`[data-deeplink-dose="${target.id}::${detail.scheduledTime}"]`);
          if (doseEl) {
            scrollAndHighlightElement(doseEl);
            return;
          }
        }
        scrollAndHighlightElement(document.querySelector<HTMLElement>(`[data-deeplink-id="${target.id}"]`));
      }, 80);
    },
    [medications, setActiveSubTab]
  );

  useEffect(() => {
    const pending = consumePendingDeepLink('medication');
    if (pending) applyMedicationDeepLink(pending);
    const onDeepLink = (e: Event) => {
      const detail = (e as CustomEvent<DeepLinkEventDetail>)?.detail;
      if (detail?.type === 'medication' || detail?.type === 'water') {
        const consumed = consumePendingDeepLink(detail.type);
        applyMedicationDeepLink(consumed || detail);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, onDeepLink);
    return () => window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
  }, [applyMedicationDeepLink]);

  const triggerPop = useCallback((key: string) => {
    if (isMinimal) return;
    setRecentPopKey(key);
    if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
    popTimerRef.current = window.setTimeout(() => setRecentPopKey(null), 450);
  }, [isMinimal]);

  const attemptTakeDose = useCallback((med: Medication, scheduledTime: string) => {
    const check = checkDoseSpacingWarning(med, doseLogsRef.current);
    if (check.tooClose && check.elapsedMinutes !== null) {
      haptics.warning();
      setPendingSpacingConfirm({
        medId: med.id,
        scheduledTime,
        elapsedMinutes: check.elapsedMinutes,
        requiredGapMinutes: check.requiredGapMinutes,
      });
      return;
    }
    setPendingSpacingConfirm(null);
    haptics.success();
    triggerPop(`${med.id}::${scheduledTime}`);
    logDose(med.id, scheduledTime, 'taken');
  }, [logDose, triggerPop]);

  const handleSkipDose = useCallback((med: Medication, scheduledTime: string) => {
    setPendingSpacingConfirm(null);
    haptics.warning();
    logDose(med.id, scheduledTime, 'skipped');
  }, [logDose]);

  const handleConfirmSpacingLogAnyway = useCallback((medId: string, scheduledTime: string) => {
    haptics.success();
    triggerPop(`${medId}::${scheduledTime}`);
    logDose(medId, scheduledTime, 'taken');
    setPendingSpacingConfirm(null);
  }, [logDose, triggerPop]);

  const handleCancelSpacingConfirm = useCallback(() => {
    setPendingSpacingConfirm(null);
  }, []);

  const handleOpenAddModal = useCallback(() => {
    setEditingMed(null);
    setShowModal(true);
  }, []);

  const handleOpenEditModal = useCallback((med: Medication) => {
    setEditingMed(med);
    setShowModal(true);
  }, []);

  const handleToggleExpandMed = useCallback((medId: string) => {
    setExpandedMedId(prev => (prev === medId ? null : medId));
  }, []);

  const handleRefillSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (refillMedId) {
      const amt = parseInt(refillAmount, 10) || 30;
      refillPills(refillMedId, amt);
      setRefillMedId(null);
    }
  };

  const handleSendRefillReminder = useCallback((med: Medication) => {
    const stats = getMedConsumptionStats(med, doseLogsRef.current);
    pushNotification(
      `Refill Soon: ${med.name}`,
      `Remaining dosage: ${med.remainingPills} pills (~${stats.daysRemaining} days left at ${stats.dailyRate}/day). Please reorder by ${stats.recommendedRefillDateStr}.`,
      'medication'
    );
    soundEngine?.playSuccessChime?.();
  }, [pushNotification]);

  const activeMedications = useMemo(
    () => medications.filter(m => !m.archived),
    [medications]
  );

  const archivedMedications = useMemo(
    () => medications.filter(m => Boolean(m.archived)),
    [medications]
  );
  const { shouldAnimateItem: shouldStaggerMed, getItemStaggerStyle: getMedStaggerStyle } =
    useFirstRenderStagger(activeMedications.length);
  const [pendingArchiveMed, setPendingArchiveMed] = useState<Medication | null>(null);

  const executeToggleArchiveMed = (med: Medication) => {
    const wasArchived = Boolean(med.archived);
    updateMedication({
      ...med,
      archived: !wasArchived,
      archivedAt: !wasArchived ? new Date().toISOString() : undefined,
    });
    try { soundEngine?.playClick?.(); } catch {}
    pushNotification(
      wasArchived ? 'Medication Restored' : 'Medication Archived',
      wasArchived
        ? `${med.name} restored to your active schedule.`
        : `${med.name} moved to Archived Medications.`,
      'medication'
    );
  };

  const handleToggleArchiveMed = (med: Medication) => {
    if (med.archived) {
      executeToggleArchiveMed(med);
    } else {
      setPendingArchiveMed(med);
    }
  };

  // Pre-index doseLogs once in O(M + L) so schedule cards & inventory do O(1) lookups
  const prevSummaryByMedRef = useRef<Record<string, { med: Medication; summary: MedTodaySummary }>>({});
  const medComputation = useMemo(() => {
    const recentTakenByMed = new Map<string, DoseLog[]>();
    const todayLogsByMed = new Map<string, DoseLog[]>();
    const fourteenDaysAgoMs = Date.now() - 14 * 24 * 60 * 60 * 1000;
    const nowHm = getCurrentHm();

    for (let i = 0; i < doseLogs.length; i++) {
      const log = doseLogs[i];
      if (!log || !log.medicationId) continue;
      if (log.loggedAt.startsWith(todayStr)) {
        let tList = todayLogsByMed.get(log.medicationId);
        if (!tList) {
          tList = [];
          todayLogsByMed.set(log.medicationId, tList);
        }
        tList.push(log);
      }
      if (log.status === 'taken' && new Date(log.loggedAt).getTime() >= fourteenDaysAgoMs) {
        let rList = recentTakenByMed.get(log.medicationId);
        if (!rList) {
          rList = [];
          recentTakenByMed.set(log.medicationId, rList);
        }
        rList.push(log);
      }
    }

    const summaryByMedId: Record<string, MedTodaySummary> = {};
    const refillSoon: Medication[] = [];
    let totalToday = 0;
    let takenToday = 0;
    const prevMap = prevSummaryByMedRef.current;
    const nextCache: Record<string, { med: Medication; summary: MedTodaySummary }> = {};

    for (let m = 0; m < activeMedications.length; m++) {
      const med = activeMedications[m];
      const medLogsRecent = recentTakenByMed.get(med.id) || [];
      const stats = getMedConsumptionStats(med, medLogsRecent);
      if (stats.needsRefillSoon) refillSoon.push(med);

      const medSchedules = med.schedules || [];
      const todayLogs = todayLogsByMed.get(med.id) || [];
      const takenByTime: Record<string, boolean> = {};
      const skippedByTime: Record<string, boolean> = {};
      const statusByTime: Record<string, DoseTodayStatus> = {};
      const statusTokens: string[] = [];

      let takenCountToday = 0;
      let nextUntakenSchedTime: string | null = null;
      let nextUntakenSchedLabel: string | null = null;

      for (let s = 0; s < medSchedules.length; s++) {
        const sched = medSchedules[s];
        const status = getDoseStatusForToday(sched.time, todayLogs, nowHm);
        statusByTime[sched.time] = status;
        statusTokens.push(`${sched.time}:${status}`);
        if (status === 'taken') {
          takenByTime[sched.time] = true;
          takenCountToday += 1;
        } else if (status === 'skipped') {
          skippedByTime[sched.time] = true;
        } else if (nextUntakenSchedTime === null) {
          nextUntakenSchedTime = sched.time;
          nextUntakenSchedLabel = sched.label || null;
        }
      }

      const prnTakenToday =
        medSchedules.length === 0
          ? todayLogs.filter(d => d.status === 'taken').length
          : 0;

      const allTakenToday =
        medSchedules.length > 0
          ? takenCountToday >= medSchedules.length
          : prnTakenToday > 0;
      const hasPartialTaken =
        medSchedules.length > 1 && takenCountToday > 0 && !allTakenToday;
      const isDueToday = isMedicationDueOnDate(med, todayStr);

      if (isDueToday) {
        totalToday += medSchedules.length;
        for (let s = 0; s < medSchedules.length; s++) {
          const sched = medSchedules[s];
          const hasTakenToday = todayLogs.some(
            d => d.scheduledTime === sched.time && d.status === 'taken'
          );
          if (hasTakenToday) takenToday += 1;
        }
      }

      const takenKeySignature = statusTokens.join('|');
      const prev = prevMap[med.id];
      const canReusePrev =
        prev &&
        prev.med === med &&
        prev.summary.takenKeySignature === takenKeySignature &&
        prev.summary.prnTakenToday === prnTakenToday &&
        prev.summary.isDueToday === isDueToday &&
        prev.summary.stats.dailyRate === stats.dailyRate &&
        prev.summary.stats.daysRemaining === stats.daysRemaining &&
        prev.summary.stats.needsRefillSoon === stats.needsRefillSoon &&
        prev.summary.stats.recommendedRefillDateStr === stats.recommendedRefillDateStr;

      const finalSummary: MedTodaySummary = canReusePrev
        ? prev.summary
        : {
            takenCountToday,
            prnTakenToday,
            takenKeySignature,
            takenByTime,
            skippedByTime,
            statusByTime,
            nextUntakenSchedTime,
            nextUntakenSchedLabel,
            allTakenToday,
            hasPartialTaken,
            isDueToday,
            stats,
          };

      summaryByMedId[med.id] = finalSummary;
      nextCache[med.id] = { med, summary: finalSummary };
    }

    prevSummaryByMedRef.current = nextCache;
    const groupedToday = groupTodayDosesByBucket(
      activeMedications,
      todayLogsByMed,
      todayStr,
      nowHm
    );

    return {
      summaryByMedId,
      refillSoonMeds: refillSoon,
      doseSummary: { totalToday, takenToday },
      groupedToday,
    };
  }, [activeMedications, doseLogs, todayStr]);

  const refillSoonMeds = medComputation.refillSoonMeds;
  const doseSummary = medComputation.doseSummary;
  const summaryByMedId = medComputation.summaryByMedId;
  const groupedToday = medComputation.groupedToday;

  const refillTargetMed = useMemo(
    () => medications.find(m => m.id === refillMedId) || null,
    [medications, refillMedId]
  );

  return (
    <div className="space-y-1.5 flex-1 flex flex-col min-h-full pb-6 animate-in fade-in duration-200">
      {/* 1. Unified Page Toolbar (icon-only FilterChips left, single icon-only + right) */}
      <div className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-[18px] bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-1.5 w-full min-w-0 max-w-full relative z-20 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
          <FilterChip
            selected={activeSubTab === 'schedule'}
            tone="peach"
            label="Schedule"
            icon={<Clock className="w-4 h-4 shrink-0" />}
            onSelect={() => setActiveSubTab('schedule')}
          />
          <FilterChip
            selected={activeSubTab === 'inventory'}
            tone="butter"
            label="Inventory"
            count={activeMedications.length}
            icon={<Package className="w-4 h-4 shrink-0" />}
            onSelect={() => setActiveSubTab('inventory')}
          />
          <FilterChip
            selected={activeSubTab === 'history'}
            tone="lavender"
            label="Logs"
            icon={<History className="w-4 h-4 shrink-0" />}
            onSelect={() => setActiveSubTab('history')}
          />
          <FilterChip
            selected={activeSubTab === 'archived'}
            tone="default"
            label="Archived"
            count={archivedMedications.length}
            icon={<Archive className="w-4 h-4 shrink-0" />}
            onSelect={() => setActiveSubTab('archived')}
          />
        </div>

        <AddIconButton
          id="btn-open-add-med"
          onClick={handleOpenAddModal}
          label="Add medication"
          variant="accent"
          size="sm"
        />
      </div>

      {/* 2. Compact Summary Card (no add buttons inside) */}
      {activeMedications.length === 0 ? (
        <SoftCard
          tone={isMinimal ? 'default' : 'peach'}
          padding="none"
          data-meds-summary="empty"
          className={`px-[14px] py-[12px] rounded-[20px] flex items-center min-w-0 ${!isMinimal ? 'border-dashed' : ''}`}
        >
          <span className="text-xs font-semibold text-[var(--ui-muted)] truncate">
            No medications yet — tap + to add a medication
          </span>
        </SoftCard>
      ) : (
        <SoftCard
          tone={isMinimal ? 'default' : 'peach'}
          padding="none"
          data-meds-summary="compact"
          className={`px-[14px] py-[12px] rounded-[20px] space-y-2 min-w-0 ${!isMinimal ? 'border-dashed' : ''}`}
        >
          <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap min-[340px]:flex-nowrap">
            <HeroNumber
              value={groupedToday.dueCount}
              durationMs={0}
              compact
              inlineLabel
              label={groupedToday.dueCount === 1 ? 'dose due' : 'doses due'}
              className="shrink-0"
            />
            <span className="text-[12px] font-semibold text-[var(--ui-muted)] truncate min-w-0 text-right">
              {groupedToday.nextDose
                ? groupedToday.nextDose.status === 'missed'
                  ? `Missed ${groupedToday.nextDose.scheduledTime} · ${groupedToday.nextDose.med.name}`
                  : `Next ${groupedToday.nextDose.scheduledTime} · ${groupedToday.nextDose.med.name}`
                : groupedToday.totalScheduledToday > 0
                ? 'All caught up today'
                : 'None scheduled today'}
            </span>
          </div>
          {groupedToday.totalScheduledToday > 0 && (() => {
            const takenTodayCount = Math.max(0, groupedToday.totalScheduledToday - groupedToday.dueCount);
            const pct = Math.round((takenTodayCount / groupedToday.totalScheduledToday) * 100);
            return (
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Today's doses completed"
                  className="h-[4px] flex-1 min-w-0 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"
                >
                  <div
                    className="w-full h-full rounded-full bg-[var(--ui-brand)]"
                    style={getProgressScaleStyle(pct, 'x')}
                  />
                </div>
                <span className="text-[12px] font-semibold text-[var(--ui-muted)] whitespace-nowrap shrink-0 tabular-nums leading-none">
                  {pct}% done · {takenTodayCount}/{groupedToday.totalScheduledToday}
                </span>
              </div>
            );
          })()}
        </SoftCard>
      )}

      {/* 2. Compact KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-1.5">
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="px-2.5 py-1.5 rounded-[16px] flex items-center gap-2"
        >
          <PetalShapeBadge
            shape="clover"
            sizeClass="w-8 h-8"
            fillColor={isDarkMode ? 'rgba(99, 102, 241, 0.2)' : 'rgba(79, 70, 229, 0.12)'}
            strokeColor={isDarkMode ? 'rgba(129, 140, 248, 0.35)' : 'rgba(79, 70, 229, 0.25)'}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          </PetalShapeBadge>
          <div className="min-w-0 flex items-baseline justify-between flex-1 gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 truncate">
              Doses Today
            </span>
            <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight tabular-nums">
              <CountUp value={doseSummary.takenToday} durationMs={0} />/<CountUp value={doseSummary.totalToday} durationMs={0} />
            </span>
          </div>
        </div>

        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="px-2.5 py-1.5 rounded-[16px] flex items-center gap-2"
        >
          <PetalShapeBadge
            shape="cookie12"
            sizeClass="w-8 h-8"
            fillColor={
              refillSoonMeds.length > 0
                ? isDarkMode
                  ? 'rgba(245, 158, 11, 0.2)'
                  : 'rgba(245, 158, 11, 0.14)'
                : isDarkMode
                ? 'rgba(16, 185, 129, 0.2)'
                : 'rgba(16, 185, 129, 0.12)'
            }
            strokeColor={
              refillSoonMeds.length > 0
                ? 'rgba(245, 158, 11, 0.35)'
                : 'rgba(16, 185, 129, 0.3)'
            }
          >
            {refillSoonMeds.length > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <Package className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
          </PetalShapeBadge>
          <div className="min-w-0 flex items-baseline justify-between flex-1 gap-1.5">
            <span
              className={`text-[11px] font-semibold truncate ${
                refillSoonMeds.length > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {refillSoonMeds.length > 0 ? 'Refill Alerts' : 'Stock'}
            </span>
            <span
              className={`text-sm sm:text-base font-extrabold leading-tight tabular-nums ${
                refillSoonMeds.length > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {refillSoonMeds.length > 0 ? `${refillSoonMeds.length} Low` : 'Good'}
            </span>
          </div>
        </div>
      </div>

      {/* Refill Soon Compact Notice Strip (Neutral card surface, subtle amber accent only) */}
      {refillSoonMeds.length > 0 && (
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="px-3 py-1.5 rounded-[16px] text-xs text-slate-700 dark:text-zinc-200 flex items-center justify-between gap-2 border border-amber-400/45 dark:border-amber-500/35"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-5 h-5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-3 h-3" />
            </span>
            <span className="font-semibold truncate">
              <span className="text-amber-700 dark:text-amber-400">Refill ({refillSoonMeds.length}):</span>{' '}
              {refillSoonMeds
                .map(m =>
                  m.remainingPills <= 0
                    ? `${m.name} (Empty)`
                    : `${m.name} (${m.remainingPills} left)`
                )
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => refillSoonMeds.forEach(m => handleSendRefillReminder(m))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold text-[11px] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Bell className="w-3 h-3" />
            <span>Remind</span>
          </button>
        </div>
      )}

      {/* Main Tab Content (Keep-Alive MotionTabContent, never remounted) */}
      <MotionTabContent active={activeSubTab === 'schedule'} direction={subTabDirection}>
        {activeMedications.length === 0 ? (
          <SoftCard
            tone={isMinimal ? 'default' : 'lavender'}
            className={`p-7 text-center flex flex-col items-center justify-center gap-3 ${!isMinimal ? 'border-dashed' : ''}`}
          >
            <PetalShapeBadge
              shape="cookie9"
              sizeClass="w-12 h-12"
              fillColor={isDarkMode ? 'rgba(99, 102, 241, 0.18)' : 'rgba(79, 70, 229, 0.1)'}
              strokeColor={isDarkMode ? 'rgba(129, 140, 248, 0.3)' : 'rgba(79, 70, 229, 0.2)'}
            >
              <Pill className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            </PetalShapeBadge>
            <div>
              <p className="text-sm font-bold text-[var(--jivan-ink)]">
                {archivedMedications.length > 0 ? 'No active medications' : 'No medications added yet'}
              </p>
              <p className="text-xs text-[var(--jivan-muted)] mt-0.5">
                Tap + to add your first medication and track daily doses and refills.
              </p>
            </div>
          </SoftCard>
        ) : (
          <div className="space-y-3">
            {/* Grouped Today's Doses: Morning / Afternoon / Evening / Night */}
            {groupedToday.totalScheduledToday > 0 && (
              <SoftCard
                tone={isMinimal ? 'default' : 'cream'}
                className="p-3 sm:p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-[var(--jivan-muted)]">
                    Today&apos;s Doses
                  </h3>
                  <span className="text-[11px] font-bold text-[var(--jivan-muted)] tabular-nums">
                    {groupedToday.takenCount}/{groupedToday.totalScheduledToday} taken
                    {groupedToday.missedCount > 0 ? ` · ${groupedToday.missedCount} missed` : ''}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {DOSE_BUCKET_ORDER.filter(b => groupedToday.byBucket[b].length > 0).map(bucket => (
                    <div key={bucket} className="space-y-1.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-xs font-extrabold text-[var(--jivan-ink)]">
                          {DOSE_BUCKET_META[bucket].label}
                        </span>
                        <span className="text-[10.5px] font-semibold text-[var(--jivan-muted)] tabular-nums">
                          {DOSE_BUCKET_META[bucket].hint}
                        </span>
                      </div>

                      <div className="space-y-1">
                        {groupedToday.byBucket[bucket].map((entry, entryIdx) => {
                          const entryStats = summaryByMedId[entry.med.id]?.stats;
                          const popKey = `${entry.med.id}::${entry.scheduledTime}`;
                          const isPendingSpacing =
                            pendingSpacingConfirm &&
                            pendingSpacingConfirm.medId === entry.med.id &&
                            pendingSpacingConfirm.scheduledTime === entry.scheduledTime;

                          return (
                            <React.Fragment key={entry.key}>
                              {entryIdx > 0 && <DashedDivider />}
                              <div
                                data-deeplink-dose={`${entry.med.id}::${entry.scheduledTime}`}
                                className="flex flex-col gap-2 py-1.5"
                              >
                                <div className="flex items-center justify-between gap-2.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      captureCardExpandOrigin(e.currentTarget, entry.med.id);
                                      setSelectedMedDetail(entry.med);
                                    }}
                                    className="flex items-start gap-2 min-w-0 flex-1 text-left cursor-pointer"
                                  >
                                    <span
                                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                                      style={{
                                        backgroundColor: `${entry.med.color || '#6366f1'}1c`,
                                        color: entry.med.color || '#6366f1',
                                      }}
                                    >
                                      <MedIconRenderer icon={entry.med.iconType} className="w-4 h-4" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-extrabold text-[var(--jivan-ink)] truncate">
                                          {entry.med.name}
                                        </span>
                                        <span className="font-mono text-[11px] font-bold text-[var(--jivan-muted)] tabular-nums">
                                          {entry.scheduledTime}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[10.5px] font-semibold">
                                        <span className="text-[var(--jivan-muted)]">{entry.med.dosage}</span>
                                        {entry.status === 'missed' && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400">
                                            Missed dose — since {entry.scheduledTime}
                                          </span>
                                        )}
                                        {entry.status === 'skipped' && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                            Skipped
                                          </span>
                                        )}
                                        {entry.status === 'taken' && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                            Taken
                                          </span>
                                        )}
                                        {entry.status === 'pending' && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-0.5">
                                            <Clock className="w-2.5 h-2.5" />
                                            Pending
                                          </span>
                                        )}
                                        {!entry.med.endDate && entryStats && (
                                          <span className="text-[var(--jivan-muted)] tabular-nums">
                                            · {entry.med.remainingPills} pills (~{entryStats.daysRemaining}d)
                                          </span>
                                        )}
                                        {entryStats?.needsRefillSoon && (
                                          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                            Refill
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </button>

                                  {entry.status === 'taken' || entry.status === 'skipped' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        haptics.select();
                                        unlogDose(entry.med.id, entry.scheduledTime, todayStr);
                                      }}
                                      className={`min-h-[48px] px-3.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                                        entry.status === 'taken'
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      }`}
                                    >
                                      {entry.status === 'taken' ? (
                                        <Check className="w-4 h-4 stroke-[2.75]" />
                                      ) : (
                                        <SkipForward className="w-4 h-4" />
                                      )}
                                      <span>Undo</span>
                                    </button>
                                  ) : (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleSkipDose(entry.med, entry.scheduledTime)}
                                        className="min-h-[48px] px-3 rounded-2xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-[var(--jivan-ink)] text-xs font-bold inline-flex items-center justify-center cursor-pointer"
                                      >
                                        Skip
                                      </button>
                                      <CompletionPop triggeredKey={recentPopKey === popKey ? popKey : false} className="inline-flex">
                                        <button
                                          type="button"
                                          onClick={() => attemptTakeDose(entry.med, entry.scheduledTime)}
                                          className="min-h-[48px] px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer shadow-xs"
                                        >
                                          <Check className="w-4 h-4 stroke-[2.75]" />
                                          <span>Take</span>
                                        </button>
                                      </CompletionPop>
                                    </div>
                                  )}
                                </div>

                                {isPendingSpacing && pendingSpacingConfirm && (
                                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-700/60 space-y-2">
                                    <div className="flex items-start gap-2 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                                      <span>
                                        Last taken {formatMinutesCompact(pendingSpacingConfirm.elapsedMinutes)} ago (min gap {formatMinutesCompact(pendingSpacingConfirm.requiredGapMinutes)}). Log anyway?
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleConfirmSpacingLogAnyway(
                                            pendingSpacingConfirm.medId,
                                            pendingSpacingConfirm.scheduledTime
                                          )
                                        }
                                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                                      >
                                        Log Anyway
                                      </button>
                                      <button
                                        type="button"
                                        onClick={handleCancelSpacingConfirm}
                                        className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-amber-200 dark:border-zinc-700 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </SoftCard>
            )}

            {/* All Medication Cards */}
            {(() => {
              const renderMedCard = (med: Medication, medIdx: number, colTotal: number) => (
                <div
                  key={med.id}
                  className={shouldStaggerMed(medIdx) ? 'animate-first-stagger' : undefined}
                  style={getMedStaggerStyle(medIdx)}
                >
                  <MedicationCardItem
                    med={med}
                    medIdx={medIdx}
                    colTotal={colTotal}
                    todayStr={todayStr}
                    summary={summaryByMedId[med.id]}
                    pendingSpacingConfirm={pendingSpacingConfirm && pendingSpacingConfirm.medId === med.id ? pendingSpacingConfirm : null}
                    rowPerfClass={activeMedications.length > 150 ? 'cv-list-card' : ''}
                    uiMode={uiMode}
                    isExpanded={expandedMedId === med.id}
                    onToggleExpand={handleToggleExpandMed}
                    onSelectDetail={setSelectedMedDetail}
                    onAttemptTakeDose={attemptTakeDose}
                    onSkipDose={handleSkipDose}
                    onUnlogDose={unlogDose}
                    onConfirmSpacingLogAnyway={handleConfirmSpacingLogAnyway}
                    onCancelSpacingConfirm={handleCancelSpacingConfirm}
                    onSendRefillReminder={handleSendRefillReminder}
                  />
                </div>
              );

              if (isDesktopMd && activeMedications.length > 1) {
                const [leftMeds, rightMeds] = distributeIntoTwoColumns(activeMedications);
                return (
                  <div className="grid grid-cols-2 gap-2.5 items-start w-full min-w-0">
                    <div className="flex flex-col gap-[3px] min-w-0">
                      {leftMeds.map((m, idx) => renderMedCard(m, idx, leftMeds.length))}
                    </div>
                    <div className="flex flex-col gap-[3px] min-w-0">
                      {rightMeds.map((m, idx) => renderMedCard(m, idx, rightMeds.length))}
                    </div>
                  </div>
                );
              }

              return (
                <div className="flex flex-col gap-[3px] w-full min-w-0">
                  {activeMedications.map((m, idx) => renderMedCard(m, idx, activeMedications.length))}
                </div>
              );
            })()}
          </div>
        )}
      </MotionTabContent>

      {/* Pill Inventory Table View */}
      <MotionTabContent active={activeSubTab === 'inventory'} direction={subTabDirection}>
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="rounded-[22px] overflow-hidden"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f4f7fc] dark:bg-[#121217] text-slate-500 dark:text-zinc-400 border-b border-slate-200/80 dark:border-zinc-800 font-bold text-[11px]">
                <tr>
                  <th className="p-3.5">Medication</th>
                  <th className="p-3.5">Dosage</th>
                  <th className="p-3.5">Remaining</th>
                  <th className="p-3.5">Consumption</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {activeMedications.map(med => {
                  const stats = summaryByMedId[med.id]?.stats || getMedConsumptionStats(med, doseLogs);
                  return (
                    <tr
                      key={med.id}
                      className="hover:bg-[#f4f7fc]/60 dark:hover:bg-[#121217]/60 transition-colors"
                    >
                      <td className="p-3.5 font-bold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2.5">
                          <PetalShapeBadge
                            shape="cookie9"
                            sizeClass="w-8 h-8"
                            fillColor={`${med.color || '#3b82f6'}1c`}
                            strokeColor={`${med.color || '#3b82f6'}38`}
                          >
                            <span style={{ color: med.color || '#3b82f6' }}>
                              <MedIconRenderer
                                icon={med.iconType}
                                className="w-3.5 h-3.5"
                              />
                            </span>
                          </PetalShapeBadge>
                          <span>{med.name}</span>
                        </div>
                      </td>
                      <td className="p-3.5 text-slate-600 dark:text-zinc-300">{med.dosage}</td>
                      <td className="p-3.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {med.remainingPills} pills
                      </td>
                      <td className="p-3.5 tabular-nums">
                        <div className="text-xs">
                          <span className="font-semibold text-slate-800 dark:text-zinc-200">
                            {stats.dailyRate} units/day
                          </span>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                            ~{stats.daysRemaining}d supply ({stats.estimatedEmptyDateStr})
                          </p>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`text-[11px] font-bold ${
                            stats.needsRefillSoon
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {stats.needsRefillSoon ? 'Refill Soon' : 'Sufficient'}
                        </span>
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {stats.needsRefillSoon && (
                            <button
                              onClick={() => handleSendRefillReminder(med)}
                              className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                            >
                              <Bell className="w-3 h-3" />
                              <span>Remind</span>
                            </button>
                          )}
                          <button
                            onClick={() => handleOpenEditModal(med)}
                            className="px-3 py-1 rounded-full bg-[#f4f7fc] dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 font-bold text-[11px] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleToggleArchiveMed(med)}
                            className="px-2.5 py-1 rounded-full bg-[#f4f7fc] dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                            title="Archive Medication"
                          >
                            <Archive className="w-3 h-3" />
                            <span>Archive</span>
                          </button>
                          <button
                            onClick={() => setRefillMedId(med.id)}
                            className="px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 font-bold text-[11px] cursor-pointer"
                          >
                            Refill
                          </button>
                          {confirmDeleteInvId === med.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => {
                                  deleteMedication(med.id);
                                  setConfirmDeleteInvId(null);
                                }}
                                className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10.5px] font-bold cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                onClick={() => setConfirmDeleteInvId(null)}
                                className="px-2 py-1 rounded-full bg-slate-200 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 text-[10.5px] font-semibold cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteInvId(med.id)}
                              className="w-7 h-7 rounded-full inline-flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="Delete Medication"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </MotionTabContent>

      {/* Adherence Dose Logs View */}
      <MotionTabContent active={activeSubTab === 'history'} direction={subTabDirection}>
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="rounded-[22px] p-3.5 sm:p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between px-0.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Recent Dose Intake Log
            </h3>
            <span className="text-xs font-semibold text-slate-400 dark:text-zinc-500 tabular-nums">
              {doseLogs.length} entries
            </span>
          </div>

          {doseLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 dark:text-zinc-500">
              No medication doses logged yet.
            </div>
          ) : (
            <div className="space-y-[3px] max-h-96 overflow-y-auto custom-scrollbar">
              {doseLogs.map((log, idx) => {
                const radiusCls = getPetalGroupRadiusClass(idx, doseLogs.length, true);
                const isTaken = log.status === 'taken';
                return (
                  <div
                    key={log.id}
                    className={`${radiusCls} px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                      isTaken
                        ? 'bg-emerald-50/55 dark:bg-emerald-950/20'
                        : 'bg-[#f4f6fb] dark:bg-[#131318]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 dark:text-white truncate block">
                        {log.medicationName}
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                        Scheduled {log.scheduledTime} · Logged{' '}
                        {new Date(log.loggedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold capitalize shrink-0 ${
                        isTaken
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </MotionTabContent>

      {/* Archived Medications View */}
      <MotionTabContent active={activeSubTab === 'archived'} direction={subTabDirection}>
        {archivedMedications.length === 0 ? (
          <div
            data-m3-tonal-card="true"
            data-tonal-tone="neutral"
            className="p-7 rounded-[22px] text-center flex flex-col items-center justify-center gap-2.5"
          >
            <PetalShapeBadge
              shape="cookie9"
              sizeClass="w-12 h-12"
              fillColor={isDarkMode ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.1)'}
              strokeColor={isDarkMode ? 'rgba(148, 163, 184, 0.3)' : 'rgba(100, 116, 139, 0.2)'}
            >
              <Archive className="w-5 h-5 text-slate-500 dark:text-zinc-400" />
            </PetalShapeBadge>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No archived medications
              </p>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Courses you finish or pause can be archived here to silence daily reminders while keeping your logs intact.
              </p>
            </div>
          </div>
        ) : (
          (() => {
            const renderArchivedMedCard = (med: Medication, archIdx: number, colTotal: number) => {
              const accent = med.color || '#64748b';
              const archRadius = getPetalGroupRadiusClass(archIdx, colTotal, false);
              return (
                <div
                  key={med.id}
                  data-m3-tonal-card="true"
                  data-tonal-tone="archived"
                  className={`p-3 sm:p-3.5 ${archRadius} flex items-center justify-between gap-2.5`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <PetalShapeBadge
                      shape="cookie9"
                      sizeClass="w-10 h-10 mt-0.5"
                      fillColor={`${accent}1c`}
                      strokeColor={`${accent}40`}
                    >
                      <span style={{ color: accent }}>
                        <MedIconRenderer
                          icon={med.iconType}
                          className="w-4.5 h-4.5"
                        />
                      </span>
                    </PetalShapeBadge>
                    <div className="min-w-0 flex-1">
                      <h3
                        onClick={(e) => {
                          captureCardExpandOrigin(e.currentTarget, med.id);
                          setSelectedMedDetail(med);
                        }}
                        className="text-[15px] font-bold text-slate-900 dark:text-white truncate w-fit max-w-full cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                      >
                        {med.name}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11.5px] text-slate-500 dark:text-zinc-400 font-medium">
                        <span>{med.dosage}</span>
                        <span aria-hidden="true" className="opacity-50">·</span>
                        <span>{formatMedFrequency(med.frequency, med.customDays)}</span>
                        {med.archivedAt && (
                          <>
                            <span aria-hidden="true" className="opacity-50">·</span>
                            <span>Archived {med.archivedAt.slice(0, 10)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleArchiveMed(med)}
                      className="h-8 px-3 rounded-full bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      title="Restore Medication"
                    >
                      <ArchiveRestore className="w-3.5 h-3.5 shrink-0" />
                      <span>Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMedication(med.id)}
                      className="w-8 h-8 rounded-full inline-flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                      title="Delete Permanently"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            };

            if (isDesktopMd && archivedMedications.length > 1) {
              const [leftArch, rightArch] = distributeIntoTwoColumns(archivedMedications);
              return (
                <div className="grid grid-cols-2 gap-2.5 items-start w-full min-w-0">
                  <div className="flex flex-col gap-[3px] min-w-0">
                    {leftArch.map((m, idx) => renderArchivedMedCard(m, idx, leftArch.length))}
                  </div>
                  <div className="flex flex-col gap-[3px] min-w-0">
                    {rightArch.map((m, idx) => renderArchivedMedCard(m, idx, rightArch.length))}
                  </div>
                </div>
              );
            }

            return (
              <div className="flex flex-col gap-[3px] w-full min-w-0">
                {archivedMedications.map((m, idx) => renderArchivedMedCard(m, idx, archivedMedications.length))}
              </div>
            );
          })()
        )}
      </MotionTabContent>

      {/* Unified Medication Add / Edit Modal */}
      <MedicationFormModal
        isOpen={showModal}
        onClose={() => {
          setShowModal(false);
          setEditingMed(null);
        }}
        editingMed={editingMed}
      />

      {/* Material 3 Expressive Refill Modal (Portaled above Bottom Nav Bar) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <MedRefillModal
            refillMedId={refillMedId}
            refillTargetMed={refillTargetMed}
            refillAmount={refillAmount}
            setRefillAmount={setRefillAmount}
            isDarkMode={isDarkMode}
            onClose={() => setRefillMedId(null)}
            onSubmit={handleRefillSubmit}
          />,
          document.body
        )}

      {/* Medication Detail & History Modal */}
      {selectedMedDetail && (
        <MedicationDetailModal
          key={selectedMedDetail.id}
          medication={selectedMedDetail}
          doseLogs={doseLogs}
          onClose={() => setSelectedMedDetail(null)}
          onEdit={med => {
            setSelectedMedDetail(null);
            handleOpenEditModal(med);
          }}
          onDelete={id => {
            deleteMedication(id);
            setSelectedMedDetail(null);
          }}
          onRefill={id => {
            setSelectedMedDetail(null);
            setRefillMedId(id);
          }}
        />
      )}

      {/* Archive Medication Confirmation Modal */}
      <ArchiveConfirmModal
        isOpen={Boolean(pendingArchiveMed)}
        itemName={pendingArchiveMed?.name}
        itemType="Medication"
        onConfirm={() => {
          if (pendingArchiveMed) {
            executeToggleArchiveMed(pendingArchiveMed);
            setPendingArchiveMed(null);
          }
        }}
        onCancel={() => setPendingArchiveMed(null)}
      />
    </div>
  );
});
