import { Bill, Habit, Medication, ScheduleItem, TaskItem } from '../../types';
import { formatLocalDate } from '../../utils/date';
import { initialHydration } from '../../utils/initialData';

export interface HotfixN22Dataset {
  tasks: TaskItem[];
  scheduleItems: ScheduleItem[];
  habits: Habit[];
  bills: Bill[];
  medications: Medication[];
}

/** Deterministic seeded PRNG (Mulberry32) */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const QUADRANTS = [
  'urgent_important',
  'not_urgent_important',
  'urgent_not_important',
  'not_urgent_not_important',
] as const;

const TAG_POOL = ['work', 'personal', 'health', 'finance', 'learning', 'errands', 'deepwork'];
const PRIORITIES = ['high', 'medium', 'low'] as const;
const RECURRENCES = ['none', 'none', 'none', 'daily', 'weekly', 'monthly'] as const;
const REPEAT_TYPES = ['none', 'none', 'daily', 'weekdays', 'weekly', 'biweekly', 'monthly'] as const;
const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#e11d48', '#06b6d4', '#8b5cf6'];
const WORDS = [
  'quarterly', 'roadmap', 'café', 'résumé', 'budget', 'sprint', 'clinic', 'review',
  'groceries', 'backup', 'report', 'meeting', 'architecture', 'design', 'invoice', 'cleanup',
  'follow-up', 'research', 'refactor', 'migration', 'deployment', 'audit', 'planning', 'notes',
];

export const N22_FROZEN_ANCHOR = new Date(2026, 11, 29, 9, 0, 0);

export function buildHotfixN22Dataset(
  anchorDate: Date = N22_FROZEN_ANCHOR,
  seed: number = 220022
): HotfixN22Dataset {
  const rand = mulberry32(seed);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];

  const dayOffsets = new Map<number, string>();
  const getDayKey = (offset: number): string => {
    const hit = dayOffsets.get(offset);
    if (hit) return hit;
    const d = new Date(anchorDate);
    d.setDate(d.getDate() + offset);
    const key = formatLocalDate(d);
    dayOffsets.set(offset, key);
    return key;
  };

  const todayStr = getDayKey(0);
  const isoAnchor = anchorDate.toISOString();

  // 5,000 tasks (with subtasks, notes, tags, recurrence, source snapshots)
  const tasks: TaskItem[] = Array.from({ length: 5000 }, (_, i) => {
    const roll = rand();
    const isArchived = roll > 0.94;
    const isCompleted = !isArchived && roll > 0.80;
    const offset = i < 400 ? 0 : Math.floor(rand() * 30) - 5;
    const dueDate = getDayKey(offset);
    const hasSubtasks = i % 3 === 0;
    const tagA = pick(TAG_POOL);
    const tagB = rand() > 0.65 ? pick(TAG_POOL) : undefined;
    const tags = tagB && tagB !== tagA ? [tagA, tagB] : [tagA];
    const hasNote = i % 2 === 0;
    const w1 = pick(WORDS);
    const w2 = pick(WORDS);

    return {
      id: `n22_task_${i}`,
      title: `Task ${i + 1}: ${w1} ${w2}`,
      notes: hasNote ? `Details for ${w1} task #${i + 1} with context ${w2}.` : undefined,
      priority: pick(PRIORITIES),
      status: isArchived ? 'todo' : isCompleted ? 'done' : 'todo',
      quadrant: pick(QUADRANTS),
      dueDate,
      dueTime: i % 4 === 0 ? `${String(8 + (i % 10)).padStart(2, '0')}:30` : undefined,
      completed: isCompleted,
      completedAt: isCompleted ? isoAnchor : undefined,
      archived: isArchived || undefined,
      subtasks: hasSubtasks
        ? [
            { id: `n22_sub_${i}_0`, title: `Subtask check ${w1}`, completed: i % 6 === 0 },
            { id: `n22_sub_${i}_1`, title: `Subtask verify ${w2}`, completed: false },
          ]
        : [],
      estimatedPomodoros: 1 + (i % 3),
      completedPomodoros: 0,
      recurring: pick(RECURRENCES),
      tags,
      goalId: i % 10 === 0 ? `n22_goal_${i % 12}` : undefined,
      isStarred: i % 15 === 0,
      order: i,
      createdAt: isoAnchor,
      source:
        i % 25 === 0
          ? {
              v: 1,
              app: 'jivanlekh',
              kind: 'note',
              refId: `note_${i}`,
              title: `Linked Note ${w1}`,
              url: `https://jivanlekh.github.io/?note=note_${i}`,
            }
          : undefined,
    };
  });

  // 500 schedule items
  const scheduleItems: ScheduleItem[] = Array.from({ length: 500 }, (_, i) => {
    const startH = 6 + (i % 14);
    const endH = startH + 1;
    return {
      id: `n22_sched_${i}`,
      title: `Block ${i + 1}: ${pick(WORDS)}`,
      date: getDayKey(Math.floor(rand() * 20) - 5),
      startTime: `${String(startH).padStart(2, '0')}:00`,
      endTime: `${String(endH).padStart(2, '0')}:00`,
      category: i % 2 === 0 ? 'work' : 'personal',
      priority: pick(PRIORITIES),
      completed: i % 7 === 0,
      repeatType: pick(REPEAT_TYPES),
      createdAt: isoAnchor,
    };
  });

  // 200 habits with 90 days of history
  const habits: Habit[] = Array.from({ length: 200 }, (_, i) => {
    const completionHistory: Record<string, boolean> = {};
    for (let d = 1; d <= 90; d++) {
      if (rand() > 0.35) {
        completionHistory[getDayKey(-d)] = true;
      }
    }
    return {
      id: `n22_hab_${i}`,
      name: `Habit ${i + 1}: ${pick(WORDS)}`,
      icon: '🔥',
      category: 'health',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      currentStreak: i % 15,
      bestStreak: 30,
      completionHistory,
      color: pick(COLORS),
      createdAt: getDayKey(-90),
      tags: [pick(TAG_POOL)],
      habitType: 'boolean',
      order: i,
    };
  });

  // 100 bills
  const bills: Bill[] = Array.from({ length: 100 }, (_, i) => {
    const isPaid = i >= 75;
    const dueDate = getDayKey((i % 25) - 5);
    return {
      id: `n22_bill_${i}`,
      title: `Bill ${i + 1}: ${pick(WORDS)}`,
      category: 'utility' as Bill['category'],
      amount: 300 + Math.floor(rand() * 3000),
      currency: '₹',
      dueDate,
      recurring: 'monthly',
      autoPay: i % 4 === 0,
      isPaid,
      status: isPaid ? 'paid' : dueDate < todayStr ? 'overdue' : 'unpaid',
      reminderDaysBefore: 3,
      reminderType: 'notification',
      paymentHistory: [],
      color: pick(COLORS),
    };
  });

  // 50 medications
  const medications: Medication[] = Array.from({ length: 50 }, (_, i) => ({
    id: `n22_med_${i}`,
    name: `Medication ${i + 1}`,
    dosage: '500 mg',
    instructions: 'With water',
    frequency: 'daily',
    schedules: [
      {
        time: `${String(7 + (i % 12)).padStart(2, '0')}:00`,
        label: 'Daily',
        reminderType: 'notification',
      },
    ],
    color: pick(COLORS),
    iconType: 'pill',
    totalPills: 60,
    remainingPills: 30,
    refillThreshold: 5,
    startDate: getDayKey(-30),
    active: true,
    reminderType: 'notification',
  }));

  return { tasks, scheduleItems, habits, bills, medications };
}

export function seedHotfixN22Storage(dataset: HotfixN22Dataset): void {
  localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(dataset.tasks));
  localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(dataset.scheduleItems));
  localStorage.setItem('jivanos_state_v1_habits', JSON.stringify(dataset.habits));
  localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(dataset.bills));
  localStorage.setItem('jivanos_state_v1_meds', JSON.stringify(dataset.medications));
  localStorage.setItem('jivanos_state_v1_doselogs', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_routines', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_goals', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_inbox', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_hydration', JSON.stringify(initialHydration));
  localStorage.setItem('jivanos_state_v1_routines_merged_to_habits_v1', 'true');
  localStorage.setItem('jivanos_onboarding_dismissed_v1', 'true');
}
