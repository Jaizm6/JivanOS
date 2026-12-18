import type { Habit } from '../types';
import { formatLocalDate } from './date';
import { isHabitScheduledForDate } from './habitSchedule';

export interface YearHeatmapCell {
  dateStr: string;
  done: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export interface PerfectDaysStats {
  perfectDays: number;
  completionRatePct: number;
  completedChecks: number;
  scheduledChecks: number;
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y || 2025, (m || 1) - 1, d || 1);
}

/**
 * Returns the most recent YYYY-MM-DD key with a truthy completion value, or null.
 */
export function computeHabitLastLoggedDate(
  history?: Record<string, boolean> | null
): string | null {
  if (!history) return null;
  let latest: string | null = null;
  for (const key in history) {
    if (!Object.prototype.hasOwnProperty.call(history, key)) continue;
    if (!history[key]) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (latest === null || key > latest) {
      latest = key;
    }
  }
  return latest;
}

/**
 * Builds a 52-week (or 53-week aligned to Sunday) heatmap matrix ending on todayStr.
 * Pure & memoization-friendly; performs O(365) lookups.
 */
export function computeHabitYearGrid(
  history: Record<string, boolean> | null | undefined,
  todayStr: string
): YearHeatmapCell[][] {
  const todayDate = parseLocalDate(todayStr);
  const start = new Date(todayDate);
  start.setDate(start.getDate() - 363);
  // Align start backwards to Sunday for clean 7-row week columns
  start.setDate(start.getDate() - start.getDay());

  const weeks: YearHeatmapCell[][] = [];
  const cursor = new Date(start);
  while (cursor <= todayDate || cursor.getDay() !== 0) {
    const col: YearHeatmapCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const ds = formatLocalDate(cursor);
      const isFuture = ds > todayStr;
      col.push({
        dateStr: ds,
        done: !isFuture && Boolean(history?.[ds]),
        isToday: ds === todayStr,
        isFuture,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(col);
    if (weeks.length > 54) break;
  }
  return weeks;
}

/**
 * Computes the last 7 days strip ending on todayStr.
 */
export function computeHabitWeekStrip(
  history: Record<string, boolean> | null | undefined,
  todayStr: string
): { dateStr: string; dayLabel: string; dayNum: number; done: boolean; isToday: boolean }[] {
  const todayDate = parseLocalDate(todayStr);
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const items: { dateStr: string; dayLabel: string; dayNum: number; done: boolean; isToday: boolean }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(todayDate);
    d.setDate(d.getDate() - i);
    const ds = formatLocalDate(d);
    items.push({
      dateStr: ds,
      dayLabel: labels[d.getDay()],
      dayNum: d.getDate(),
      done: Boolean(history?.[ds]),
      isToday: ds === todayStr,
    });
  }
  return items;
}

/**
 * Computes a completion percentage over the trailing `days` window ending on `todayStr`.
 */
export function computePeriodCompletionPct(
  history: Record<string, boolean> | null | undefined,
  todayStr: string,
  days: number
): number {
  if (days <= 0) return 0;
  const todayDate = parseLocalDate(todayStr);
  let done = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(todayDate);
    d.setDate(d.getDate() - i);
    if (history?.[formatLocalDate(d)]) done++;
  }
  return Math.round((done / days) * 100);
}

/**
 * Computes real "perfect days" (days where every active scheduled habit was completed)
 * and overall completion rate % from real completionHistory over the trailing lookback window.
 */
export function computePerfectDaysAndRate(
  habits: Habit[],
  todayStr: string,
  lookbackDays = 30
): PerfectDaysStats {
  const active = habits.filter(h => !h.archived);
  if (active.length === 0 || lookbackDays <= 0) {
    return { perfectDays: 0, completionRatePct: 0, completedChecks: 0, scheduledChecks: 0 };
  }

  const todayDate = parseLocalDate(todayStr);
  let perfectDays = 0;
  let completedChecks = 0;
  let scheduledChecks = 0;

  for (let i = 0; i < lookbackDays; i++) {
    const d = new Date(todayDate);
    d.setDate(d.getDate() - i);
    const ds = formatLocalDate(d);

    let dayScheduled = 0;
    let dayDone = 0;
    for (let j = 0; j < active.length; j++) {
      const h = active[j];
      if (!isHabitScheduledForDate(h, ds)) continue;
      dayScheduled++;
      if (h.completionHistory?.[ds]) dayDone++;
    }
    if (dayScheduled > 0) {
      scheduledChecks += dayScheduled;
      completedChecks += dayDone;
      if (dayDone === dayScheduled) {
        perfectDays++;
      }
    }
  }

  const completionRatePct =
    scheduledChecks > 0 ? Math.round((completedChecks / scheduledChecks) * 100) : 0;

  return {
    perfectDays,
    completionRatePct,
    completedChecks,
    scheduledChecks,
  };
}
