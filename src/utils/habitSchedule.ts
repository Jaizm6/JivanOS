import { Habit, RoutineItem } from '../types';

/**
 * Checks if a habit is scheduled for a specific date (YYYY-MM-DD format).
 */
export function isHabitScheduledForDate(habit: Habit, dateStr: string): boolean {
  if (!dateStr) return true;
  if (habit.customDateTimes && habit.customDateTimes.some(cdt => cdt.date === dateStr)) {
    return true;
  }
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return true;

  const dayIndex = d.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayNamesFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const shortName = dayNamesShort[dayIndex];
  const fullName = dayNamesFull[dayIndex];
  const isWeekend = dayIndex === 0 || dayIndex === 6;
  const isWeekday = dayIndex >= 1 && dayIndex <= 5;

  const freq = habit.frequency;

  if (freq === 'daily' || habit.targetDaysPerWeek === 7) {
    return true;
  }
  if (freq === 'weekdays') {
    return isWeekday;
  }
  if (freq === 'weekends') {
    return isWeekend;
  }
  if (freq === 'custom') {
    if (habit.customDays && habit.customDays.length > 0) {
      if (habit.customDays.length >= 7) return true;
      return habit.customDays.some(cd => {
        const normalized = cd.trim().toLowerCase();
        return (
          normalized === shortName.toLowerCase() ||
          normalized === fullName.toLowerCase() ||
          normalized === shortName.toLowerCase().slice(0, 2) ||
          normalized === shortName.toLowerCase().slice(0, 3)
        );
      });
    }
    // If targetDaysPerWeek is specified as 7
    if (habit.targetDaysPerWeek && habit.targetDaysPerWeek >= 7) {
      return true;
    }
    // If custom frequency without specified customDays, return true so habits aren't hidden
    return true;
  }

  return true;
}

/**
 * Shared single source of truth for whether a routine step is due on `dateStr` (YYYY-MM-DD).
 * Used identically by both HabitsRoutineSection UI and reminderScheduler.
 */
export function isRoutineItemDueOnDate(
  item: RoutineItem,
  dateStr: string,
  linkedHabit?: Habit
): boolean {
  if (item.archived) return false;
  if (linkedHabit) {
    if (linkedHabit.archived) return false;
    return isHabitScheduledForDate(linkedHabit, dateStr);
  }
  const pseudoHabit = {
    frequency: item.frequency || 'daily',
    customDays: item.customDays,
    targetDaysPerWeek:
      !item.frequency || item.frequency === 'daily'
        ? 7
        : item.customDays?.length || 7,
  } as Habit;
  return isHabitScheduledForDate(pseudoHabit, dateStr);
}

/**
 * Returns a human-readable label for a habit's frequency schedule.
 */
export function getHabitFrequencyLabel(habit: Habit): string {
  if (habit.frequency === 'daily' || habit.targetDaysPerWeek === 7 || (habit.customDays && habit.customDays.length >= 7)) {
    return 'Daily';
  }
  if (habit.frequency === 'weekdays') {
    return 'Weekdays';
  }
  if (habit.frequency === 'weekends') {
    return 'Weekends';
  }
  if (habit.frequency === 'custom') {
    if (habit.customDays && habit.customDays.length > 0) {
      if (habit.customDays.length >= 7) return 'Daily';
      return habit.customDays.map(d => d.slice(0, 2)).join(', ');
    }
    if (habit.targetDaysPerWeek) {
      return `${habit.targetDaysPerWeek} Days/Week`;
    }
    return 'Specific Days';
  }
  return 'Daily';
}

export interface NextScheduledDayInfo {
  dayShort: string;
  daysUntil: number;
  dateStr: string;
  compactLabel: string;
}

/**
 * Finds the next scheduled date after `fromDateStr` (within the next 7 days).
 */
export function getNextScheduledDayInfo(
  habit: Habit,
  fromDateStr: string
): NextScheduledDayInfo | null {
  if (!fromDateStr) return null;
  const base = new Date(fromDateStr + 'T00:00:00');
  if (isNaN(base.getTime())) return null;

  const dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (let offset = 1; offset <= 7; offset++) {
    const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    const yyyy = candidate.getFullYear();
    const mm = String(candidate.getMonth() + 1).padStart(2, '0');
    const dd = String(candidate.getDate()).padStart(2, '0');
    const candidateStr = `${yyyy}-${mm}-${dd}`;
    if (isHabitScheduledForDate(habit, candidateStr)) {
      const dayShort = dayNamesShort[candidate.getDay()];
      return {
        dayShort,
        daysUntil: offset,
        dateStr: candidateStr,
        compactLabel: offset === 1 ? `Next ${dayShort}` : `Next ${dayShort} · ${offset}d`,
      };
    }
  }
  return null;
}

