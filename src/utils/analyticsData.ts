import { Bill, DoseLog, Habit, HydrationState, PomodoroSession, TaskItem } from '../types';
import { formatLocalDate, parseLocalDate } from './date';
import { HydrationHistoryMap } from './hydrationHistory';

export type AnalyticsRange = 'week' | 'month' | 'year';

export type AnalyticsMetricId =
  | 'tasks'
  | 'habits'
  | 'medications'
  | 'focus'
  | 'bills'
  | 'hydration';

export interface AnalyticsPoint {
  key: string;
  label: string;
  value: number;
  hasRecord: boolean;
}

export interface AnalyticsDayRecord {
  dateStr: string;
  label: string;
  value: number;
  valueLabel: string;
  detail?: string;
}

export interface AnalyticsMetricResult {
  id: AnalyticsMetricId;
  title: string;
  subtitle: string;
  valueLabel: string;
  unit: string;
  total: number;
  average: number;
  recordedDays: number;
  hasEnoughData: boolean;
  emptyMessage: string;
  chartType: 'bar' | 'line';
  points: AnalyticsPoint[];
  dailyBreakdown: AnalyticsDayRecord[];
  bestDay: AnalyticsDayRecord | null;
  worstDay: AnalyticsDayRecord | null;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const NOT_ENOUGH_DATA_MESSAGE = 'Not enough data yet';

export function getRangeDaysCount(range: AnalyticsRange): number {
  if (range === 'week') return 7;
  if (range === 'month') return 30;
  return 365;
}

export function extractLocalDateKey(input?: string | null): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
  return formatLocalDate(parsed);
}

function getDateWindow(range: AnalyticsRange, todayStr: string): string[] {
  const days = getRangeDaysCount(range);
  const end = parseLocalDate(todayStr);
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    dates.push(formatLocalDate(d));
  }
  return dates;
}

function getMonthKeys(todayStr: string): Array<{ key: string; label: string }> {
  const end = parseLocalDate(todayStr);
  const months: Array<{ key: string; label: string }> = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ key, label: MONTH_SHORT[d.getMonth()] });
  }
  return months;
}

function formatDayLabel(dateStr: string, range: AnalyticsRange): string {
  const d = parseLocalDate(dateStr);
  if (range === 'week') {
    return DAY_SHORT[d.getDay()];
  }
  return `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

function formatFullDayLabel(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return `${DAY_SHORT[d.getDay()]}, ${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

function pickBestAndWorst(records: AnalyticsDayRecord[]): {
  bestDay: AnalyticsDayRecord | null;
  worstDay: AnalyticsDayRecord | null;
} {
  if (records.length === 0) {
    return { bestDay: null, worstDay: null };
  }
  let best = records[0];
  let worst = records[0];
  for (let i = 1; i < records.length; i++) {
    const rec = records[i];
    if (rec.value > best.value || (rec.value === best.value && rec.dateStr > best.dateStr)) {
      best = rec;
    }
    if (rec.value < worst.value || (rec.value === worst.value && rec.dateStr < worst.dateStr)) {
      worst = rec;
    }
  }
  return { bestDay: best, worstDay: worst };
}

function aggregateByRange(
  range: AnalyticsRange,
  dates: string[],
  valueByDate: Map<string, number>,
  todayStr: string,
  mode: 'sum' | 'average' = 'sum'
): AnalyticsPoint[] {
  if (range === 'year') {
    const months = getMonthKeys(todayStr);
    const buckets = new Map<string, { sum: number; count: number }>();
    for (const dateStr of dates) {
      if (!valueByDate.has(dateStr)) continue;
      const monthKey = dateStr.slice(0, 7);
      const val = valueByDate.get(dateStr) ?? 0;
      const prev = buckets.get(monthKey) || { sum: 0, count: 0 };
      buckets.set(monthKey, { sum: prev.sum + val, count: prev.count + 1 });
    }
    return months.map(({ key, label }) => {
      const bucket = buckets.get(key);
      if (!bucket) {
        return { key, label, value: 0, hasRecord: false };
      }
      const val = mode === 'average' ? Math.round(bucket.sum / bucket.count) : Math.round(bucket.sum * 100) / 100;
      return { key, label, value: val, hasRecord: true };
    });
  }

  return dates.map(dateStr => {
    const hasRecord = valueByDate.has(dateStr);
    return {
      key: dateStr,
      label: formatDayLabel(dateStr, range),
      value: hasRecord ? valueByDate.get(dateStr) ?? 0 : 0,
      hasRecord,
    };
  });
}

function formatWaterAmount(ml: number, isLitre: boolean): string {
  if (isLitre) {
    return `${(ml / 1000).toFixed(1)}L`;
  }
  return `${Math.round(ml)} ml`;
}

export function buildTasksMetric(
  tasks: TaskItem[],
  range: AnalyticsRange,
  todayStr: string = formatLocalDate()
): AnalyticsMetricResult {
  const dates = getDateWindow(range, todayStr);
  const dateSet = new Set(dates);
  const counts = new Map<string, number>();

  for (const task of tasks) {
    if (task.archived) continue;
    const rawDate = task.completed
      ? task.completedAt || task.lastCompletedDate
      : task.lastCompletedDate;
    const dateKey = extractLocalDateKey(rawDate);
    if (!dateKey || !dateSet.has(dateKey)) continue;
    counts.set(dateKey, (counts.get(dateKey) ?? 0) + 1);
  }

  const dailyBreakdown: AnalyticsDayRecord[] = dates
    .filter(dateStr => counts.has(dateStr))
    .map(dateStr => {
      const value = counts.get(dateStr) ?? 0;
      return {
        dateStr,
        label: formatFullDayLabel(dateStr),
        value,
        valueLabel: `${value} ${value === 1 ? 'task' : 'tasks'}`,
      };
    });

  const total = dailyBreakdown.reduce((sum, r) => sum + r.value, 0);
  const recordedDays = dailyBreakdown.length;
  const hasEnoughData = recordedDays > 0 && total > 0;
  const average = hasEnoughData ? Math.round((total / dates.length) * 10) / 10 : 0;
  const { bestDay, worstDay } = pickBestAndWorst(dailyBreakdown);

  return {
    id: 'tasks',
    title: 'Tasks Completed',
    subtitle: hasEnoughData
      ? `Avg ${average}/day across ${dates.length} days`
      : NOT_ENOUGH_DATA_MESSAGE,
    valueLabel: hasEnoughData ? String(total) : '—',
    unit: total === 1 ? 'task' : 'tasks',
    total,
    average,
    recordedDays,
    hasEnoughData,
    emptyMessage: NOT_ENOUGH_DATA_MESSAGE,
    chartType: 'bar',
    points: aggregateByRange(range, dates, counts, todayStr, 'sum'),
    dailyBreakdown,
    bestDay,
    worstDay,
  };
}

export function buildHabitsMetric(
  habits: Habit[],
  range: AnalyticsRange,
  todayStr: string = formatLocalDate()
): AnalyticsMetricResult {
  const activeHabits = habits.filter(h => !h.archived);
  const dates = getDateWindow(range, todayStr);
  const dateSet = new Set(dates);
  const counts = new Map<string, number>();

  for (const habit of activeHabits) {
    const history = habit.completionHistory;
    if (!history) continue;
    for (const [dateStr, done] of Object.entries(history)) {
      if (!dateSet.has(dateStr)) continue;
      if (done === true) {
        counts.set(dateStr, (counts.get(dateStr) ?? 0) + 1);
      } else if (done === false && !counts.has(dateStr)) {
        counts.set(dateStr, 0);
      }
    }
  }

  const dailyBreakdown: AnalyticsDayRecord[] = dates
    .filter(dateStr => counts.has(dateStr))
    .map(dateStr => {
      const value = counts.get(dateStr) ?? 0;
      return {
        dateStr,
        label: formatFullDayLabel(dateStr),
        value,
        valueLabel: `${value} logged`,
      };
    });

  const total = dailyBreakdown.reduce((sum, r) => sum + r.value, 0);
  const recordedDays = dailyBreakdown.length;
  const hasEnoughData = recordedDays > 0;
  const average = hasEnoughData ? Math.round((total / recordedDays) * 10) / 10 : 0;
  const { bestDay, worstDay } = pickBestAndWorst(dailyBreakdown);

  return {
    id: 'habits',
    title: 'Habits Logged',
    subtitle: hasEnoughData
      ? `${recordedDays} recorded ${recordedDays === 1 ? 'day' : 'days'}`
      : NOT_ENOUGH_DATA_MESSAGE,
    valueLabel: hasEnoughData ? String(total) : '—',
    unit: 'check-ins',
    total,
    average,
    recordedDays,
    hasEnoughData,
    emptyMessage: NOT_ENOUGH_DATA_MESSAGE,
    chartType: 'line',
    points: aggregateByRange(range, dates, counts, todayStr, 'sum'),
    dailyBreakdown,
    bestDay,
    worstDay,
  };
}

export function buildMedicationsMetric(
  doseLogs: DoseLog[],
  range: AnalyticsRange,
  todayStr: string = formatLocalDate()
): AnalyticsMetricResult {
  const dates = getDateWindow(range, todayStr);
  const dateSet = new Set(dates);
  const perDay = new Map<string, { taken: number; skipped: number }>();

  let totalTaken = 0;
  let totalSkipped = 0;

  for (const log of doseLogs) {
    if (log.status !== 'taken' && log.status !== 'skipped') continue;
    const dateKey = extractLocalDateKey(log.loggedAt);
    if (!dateKey || !dateSet.has(dateKey)) continue;
    const entry = perDay.get(dateKey) || { taken: 0, skipped: 0 };
    if (log.status === 'taken') {
      entry.taken += 1;
      totalTaken += 1;
    } else {
      entry.skipped += 1;
      totalSkipped += 1;
    }
    perDay.set(dateKey, entry);
  }

  const totalOutcomes = totalTaken + totalSkipped;
  const adherenceRate = totalOutcomes > 0 ? Math.round((totalTaken / totalOutcomes) * 100) : 0;

  const rateByDate = new Map<string, number>();
  const dailyBreakdown: AnalyticsDayRecord[] = [];
  for (const dateStr of dates) {
    const entry = perDay.get(dateStr);
    if (!entry) continue;
    const sum = entry.taken + entry.skipped;
    if (sum <= 0) continue;
    const rate = Math.round((entry.taken / sum) * 100);
    rateByDate.set(dateStr, rate);
    dailyBreakdown.push({
      dateStr,
      label: formatFullDayLabel(dateStr),
      value: rate,
      valueLabel: `${rate}%`,
      detail: `${entry.taken} taken · ${entry.skipped} skipped`,
    });
  }

  const recordedDays = dailyBreakdown.length;
  const hasEnoughData = totalOutcomes > 0;
  const { bestDay, worstDay } = pickBestAndWorst(dailyBreakdown);

  return {
    id: 'medications',
    title: 'Medication Adherence',
    subtitle: hasEnoughData
      ? `${totalTaken} taken of ${totalOutcomes} logged`
      : NOT_ENOUGH_DATA_MESSAGE,
    valueLabel: hasEnoughData ? `${adherenceRate}%` : '—',
    unit: 'adherence',
    total: totalTaken,
    average: adherenceRate,
    recordedDays,
    hasEnoughData,
    emptyMessage: NOT_ENOUGH_DATA_MESSAGE,
    chartType: 'line',
    points: aggregateByRange(range, dates, rateByDate, todayStr, 'average'),
    dailyBreakdown,
    bestDay,
    worstDay,
  };
}

export function buildFocusMetric(
  pomodoroLogs: PomodoroSession[],
  range: AnalyticsRange,
  todayStr: string = formatLocalDate()
): AnalyticsMetricResult {
  const dates = getDateWindow(range, todayStr);
  const dateSet = new Set(dates);
  const minutesByDate = new Map<string, number>();
  const sessionsByDate = new Map<string, number>();

  for (const session of pomodoroLogs) {
    if (session.mode !== 'work') continue;
    const dateKey = extractLocalDateKey(session.completedAt);
    if (!dateKey || !dateSet.has(dateKey)) continue;
    const mins = Number.isFinite(session.durationMinutes) ? Math.max(0, Math.round(session.durationMinutes)) : 0;
    if (mins <= 0) continue;
    minutesByDate.set(dateKey, (minutesByDate.get(dateKey) ?? 0) + mins);
    sessionsByDate.set(dateKey, (sessionsByDate.get(dateKey) ?? 0) + 1);
  }

  const dailyBreakdown: AnalyticsDayRecord[] = dates
    .filter(dateStr => minutesByDate.has(dateStr))
    .map(dateStr => {
      const value = minutesByDate.get(dateStr) ?? 0;
      const count = sessionsByDate.get(dateStr) ?? 0;
      return {
        dateStr,
        label: formatFullDayLabel(dateStr),
        value,
        valueLabel: `${value} min`,
        detail: `${count} ${count === 1 ? 'session' : 'sessions'}`,
      };
    });

  const total = dailyBreakdown.reduce((sum, r) => sum + r.value, 0);
  const recordedDays = dailyBreakdown.length;
  const hasEnoughData = recordedDays > 0 && total > 0;
  const average = hasEnoughData ? Math.round(total / recordedDays) : 0;
  const { bestDay, worstDay } = pickBestAndWorst(dailyBreakdown);

  return {
    id: 'focus',
    title: 'Focus Minutes',
    subtitle: hasEnoughData
      ? `Avg ${average} min on active days`
      : NOT_ENOUGH_DATA_MESSAGE,
    valueLabel: hasEnoughData ? `${total}` : '—',
    unit: 'min',
    total,
    average,
    recordedDays,
    hasEnoughData,
    emptyMessage: NOT_ENOUGH_DATA_MESSAGE,
    chartType: 'bar',
    points: aggregateByRange(range, dates, minutesByDate, todayStr, 'sum'),
    dailyBreakdown,
    bestDay,
    worstDay,
  };
}

export function buildBillsMetric(
  bills: Bill[],
  range: AnalyticsRange,
  formatAmount: (amount: number) => string,
  todayStr: string = formatLocalDate()
): AnalyticsMetricResult {
  const dates = getDateWindow(range, todayStr);
  const dateSet = new Set(dates);
  const amountByDate = new Map<string, number>();
  const countByDate = new Map<string, number>();

  for (const bill of bills) {
    if (bill.archived) continue;
    const history = Array.isArray(bill.paymentHistory) ? bill.paymentHistory : [];
    const seenDates = new Set<string>();

    for (const payment of history) {
      const dateKey = extractLocalDateKey(payment.paidAt);
      if (!dateKey || !dateSet.has(dateKey)) continue;
      const amt = Number.isFinite(payment.amount) ? Math.max(0, payment.amount) : 0;
      if (amt <= 0) continue;
      seenDates.add(dateKey);
      amountByDate.set(dateKey, (amountByDate.get(dateKey) ?? 0) + amt);
      countByDate.set(dateKey, (countByDate.get(dateKey) ?? 0) + 1);
    }

    // Fall back to paidDate only when no paymentHistory entry was recorded for this bill on that day
    if (bill.isPaid && bill.paidDate) {
      const dateKey = extractLocalDateKey(bill.paidDate);
      if (dateKey && dateSet.has(dateKey) && !seenDates.has(dateKey)) {
        const amt = Number.isFinite(bill.amount) ? Math.max(0, bill.amount) : 0;
        if (amt > 0) {
          amountByDate.set(dateKey, (amountByDate.get(dateKey) ?? 0) + amt);
          countByDate.set(dateKey, (countByDate.get(dateKey) ?? 0) + 1);
        }
      }
    }
  }

  const dailyBreakdown: AnalyticsDayRecord[] = dates
    .filter(dateStr => amountByDate.has(dateStr))
    .map(dateStr => {
      const value = Math.round((amountByDate.get(dateStr) ?? 0) * 100) / 100;
      const count = countByDate.get(dateStr) ?? 0;
      return {
        dateStr,
        label: formatFullDayLabel(dateStr),
        value,
        valueLabel: formatAmount(value),
        detail: `${count} ${count === 1 ? 'bill' : 'bills'} paid`,
      };
    });

  const total = Math.round(dailyBreakdown.reduce((sum, r) => sum + r.value, 0) * 100) / 100;
  const recordedDays = dailyBreakdown.length;
  const hasEnoughData = recordedDays > 0 && total > 0;
  const average = hasEnoughData ? Math.round((total / recordedDays) * 100) / 100 : 0;
  const { bestDay, worstDay } = pickBestAndWorst(dailyBreakdown);

  return {
    id: 'bills',
    title: 'Bills Paid',
    subtitle: hasEnoughData
      ? `${recordedDays} payment ${recordedDays === 1 ? 'day' : 'days'} recorded`
      : NOT_ENOUGH_DATA_MESSAGE,
    valueLabel: hasEnoughData ? formatAmount(total) : '—',
    unit: 'paid',
    total,
    average,
    recordedDays,
    hasEnoughData,
    emptyMessage: NOT_ENOUGH_DATA_MESSAGE,
    chartType: 'bar',
    points: aggregateByRange(range, dates, amountByDate, todayStr, 'sum'),
    dailyBreakdown,
    bestDay,
    worstDay,
  };
}

export function buildHydrationMetric(
  hydration: HydrationState | undefined,
  hydrationHistory: HydrationHistoryMap,
  range: AnalyticsRange,
  todayStr: string = formatLocalDate()
): AnalyticsMetricResult {
  const isLitre = (hydration?.preferredUnit || '').toLowerCase().includes('l');
  const todayTotalMl = Math.max(
    0,
    Math.round((hydration?.todayLogs || []).reduce((sum, log) => sum + (log?.amountMl || 0), 0))
  );

  const dates = getDateWindow(range, todayStr);
  const mlByDate = new Map<string, number>();
  let priorHistoryDays = 0;

  for (const dateStr of dates) {
    if (dateStr === todayStr) {
      if (todayTotalMl > 0) {
        mlByDate.set(dateStr, todayTotalMl);
      } else if (typeof hydrationHistory[dateStr] === 'number' && hydrationHistory[dateStr] >= 0) {
        mlByDate.set(dateStr, Math.round(hydrationHistory[dateStr]));
      }
    } else if (typeof hydrationHistory[dateStr] === 'number' && hydrationHistory[dateStr] >= 0) {
      mlByDate.set(dateStr, Math.round(hydrationHistory[dateStr]));
      priorHistoryDays += 1;
    }
  }

  const dailyBreakdown: AnalyticsDayRecord[] = dates
    .filter(dateStr => mlByDate.has(dateStr))
    .map(dateStr => {
      const value = mlByDate.get(dateStr) ?? 0;
      const targetMl = hydration?.targetMl || 3000;
      const detail = targetMl > 0 ? `${Math.round((value / targetMl) * 100)}% of daily target` : undefined;
      return {
        dateStr,
        label: formatFullDayLabel(dateStr),
        value,
        valueLabel: formatWaterAmount(value, isLitre),
        detail,
      };
    });

  const total = dailyBreakdown.reduce((sum, r) => sum + r.value, 0);
  const recordedDays = dailyBreakdown.length;
  // Require real recorded history before today so day-one water totals don't masquerade as a trend
  const hasEnoughData = priorHistoryDays >= 1;
  const average = recordedDays > 0 ? Math.round(total / recordedDays) : 0;
  const { bestDay, worstDay } = pickBestAndWorst(dailyBreakdown);

  const subtitle = hasEnoughData
    ? `Avg ${formatWaterAmount(average, isLitre)}/day across ${recordedDays} ${recordedDays === 1 ? 'day' : 'days'}`
    : todayTotalMl > 0
      ? `Today: ${formatWaterAmount(todayTotalMl, isLitre)} · ${NOT_ENOUGH_DATA_MESSAGE}`
      : NOT_ENOUGH_DATA_MESSAGE;

  return {
    id: 'hydration',
    title: 'Hydration',
    subtitle,
    valueLabel: hasEnoughData ? formatWaterAmount(average, isLitre) : '—',
    unit: isLitre ? 'avg/day' : 'ml avg',
    total,
    average,
    recordedDays,
    hasEnoughData,
    emptyMessage: NOT_ENOUGH_DATA_MESSAGE,
    chartType: 'bar',
    points: aggregateByRange(range, dates, mlByDate, todayStr, 'average'),
    dailyBreakdown,
    bestDay,
    worstDay,
  };
}
