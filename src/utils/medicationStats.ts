import {
  DoseLog,
  DoseSchedule,
  Medication,
  MedicationFrequency,
  NotificationDisplayStyle,
  ReminderType,
} from '../types';
import { isMedicationDueOnDate } from './medicationSchedule';

export type DoseTimeBucket = 'morning' | 'afternoon' | 'evening' | 'night';

export type DoseTodayStatus = 'taken' | 'skipped' | 'missed' | 'pending';

export const DOSE_BUCKET_ORDER: DoseTimeBucket[] = [
  'morning',
  'afternoon',
  'evening',
  'night',
];

export const DOSE_BUCKET_META: Record<
  DoseTimeBucket,
  { label: string; hint: string }
> = {
  morning: { label: 'Morning', hint: '05:00 – 11:59' },
  afternoon: { label: 'Afternoon', hint: '12:00 – 16:59' },
  evening: { label: 'Evening', hint: '17:00 – 20:59' },
  night: { label: 'Night', hint: '21:00 – 04:59' },
};

const HM_REGEX = /^(\d{1,2}):(\d{2})$/;

export function getCurrentHm(now: Date = new Date()): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function normalizeHm(timeStr: string): string | null {
  const match = HM_REGEX.exec((timeStr || '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getDoseTimeBucket(timeStr: string): DoseTimeBucket {
  const norm = normalizeHm(timeStr);
  const hour = norm ? Number(norm.slice(0, 2)) : 8;
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function findDoseLogForTime(
  todayLogs: DoseLog[],
  scheduledTime: string
): DoseLog | undefined {
  let fallback: DoseLog | undefined;
  for (let i = 0; i < todayLogs.length; i++) {
    const log = todayLogs[i];
    if (log.scheduledTime !== scheduledTime) continue;
    if (log.status === 'taken') return log;
    if (log.status === 'skipped') fallback = log;
    else if (!fallback) fallback = log;
  }
  return fallback;
}

export function getDoseStatusForToday(
  scheduledTime: string,
  todayLogs: DoseLog[],
  nowHm: string
): DoseTodayStatus {
  const found = findDoseLogForTime(todayLogs, scheduledTime);
  if (found?.status === 'taken') return 'taken';
  if (found?.status === 'skipped') return 'skipped';
  const normSched = normalizeHm(scheduledTime);
  const normNow = normalizeHm(nowHm);
  if (normSched && normNow && normSched < normNow) {
    return 'missed';
  }
  return 'pending';
}

export interface GroupedDoseEntry {
  key: string;
  med: Medication;
  scheduledTime: string;
  label: string;
  bucket: DoseTimeBucket;
  status: DoseTodayStatus;
}

export interface GroupedTodayDosesResult {
  byBucket: Record<DoseTimeBucket, GroupedDoseEntry[]>;
  allEntries: GroupedDoseEntry[];
  dueCount: number;
  missedCount: number;
  takenCount: number;
  skippedCount: number;
  totalScheduledToday: number;
  nextDose: GroupedDoseEntry | null;
}

export function groupTodayDosesByBucket(
  activeMedications: Medication[],
  todayLogsByMed: Map<string, DoseLog[]>,
  todayStr: string,
  nowHm: string
): GroupedTodayDosesResult {
  const byBucket: Record<DoseTimeBucket, GroupedDoseEntry[]> = {
    morning: [],
    afternoon: [],
    evening: [],
    night: [],
  };
  const allEntries: GroupedDoseEntry[] = [];

  for (let m = 0; m < activeMedications.length; m++) {
    const med = activeMedications[m];
    if (!med || med.archived) continue;
    if (!isMedicationDueOnDate(med, todayStr)) continue;
    const medSchedules = med.schedules || [];
    if (medSchedules.length === 0) continue;
    const todayLogs = todayLogsByMed.get(med.id) || [];

    for (let s = 0; s < medSchedules.length; s++) {
      const sched = medSchedules[s];
      const status = getDoseStatusForToday(sched.time, todayLogs, nowHm);
      const bucket = getDoseTimeBucket(sched.time);
      const entry: GroupedDoseEntry = {
        key: `${med.id}::${sched.time}::${s}`,
        med,
        scheduledTime: sched.time,
        label: sched.label || DOSE_BUCKET_META[bucket].label,
        bucket,
        status,
      };
      allEntries.push(entry);
      byBucket[bucket].push(entry);
    }
  }

  const sortEntries = (a: GroupedDoseEntry, b: GroupedDoseEntry) => {
    const ta = normalizeHm(a.scheduledTime) || a.scheduledTime;
    const tb = normalizeHm(b.scheduledTime) || b.scheduledTime;
    if (ta !== tb) return ta.localeCompare(tb);
    return a.med.name.localeCompare(b.med.name);
  };

  allEntries.sort(sortEntries);
  for (const b of DOSE_BUCKET_ORDER) {
    byBucket[b].sort(sortEntries);
  }

  let takenCount = 0;
  let skippedCount = 0;
  let missedCount = 0;
  let pendingCount = 0;
  let nextPending: GroupedDoseEntry | null = null;
  let firstMissed: GroupedDoseEntry | null = null;

  for (let i = 0; i < allEntries.length; i++) {
    const e = allEntries[i];
    if (e.status === 'taken') takenCount += 1;
    else if (e.status === 'skipped') skippedCount += 1;
    else if (e.status === 'missed') {
      missedCount += 1;
      if (!firstMissed) firstMissed = e;
    } else {
      pendingCount += 1;
      if (!nextPending) nextPending = e;
    }
  }

  return {
    byBucket,
    allEntries,
    dueCount: pendingCount + missedCount,
    missedCount,
    takenCount,
    skippedCount,
    totalScheduledToday: allEntries.length,
    nextDose: nextPending || firstMissed,
  };
}

export type MedHistoryDotStatus = 'taken' | 'skipped' | 'missed' | 'none';

export interface MedHistoryDay {
  dateStr: string;
  label: string;
  status: MedHistoryDotStatus;
  takenCount: number;
  skippedCount: number;
  missedCount: number;
}

export interface MedAdherenceStats {
  strip: MedHistoryDay[];
  adherencePct: number;
  streak: number;
  takenTotal: number;
  skippedTotal: number;
  missedTotal: number;
  loggedTotal: number;
}

function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dayShortLabel(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  return letters[dt.getDay()] || '?';
}

/**
 * Computes medication history strip, adherence %, and streak strictly from doseLogs.
 * Does not fabricate missed logs for unlogged days.
 */
export function computeMedAdherenceFromDoseLogs(
  medicationId: string,
  doseLogs: DoseLog[],
  todayStr: string,
  days = 14
): MedAdherenceStats {
  const windowDays = Math.max(1, Math.min(60, Math.round(days)));
  const countsByDate = new Map<
    string,
    { taken: number; skipped: number; missed: number }
  >();

  let takenTotal = 0;
  let skippedTotal = 0;
  let missedTotal = 0;

  for (let i = 0; i < doseLogs.length; i++) {
    const log = doseLogs[i];
    if (!log || log.medicationId !== medicationId) continue;
    const status = log.status as string;
    if (status !== 'taken' && status !== 'skipped' && status !== 'missed') continue;

    const dateKey = (log.loggedAt || '').slice(0, 10);
    if (!dateKey) continue;

    let bucket = countsByDate.get(dateKey);
    if (!bucket) {
      bucket = { taken: 0, skipped: 0, missed: 0 };
      countsByDate.set(dateKey, bucket);
    }

    if (status === 'taken') {
      bucket.taken += 1;
      takenTotal += 1;
    } else if (status === 'skipped') {
      bucket.skipped += 1;
      skippedTotal += 1;
    } else if (status === 'missed') {
      bucket.missed += 1;
      missedTotal += 1;
    }
  }

  const strip: MedHistoryDay[] = [];
  for (let offset = -(windowDays - 1); offset <= 0; offset++) {
    const dateStr = addDaysToDateStr(todayStr, offset);
    const c = countsByDate.get(dateStr);
    let status: MedHistoryDotStatus = 'none';
    if (c) {
      if (c.missed > 0) status = 'missed';
      else if (c.skipped > 0 && c.taken === 0) status = 'skipped';
      else if (c.taken > 0 && c.skipped > 0) status = 'missed';
      else if (c.taken > 0) status = 'taken';
    }
    strip.push({
      dateStr,
      label: dayShortLabel(dateStr),
      status,
      takenCount: c?.taken || 0,
      skippedCount: c?.skipped || 0,
      missedCount: c?.missed || 0,
    });
  }

  const loggedTotal = takenTotal + skippedTotal + missedTotal;
  const adherencePct =
    loggedTotal > 0 ? Math.round((takenTotal / loggedTotal) * 100) : 0;

  // Compute consecutive taken-only streak walking backwards from today
  // (allow today to be unlogged yet if yesterday had a taken log).
  let streak = 0;
  let cursorOffset = 0;
  const todayCounts = countsByDate.get(todayStr);
  if (!todayCounts) {
    cursorOffset = -1;
  }

  for (let guard = 0; guard < 366; guard++) {
    const dStr = addDaysToDateStr(todayStr, cursorOffset);
    const c = countsByDate.get(dStr);
    if (!c || c.taken === 0 || c.skipped > 0 || c.missed > 0) {
      break;
    }
    streak += 1;
    cursorOffset -= 1;
  }

  return {
    strip,
    adherencePct,
    streak,
    takenTotal,
    skippedTotal,
    missedTotal,
    loggedTotal,
  };
}

export interface MedicationFormPayloadInput {
  name: string;
  dosage: string;
  instructions: string;
  frequency: MedicationFrequency;
  customDays: string[];
  schedules: DoseSchedule[];
  color: string;
  iconType: Medication['iconType'];
  totalPills: number;
  remainingPills: number;
  refillThreshold: number;
  startDate: string;
  endDate: string;
  reminderType: ReminderType;
  notificationStyle: NotificationDisplayStyle;
  repeatUntilTaken: boolean;
  repeatIntervalMinutes: 5 | 10 | 15;
  minDoseGapInput: string;
  todayStr: string;
}

/**
 * Pure payload builder matching the legacy MedicationFormModal saved shape identically.
 */
export function buildMedicationPayload(
  input: MedicationFormPayloadInput,
  editingMed?: Medication | null
): Omit<Medication, 'id'> {
  const normalizedSchedules = input.schedules.map(s => ({
    ...s,
    reminderType: input.reminderType,
    notificationStyle: input.notificationStyle,
  }));

  const parsedGap =
    input.minDoseGapInput.trim() === ''
      ? undefined
      : Math.max(0, Math.round(Number(input.minDoseGapInput)));

  return {
    name: input.name.trim(),
    dosage: input.dosage.trim() || '1 dose',
    instructions: input.instructions.trim() || 'As directed',
    frequency: input.frequency,
    customDays: input.frequency === 'weekly_days' ? input.customDays : undefined,
    schedules: normalizedSchedules,
    color: input.color,
    iconType: input.iconType,
    totalPills: Math.max(1, input.totalPills),
    remainingPills: Math.max(0, input.remainingPills),
    refillThreshold: Math.max(0, input.refillThreshold),
    startDate: input.startDate || input.todayStr,
    endDate: input.endDate || undefined,
    active: editingMed ? editingMed.active : true,
    reminderType: input.reminderType,
    notificationStyle: input.notificationStyle,
    repeatUntilTaken: input.repeatUntilTaken,
    repeatIntervalMinutes: input.repeatUntilTaken
      ? input.repeatIntervalMinutes
      : undefined,
    minDoseGapMinutes:
      parsedGap !== undefined && Number.isFinite(parsedGap) ? parsedGap : undefined,
  };
}
