/**
 * Deterministic seeded dataset generator for HOTFIX N+23 repeatable benchmarks.
 * Matches HOTFIX N+22 Step 0 scale:
 * - 5,000 tasks (with subtasks, notes, tags, priorities, due dates)
 * - 500 schedule items
 * - 200 habits
 * - 100 bills
 * - 50 medications
 */

export const DEFAULT_BENCH_SEED = 20261229;
export const DEFAULT_TODAY = '2026-12-29';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDaysIso(baseIso, offsetDays) {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().slice(0, 10);
}

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const TAG_POOL = ['work', 'personal', 'health', 'finance', 'errands', 'deep-work', 'reading', 'home'];
const LIST_IDS = ['inbox', 'work', 'personal', 'health', 'projects'];
const CATEGORIES = ['utilities', 'rent', 'subscriptions', 'food', 'transport', 'insurance'];
const MED_TIMES = ['08:00', '14:00', '21:00'];

export function generateBenchDataset(seed = DEFAULT_BENCH_SEED, todayKey = DEFAULT_TODAY) {
  const rand = mulberry32(seed);

  const tasks = new Array(5000);
  for (let i = 0; i < 5000; i++) {
    const bucket = i % 10;
    const isCompleted = bucket === 9;
    const dueOffset =
      bucket < 3 ? 0 : bucket < 5 ? -Math.floor(rand() * 14) - 1 : Math.floor(rand() * 30) + 1;
    const subtaskCount = i % 5 === 0 ? 3 : i % 17 === 0 ? 6 : 0;
    const subtasks = new Array(subtaskCount);
    for (let s = 0; s < subtaskCount; s++) {
      subtasks[s] = {
        id: `sub_${i}_${s}`,
        title: `Subtask ${s + 1} for task ${i}`,
        completed: s === 0 && isCompleted,
      };
    }
    const tagCount = 1 + (i % 3);
    const tags = [];
    for (let t = 0; t < tagCount; t++) {
      tags.push(TAG_POOL[(i + t * 3) % TAG_POOL.length]);
    }
    const createdAt = `${addDaysIso(todayKey, -Math.floor(rand() * 90))}T${String(i % 24).padStart(2, '0')}:15:00.000Z`;
    tasks[i] = {
      id: `task_${i}`,
      title: i === 2500 ? 'Needle Quartz Benchmark Target' : `Plan deliverable #${i} (${tags[0]})`,
      notes: i % 4 === 0 ? `Detailed context note for benchmark task ${i} with milestones and references.` : '',
      completed: isCompleted,
      status: isCompleted ? 'done' : 'todo',
      priority: PRIORITIES[i % PRIORITIES.length],
      dueDate: addDaysIso(todayKey, dueOffset),
      listId: LIST_IDS[i % LIST_IDS.length],
      tags,
      subtasks,
      createdAt,
      updatedAt: createdAt,
      order: i,
    };
  }

  const scheduleItems = new Array(500);
  for (let i = 0; i < 500; i++) {
    const startH = 6 + (i % 14);
    const date = addDaysIso(todayKey, (i % 30) - 5);
    scheduleItems[i] = {
      id: `sched_${i}`,
      title: `Time block #${i}`,
      date,
      startTime: `${String(startH).padStart(2, '0')}:00`,
      endTime: `${String(startH).padStart(2, '0')}:45`,
      durationMinutes: 45,
      category: TAG_POOL[i % TAG_POOL.length],
      completed: i % 7 === 0,
    };
  }

  const habits = new Array(200);
  for (let i = 0; i < 200; i++) {
    const completionHistory = {};
    for (let d = 0; d < 60; d++) {
      if (rand() > 0.35) {
        completionHistory[addDaysIso(todayKey, -d)] = true;
      }
    }
    habits[i] = {
      id: `habit_${i}`,
      name: `Habit Routine #${i}`,
      category: TAG_POOL[i % TAG_POOL.length],
      frequency: 'daily',
      targetCount: 1,
      streak: Math.floor(rand() * 30),
      completionHistory,
    };
  }

  const bills = new Array(100);
  for (let i = 0; i < 100; i++) {
    bills[i] = {
      id: `bill_${i}`,
      title: `Monthly Bill #${i}`,
      amount: Math.round((15 + rand() * 485) * 100) / 100,
      currency: 'USD',
      dueDate: addDaysIso(todayKey, (i % 45) - 10),
      category: CATEGORIES[i % CATEGORIES.length],
      isPaid: i % 4 === 0,
    };
  }

  const medications = new Array(50);
  for (let i = 0; i < 50; i++) {
    medications[i] = {
      id: `med_${i}`,
      name: `Supplement #${i}`,
      dosage: `${100 + (i % 5) * 50}mg`,
      times: [MED_TIMES[i % MED_TIMES.length]],
      active: i % 10 !== 0,
      remainingQuantity: 10 + (i % 50),
    };
  }

  return {
    meta: {
      seed,
      todayKey,
      counts: {
        tasks: tasks.length,
        scheduleItems: scheduleItems.length,
        habits: habits.length,
        bills: bills.length,
        medications: medications.length,
      },
    },
    tasks,
    scheduleItems,
    habits,
    bills,
    medications,
  };
}
