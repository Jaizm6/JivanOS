import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMedicationPayload,
  computeMedAdherenceFromDoseLogs,
  getDoseTimeBucket,
  groupTodayDosesByBucket,
} from '../../utils/medicationStats';
import {
  resetJankDetection,
  setUiModePreference,
  syncUiModeToDOM,
} from '../../ui/uiMode';
import { formatLocalDate } from '../../utils/date';
import { haptics } from '../../utils/haptics';
import { generateRecurringRemindersForDate } from '../../utils/reminderScheduler';
import { MedicationManager } from '../../components/medications/MedicationManager';
import { MedicationDetailModal } from '../../components/medications/MedicationDetailModal';
import { MedicationFormModal } from '../../components/medications/MedicationFormModal';
import { BillsManager } from '../../components/bills/BillsManager';
import { GoalsManager } from '../../components/goals/GoalsManager';
import type { Bill, DoseLog, Goal, Habit, Medication, TaskItem } from '../../types';

const FIXED_NOW = new Date(2026, 11, 19, 10, 0, 0, 0);
const TODAY_STR = formatLocalDate(FIXED_NOW);
const MONTH_PREFIX = TODAY_STR.slice(0, 7);

function daysAgoStr(n: number): string {
  const d = new Date(FIXED_NOW.getTime());
  d.setDate(d.getDate() - n);
  return formatLocalDate(d);
}

let mockState: Record<string, any>;

const mockActions = {
  addMedication: vi.fn(),
  updateMedication: vi.fn(),
  deleteMedication: vi.fn(),
  logDose: vi.fn((medId: string, scheduledTime: string, status: 'taken' | 'skipped' | 'snoozed') => {
    const med = (mockState.medications as Medication[]).find(m => m.id === medId);
    const entry: DoseLog = {
      id: `log-${Date.now()}-${Math.random()}`,
      medicationId: medId,
      medicationName: med?.name || 'Med',
      scheduledTime,
      loggedAt: `${TODAY_STR}T${scheduledTime === 'PRN' ? '10:00' : scheduledTime}:00.000Z`,
      status,
    };
    mockState.doseLogs = [entry, ...mockState.doseLogs];
  }),
  unlogDose: vi.fn(),
  refillPills: vi.fn(),
  pushNotification: vi.fn(),
  addBill: vi.fn(),
  updateBill: vi.fn(),
  deleteBill: vi.fn(),
  markBillPaid: vi.fn((id: string) => {
    mockState.bills = (mockState.bills as Bill[]).map(b =>
      b.id === id ? { ...b, isPaid: true, paidDate: TODAY_STR } : b
    );
  }),
  unmarkBillPaid: vi.fn(),
  updateGoal: vi.fn(),
  toggleTask: vi.fn(),
  toggleHabitDay: vi.fn(),
  openEntitiesModal: vi.fn(),
  soundEngine: {
    playClick: vi.fn(),
    playSuccessChime: vi.fn(),
    playAlarmChime: vi.fn(),
  },
};

vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext'
  );
  return {
    ...actual,
    useApp: () => ({ ...mockState, ...mockActions }),
    useAppSelector: (selector: (s: Record<string, any>) => unknown) => selector(mockState),
    useAppActions: () => mockActions,
  };
});

vi.mock('../../context/FocusSessionContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/FocusSessionContext')>(
    '../../context/FocusSessionContext'
  );
  return {
    ...actual,
    useFocusSession: () => ({
      session: {
        itemType: null,
        itemId: null,
        title: '',
        mode: 'focus',
        status: 'idle',
        durationSec: 1500,
        remainingSec: 1500,
        endAt: null,
        startedAt: null,
        elapsedSec: 0,
      },
      pausedByItem: {},
      settings: { focusMinutes: 25, breakMinutes: 5 },
      pendingTarget: null,
      openFocus: vi.fn(),
      selectFocusTarget: vi.fn(),
      clearPendingFocusTarget: vi.fn(),
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      reset: vi.fn(),
      switchMode: vi.fn(),
      setDuration: vi.fn(),
      finish: vi.fn(),
      stop: vi.fn(),
      stopForItem: vi.fn(),
      setItem: vi.fn(),
      getRemainingForItem: vi.fn(() => null),
    }),
  };
});

function makeMed(overrides: Partial<Medication> = {}): Medication {
  return {
    id: 'med-1',
    name: 'Vitamin D3',
    dosage: '1 tablet',
    instructions: 'After food',
    frequency: 'twice_daily',
    schedules: [
      { time: '08:00', label: 'Morning', reminderType: 'notification' },
      { time: '20:00', label: 'Evening', reminderType: 'alarm' },
    ],
    color: '#6366f1',
    iconType: 'capsule',
    totalPills: 30,
    remainingPills: 5,
    refillThreshold: 7,
    startDate: daysAgoStr(10),
    active: true,
    reminderType: 'notification',
    notificationStyle: 'normal_panel',
    repeatUntilTaken: true,
    repeatIntervalMinutes: 10,
    ...overrides,
  };
}

function makeBill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: 'bill-1',
    title: 'Fiber Internet',
    amount: 999,
    currency: '₹',
    autoPay: false,
    category: 'internet',
    dueDate: `${MONTH_PREFIX}-25`,
    isPaid: false,
    recurring: 'monthly',
    reminderDaysBefore: 2,
    reminderType: 'notification',
    color: '#10b981',
    paymentHistory: [],
    ...overrides,
  };
}

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    title: 'Run 10K',
    description: 'Build aerobic base',
    progress: 0,
    status: 'on_track',
    color: '#6366f1',
    accentColor: '#6366f1',
    targetDate: daysAgoStr(-30),
    ...overrides,
  } as Goal;
}

describe('PART 9 — Meds, Bills, Goals', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    vi.clearAllMocks();
    resetJankDetection();
    setUiModePreference('funky');
    syncUiModeToDOM();
    document.documentElement.classList.remove('dark');

    const med = makeMed();
    const task: TaskItem = {
      id: 'task-1',
      title: 'Easy 5K run',
      completed: false,
      priority: 'medium',
      status: 'todo',
      goalId: 'goal-1',
    } as TaskItem;
    const habit: Habit = {
      id: 'habit-1',
      name: 'Stretch',
      completionHistory: { [TODAY_STR]: true },
      goalId: 'goal-1',
    } as Habit;

    mockState = {
      theme: 'light',
      currencySymbol: '₹',
      medications: [med],
      doseLogs: [] as DoseLog[],
      bills: [
        makeBill(),
        makeBill({ id: 'bill-2', title: 'Cloud Plan', amount: 12, currency: '$', dueDate: `${MONTH_PREFIX}-26` }),
      ],
      goals: [makeGoal()],
      tasks: [task],
      habits: [habit],
      tags: [],
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes adherence %, streak, and taken/skipped/missed strip strictly from doseLogs only', () => {
    const emptyStats = computeMedAdherenceFromDoseLogs('med-1', [], TODAY_STR, 14);
    expect(emptyStats.adherencePct).toBe(0);
    expect(emptyStats.streak).toBe(0);
    expect(emptyStats.loggedTotal).toBe(0);
    expect(emptyStats.strip).toHaveLength(14);
    expect(emptyStats.strip.every(d => d.status === 'none')).toBe(true);

    const logs: DoseLog[] = [
      { id: '1', medicationId: 'med-1', medicationName: 'Vit D', scheduledTime: '08:00', loggedAt: `${TODAY_STR}T08:05:00`, status: 'taken' },
      { id: '2', medicationId: 'med-1', medicationName: 'Vit D', scheduledTime: '08:00', loggedAt: `${daysAgoStr(1)}T08:05:00`, status: 'taken' },
      { id: '3', medicationId: 'med-1', medicationName: 'Vit D', scheduledTime: '08:00', loggedAt: `${daysAgoStr(2)}T08:05:00`, status: 'skipped' },
      { id: '4', medicationId: 'med-1', medicationName: 'Vit D', scheduledTime: '08:00', loggedAt: `${daysAgoStr(3)}T08:05:00`, status: 'missed' as DoseLog['status'] },
      // unrelated med log must be ignored
      { id: '5', medicationId: 'other', medicationName: 'Other', scheduledTime: '08:00', loggedAt: `${daysAgoStr(2)}T08:05:00`, status: 'taken' },
    ];

    const stats = computeMedAdherenceFromDoseLogs('med-1', logs, TODAY_STR, 7);
    expect(stats.takenTotal).toBe(2);
    expect(stats.skippedTotal).toBe(1);
    expect(stats.missedTotal).toBe(1);
    expect(stats.loggedTotal).toBe(4);
    expect(stats.adherencePct).toBe(50);
    expect(stats.streak).toBe(2); // today + yesterday
    expect(stats.strip[6].status).toBe('taken');
    expect(stats.strip[5].status).toBe('taken');
    expect(stats.strip[4].status).toBe('skipped');
    expect(stats.strip[3].status).toBe('missed');
    expect(stats.strip[0].status).toBe('none'); // unlogged days stay 'none', not fabricated missed
  });

  it('golden test: buildMedicationPayload matches legacy MedicationFormModal saved shape identically', () => {
    const input = {
      name: '  Metformin  ',
      dosage: '500 mg',
      instructions: 'With dinner',
      frequency: 'weekly_days' as const,
      customDays: ['Mon', 'Thu'],
      schedules: [{ time: '09:00', label: 'Morning', reminderType: 'notification' as const }],
      color: '#10b981',
      iconType: 'pill' as const,
      totalPills: 60,
      remainingPills: 45,
      refillThreshold: 10,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      reminderType: 'alarm' as const,
      notificationStyle: 'popup_card' as const,
      repeatUntilTaken: true,
      repeatIntervalMinutes: 15 as const,
      minDoseGapInput: '240',
      todayStr: '2026-12-18',
    };

    const actual = buildMedicationPayload(input);
    const expectedLegacyShape = {
      name: 'Metformin',
      dosage: '500 mg',
      instructions: 'With dinner',
      frequency: 'weekly_days',
      customDays: ['Mon', 'Thu'],
      schedules: [{ time: '09:00', label: 'Morning', reminderType: 'alarm', notificationStyle: 'popup_card' }],
      color: '#10b981',
      iconType: 'pill',
      totalPills: 60,
      remainingPills: 45,
      refillThreshold: 10,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      active: true,
      reminderType: 'alarm',
      notificationStyle: 'popup_card',
      repeatUntilTaken: true,
      repeatIntervalMinutes: 15,
      minDoseGapMinutes: 240,
    };

    expect(actual).toEqual(expectedLegacyShape);

    const edited = buildMedicationPayload(
      { ...input, frequency: 'daily', repeatUntilTaken: false, minDoseGapInput: '', endDate: '' },
      makeMed({ active: false })
    );
    expect(edited.active).toBe(false);
    expect(edited.customDays).toBeUndefined();
    expect(edited.repeatIntervalMinutes).toBeUndefined();
    expect(edited.minDoseGapMinutes).toBeUndefined();
    expect(edited.endDate).toBeUndefined();
  });

  it('groups today doses into Morning / Afternoon / Evening / Night buckets', () => {
    expect(getDoseTimeBucket('04:30')).toBe('night');
    expect(getDoseTimeBucket('08:00')).toBe('morning');
    expect(getDoseTimeBucket('13:30')).toBe('afternoon');
    expect(getDoseTimeBucket('18:45')).toBe('evening');
    expect(getDoseTimeBucket('22:00')).toBe('night');

    const med = makeMed({
      schedules: [
        { time: '08:00', label: 'AM', reminderType: 'notification' },
        { time: '14:00', label: 'PM', reminderType: 'notification' },
        { time: '19:00', label: 'Eve', reminderType: 'notification' },
        { time: '22:30', label: 'Bed', reminderType: 'notification' },
      ],
    });
    const grouped = groupTodayDosesByBucket([med], new Map(), TODAY_STR, '10:00');
    expect(grouped.byBucket.morning).toHaveLength(1);
    expect(grouped.byBucket.morning[0].status).toBe('missed');
    expect(grouped.byBucket.afternoon).toHaveLength(1);
    expect(grouped.byBucket.afternoon[0].status).toBe('pending');
    expect(grouped.byBucket.evening).toHaveLength(1);
    expect(grouped.byBucket.night).toHaveLength(1);
    expect(grouped.dueCount).toBe(4);
    expect(grouped.missedCount).toBe(1);
    expect(grouped.nextDose?.scheduledTime).toBe('14:00');
  });

  it('renders Meds, Bills, and Goals across both funky/minimal modes and light/dark themes', () => {
    for (const mode of ['funky', 'minimal'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        setUiModePreference(mode);
        syncUiModeToDOM();
        mockState.theme = theme;
        document.documentElement.classList.toggle('dark', theme === 'dark');

        act(() => {
          root.render(
            <div key={`${mode}-${theme}`}>
              <MedicationManager />
              <BillsManager />
              <GoalsManager />
            </div>
          );
        });

        expect(container.textContent).toContain('doses due');
        expect(container.textContent).toContain('due this month');
        expect(container.textContent).toContain('$12'); // multi-currency preserved
        expect(container.textContent).toContain('active');
        expect(container.textContent).toContain('Vitamin D3');
        expect(container.textContent).toContain('Fiber Internet');
        expect(container.textContent).toContain('Run 10K');
        if (mode === 'minimal') {
          expect(container.querySelectorAll('.jivan-card-dashed').length).toBe(0);
        }
      }
    }
  });

  it('renders friendly empty states with one primary action', () => {
    mockState.medications = [];
    mockState.bills = [];
    mockState.goals = [];

    act(() => {
      root.render(
        <div>
          <MedicationManager />
          <BillsManager />
          <GoalsManager />
        </div>
      );
    });

    const medAdd = container.querySelector('[data-testid="add-entry"][aria-label="Add medication"]');
    const billAdd = container.querySelector('[data-testid="add-entry"][aria-label="Add bill"]');
    const goalAdd = container.querySelector('[data-testid="add-entry"][aria-label="Add goal"]');
    expect(medAdd).toBeTruthy();
    expect(billAdd).toBeTruthy();
    expect(goalAdd).toBeTruthy();
    expect(medAdd?.textContent?.trim()).toBe('');
    expect(billAdd?.textContent?.trim()).toBe('');
    expect(goalAdd?.textContent?.trim()).toBe('');
    expect(container.textContent).toContain('tap + to add');
  });

  it('supports Take / Skip with haptics, spacing warning, and suppresses taken/skipped reminders', () => {
    const successSpy = vi.spyOn(haptics, 'success');
    const warningSpy = vi.spyOn(haptics, 'warning');
    const med = makeMed({
      schedules: [{ time: '23:30', label: 'Late', reminderType: 'notification' }],
    });
    mockState.medications = [med];

    act(() => {
      root.render(<MedicationManager />);
    });

    const takeBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Take'
    );
    expect(takeBtn).toBeTruthy();
    act(() => {
      takeBtn!.click();
    });
    expect(successSpy).toHaveBeenCalled();
    expect(mockActions.logDose).toHaveBeenCalledWith('med-1', '23:30', 'taken');

    // Verify reminder scheduler suppresses taken dose
    const now = new Date();
    now.setHours(8, 0, 0, 0);
    const suppressedAfterTaken = generateRecurringRemindersForDate(TODAY_STR, {
      medications: [med],
      doseLogs: mockState.doseLogs,
      habits: [],
      routines: [],
      scheduleItems: [],
      nowTs: now.getTime(),
      todayStr: TODAY_STR,
    });
    expect(
      suppressedAfterTaken.some(r => r.category === 'medication' && r.entityId === 'med-1')
    ).toBe(false);

    // Reset logs and test Skip
    mockState.doseLogs = [];
    act(() => {
      root.render(<MedicationManager key="skip-test" />);
    });
    const skipBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Skip'
    );
    expect(skipBtn).toBeTruthy();
    act(() => {
      skipBtn!.click();
    });
    expect(warningSpy).toHaveBeenCalled();
    expect(mockActions.logDose).toHaveBeenCalledWith('med-1', '23:30', 'skipped');

    const suppressedAfterSkipped = generateRecurringRemindersForDate(TODAY_STR, {
      medications: [med],
      doseLogs: mockState.doseLogs,
      habits: [],
      routines: [],
      scheduleItems: [],
      nowTs: now.getTime(),
      todayStr: TODAY_STR,
    });
    expect(
      suppressedAfterSkipped.some(r => r.category === 'medication' && r.entityId === 'med-1')
    ).toBe(false);
  });

  it('triggers Bills Mark paid haptics + Goals milestone haptics and renders 14-day med history sheet', () => {
    const successSpy = vi.spyOn(haptics, 'success');
    const heavySpy = vi.spyOn(haptics, 'heavy');

    act(() => {
      root.render(
        <div>
          <BillsManager />
          <GoalsManager />
        </div>
      );
    });

    const markPaidBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.includes('Mark paid')
    );
    expect(markPaidBtn).toBeTruthy();
    act(() => {
      markPaidBtn!.click();
    });

    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find(
      b => b.textContent?.includes('Confirm Paid')
    );
    expect(confirmBtn).toBeTruthy();
    act(() => {
      confirmBtn!.click();
    });
    expect(mockActions.markBillPaid).toHaveBeenCalledWith('bill-1', 999);
    expect(successSpy).toHaveBeenCalled();

    // Expand goal milestones and complete remaining task (should trigger heavy haptic for final milestone)
    const milestonesBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.includes('Milestones')
    );
    expect(milestonesBtn).toBeTruthy();
    act(() => {
      milestonesBtn!.click();
    });

    const taskMilestoneBtn = container.querySelector('button[aria-label="Mark complete: Easy 5K run"]') as HTMLButtonElement | null;
    expect(taskMilestoneBtn).toBeTruthy();
    act(() => {
      taskMilestoneBtn!.click();
    });
    expect(mockActions.toggleTask).toHaveBeenCalledWith('task-1');
    expect(heavySpy).toHaveBeenCalled();

    // Render MedicationDetailModal with doseLogs
    mockState.doseLogs = [
      { id: 'd1', medicationId: 'med-1', medicationName: 'Vitamin D3', scheduledTime: '08:00', loggedAt: `${TODAY_STR}T08:10:00`, status: 'taken' },
    ];
    act(() => {
      root.render(
        <MedicationDetailModal
          medication={mockState.medications[0]}
          doseLogs={mockState.doseLogs}
          onClose={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onRefill={vi.fn()}
        />
      );
    });
    expect(document.body.textContent).toContain('Dose History (14 days)');
    expect(document.body.textContent).toContain('100%');
    expect(document.body.textContent).toContain('1d streak');
  });

  it('walks through the 6-step Add Medication wizard and saves via buildMedicationPayload', () => {
    act(() => {
      root.render(<MedicationFormModal isOpen={true} onClose={vi.fn()} />);
    });

    const nameInput = document.body.querySelector('#med-step-name') as HTMLInputElement | null;
    expect(nameInput).toBeTruthy();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
      setter.call(nameInput, 'Zinc');
      nameInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    for (let i = 0; i < 5; i++) {
      const nextBtn = Array.from(document.body.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'Next'
      );
      expect(nextBtn).toBeTruthy();
      act(() => {
        nextBtn!.click();
      });
    }

    const saveBtn = Array.from(document.body.querySelectorAll('button')).find(
      b => b.textContent?.includes('Save Medication')
    );
    expect(saveBtn).toBeTruthy();
    act(() => {
      saveBtn!.click();
    });

    expect(mockActions.addMedication).toHaveBeenCalledTimes(1);
    const saved = mockActions.addMedication.mock.calls[0][0];
    expect(saved.name).toBe('Zinc');
    expect(saved.active).toBe(true);
    expect(saved.schedules).toHaveLength(1);
  });

  it('uses fixed-height view skeleton in App.tsx', () => {
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('data-testid="view-skeleton"');
    expect(appSrc).toContain('min-h-[420px]');
  });
});
