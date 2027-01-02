// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleEventListRow, TaskListRow } from '../../components/tasks/TaskListRows';
import { UniformTaskCard } from '../../components/tasks/UniformTaskCard';
import { HabitCardItem } from '../../components/habits/HabitCardItem';
import { BillCardItem } from '../../components/bills/BillCardItem';
import { GoalCardItem } from '../../components/goals/GoalCardItem';
import { MedicationCardItem, type MedTodaySummary } from '../../components/medications/MedicationCardItem';
import { CompactActionItemCard } from '../../components/common/CompactActionItemCard';
import { ActivityCard } from '../../components/common/ActivityCard';
import { UnifiedFormModal } from '../../components/common/FormPrimitives';
import { BillDetailModal } from '../../components/bills/BillDetailModal';
import {
  HERO_CARD_POSITION_CLASS,
  HERO_CARD_SHELL_CLASS,
  captureCardExpandOrigin,
  clearCardExpandOrigin,
  consumeCardExpandOrigin,
  peekCardExpandOrigin,
} from '../../ui/cardExpandOrigin';
import type { Bill, Goal, Habit, Medication, ScheduleItem, TaskItem } from '../../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({
    bills: [],
    markBillPaid: vi.fn(),
    unmarkBillPaid: vi.fn(),
    updateBill: vi.fn(),
    pushNotification: vi.fn(),
    currencySymbol: '₹',
  }),
  useAppSelector: () => ({}),
  useAppActions: () => ({}),
  shallowEqual: (a: unknown, b: unknown) => a === b,
}));

vi.mock('../../context/FocusSessionContext', () => ({
  DEFAULT_FOCUS_MINUTES: 25,
  resolveHabitFocusMinutes: () => 25,
  useFocusSession: () => ({
    session: { itemType: null, itemId: null, status: 'idle', remainingSec: 0 },
    openFocus: vi.fn(),
  }),
  FocusSessionContext: React.createContext(null),
}));

const TODAY_STR = '2026-12-29';

const SAMPLE_TASK: TaskItem = {
  id: 'task_1',
  title: 'Review Launch Checklist',
  priority: 'high',
  status: 'todo',
  quadrant: 'urgent_important',
  dueDate: TODAY_STR,
  dueTime: '14:00',
  completed: false,
  estimatedPomodoros: 1,
  completedPomodoros: 0,
  recurring: 'none',
  tags: ['work'],
  isStarred: false,
  notes: 'Task drawer notes',
  subtasks: [{ id: 's1', title: 'Step 1', completed: false }],
  order: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_EVENT: ScheduleItem = {
  id: 'sched_1',
  title: 'Design Sync Meeting',
  date: TODAY_STR,
  startTime: '11:00',
  endTime: '12:00',
  completed: false,
  priority: 'medium',
  category: 'work',
  notes: 'Agenda notes',
  createdAt: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_HABIT: Habit = {
  id: 'hab_1',
  name: 'Morning Mobility',
  icon: '🧘',
  category: 'health',
  frequency: 'daily',
  targetDaysPerWeek: 7,
  currentStreak: 3,
  bestStreak: 9,
  completionHistory: {},
  notes: 'Stretch 10m',
  color: '#10b981',
  createdAt: '2026-12-01',
  tags: [],
  habitType: 'boolean',
  subSteps: [{ id: 'st1', text: 'Hamstrings', completed: false }],
  order: 0,
};

const SAMPLE_BILL: Bill = {
  id: 'bill_1',
  title: 'Fiber Internet',
  amount: 999,
  currency: '₹',
  dueDate: TODAY_STR,
  recurring: 'monthly',
  category: 'internet',
  color: '#10b981',
  isPaid: false,
  autoPay: false,
  reminderType: 'notification',
  reminderDaysBefore: 2,
  notes: 'Monthly broadband plan',
  referenceNumber: 'ISP-889',
  paymentHistory: [],
};

const SAMPLE_GOAL: Goal = {
  id: 'goal_1',
  title: 'Ship Mobile Polish',
  targetDate: '2027-02-01',
  category: 'work',
  progress: 50,
  status: 'on_track',
  color: '#4f46e5',
  milestones: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_MED: Medication = {
  id: 'med_1',
  name: 'Vitamin D3',
  dosage: '2000 IU',
  frequency: 'daily',
  schedules: [{ time: '09:00', label: 'Morning' }],
  remainingPills: 24,
  totalPills: 30,
  refillThreshold: 5,
  instructions: 'Take after breakfast',
  startDate: '2026-12-01',
  active: true,
  color: '#3b82f6',
  iconType: 'pill',
};

const SAMPLE_MED_SUMMARY: MedTodaySummary = {
  takenCountToday: 0,
  prnTakenToday: 0,
  takenKeySignature: '09:00:pending',
  takenByTime: {},
  skippedByTime: {},
  statusByTime: { '09:00': 'pending' },
  nextUntakenSchedTime: '09:00',
  nextUntakenSchedLabel: 'Morning',
  allTakenToday: false,
  hasPartialTaken: false,
  isDueToday: true,
  stats: {
    dailyRate: 1,
    daysRemaining: 24,
    estimatedEmptyDateStr: '2027-01-22',
    needsRefillSoon: false,
    recommendedRefillDateStr: '2027-01-17',
  },
};

interface StubAnim {
  el: Element;
  keyframes: Keyframe[] | PropertyIndexedKeyframes | null;
  options: number | KeyframeAnimationOptions | undefined;
  onfinish: ((ev: Event) => void) | null;
  oncancel: ((ev: Event) => void) | null;
  finished: Promise<Animation>;
  cancel: () => void;
  finish: () => void;
}

function installStubAnimations() {
  const created: StubAnim[] = [];
  const orig = Element.prototype.animate;
  Element.prototype.animate = function animateStub(
    this: Element,
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions
  ) {
    const anim: StubAnim = {
      el: this,
      keyframes,
      options,
      onfinish: null,
      oncancel: null,
      finished: Promise.resolve({} as Animation),
      cancel() {
        this.oncancel?.(new Event('cancel'));
      },
      finish() {
        this.onfinish?.(new Event('finish'));
      },
    };
    created.push(anim);
    return anim as unknown as Animation;
  };
  return {
    created,
    restore() {
      Element.prototype.animate = orig;
    },
  };
}

function mockRect(el: Element, rect: Partial<DOMRect>) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: rect.left ?? 0,
      y: rect.top ?? 0,
      left: rect.left ?? 0,
      top: rect.top ?? 0,
      width: rect.width ?? 340,
      height: rect.height ?? 72,
      right: (rect.left ?? 0) + (rect.width ?? 340),
      bottom: (rect.top ?? 0) + (rect.height ?? 72),
      toJSON: () => ({}),
    }),
  });
}

describe('Title-Only Popup vs Rest-Area Dropdown + Hero Card Expansion', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearCardExpandOrigin();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    clearCardExpandOrigin();
    vi.restoreAllMocks();
  });

  it('TaskListRow & ScheduleEventListRow open popup only on title click and toggle dropdown on rest area', async () => {
    const onRowClick = vi.fn();
    const onToggleTaskExpand = vi.fn();
    const onOpenEditEvent = vi.fn();
    const onToggleEventExpand = vi.fn();

    await act(async () => {
      root.render(
        <div>
          <TaskListRow
            task={SAMPLE_TASK}
            todayStr={TODAY_STR}
            groupRadiusClass="rounded-2xl"
            isExpanded={false}
            inlineSubtaskDraft=""
            isCompleting={false}
            isFading={false}
            isAnimating={false}
            isCelebrating={false}
            celebrationKey={0}
            isBulkSelectMode={false}
            isBulkSelected={false}
            isDraggingThis={false}
            dropPositionOnThis={null}
            isRecentlyCreated={false}
            isTaskRunningInPiP={false}
            isThisTaskFocused={false}
            isPomRunning={false}
            focusTimeRemaining={0}
            isArchived={false}
            activeTagFilterLower=""
            goals={[]}
            tags={[]}
            onRowPointerDown={vi.fn()}
            onRowClick={onRowClick}
            onToggleBulkId={vi.fn()}
            onToggleTaskWithAnim={vi.fn()}
            onToggleExpand={onToggleTaskExpand}
            onToggleArchiveTask={vi.fn()}
            onToggleSubtask={vi.fn()}
            onInlineSubtaskChange={vi.fn()}
            onAddInlineSubtask={vi.fn()}
            onCycleEisenhower={vi.fn()}
            onTagFilterClick={vi.fn()}
            onUpdateTaskGoal={vi.fn()}
            onOpenEditTask={vi.fn()}
            onFocusAction={vi.fn()}
          />
          <ScheduleEventListRow
            sched={SAMPLE_EVENT}
            todayStr={TODAY_STR}
            groupRadiusClass="rounded-2xl"
            isExpanded={false}
            isCompletingSched={false}
            isFadingSched={false}
            isAnimating={false}
            isCelebrating={false}
            celebrationKey={0}
            onOpenEditEvent={onOpenEditEvent}
            onToggleScheduleWithAnim={vi.fn()}
            onToggleExpand={onToggleEventExpand}
            onDeleteScheduleItem={vi.fn()}
          />
        </div>
      );
    });

    const taskCard = container.querySelector<HTMLElement>(`[data-task-id="${SAMPLE_TASK.id}"]`)!;
    mockRect(taskCard, { left: 16, top: 80, width: 320, height: 64 });
    const taskTitle = taskCard.querySelector('h4')!;
    const eventCard = container.querySelector<HTMLElement>(`[data-task-id="${SAMPLE_EVENT.id}"]`)!;
    const eventTitle = eventCard.querySelector('h4')!;

    await act(async () => {
      taskCard.click();
    });
    expect(onToggleTaskExpand).toHaveBeenCalledWith(SAMPLE_TASK.id);
    expect(onRowClick).not.toHaveBeenCalled();

    await act(async () => {
      taskTitle.click();
    });
    expect(onRowClick).toHaveBeenCalledWith(SAMPLE_TASK);
    expect(onToggleTaskExpand).toHaveBeenCalledTimes(1);
    expect(peekCardExpandOrigin(SAMPLE_TASK.id)).not.toBeNull();
    clearCardExpandOrigin();

    await act(async () => {
      eventCard.click();
    });
    expect(onToggleEventExpand).toHaveBeenCalledWith(SAMPLE_EVENT.id);
    expect(onOpenEditEvent).not.toHaveBeenCalled();

    await act(async () => {
      eventTitle.click();
    });
    expect(onOpenEditEvent).toHaveBeenCalledWith(SAMPLE_EVENT);
    expect(onToggleEventExpand).toHaveBeenCalledTimes(1);
  });

  it('UniformTaskCard opens popup only on title click and expands dropdown on rest area', async () => {
    const onOpenDetailTask = vi.fn();

    await act(async () => {
      root.render(
        <UniformTaskCard
          task={SAMPLE_TASK}
          onToggleTask={vi.fn()}
          onToggleStar={vi.fn()}
          onOpenDetailTask={onOpenDetailTask}
        />
      );
    });

    const card = container.querySelector<HTMLElement>(`[data-task-id="${SAMPLE_TASK.id}"]`)!;
    const titleSpan = card.querySelector<HTMLElement>(`span[title="${SAMPLE_TASK.title}"]`)!;
    const expandBtn = card.querySelector<HTMLButtonElement>('button[aria-expanded]')!;

    expect(expandBtn.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      card.click();
    });
    expect(expandBtn.getAttribute('aria-expanded')).toBe('true');
    expect(onOpenDetailTask).not.toHaveBeenCalled();

    await act(async () => {
      titleSpan.click();
    });
    expect(onOpenDetailTask).toHaveBeenCalledWith(SAMPLE_TASK);
    expect(expandBtn.getAttribute('aria-expanded')).toBe('true');
  });

  it('HabitCardItem, BillCardItem, GoalCardItem, and MedicationCardItem open popup only on title click and trigger dropdown on rest area', async () => {
    const onSelectHabit = vi.fn();
    const onToggleHabitExpand = vi.fn();
    const onSelectBill = vi.fn();
    const onEditGoal = vi.fn();
    const onToggleGoalExpand = vi.fn();
    const onSelectMed = vi.fn();

    await act(async () => {
      root.render(
        <div>
          <HabitCardItem
            habit={SAMPLE_HABIT}
            habitIdx={0}
            groupIdx={0}
            totalInList={1}
            selectedDateStr={TODAY_STR}
            weekDays={[
              { dateStr: TODAY_STR, dayName: 'Tue', dayNumber: '29', isToday: true, isSelected: true },
            ]}
            isDarkMode={false}
            canDrag={false}
            isCheckedToday={false}
            isSubStepsExpanded={false}
            isAnimating={false}
            isCelebrating={false}
            celebrationKey={0}
            isRunningInPiP={false}
            isSessionActiveOnThis={false}
            sessionIsRunning={false}
            sessionTimeRemaining={0}
            hydrationTotalMl={0}
            hydrationTargetMl={2000}
            hydrationPreferredUnit="ml"
            onSelectDetail={onSelectHabit}
            onToggleHabitDay={vi.fn()}
            onToggleExpandSubSteps={onToggleHabitExpand}
            onReorderHabits={vi.fn()}
            onToggleArchiveHabit={vi.fn()}
            onDeleteHabit={vi.fn()}
            onPauseSession={vi.fn()}
            onResumeSession={vi.fn()}
            onStartTimer={vi.fn()}
            onAddWater={vi.fn()}
            onUpdateHabitCounter={vi.fn()}
            onToggleSubStep={vi.fn()}
          />
          <BillCardItem
            bill={SAMPLE_BILL}
            idx={0}
            colTotal={1}
            badgeLabel="Due Today"
            badgeTone="today"
            isMenuOpen={false}
            isConfirmingDelete={false}
            isDarkMode={false}
            currencySymbol="₹"
            onSelectDetail={onSelectBill}
            onOpenSplitter={vi.fn()}
            onOpenEdit={vi.fn()}
            onToggleMenu={vi.fn()}
            onCloseMenu={vi.fn()}
            onDuplicate={vi.fn()}
            onToggleArchive={vi.fn()}
            onRequestConfirmDelete={vi.fn()}
            onCancelConfirmDelete={vi.fn()}
            onConfirmDelete={vi.fn()}
            onOpenPay={vi.fn()}
            onRevertPayment={vi.fn()}
          />
          <GoalCardItem
            goal={SAMPLE_GOAL}
            goalIdx={0}
            colTotal={1}
            metrics={undefined}
            todayStr={TODAY_STR}
            isExpanded={false}
            isDarkMode={false}
            tags={[]}
            onToggleArchive={vi.fn()}
            onEditGoal={onEditGoal}
            onToggleExpanded={onToggleGoalExpand}
            onToggleTask={vi.fn()}
            onToggleHabitDay={vi.fn()}
            onOpenLinkEntities={vi.fn()}
          />
          <MedicationCardItem
            med={SAMPLE_MED}
            medIdx={0}
            colTotal={1}
            todayStr={TODAY_STR}
            summary={SAMPLE_MED_SUMMARY}
            pendingSpacingConfirm={null}
            onSelectDetail={onSelectMed}
            onAttemptTakeDose={vi.fn()}
            onUnlogDose={vi.fn()}
            onConfirmSpacingLogAnyway={vi.fn()}
            onCancelSpacingConfirm={vi.fn()}
            onSendRefillReminder={vi.fn()}
          />
        </div>
      );
    });

    // Habit
    const habitCard = container.querySelector<HTMLElement>(`[data-habit-id="${SAMPLE_HABIT.id}"]`)!;
    const habitTitle = habitCard.querySelector('h4')!;
    await act(async () => {
      habitCard.click();
    });
    expect(onToggleHabitExpand).toHaveBeenCalledWith(SAMPLE_HABIT.id);
    expect(onSelectHabit).not.toHaveBeenCalled();
    await act(async () => {
      habitTitle.click();
    });
    expect(onSelectHabit).toHaveBeenCalledWith(SAMPLE_HABIT);

    // Bill
    const billCard = container.querySelector<HTMLElement>(`[data-bill-id="${SAMPLE_BILL.id}"]`)!;
    const billTitle = billCard.querySelector('h4')!;
    const billExpandBtn = billCard.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(billExpandBtn.getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      billCard.click();
    });
    expect(billExpandBtn.getAttribute('aria-expanded')).toBe('true');
    expect(onSelectBill).not.toHaveBeenCalled();
    await act(async () => {
      billTitle.click();
    });
    expect(onSelectBill).toHaveBeenCalledWith(SAMPLE_BILL);

    // Goal
    const goalCard = container.querySelector<HTMLElement>(`[data-goal-id="${SAMPLE_GOAL.id}"]`)!;
    const goalTitle = goalCard.querySelector('h3')!;
    await act(async () => {
      goalCard.click();
    });
    expect(onToggleGoalExpand).toHaveBeenCalledWith(SAMPLE_GOAL.id);
    expect(onEditGoal).not.toHaveBeenCalled();
    await act(async () => {
      goalTitle.click();
    });
    expect(onEditGoal).toHaveBeenCalledWith(SAMPLE_GOAL);

    // Medication
    const medCard = container.querySelector<HTMLElement>(`[data-med-id="${SAMPLE_MED.id}"]`)!;
    const medTitle = medCard.querySelector('h3')!;
    const medExpandBtn = medCard.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(medExpandBtn.getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      medCard.click();
    });
    expect(medExpandBtn.getAttribute('aria-expanded')).toBe('true');
    expect(onSelectMed).not.toHaveBeenCalled();
    await act(async () => {
      medTitle.click();
    });
    expect(onSelectMed).toHaveBeenCalledWith(SAMPLE_MED);
  });

  it('CompactActionItemCard and ActivityCard open popup only on title click', async () => {
    const onCompactDetails = vi.fn();
    const onActivityDetail = vi.fn();

    await act(async () => {
      root.render(
        <div>
          <CompactActionItemCard
            id="c_1"
            type="task"
            title="Compact Task"
            subtitle="Quick check"
            completed={false}
            onToggle={vi.fn()}
            onClickDetails={onCompactDetails}
          />
          <ActivityCard
            activity={SAMPLE_TASK}
            type="task"
            onToggle={vi.fn()}
            onOpenDetail={onActivityDetail}
          />
        </div>
      );
    });

    const compactH4 = container.querySelectorAll('h4')[0];
    const compactRoot = compactH4.closest('div.rounded-2xl') as HTMLElement;
    await act(async () => {
      compactRoot.click();
    });
    expect(onCompactDetails).not.toHaveBeenCalled();
    await act(async () => {
      compactH4.click();
    });
    expect(onCompactDetails).toHaveBeenCalledTimes(1);

    const activityH4 = container.querySelectorAll('h4')[1];
    const activityRoot = activityH4.closest('div.rounded-xl') as HTMLElement;
    await act(async () => {
      activityRoot.click();
    });
    expect(onActivityDetail).not.toHaveBeenCalled();
    await act(async () => {
      activityH4.click();
    });
    expect(onActivityDetail).toHaveBeenCalledWith(SAMPLE_TASK);
  });

  it('captures card bounds and plays floating rounded-[28px] hero expand & reverse exit on UnifiedFormModal and BillDetailModal', async () => {
    const stubs = installStubAnimations();
    expect(HERO_CARD_POSITION_CLASS).not.toContain('select-none');
    expect(HERO_CARD_SHELL_CLASS).toContain('rounded-[28px]');

    const fakeSourceCard = document.createElement('div');
    fakeSourceCard.setAttribute('data-bill-id', SAMPLE_BILL.id);
    mockRect(fakeSourceCard, { left: 24, top: 140, width: 340, height: 96 });
    const origin = captureCardExpandOrigin(fakeSourceCard, SAMPLE_BILL.id);
    expect(origin).not.toBeNull();
    expect(consumeCardExpandOrigin(SAMPLE_BILL.id)).not.toBeNull();

    // Capture again so BillDetailModal consumes it
    captureCardExpandOrigin(fakeSourceCard, SAMPLE_BILL.id);
    const onCloseDetail = vi.fn();

    await act(async () => {
      root.render(
        <BillDetailModal
          bill={SAMPLE_BILL}
          onClose={onCloseDetail}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
        />
      );
    });

    const heroRoot = document.body.querySelector<HTMLElement>('[data-hero-card="true"]');
    expect(heroRoot).not.toBeNull();
    const heroShell = Array.from(heroRoot!.children).find((el) =>
      el.className.includes('rounded-[28px]')
    ) as HTMLElement | undefined;
    expect(heroShell).toBeDefined();

    // Enter WAAPI animation triggered on mount
    expect(stubs.created.length).toBeGreaterThanOrEqual(1);
    const enterAnim = stubs.created[0];
    expect(Array.isArray(enterAnim.keyframes)).toBe(true);
    const enterFrames = enterAnim.keyframes as Keyframe[];
    expect(String(enterFrames[0].clipPath)).toContain('inset(');
    expect(String(enterFrames[1].transform)).toContain('scale(1)');

    // Close triggers reverse exit animation and waits before invoking onClose
    const closeBtn = heroShell!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
    const beforeExitCount = stubs.created.length;
    await act(async () => {
      closeBtn.click();
    });
    expect(onCloseDetail).not.toHaveBeenCalled();
    expect(stubs.created.length).toBeGreaterThan(beforeExitCount);

    const exitAnim = stubs.created[beforeExitCount];
    await act(async () => {
      exitAnim.finish();
    });
    expect(onCloseDetail).toHaveBeenCalledTimes(1);

    // UnifiedFormModal enters hero card mode when origin is captured
    captureCardExpandOrigin(fakeSourceCard, 'goal_1');
    const onCloseForm = vi.fn();
    await act(async () => {
      root.render(
        <UnifiedFormModal isOpen={true} onClose={onCloseForm} title="Edit Goal">
          <div>Body</div>
        </UnifiedFormModal>
      );
    });
    const formHeroRoot = document.body.querySelector<HTMLElement>('[data-hero-card="true"]');
    expect(formHeroRoot).not.toBeNull();
    const formHeroShell = Array.from(formHeroRoot!.children).find((el) =>
      el.className.includes('rounded-[28px]')
    );
    expect(formHeroShell).toBeDefined();

    stubs.restore();
  });
});
