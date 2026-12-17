import { describe, expect, it } from 'vitest';
import { scanSampleData } from '../utils/sampleDataDetector';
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
  SAMPLE_TASKS,
} from '../utils/sampleData';
import { initialHydration } from '../utils/initialData';

describe('sampleDataDetector', () => {
  it('marks untouched seeded items with preChecked=true and hasActivity=false', () => {
    const result = scanSampleData({
      tasks: [...SAMPLE_TASKS],
      habits: [...SAMPLE_HABITS],
      routines: [
        {
          id: 'routine_morning',
          name: 'Morning',
          timeOfDay: 'morning',
          items: SAMPLE_ROUTINE_ITEMS.map(({ routineId: _r, routineName: _n, ...item }) => item),
        },
      ],
      medications: [...SAMPLE_MEDICATIONS],
      doseLogs: [...SAMPLE_DOSE_LOGS],
      hydration: { ...initialHydration, todayLogs: [...SAMPLE_HYDRATION_LOGS] },
      goals: [...SAMPLE_GOALS],
      bills: [...SAMPLE_BILLS],
      inboxItems: [...SAMPLE_INBOX_ITEMS],
      scheduleItems: [...SAMPLE_SCHEDULE_ITEMS],
    });

    expect(result.totalCount).toBeGreaterThan(0);
    expect(result.withActivityCount).toBe(0);
    expect(result.untouchedCount).toBe(result.totalCount);
    expect(result.items.every(i => i.preChecked && !i.hasActivity)).toBe(true);
  });

  it('marks edited, completed, post-seed, and user-linked sample items as hasActivity=true and preChecked=false, while leaving user-created items untouched', () => {
    const editedTask = {
      ...SAMPLE_TASKS[0],
      completed: !SAMPLE_TASKS[0].completed,
      updatedAt: '2026-05-01T12:00:00.000Z',
    };
    const userTask = {
      id: 'user-task-999',
      title: 'My Custom Task',
      completed: false,
      priority: 'medium' as const,
      status: 'todo' as const,
      quadrant: 'urgent_important' as const,
      dueDate: '2026-05-01',
      tags: ['work'],
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none' as const,
      createdAt: '2026-05-01T12:00:00.000Z',
    };
    const linkedGoal = { ...SAMPLE_GOALS[0] };
    const linkingUserTask = {
      id: 'user-task-linking',
      title: 'Real work towards sample goal',
      completed: false,
      priority: 'high' as const,
      status: 'todo' as const,
      quadrant: 'urgent_important' as const,
      dueDate: '2026-05-02',
      tags: [],
      subtasks: [],
      estimatedPomodoros: 1,
      completedPomodoros: 0,
      recurring: 'none' as const,
      goalId: linkedGoal.id,
      createdAt: '2026-05-02T10:00:00.000Z',
    };
    const userMedLog = {
      id: 'user-dose-log-1',
      medicationId: SAMPLE_MEDICATIONS[0].id,
      medicationName: SAMPLE_MEDICATIONS[0].name,
      dosage: SAMPLE_MEDICATIONS[0].dosage,
      scheduledTime: '08:00',
      status: 'taken' as const,
      loggedAt: '2026-05-02T08:01:00.000Z',
    };
    const untouchedBill = { ...SAMPLE_BILLS[0] };

    const result = scanSampleData({
      tasks: [editedTask, userTask, linkingUserTask],
      habits: [],
      routines: [],
      medications: [{ ...SAMPLE_MEDICATIONS[0] }],
      doseLogs: [userMedLog],
      hydration: { ...initialHydration, todayLogs: [] },
      goals: [linkedGoal],
      bills: [untouchedBill],
      inboxItems: [],
      scheduleItems: [],
    });

    // User items must never be included
    expect(result.items.some(i => i.id === 'user-task-999' || i.id === 'user-task-linking')).toBe(false);

    const detectedTask = result.items.find(i => i.id === editedTask.id);
    expect(detectedTask?.hasActivity).toBe(true);
    expect(detectedTask?.preChecked).toBe(false);

    const detectedGoal = result.items.find(i => i.id === linkedGoal.id);
    expect(detectedGoal?.hasActivity).toBe(true);
    expect(detectedGoal?.preChecked).toBe(false);
    expect(detectedGoal?.activityReason).toContain('Linked');

    const detectedMed = result.items.find(i => i.id === SAMPLE_MEDICATIONS[0].id);
    expect(detectedMed?.hasActivity).toBe(true);
    expect(detectedMed?.preChecked).toBe(false);
    expect(detectedMed?.activityReason).toBe('Doses logged');

    const detectedBill = result.items.find(i => i.id === untouchedBill.id);
    expect(detectedBill?.hasActivity).toBe(false);
    expect(detectedBill?.preChecked).toBe(true);
  });
});
