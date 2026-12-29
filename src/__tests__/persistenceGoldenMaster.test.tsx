import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppProvider,
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
  useAppActions,
} from '../context/AppContext';

describe('HOTFIX N+25 — persistence format golden master (frozen clock)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 29, 9, 0, 0));
    localStorage.clear();
    __resetStorageWriteCacheForTest();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    __resetStorageWriteCacheForTest();
  });

  it('persists exact jivanos_state_v1_* JSON shapes and keys after core operations', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    let actions!: ReturnType<typeof useAppActions>;
    const Probe = () => {
      actions = useAppActions();
      return null;
    };

    try {
      await act(async () => {
        root.render(
          <AppProvider>
            <Probe />
          </AppProvider>
        );
      });

      await act(async () => {
        actions.addTask({
          id: 'gm_task_1',
          title: 'Morning Walk',
          description: '30 min brisk walk',
          completed: false,
          priority: 'medium',
          category: 'health',
          dueDate: '2026-12-29',
          status: 'todo',
          subtasks: [{ id: 'gm_sub_1', title: 'Shoes', completed: false }],
        } as any);

        actions.addScheduleItem({
          id: 'gm_ev_1',
          title: 'Dentist Visit',
          date: '2026-12-29',
          startTime: '14:00',
          endTime: '15:00',
          category: 'appointment',
        } as any);

        actions.addBill({
          id: 'gm_bill_1',
          name: 'Internet',
          amount: 999,
          currency: '₹',
          dueDate: '2026-12-30',
          category: 'utility',
          isPaid: false,
          recurrence: 'monthly',
        } as any);

        actions.addHabit({
          id: 'gm_habit_1',
          name: 'Read',
          category: 'learning',
          frequency: 'daily',
          targetCount: 1,
          currentStreak: 0,
          bestStreak: 0,
          completionHistory: {},
        } as any);

        actions.addMedication({
          id: 'gm_med_1',
          name: 'Vitamin D',
          dosage: '1 drop',
          unit: 'drops',
          schedules: [{ id: 'gm_dose_1', time: '09:00', label: 'Morning' }],
          remainingPills: 30,
          lowStockThreshold: 5,
          active: true,
        } as any);
      });

      act(() => {
        flushPendingStorageWrites();
      });

      const tasks = JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]');
      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toMatch(/^task_1798534800000_/);
      expect(tasks[0]).toMatchObject({
        title: 'Morning Walk',
        completed: false,
        priority: 'medium',
        dueDate: '2026-12-29',
        subtasks: [{ id: 'gm_sub_1', title: 'Shoes', completed: false }],
      });

      const schedule = JSON.parse(localStorage.getItem('jivanos_state_v1_schedule') || '[]');
      expect(schedule).toHaveLength(1);
      expect(schedule[0]).toMatchObject({
        title: 'Dentist Visit',
        date: '2026-12-29',
        startTime: '14:00',
        endTime: '15:00',
      });

      const bills = JSON.parse(localStorage.getItem('jivanos_state_v1_bills') || '[]');
      expect(bills).toHaveLength(1);
      expect(bills[0]).toMatchObject({
        name: 'Internet',
        amount: 999,
        currency: '₹',
        isPaid: false,
      });

      const habits = JSON.parse(localStorage.getItem('jivanos_state_v1_habits') || '[]');
      expect(habits).toHaveLength(1);
      expect(habits[0]).toMatchObject({
        name: 'Read',
        category: 'learning',
      });

      const meds = JSON.parse(localStorage.getItem('jivanos_state_v1_meds') || '[]');
      expect(meds).toHaveLength(1);
      expect(meds[0]).toMatchObject({
        name: 'Vitamin D',
        dosage: '1 drop',
      });

      // Exact storage keys remain unchanged
      for (const expectedKey of [
        'jivanos_state_v1_tasks',
        'jivanos_state_v1_schedule',
        'jivanos_state_v1_bills',
        'jivanos_state_v1_habits',
        'jivanos_state_v1_meds',
      ]) {
        expect(localStorage.getItem(expectedKey)).not.toBeNull();
      }
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
