import { Bill, Habit, Medication, TaskItem } from '../../types';
import { formatLocalDate } from '../../utils/date';
import { initialHydration } from '../../utils/initialData';

export interface LargePerfDataset {
  tasks: TaskItem[];
  habits: Habit[];
  medications: Medication[];
  bills: Bill[];
}

const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#e11d48', '#06b6d4', '#8b5cf6'];
const QUADRANTS = [
  'urgent_important',
  'not_urgent_important',
  'urgent_not_important',
  'not_urgent_not_important',
] as const;

export function buildLargePerfDataset(anchorDate: Date = new Date()): LargePerfDataset {
  const todayStr = formatLocalDate(anchorDate);
  const yesterday = new Date(anchorDate);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = formatLocalDate(yesterday);
  const tomorrow = new Date(anchorDate);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = formatLocalDate(tomorrow);

  // Precompute 365 date keys for habit 1-year completion history
  const yearKeys: string[] = [];
  for (let d = 0; d < 365; d++) {
    const dt = new Date(anchorDate);
    dt.setDate(dt.getDate() - d);
    yearKeys.push(formatLocalDate(dt));
  }

  // 500 Tasks (200 due today so TaskManager's default Today view exercises a large list)
  const tasks: TaskItem[] = Array.from({ length: 500 }, (_, i) => {
    const isCompleted = i >= 450;
    const dueDate =
      i < 200
        ? todayStr
        : i < 300
        ? yesterdayStr
        : i < 450
        ? tomorrowStr
        : todayStr;
    return {
      id: `perf_task_${i}`,
      title: `Perf Task #${i + 1} - Actionable Item`,
      priority: i % 3 === 0 ? 'high' : i % 3 === 1 ? 'medium' : 'low',
      status: isCompleted ? 'done' : 'todo',
      quadrant: QUADRANTS[i % QUADRANTS.length],
      dueDate,
      dueTime: i % 4 === 0 ? '18:00' : undefined,
      completed: isCompleted,
      completedAt: isCompleted ? anchorDate.toISOString() : undefined,
      subtasks: i % 5 === 0 ? [{ id: `sub_${i}_1`, title: 'Step 1', completed: false }] : [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none',
      tags: i % 2 === 0 ? ['work'] : ['personal'],
      isStarred: i % 10 === 0,
      order: i,
      createdAt: anchorDate.toISOString(),
    };
  });

  // 60 Habits each with 365 days (1 year) of completionHistory
  const habits: Habit[] = Array.from({ length: 60 }, (_, i) => {
    const completionHistory: Record<string, boolean> = {};
    for (let d = 1; d < 365; d++) {
      if ((i + d) % 3 !== 0) {
        completionHistory[yearKeys[d]] = true;
      }
    }
    return {
      id: `perf_hab_${i}`,
      name: `Perf Habit #${i + 1}`,
      icon: '🔥',
      category: 'health',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      targetTimeOfDay: i % 3 === 0 ? 'morning' : i % 3 === 1 ? 'afternoon' : 'evening',
      currentStreak: 12 + (i % 20),
      bestStreak: 45,
      completionHistory,
      color: COLORS[i % COLORS.length],
      createdAt: yearKeys[364],
      tags: [i % 2 === 0 ? 'health' : 'mindset'],
      habitType: 'boolean',
      order: i,
    };
  });

  // 40 Medications
  const medications: Medication[] = Array.from({ length: 40 }, (_, i) => ({
    id: `perf_med_${i}`,
    name: `Perf Med #${i + 1}`,
    dosage: '500 mg (1 Tablet)',
    instructions: 'With water',
    frequency: 'daily',
    schedules: [
      {
        time: `${String(7 + (i % 12)).padStart(2, '0')}:00`,
        label: 'Morning Dose',
        reminderType: 'notification',
      },
    ],
    color: COLORS[i % COLORS.length],
    iconType: 'pill',
    totalPills: 60,
    remainingPills: 45,
    refillThreshold: 5,
    startDate: yearKeys[30],
    active: true,
    reminderType: 'notification',
  }));

  // 200 Bills
  const categories = [
    'credit_card',
    'electricity',
    'water',
    'rent',
    'internet',
    'subscription',
    'insurance',
    'other',
  ] as const;

  const bills: Bill[] = Array.from({ length: 200 }, (_, i) => {
    const isPaid = i >= 160;
    const dueDate = i < 40 ? yesterdayStr : i < 120 ? todayStr : tomorrowStr;
    return {
      id: `perf_bill_${i}`,
      title: `Perf Bill #${i + 1}`,
      category: categories[i % categories.length],
      amount: 500 + (i % 20) * 150,
      currency: '₹',
      dueDate,
      recurring: 'monthly',
      autoPay: i % 4 === 0,
      isPaid,
      status: isPaid ? 'paid' : dueDate < todayStr ? 'overdue' : 'unpaid',
      reminderDaysBefore: 3,
      reminderType: 'notification',
      paymentHistory: [],
      color: COLORS[i % COLORS.length],
    };
  });

  return { tasks, habits, medications, bills };
}

export function seedLargePerfStorage(dataset: LargePerfDataset): void {
  localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(dataset.tasks));
  localStorage.setItem('jivanos_state_v1_habits', JSON.stringify(dataset.habits));
  localStorage.setItem('jivanos_state_v1_meds', JSON.stringify(dataset.medications));
  localStorage.setItem('jivanos_state_v1_doselogs', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(dataset.bills));
  localStorage.setItem('jivanos_state_v1_routines', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_goals', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_inbox', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify([]));
  localStorage.setItem('jivanos_state_v1_hydration', JSON.stringify(initialHydration));
  localStorage.setItem('jivanos_state_v1_routines_merged_to_habits_v1', 'true');
  localStorage.setItem('jivanos_onboarding_dismissed_v1', 'true');
}
