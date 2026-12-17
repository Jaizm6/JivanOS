import { DoseLog, Medication } from '../types';

export function normalizeMedYmd(raw?: string): string | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function calendarDaysBetween(startYmd: string, targetYmd: string): number | null {
  const sm = startYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = targetYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sm || !tm) return null;
  const startUtc = Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]));
  const targetUtc = Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]));
  return Math.round((targetUtc - startUtc) / 86400000);
}

function matchesWeekdayNameList(customDays: string[], dateStr: string): boolean {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return true;
  const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
  if (isNaN(localDate.getTime())) return true;
  const dayIdx = localDate.getDay();
  const shortName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dayIdx].toLowerCase();
  const fullName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayIdx].toLowerCase();
  return customDays.some(cd => {
    const normalized = cd.trim().toLowerCase();
    return (
      normalized === shortName ||
      normalized === fullName ||
      normalized === shortName.slice(0, 2) ||
      normalized === shortName.slice(0, 3)
    );
  });
}

export function isMedicationActiveOnDate(med: Medication, dateStr: string): boolean {
  if (!med.active || med.archived) return false;
  const startYmd = normalizeMedYmd(med.startDate);
  const endYmd = normalizeMedYmd(med.endDate);
  if (startYmd && dateStr < startYmd) return false;
  if (endYmd && dateStr > endYmd) return false;
  return true;
}

/**
 * Checks whether a medication's regular repeating frequency falls on `dateStr` (YYYY-MM-DD).
 * Note: `custom_dates` returns false here because those are driven by `med.customDateTimes`.
 */
export function isMedicationRegularFrequencyDueOnDate(
  med: Medication,
  dateStr: string
): boolean {
  const freq = med.frequency;
  if (!freq || freq === 'daily' || freq === 'twice_daily' || freq === 'thrice_daily' || freq === 'as_needed') {
    return true;
  }
  if (freq === 'custom_dates') {
    return false;
  }
  if (freq === 'weekly_days') {
    if (med.customDays && med.customDays.length > 0) {
      return matchesWeekdayNameList(med.customDays, dateStr);
    }
    return true;
  }
  if (freq === 'weekly') {
    if (med.customDays && med.customDays.length > 0) {
      return matchesWeekdayNameList(med.customDays, dateStr);
    }
    const startYmd = normalizeMedYmd(med.startDate);
    if (!startYmd) return true;
    const diff = calendarDaysBetween(startYmd, dateStr);
    return diff !== null && diff >= 0 && diff % 7 === 0;
  }

  const intervalMap: Record<string, number> = {
    alternate_days: 2,
    every_3_days: 3,
    every_4_days: 4,
    every_5_days: 5,
    every_6_days: 6,
  };
  const interval = intervalMap[freq];
  if (interval) {
    const startYmd = normalizeMedYmd(med.startDate);
    if (!startYmd) return true;
    const diff = calendarDaysBetween(startYmd, dateStr);
    return diff !== null && diff >= 0 && diff % interval === 0;
  }

  return true;
}

/**
 * Shared single source of truth for whether a medication is due on `dateStr` (YYYY-MM-DD),
 * used identically by both the Medications UI and the reminder scheduler.
 */
export function isMedicationDueOnDate(med: Medication, dateStr: string): boolean {
  if (!isMedicationActiveOnDate(med, dateStr)) return false;
  if (isMedicationRegularFrequencyDueOnDate(med, dateStr)) return true;
  return Boolean(med.customDateTimes?.some(cdt => cdt.date === dateStr));
}

function parseHhMmToMinutes(timeStr: string): number | null {
  const m = timeStr?.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Computes the default minimum dose gap (in minutes) as half of the scheduled interval.
 */
export function computeDefaultMinDoseGapMinutes(med: Pick<Medication, 'frequency' | 'schedules'>): number {
  const validMins = (med.schedules || [])
    .map(s => parseHhMmToMinutes(s.time))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  if (validMins.length >= 2) {
    let minInterval = 24 * 60;
    for (let i = 1; i < validMins.length; i++) {
      const diff = validMins[i] - validMins[i - 1];
      if (diff > 0 && diff < minInterval) {
        minInterval = diff;
      }
    }
    const wrapDiff = validMins[0] + 24 * 60 - validMins[validMins.length - 1];
    if (wrapDiff > 0 && wrapDiff < minInterval) {
      minInterval = wrapDiff;
    }
    return Math.max(30, Math.round(minInterval / 2));
  }

  switch (med.frequency) {
    case 'twice_daily':
      return 360; // half of 12h
    case 'thrice_daily':
      return 240; // half of 8h
    case 'daily':
    case 'weekly_days':
      return 720; // half of 24h
    case 'alternate_days':
      return 1440; // half of 48h
    case 'every_3_days':
      return 2160;
    case 'every_4_days':
      return 2880;
    case 'every_5_days':
      return 3600;
    case 'every_6_days':
      return 4320;
    case 'weekly':
      return 5040;
    case 'as_needed':
    case 'custom_dates':
    default:
      return 240; // safe default 4h when PRN/irregular
  }
}

export function getEffectiveMinDoseGapMinutes(med: Pick<Medication, 'frequency' | 'schedules' | 'minDoseGapMinutes'>): number {
  if (typeof med.minDoseGapMinutes === 'number' && Number.isFinite(med.minDoseGapMinutes) && med.minDoseGapMinutes >= 0) {
    return Math.round(med.minDoseGapMinutes);
  }
  return computeDefaultMinDoseGapMinutes(med);
}

export interface DoseSpacingCheckResult {
  tooClose: boolean;
  requiredGapMinutes: number;
  elapsedMinutes: number | null;
  remainingMinutes: number;
  lastTakenAt: string | null;
}

export function formatMinutesCompact(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe}m`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Checks whether logging a `'taken'` dose at `nowMs` is within `getEffectiveMinDoseGapMinutes(med)`
 * of the most recent `'taken'` log for this medication.
 */
export function checkDoseSpacingWarning(
  med: Pick<Medication, 'id' | 'frequency' | 'schedules' | 'minDoseGapMinutes'>,
  doseLogs: DoseLog[],
  nowMs: number = Date.now()
): DoseSpacingCheckResult {
  const requiredGapMinutes = getEffectiveMinDoseGapMinutes(med);
  if (requiredGapMinutes <= 0) {
    return {
      tooClose: false,
      requiredGapMinutes: 0,
      elapsedMinutes: null,
      remainingMinutes: 0,
      lastTakenAt: null,
    };
  }

  let latestTs = -1;
  let lastTakenAt: string | null = null;
  for (const log of doseLogs) {
    if (log.medicationId !== med.id || log.status !== 'taken' || !log.loggedAt) continue;
    const ts = new Date(log.loggedAt).getTime();
    if (!Number.isNaN(ts) && ts <= nowMs && ts > latestTs) {
      latestTs = ts;
      lastTakenAt = log.loggedAt;
    }
  }

  if (latestTs < 0) {
    return {
      tooClose: false,
      requiredGapMinutes,
      elapsedMinutes: null,
      remainingMinutes: 0,
      lastTakenAt: null,
    };
  }

  const elapsedMinutes = Math.max(0, Math.floor((nowMs - latestTs) / 60000));
  const tooClose = elapsedMinutes < requiredGapMinutes;
  return {
    tooClose,
    requiredGapMinutes,
    elapsedMinutes,
    remainingMinutes: tooClose ? Math.max(1, requiredGapMinutes - elapsedMinutes) : 0,
    lastTakenAt,
  };
}
