import {
  Bill,
  DoseLog,
  Goal,
  Habit,
  HydrationState,
  InboxItem,
  Medication,
  Routine,
  RoutineItem,
  ScheduleItem,
  TaskItem,
} from '../types';
import { SEED_BASELINE_ISO } from './initialData';
import {
  SAMPLE_BILLS,
  SAMPLE_DOSE_LOGS,
  SAMPLE_GOALS,
  SAMPLE_HABITS,
  SAMPLE_HYDRATION_LOGS,
  SAMPLE_INBOX_ITEMS,
  SAMPLE_MEDICATIONS,
  SAMPLE_ROUTINE_ITEMS,
  SAMPLE_SCHEDULE_ITEMS,
  SAMPLE_SEED_IDS,
  SAMPLE_TASKS,
} from './sampleData';

export type SampleCategoryKey =
  | 'tasks'
  | 'habits'
  | 'routineItems'
  | 'meds'
  | 'goals'
  | 'bills'
  | 'inbox'
  | 'schedule'
  | 'logs';

export interface DetectedSampleItem {
  id: string;
  category: SampleCategoryKey;
  title: string;
  hasActivity: boolean;
  activityReason?: string;
  preChecked: boolean;
  /** Used to route deletion to the right AppContext deleter */
  source:
    | 'task'
    | 'habit'
    | 'routineItem'
    | 'medication'
    | 'goal'
    | 'bill'
    | 'inbox'
    | 'schedule'
    | 'doseLog'
    | 'hydrationLog';
  routineId?: string;
}

export interface SampleDataScanInput {
  tasks: TaskItem[];
  habits: Habit[];
  routines: Routine[];
  medications: Medication[];
  doseLogs: DoseLog[];
  hydration: HydrationState;
  goals: Goal[];
  bills: Bill[];
  inboxItems: InboxItem[];
  scheduleItems: ScheduleItem[];
}

export interface SampleDataScanResult {
  items: DetectedSampleItem[];
  countsByCategory: Record<SampleCategoryKey, number>;
  untouchedCount: number;
  withActivityCount: number;
  totalCount: number;
}

const TASK_SEED_MAP = new Map<string, TaskItem>(SAMPLE_TASKS.map(t => [t.id, t]));
const HABIT_SEED_MAP = new Map<string, Habit>(SAMPLE_HABITS.map(h => [h.id, h]));
const ROUTINE_ITEM_SEED_MAP = new Map<string, RoutineItem & { routineId: string; routineName: string }>(
  SAMPLE_ROUTINE_ITEMS.map(ri => [ri.id, ri])
);
const MED_SEED_MAP = new Map<string, Medication>(SAMPLE_MEDICATIONS.map(m => [m.id, m]));
const GOAL_SEED_MAP = new Map<string, Goal>(SAMPLE_GOALS.map(g => [g.id, g]));
const BILL_SEED_MAP = new Map<string, Bill>(SAMPLE_BILLS.map(b => [b.id, b]));
const INBOX_SEED_MAP = new Map<string, InboxItem>(SAMPLE_INBOX_ITEMS.map(i => [i.id, i]));
const SCHEDULE_SEED_MAP = new Map<string, ScheduleItem>(SAMPLE_SCHEDULE_ITEMS.map(s => [s.id, s]));
const DOSE_LOG_SEED_MAP = new Map<string, DoseLog>(SAMPLE_DOSE_LOGS.map(l => [l.id, l]));
const HYDRATION_LOG_SEED_MAP = new Map(SAMPLE_HYDRATION_LOGS.map(l => [l.id, l]));

function normStr(val?: string | null): string {
  return (val || '').trim();
}

function hasPostSeedUpdatedAt(updatedAt?: string): boolean {
  if (!updatedAt) return false;
  return updatedAt !== SEED_BASELINE_ISO;
}

function getTrueCount(history?: Record<string, boolean>): number {
  if (!history || typeof history !== 'object') return 0;
  return Object.values(history).filter(Boolean).length;
}

function getDateSpanDays(history?: Record<string, boolean>): number {
  if (!history || typeof history !== 'object') return 0;
  const dates = Object.keys(history).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort();
  if (dates.length <= 1) return 0;
  const first = Date.parse(`${dates[0]}T00:00:00Z`);
  const last = Date.parse(`${dates[dates.length - 1]}T00:00:00Z`);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return 0;
  return Math.round((last - first) / 86400000);
}

function detectTaskActivity(task: TaskItem, seed: TaskItem): string | undefined {
  if (hasPostSeedUpdatedAt(task.updatedAt)) return 'Edited';
  if (Boolean(task.completed) !== Boolean(seed.completed)) return 'Completion changed';
  if (task.archived || task.status === 'archived') return 'Archived';
  if (normStr(task.title) !== normStr(seed.title)) return 'Title edited';
  if (normStr(task.notes) !== normStr(seed.notes)) return 'Notes edited';
  if (task.priority !== seed.priority || task.quadrant !== seed.quadrant) return 'Priority/quadrant changed';
  if (normStr(task.dueTime) !== normStr(seed.dueTime)) return 'Time edited';
  if (normStr(task.location) !== normStr(seed.location)) return 'Location edited';
  if ((task.completedPomodoros || 0) !== (seed.completedPomodoros || 0)) return 'Focus sessions logged';
  if (task.goalId && task.goalId !== seed.goalId && !SAMPLE_SEED_IDS.has(task.goalId)) {
    return 'Linked to your goal';
  }
  const liveSubs = task.subtasks || [];
  const seedSubs = seed.subtasks || [];
  if (liveSubs.length !== seedSubs.length) return 'Subtasks edited';
  for (let i = 0; i < seedSubs.length; i++) {
    if (
      normStr(liveSubs[i]?.title) !== normStr(seedSubs[i]?.title) ||
      Boolean(liveSubs[i]?.completed) !== Boolean(seedSubs[i]?.completed)
    ) {
      return 'Subtasks updated';
    }
  }
  return undefined;
}

function detectHabitActivity(habit: Habit, seed: Habit): string | undefined {
  if (hasPostSeedUpdatedAt(habit.updatedAt)) return 'Edited';
  if (habit.archived) return 'Archived';
  if (normStr(habit.name) !== normStr(seed.name)) return 'Name edited';
  if (normStr(habit.notes) !== normStr(seed.notes)) return 'Notes edited';
  if (habit.frequency !== seed.frequency) return 'Schedule edited';
  if (normStr(habit.reminderTime) !== normStr(seed.reminderTime)) return 'Reminder edited';
  if ((habit.subSteps?.length || 0) > 0) return 'Steps added';
  if (habit.goalId && !SAMPLE_SEED_IDS.has(habit.goalId)) return 'Linked to your goal';

  const history = habit.completionHistory || {};
  const keyCount = Object.keys(history).length;
  const liveTrueCount = getTrueCount(history);
  const seedTrueCount = getTrueCount(seed.completionHistory);
  if (keyCount > 7 || getDateSpanDays(history) > 6 || liveTrueCount !== seedTrueCount) {
    return 'Check-ins logged';
  }

  if (habit.id === 'hab_1') {
    // Allow default synced counter (0, undefined, or 1250ml from sample hyd_1..3)
    const cv = habit.counterValue;
    if (typeof cv === 'number' && cv !== 0 && cv !== 1250) {
      return 'Progress logged';
    }
  } else if ((habit.counterValue || 0) !== (seed.counterValue || 0)) {
    return 'Progress logged';
  }

  return undefined;
}

function detectRoutineHabitActivity(
  habit: Habit,
  seed: RoutineItem & { routineId: string; routineName: string }
): string | undefined {
  if (hasPostSeedUpdatedAt(habit.updatedAt)) return 'Edited';
  if (habit.archived) return 'Archived';
  if (normStr(habit.name) !== normStr(seed.title)) return 'Name edited';
  if (normStr(habit.notes) !== normStr(seed.notes)) return 'Notes edited';
  if (normStr(habit.reminderTime) !== normStr(seed.scheduledTime)) return 'Time edited';
  if ((habit.subSteps?.length || 0) > 0) return 'Steps added';

  const history = habit.completionHistory || {};
  const expectedTrue = seed.completed ? 1 : 0;
  if (getTrueCount(history) !== expectedTrue || Object.keys(history).length > expectedTrue) {
    return 'Check-ins logged';
  }
  return undefined;
}

function detectUnmergedRoutineItemActivity(item: RoutineItem, seed: RoutineItem): string | undefined {
  if (item.archived) return 'Archived';
  if (normStr(item.title) !== normStr(seed.title)) return 'Name edited';
  if (normStr(item.notes) !== normStr(seed.notes)) return 'Notes edited';
  if (normStr(item.scheduledTime) !== normStr(seed.scheduledTime)) return 'Time edited';
  if ((item.subSteps?.length || 0) > 0) return 'Steps added';
  if (Boolean(item.completed) !== Boolean(seed.completed)) return 'Completion changed';
  const expectedTrue = seed.completed ? 1 : 0;
  if (item.completionHistory && getTrueCount(item.completionHistory) !== expectedTrue) {
    return 'Check-ins logged';
  }
  return undefined;
}

function detectMedicationActivity(
  med: Medication,
  seed: Medication,
  doseLogs: DoseLog[]
): string | undefined {
  if (hasPostSeedUpdatedAt(med.updatedAt)) return 'Edited';
  if (med.archived) return 'Archived';
  if (med.active !== seed.active) return 'Status changed';
  if (normStr(med.name) !== normStr(seed.name)) return 'Name edited';
  if (normStr(med.dosage) !== normStr(seed.dosage)) return 'Dosage edited';
  if (normStr(med.instructions) !== normStr(seed.instructions)) return 'Instructions edited';
  if (med.frequency !== seed.frequency) return 'Frequency edited';
  if (med.totalPills !== seed.totalPills || med.remainingPills !== seed.remainingPills) {
    return 'Supply / doses updated';
  }
  if (med.refillThreshold !== seed.refillThreshold) return 'Refill threshold edited';
  if (med.endDate) return 'End date added';

  const liveScheds = med.schedules || [];
  const seedScheds = seed.schedules || [];
  if (
    liveScheds.length !== seedScheds.length ||
    liveScheds.some((s, i) => s.time !== seedScheds[i]?.time || normStr(s.label) !== normStr(seedScheds[i]?.label))
  ) {
    return 'Schedule edited';
  }

  const hasUserDoseLog = doseLogs.some(l => l.medicationId === med.id && !SAMPLE_SEED_IDS.has(l.id));
  if (hasUserDoseLog) return 'Doses logged';

  return undefined;
}

function detectGoalActivity(goal: Goal, seed: Goal, input: SampleDataScanInput): string | undefined {
  if (hasPostSeedUpdatedAt(goal.updatedAt)) return 'Edited';
  if (goal.archived) return 'Archived';
  if (normStr(goal.title) !== normStr(seed.title)) return 'Title edited';
  if (normStr(goal.description) !== normStr(seed.description)) return 'Description edited';
  if (normStr(goal.targetDate) !== normStr(seed.targetDate)) return 'Target date edited';
  if (goal.progress !== seed.progress || goal.status !== seed.status) return 'Progress updated';
  if ((goal.milestones?.length || 0) > 0) return 'Milestones added';

  const hasUserLink =
    input.tasks.some(t => t.goalId === goal.id && !SAMPLE_SEED_IDS.has(t.id)) ||
    input.habits.some(h => h.goalId === goal.id && !SAMPLE_SEED_IDS.has(h.id)) ||
    input.scheduleItems.some(s => s.goalId === goal.id && !SAMPLE_SEED_IDS.has(s.id));
  if (hasUserLink) return 'Linked to your items';

  return undefined;
}

function detectBillActivity(bill: Bill, seed: Bill): string | undefined {
  if (hasPostSeedUpdatedAt(bill.updatedAt)) return 'Edited';
  if (bill.archived) return 'Archived';
  if (Boolean(bill.isPaid) !== Boolean(seed.isPaid)) return 'Payment status changed';
  if (normStr(bill.title) !== normStr(seed.title)) return 'Title edited';
  if (bill.amount !== seed.amount) return 'Amount edited';
  if (normStr(bill.dueDate) !== normStr(seed.dueDate)) return 'Due date edited';
  if (bill.recurring !== seed.recurring || Boolean(bill.autoPay) !== Boolean(seed.autoPay)) {
    return 'Billing settings edited';
  }
  if (normStr(bill.notes) !== normStr(seed.notes)) return 'Notes edited';
  const liveHistory = bill.paymentHistory || [];
  const seedHistory = seed.paymentHistory || [];
  if (
    liveHistory.length !== seedHistory.length ||
    liveHistory.some((p, idx) => p.id !== seedHistory[idx]?.id || p.amount !== seedHistory[idx]?.amount)
  ) {
    return 'Payments recorded';
  }
  return undefined;
}

function detectInboxActivity(item: InboxItem, seed: InboxItem): string | undefined {
  if (hasPostSeedUpdatedAt(item.updatedAt)) return 'Edited';
  if (item.isCompleted) return 'Completed';
  if (normStr(item.title) !== normStr(seed.title)) return 'Title edited';
  if (normStr(item.details) !== normStr(seed.details)) return 'Details edited';
  if (item.priority !== seed.priority || normStr(item.contextTag) !== normStr(seed.contextTag)) {
    return 'Metadata edited';
  }
  return undefined;
}

function detectScheduleActivity(item: ScheduleItem, seed: ScheduleItem): string | undefined {
  if (hasPostSeedUpdatedAt(item.updatedAt)) return 'Edited';
  if (Boolean(item.completed) !== Boolean(seed.completed)) return 'Completion changed';
  if (normStr(item.title) !== normStr(seed.title)) return 'Title edited';
  if (item.startTime !== seed.startTime || item.endTime !== seed.endTime) return 'Time edited';
  if (item.category !== seed.category || item.priority !== seed.priority) return 'Details edited';
  if (normStr(item.notes) !== normStr(seed.notes)) return 'Notes edited';
  if (item.taskId && !SAMPLE_SEED_IDS.has(item.taskId)) return 'Linked to your task';
  if (item.goalId && item.goalId !== seed.goalId && !SAMPLE_SEED_IDS.has(item.goalId)) {
    return 'Linked to your goal';
  }
  return undefined;
}

export function scanSampleData(input: SampleDataScanInput): SampleDataScanResult {
  const items: DetectedSampleItem[] = [];

  for (const task of input.tasks || []) {
    if (!task?.id || !SAMPLE_SEED_IDS.has(task.id)) continue;
    const seed = TASK_SEED_MAP.get(task.id);
    if (!seed) continue;
    const reason = detectTaskActivity(task, seed);
    items.push({
      id: task.id,
      category: 'tasks',
      title: task.title || seed.title,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'task',
    });
  }

  for (const habit of input.habits || []) {
    if (!habit?.id || !SAMPLE_SEED_IDS.has(habit.id)) continue;
    const seedHabit = HABIT_SEED_MAP.get(habit.id);
    if (seedHabit) {
      const reason = detectHabitActivity(habit, seedHabit);
      items.push({
        id: habit.id,
        category: 'habits',
        title: habit.name || seedHabit.name,
        hasActivity: Boolean(reason),
        activityReason: reason,
        preChecked: !reason,
        source: 'habit',
      });
      continue;
    }
    const seedRoutineItem = ROUTINE_ITEM_SEED_MAP.get(habit.id);
    if (seedRoutineItem) {
      const reason = detectRoutineHabitActivity(habit, seedRoutineItem);
      items.push({
        id: habit.id,
        category: 'routineItems',
        title: habit.name || seedRoutineItem.title,
        hasActivity: Boolean(reason),
        activityReason: reason,
        preChecked: !reason,
        source: 'habit',
      });
    }
  }

  for (const routine of input.routines || []) {
    for (const rItem of routine?.items || []) {
      if (!rItem?.id || !SAMPLE_SEED_IDS.has(rItem.id)) continue;
      const seedRoutineItem = ROUTINE_ITEM_SEED_MAP.get(rItem.id);
      if (!seedRoutineItem) continue;
      // Avoid double-listing if also present in merged habits
      if (items.some(x => x.id === rItem.id && x.category === 'routineItems')) continue;
      const reason = detectUnmergedRoutineItemActivity(rItem, seedRoutineItem);
      items.push({
        id: rItem.id,
        category: 'routineItems',
        title: rItem.title || seedRoutineItem.title,
        hasActivity: Boolean(reason),
        activityReason: reason,
        preChecked: !reason,
        source: 'routineItem',
        routineId: routine.id,
      });
    }
  }

  for (const med of input.medications || []) {
    if (!med?.id || !SAMPLE_SEED_IDS.has(med.id)) continue;
    const seed = MED_SEED_MAP.get(med.id);
    if (!seed) continue;
    const reason = detectMedicationActivity(med, seed, input.doseLogs || []);
    items.push({
      id: med.id,
      category: 'meds',
      title: med.name || seed.name,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'medication',
    });
  }

  for (const goal of input.goals || []) {
    if (!goal?.id || !SAMPLE_SEED_IDS.has(goal.id)) continue;
    const seed = GOAL_SEED_MAP.get(goal.id);
    if (!seed) continue;
    const reason = detectGoalActivity(goal, seed, input);
    items.push({
      id: goal.id,
      category: 'goals',
      title: goal.title || seed.title,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'goal',
    });
  }

  for (const bill of input.bills || []) {
    if (!bill?.id || !SAMPLE_SEED_IDS.has(bill.id)) continue;
    const seed = BILL_SEED_MAP.get(bill.id);
    if (!seed) continue;
    const reason = detectBillActivity(bill, seed);
    items.push({
      id: bill.id,
      category: 'bills',
      title: bill.title || seed.title,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'bill',
    });
  }

  for (const inbox of input.inboxItems || []) {
    if (!inbox?.id || !SAMPLE_SEED_IDS.has(inbox.id)) continue;
    const seed = INBOX_SEED_MAP.get(inbox.id);
    if (!seed) continue;
    const reason = detectInboxActivity(inbox, seed);
    items.push({
      id: inbox.id,
      category: 'inbox',
      title: inbox.title || seed.title,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'inbox',
    });
  }

  for (const sched of input.scheduleItems || []) {
    if (!sched?.id || !SAMPLE_SEED_IDS.has(sched.id)) continue;
    const seed = SCHEDULE_SEED_MAP.get(sched.id);
    if (!seed) continue;
    const reason = detectScheduleActivity(sched, seed);
    items.push({
      id: sched.id,
      category: 'schedule',
      title: sched.title || seed.title,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'schedule',
    });
  }

  for (const log of input.doseLogs || []) {
    if (!log?.id || !SAMPLE_SEED_IDS.has(log.id)) continue;
    const seed = DOSE_LOG_SEED_MAP.get(log.id);
    if (!seed) continue;
    let reason: string | undefined;
    if (hasPostSeedUpdatedAt(log.updatedAt)) reason = 'Edited';
    else if (log.status !== seed.status || log.scheduledTime !== seed.scheduledTime || normStr(log.notes)) {
      reason = 'Log updated';
    }
    items.push({
      id: log.id,
      category: 'logs',
      title: `Dose log: ${log.medicationName || seed.medicationName} (${log.scheduledTime})`,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'doseLog',
    });
  }

  for (const hLog of input.hydration?.todayLogs || []) {
    if (!hLog?.id || !SAMPLE_SEED_IDS.has(hLog.id)) continue;
    const seed = HYDRATION_LOG_SEED_MAP.get(hLog.id);
    if (!seed) continue;
    let reason: string | undefined;
    if (hLog.amountMl !== seed.amountMl || hLog.timestamp !== seed.timestamp) {
      reason = 'Edited';
    }
    items.push({
      id: hLog.id,
      category: 'logs',
      title: `Hydration log: ${hLog.amountMl} ml at ${hLog.timestamp}`,
      hasActivity: Boolean(reason),
      activityReason: reason,
      preChecked: !reason,
      source: 'hydrationLog',
    });
  }

  const countsByCategory: Record<SampleCategoryKey, number> = {
    tasks: 0,
    habits: 0,
    routineItems: 0,
    meds: 0,
    goals: 0,
    bills: 0,
    inbox: 0,
    schedule: 0,
    logs: 0,
  };

  let untouchedCount = 0;
  let withActivityCount = 0;
  for (const it of items) {
    countsByCategory[it.category] += 1;
    if (it.hasActivity) withActivityCount += 1;
    else untouchedCount += 1;
  }

  return {
    items,
    countsByCategory,
    untouchedCount,
    withActivityCount,
    totalCount: items.length,
  };
}
