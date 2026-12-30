import type { Page } from '@playwright/test';

/**
 * Deterministically seeds JivanOS localStorage BEFORE page scripts run
 * using the same seeded scale as HOTFIX N+22 (5,000 tasks, 200 habits, bills, meds, schedule items).
 */
export async function seedJivanOSBeforeLoad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // Mulberry32 deterministic PRNG
    let seed = 220022;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];

    const anchor = new Date(2026, 11, 29, 9, 0, 0);
    const fmt = (offset: number) => {
      const d = new Date(anchor);
      d.setDate(d.getDate() + offset);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    const todayStr = fmt(0);
    const iso = anchor.toISOString();
    const quads = [
      'urgent_important',
      'not_urgent_important',
      'urgent_not_important',
      'not_urgent_not_important',
    ] as const;
    const tags = ['work', 'personal', 'health', 'finance', 'learning', 'errands', 'deepwork'];
    const priorities = ['high', 'medium', 'low'] as const;
    const words = ['roadmap', 'budget', 'sprint', 'clinic', 'review', 'backup', 'report', 'design', 'invoice', 'audit'];

    const tasks = Array.from({ length: 5000 }, (_, i) => {
      const roll = rand();
      const archived = i < 2 ? false : roll > 0.94;
      const completed = i < 2 ? false : !archived && roll > 0.8;
      if (i === 0) {
        return {
          id: 'n27_task_0',
          title: 'Task 1: N+28 rich card (notes + 10 checklist + 5 subtasks)',
          notes: 'Detailed multi-line context notes for one-piece open/close profiling.',
          priority: 'high',
          status: 'todo',
          quadrant: 'urgent_important',
          dueDate: todayStr,
          dueTime: '09:30',
          completed: false,
          subtasks: Array.from({ length: 5 }, (_, s) => ({
            id: `n27_s_0_${s}`,
            title: `Subtask ${s + 1}: verify single-piece motion`,
            completed: s % 2 === 0,
          })),
          checklist: Array.from({ length: 10 }, (_, c) => ({
            id: `n27_c_0_${c}`,
            title: `Checklist item ${c + 1}`,
            completed: c < 3,
          })),
          estimatedPomodoros: 3,
          completedPomodoros: 0,
          recurring: 'daily',
          tags: ['work'],
          goalId: 'n27_goal_0',
          isStarred: true,
          order: 0,
          createdAt: iso,
        };
      }
      if (i === 1) {
        return {
          id: 'n27_task_1',
          title: 'Task 2: N+28 heavy card (50 subtasks)',
          notes: 'Heavy task card with 50 subtasks to profile large-body expand/collapse.',
          priority: 'high',
          status: 'todo',
          quadrant: 'urgent_important',
          dueDate: todayStr,
          dueTime: '10:30',
          completed: false,
          subtasks: Array.from({ length: 50 }, (_, s) => ({
            id: `n27_s_1_${s}`,
            title: `Heavy subtask step ${s + 1}`,
            completed: s % 5 === 0,
          })),
          estimatedPomodoros: 5,
          completedPomodoros: 0,
          recurring: 'none',
          tags: ['work'],
          goalId: 'n27_goal_1',
          isStarred: false,
          order: 1,
          createdAt: iso,
        };
      }
      return {
        id: `n27_task_${i}`,
        title: `Task ${i + 1}: ${pick(words)} ${pick(words)}`,
        notes: i % 2 === 0 ? `Context notes for task #${i + 1}` : undefined,
        priority: pick(priorities),
        status: archived ? 'todo' : completed ? 'done' : 'todo',
        quadrant: pick(quads),
        dueDate: i < 400 ? todayStr : fmt(Math.floor(rand() * 30) - 5),
        dueTime: i % 4 === 0 ? `${String(8 + (i % 10)).padStart(2, '0')}:30` : undefined,
        completed,
        completedAt: completed ? iso : undefined,
        archived: archived || undefined,
        subtasks:
          i % 3 === 0
            ? [
                { id: `n27_s_${i}_0`, title: 'Checklist step A', completed: i % 6 === 0 },
                { id: `n27_s_${i}_1`, title: 'Checklist step B', completed: false },
              ]
            : [],
        estimatedPomodoros: 1 + (i % 3),
        completedPomodoros: 0,
        recurring: i % 5 === 0 ? 'daily' : 'none',
        tags: [pick(tags)],
        goalId: i % 10 === 0 ? `n27_goal_${i % 6}` : undefined,
        isStarred: i % 15 === 0,
        order: i,
        createdAt: iso,
      };
    });

    const habits = Array.from({ length: 200 }, (_, i) => {
      const completionHistory: Record<string, boolean> = {};
      for (let d = 1; d <= 60; d += 1) {
        if (rand() > 0.35) completionHistory[fmt(-d)] = true;
      }
      return {
        id: `n27_hab_${i}`,
        name: `Habit ${i + 1}: ${pick(words)}`,
        icon: '🔥',
        category: 'health',
        frequency: 'daily',
        targetDaysPerWeek: 7,
        currentStreak: i % 15,
        bestStreak: 30,
        completionHistory,
        color: '#4f46e5',
        createdAt: fmt(-90),
        tags: [pick(tags)],
        habitType: 'boolean',
        subSteps:
          i % 2 === 0
            ? [
                { id: `n27_st_${i}_0`, text: 'Warm up', completed: false },
                { id: `n27_st_${i}_1`, text: 'Complete set', completed: false },
              ]
            : [],
        order: i,
      };
    });

    const goals = Array.from({ length: 6 }, (_, i) => ({
      id: `n27_goal_${i}`,
      title: `Goal ${i + 1}: ${pick(words)}`,
      category: 'work',
      progress: 25 + i * 10,
      milestones: [],
      createdAt: iso,
    }));

    const bills = Array.from({ length: 100 }, (_, i) => ({
      id: `n27_bill_${i}`,
      title: `Bill ${i + 1}: ${pick(words)}`,
      category: 'internet',
      amount: 500 + i * 25,
      currency: '₹',
      dueDate: fmt((i % 25) - 5),
      recurring: 'monthly',
      autoPay: i % 4 === 0,
      isPaid: i >= 75,
      status: i >= 75 ? 'paid' : 'unpaid',
      reminderDaysBefore: 3,
      reminderType: 'notification',
      paymentHistory: [],
      color: '#10b981',
    }));

    const medications = Array.from({ length: 12 }, (_, i) => ({
      id: `n27_med_${i}`,
      name: `Med ${i + 1}`,
      dosage: '1 tablet',
      frequency: 'daily',
      times: ['08:00'],
      active: true,
      archived: false,
      stock: 30,
      refillThreshold: 7,
      color: '#6366f1',
      createdAt: iso,
    }));

    const scheduleItems = Array.from({ length: 200 }, (_, i) => {
      const h = 6 + (i % 14);
      return {
        id: `n27_sched_${i}`,
        title: `Block ${i + 1}: ${pick(words)}`,
        date: fmt((i % 14) - 2),
        startTime: `${String(h).padStart(2, '0')}:00`,
        endTime: `${String(h + 1).padStart(2, '0')}:00`,
        category: i % 2 === 0 ? 'work' : 'personal',
        priority: pick(priorities),
        completed: i % 7 === 0,
        repeatType: 'none',
        createdAt: iso,
      };
    });

    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(tasks));
    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify(habits));
    localStorage.setItem('jivanos_state_v1_goals', JSON.stringify(goals));
    localStorage.setItem('jivanos_state_v1_bills', JSON.stringify(bills));
    localStorage.setItem('jivanos_state_v1_medications', JSON.stringify(medications));
    localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(scheduleItems));
    localStorage.setItem('jivanos_onboarding_done', 'true');
  });
}
