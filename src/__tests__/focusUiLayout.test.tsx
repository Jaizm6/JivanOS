import fs from 'node:fs';
import path from 'node:path';
import React, { act, useEffect } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppProvider,
  flushPendingStorageWrites,
  useAppActions,
  useAppSelector,
} from '../context/AppContext';
import { useFocusSession } from '../context/FocusSessionContext';
import { FocusPage } from '../components/focus/FocusPage';
import { Sidebar } from '../components/layout/Sidebar';
import { DraggablePiPWidget } from '../components/common/DraggablePiPWidget';
import { UniformTaskCard } from '../components/tasks/UniformTaskCard';
import { TasksWidget } from '../components/dashboard/widgets/TasksWidget';
import { HabitCardItem } from '../components/habits/HabitCardItem';
import { GoalCardItem } from '../components/goals/GoalCardItem';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';
import {
  FOCUS_UI_CONSTANTS,
  FOCUS_UI_SAMPLE_GOAL,
  FOCUS_UI_SAMPLE_HABIT,
  FOCUS_UI_SAMPLE_TASK_A,
  FOCUS_UI_SAMPLE_TASK_B,
} from './focusUiConstants';
import { formatLocalDate } from '../utils/date';
import { Goal, Habit, PomodoroSession, TaskItem } from '../types';

function installShims() {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  if (typeof globalThis.ResizeObserver === 'undefined') {
    (globalThis as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof globalThis.IntersectionObserver === 'undefined') {
    (globalThis as any).IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  }
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = function () {};
  if (!window.scrollTo) window.scrollTo = function () {};
  if (!window.requestAnimationFrame) {
    window.requestAnimationFrame = (cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(Date.now()), 0);
  }
  if (!window.cancelAnimationFrame) {
    window.cancelAnimationFrame = (id: number) => window.clearTimeout(id);
  }
}

function makeTask(id: string, title: string): TaskItem {
  const today = formatLocalDate(new Date());
  return {
    id,
    title,
    status: 'todo',
    completed: false,
    priority: 'medium',
    quadrant: 'urgent_important',
    dueDate: today,
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    tags: [],
    subtasks: [],
    order: 0,
    createdAt: new Date().toISOString(),
  };
}

function makeHabit(id: string, name: string, overrides: Partial<Habit> = {}): Habit {
  return {
    id,
    name,
    category: 'mindfulness',
    icon: 'sparkles',
    color: 'indigo',
    frequency: 'daily',
    streak: 0,
    bestStreak: 0,
    history: {},
    targetDaysPerWeek: 7,
    reminders: [],
    createdAt: new Date().toISOString(),
    ...overrides,
  } as Habit;
}

function makeGoal(id: string, title: string): Goal {
  return {
    id,
    title,
    category: 'work',
    targetDate: formatLocalDate(new Date(Date.now() + 7 * 86400000)),
    progress: 25,
    status: 'on_track',
    color: 'indigo',
    milestones: [],
    createdAt: new Date().toISOString(),
  };
}

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '__tests__' || entry.name === 'tests' || entry.name === 'node_modules') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function assertIconOnlyButtonsHaveAriaLabels(rootEl: ParentNode, scopeName: string) {
  const buttons = Array.from(rootEl.querySelectorAll('button'));
  const offenders: string[] = [];
  for (const btn of buttons) {
    const text = (btn.textContent || '').trim();
    if (text.length > 0) continue;
    const aria = (btn.getAttribute('aria-label') || '').trim();
    const ariaBy = (btn.getAttribute('aria-labelledby') || '').trim();
    if (!aria && !ariaBy) {
      offenders.push(btn.outerHTML.slice(0, 120));
    }
  }
  expect(offenders, `Icon-only buttons without aria-label in ${scopeName}`).toEqual([]);
}

interface HarnessAPI {
  focus: ReturnType<typeof useFocusSession>;
  actions: ReturnType<typeof useAppActions>;
  activeTab: string;
  isSidebarCollapsed: boolean;
}

describe('HOTFIX N+12 — Focus Page, Sidebar Row & Floating Pill UI', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 10, 0, 0, 0));
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installShims();
    localStorage.clear();
    localStorage.setItem('jivanos_onboarding_dismissed_v1', 'true');
    idb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    flushPendingStorageWrites();
    container.remove();
    idb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function createHarness(apiRef: { current: HarnessAPI | null }, children?: React.ReactNode) {
    const Bridge: React.FC = () => {
      const focus = useFocusSession();
      const actions = useAppActions();
      const activeTab = useAppSelector(s => s.activeTab);
      const isSidebarCollapsed = useAppSelector(s => s.isSidebarCollapsed);
      useEffect(() => {
        apiRef.current = { focus, actions, activeTab, isSidebarCollapsed };
      });
      return null;
    };

    return (
      <AppProvider>
        <Bridge />
        {children}
      </AppProvider>
    );
  }

  it('Sidebar focus row meets 48px/16px geometry, excludes legacy dial UI, and opens Focus page on row tap', async () => {
    const apiRef: { current: HarnessAPI | null } = { current: null };

    await act(async () => {
      root.render(createHarness(apiRef, <Sidebar />));
    });
    await act(async () => {
      apiRef.current!.actions.setIsSidebarCollapsed(false);
    });

    const row = container.querySelector('[data-testid="sidebar-focus-row"]') as HTMLElement | null;
    expect(row).toBeTruthy();
    expect(row!.className).toContain(`h-[${FOCUS_UI_CONSTANTS.SIDEBAR_ROW_HEIGHT}px]`);
    expect(row!.className).toContain(`rounded-[${FOCUS_UI_CONSTANTS.SIDEBAR_ROW_RADIUS}px]`);

    // Must NOT include old dial, duration popover, custom minutes form, ACTIVE, or DRAG DIAL
    const rowText = row!.textContent || '';
    expect(rowText).not.toContain('ACTIVE');
    expect(rowText).not.toContain('DRAG DIAL');
    expect(row!.querySelector('input[type="number"]')).toBeNull();

    // Stopped presets include FOCUS_PRESETS_WORK
    for (const preset of FOCUS_UI_CONSTANTS.FOCUS_PRESETS_WORK) {
      expect(row!.textContent).toContain(String(preset));
    }

    assertIconOnlyButtonsHaveAriaLabels(row!, 'Sidebar focus row (idle)');

    // Start a session -> ring 28x28 r=12 strokeWidth=4 appears
    await act(async () => {
      apiRef.current!.focus.start(
        { itemType: 'task', itemId: FOCUS_UI_SAMPLE_TASK_A.id, title: FOCUS_UI_SAMPLE_TASK_A.title },
        25
      );
    });

    const ringSvg = row!.querySelector('svg[width="28"][height="28"]');
    expect(ringSvg).toBeTruthy();
    const circles = ringSvg!.querySelectorAll('circle');
    expect(circles.length).toBe(2);
    expect(circles[0].getAttribute('r')).toBe(String(FOCUS_UI_CONSTANTS.SIDEBAR_RING_RADIUS));
    expect(circles[0].getAttribute('stroke-width')).toBe(
      String(FOCUS_UI_CONSTANTS.SIDEBAR_RING_STROKE)
    );
    expect(row!.textContent).toContain('25:00');
    expect(row!.textContent).toContain(FOCUS_UI_SAMPLE_TASK_A.title);

    assertIconOnlyButtonsHaveAriaLabels(row!, 'Sidebar focus row (running)');

    // Clicking the row body opens the Focus page
    await act(async () => {
      row!.click();
    });
    expect(apiRef.current!.activeTab).toBe('focus');
    expect(apiRef.current!.isSidebarCollapsed).toBe(true);
  });

  it('enforces mutually exclusive Sidebar row vs Floating pill visibility matrix', async () => {
    const apiRef: { current: HarnessAPI | null } = { current: null };

    await act(async () => {
      root.render(
        createHarness(
          apiRef,
          <>
            <Sidebar />
            <DraggablePiPWidget />
          </>
        )
      );
    });

    const getRow = () => container.querySelector('[data-testid="sidebar-focus-row"]');
    const getPill = () => document.body.querySelector('[data-testid="focus-floating-pill"]');

    // Drawer open + idle + non-focus tab -> row visible, pill hidden
    await act(async () => {
      apiRef.current!.actions.setActiveTab('tasks');
      apiRef.current!.actions.setIsSidebarCollapsed(false);
    });
    expect(getRow()).toBeTruthy();
    expect(getPill()).toBeNull();

    // Drawer closed + idle + non-focus tab -> both hidden
    await act(async () => {
      apiRef.current!.actions.setIsSidebarCollapsed(true);
    });
    expect(getRow()).toBeNull();
    expect(getPill()).toBeNull();

    // Start session -> Drawer closed + running + non-focus tab -> pill visible, row hidden
    await act(async () => {
      apiRef.current!.focus.start(
        { itemType: 'task', itemId: FOCUS_UI_SAMPLE_TASK_A.id, title: FOCUS_UI_SAMPLE_TASK_A.title },
        25
      );
    });
    const pill = getPill() as HTMLElement | null;
    expect(getRow()).toBeNull();
    expect(pill).toBeTruthy();
    expect(pill!.className).toContain(`h-[${FOCUS_UI_CONSTANTS.PILL_HEIGHT}px]`);
    expect(pill!.className).toContain(`rounded-[${FOCUS_UI_CONSTANTS.PILL_RADIUS}px]`);
    expect(pill!.className).toContain(
      `w-[min(${FOCUS_UI_CONSTANTS.PILL_MAX_WIDTH}px,calc(100vw-${FOCUS_UI_CONSTANTS.PILL_VIEWPORT_MARGIN}px))]`
    );
    assertIconOnlyButtonsHaveAriaLabels(pill!, 'DraggablePiPWidget (running)');

    // Drawer open + running + non-focus tab -> row visible, pill hidden
    await act(async () => {
      apiRef.current!.actions.setIsSidebarCollapsed(false);
    });
    expect(getRow()).toBeTruthy();
    expect(getPill()).toBeNull();

    // Drawer closed + paused + non-focus tab -> pill visible, row hidden
    await act(async () => {
      apiRef.current!.focus.pause();
      apiRef.current!.actions.setIsSidebarCollapsed(true);
    });
    expect(getRow()).toBeNull();
    expect(getPill()).toBeTruthy();

    // Drawer closed + paused + focus page open -> both hidden
    await act(async () => {
      apiRef.current!.actions.setActiveTab('focus');
    });
    expect(getRow()).toBeNull();
    expect(getPill()).toBeNull();

    // Drawer closed + running + focus page open -> both hidden
    await act(async () => {
      apiRef.current!.focus.resume();
    });
    expect(getRow()).toBeNull();
    expect(getPill()).toBeNull();

    // Back to tasks + drawer closed -> pill menu opens with Reset, Go to item, Close
    await act(async () => {
      apiRef.current!.actions.setActiveTab('tasks');
    });
    const menuBtn = getPill()!.querySelector('button[aria-label="Focus pill menu"]') as HTMLButtonElement;
    expect(menuBtn).toBeTruthy();
    await act(async () => {
      menuBtn.click();
    });
    const menu = document.body.querySelector('[role="menu"][aria-label="Focus pill actions"]');
    expect(menu).toBeTruthy();
    expect(menu!.textContent).toContain('Reset');
    expect(menu!.textContent).toContain('Go to item');
    expect(menu!.textContent).toContain('Close');

    // Close menu item calls stop() and hides pill
    const closeItem = Array.from(menu!.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Close')
    ) as HTMLButtonElement;
    await act(async () => {
      closeItem.click();
    });
    expect(apiRef.current!.focus.session.status).toBe('idle');
    expect(getPill()).toBeNull();
  });

  it('FocusPage renders 128px ring, reserved 28px control row, aria-pressed toggle, Space shortcut, and today-only focus logs', async () => {
    const now = new Date(2026, 11, 22, 10, 0, 0, 0);
    const yesterday = new Date(2026, 11, 21, 18, 0, 0, 0);
    const seededLogs: PomodoroSession[] = [
      {
        id: 'log_today_focus_1',
        durationMinutes: 25,
        mode: 'work',
        completedAt: now.toISOString(),
      },
      {
        id: 'log_today_focus_2',
        durationMinutes: 15,
        mode: 'work',
        completedAt: new Date(2026, 11, 22, 9, 0, 0, 0).toISOString(),
      },
      {
        id: 'log_today_break',
        durationMinutes: 5,
        mode: 'break',
        completedAt: now.toISOString(),
      },
      {
        id: 'log_yesterday_focus',
        durationMinutes: 45,
        mode: 'work',
        completedAt: yesterday.toISOString(),
      },
    ];
    localStorage.setItem('jivanos_state_v1_pomodoro_logs', JSON.stringify(seededLogs));

    const apiRef: { current: HarnessAPI | null } = { current: null };
    await act(async () => {
      root.render(createHarness(apiRef, <FocusPage />));
    });
    await act(async () => {
      apiRef.current!.actions.setActiveTab('focus');
    });

    const page = container.querySelector('[data-testid="focus-page"]') as HTMLElement;
    expect(page).toBeTruthy();
    expect(page.className).toContain(`max-w-[${FOCUS_UI_CONSTANTS.FOCUS_PAGE_MAX_WIDTH}px]`);
    expect(page.className).toContain(`p-[${FOCUS_UI_CONSTANTS.FOCUS_PAGE_PADDING}px]`);

    // 128px ring with role="timer" and aria-label
    const ring = page.querySelector('[data-testid="focus-progress-ring"]') as HTMLElement;
    expect(ring).toBeTruthy();
    expect(ring.getAttribute('role')).toBe('timer');
    expect(ring.getAttribute('aria-label')).toBeTruthy();
    expect(ring.getAttribute('data-ring-diameter')).toBe(
      String(FOCUS_UI_CONSTANTS.FOCUS_RING_DIAMETER)
    );
    expect(ring.className).toContain(`w-[${FOCUS_UI_CONSTANTS.FOCUS_RING_DIAMETER}px]`);
    expect(ring.className).toContain(`h-[${FOCUS_UI_CONSTANTS.FOCUS_RING_DIAMETER}px]`);

    // Focus/Break toggle uses aria-pressed
    const toggleBtns = Array.from(
      page.querySelectorAll('[role="group"][aria-label="Session mode"] button')
    ) as HTMLButtonElement[];
    expect(toggleBtns.length).toBe(2);
    expect(toggleBtns[0].getAttribute('aria-pressed')).toBe('true');
    expect(toggleBtns[1].getAttribute('aria-pressed')).toBe('false');

    // Reserved 28px control row visible with presets when stopped
    const controlRow = page.querySelector('[data-testid="focus-control-row"]') as HTMLElement;
    expect(controlRow).toBeTruthy();
    expect(controlRow.getAttribute('data-row-height')).toBe(
      String(FOCUS_UI_CONSTANTS.FOCUS_CONTROL_ROW_HEIGHT)
    );
    expect(controlRow.className).toContain(`h-[${FOCUS_UI_CONSTANTS.FOCUS_CONTROL_ROW_HEIGHT}px]`);
    expect(controlRow.querySelectorAll('button').length).toBe(6); // 4 presets + (-5) + (+5)

    // Primary button dimensions
    const primaryBtn = page.querySelector('[data-testid="focus-primary-button"]') as HTMLButtonElement;
    expect(primaryBtn.className).toContain(`w-[${FOCUS_UI_CONSTANTS.FOCUS_PRIMARY_BTN_WIDTH}px]`);
    expect(primaryBtn.className).toContain(`h-[${FOCUS_UI_CONSTANTS.FOCUS_PRIMARY_BTN_HEIGHT}px]`);

    // TODAY summary counts ONLY today's focus logs (2 sessions · 40 min), excludes break & yesterday
    expect(page.querySelector('[data-testid="focus-today-summary"]')?.textContent).toBe(
      '2 sessions · 40 min'
    );

    assertIconOnlyButtonsHaveAriaLabels(page, 'FocusPage (idle)');

    // Space toggles Start -> control row stays mounted with exact 28px height & 0 buttons
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    });
    expect(apiRef.current!.focus.session.status).toBe('running');
    const controlRowWhileRunning = page.querySelector('[data-testid="focus-control-row"]') as HTMLElement;
    expect(controlRowWhileRunning).toBeTruthy();
    expect(controlRowWhileRunning.className).toContain('h-[28px]');
    expect(controlRowWhileRunning.querySelectorAll('button').length).toBe(0);

    // Space inside an input must NOT pause the timer
    const input = document.createElement('input');
    page.appendChild(input);
    input.focus();
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    });
    expect(apiRef.current!.focus.session.status).toBe('running');
    input.remove();

    // Space outside input pauses the timer
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    });
    expect(apiRef.current!.focus.session.status).toBe('paused');
    assertIconOnlyButtonsHaveAriaLabels(page, 'FocusPage (paused)');
  });

  it('switching from running Task A to pending Task B shows hint, pauses Task A, and preserves remaining time', async () => {
    const taskA = makeTask(FOCUS_UI_SAMPLE_TASK_A.id, FOCUS_UI_SAMPLE_TASK_A.title);
    const taskB = makeTask(FOCUS_UI_SAMPLE_TASK_B.id, FOCUS_UI_SAMPLE_TASK_B.title);
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([taskA, taskB]));

    const apiRef: { current: HarnessAPI | null } = { current: null };
    await act(async () => {
      root.render(createHarness(apiRef, <FocusPage />));
    });

    // Start Task A for 25 min, let 90s elapse
    await act(async () => {
      apiRef.current!.focus.start(
        { itemType: 'task', itemId: taskA.id, title: taskA.title },
        25
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(90_000);
    });
    expect(apiRef.current!.focus.session.remainingSec).toBe(25 * 60 - 90);

    // Open Task B without auto-starting -> switching hint shows
    await act(async () => {
      apiRef.current!.focus.openFocus('task', taskB.id, taskB.title);
    });
    expect(apiRef.current!.activeTab).toBe('focus');
    expect(apiRef.current!.focus.session.itemId).toBe(taskA.id);
    expect(apiRef.current!.focus.session.status).toBe('running');

    const hint = container.querySelector('[data-testid="focus-switching-hint"]');
    expect(hint).toBeTruthy();
    expect(hint!.textContent).toContain(`Switching from ${taskA.title}`);

    // Press Start -> pauses Task A with preserved remaining time and starts Task B
    const primaryBtn = container.querySelector('[data-testid="focus-primary-button"]') as HTMLButtonElement;
    await act(async () => {
      primaryBtn.click();
    });

    expect(apiRef.current!.focus.session.itemId).toBe(taskB.id);
    expect(apiRef.current!.focus.session.status).toBe('running');
    const savedA = apiRef.current!.focus.pausedByItem[`task:${taskA.id}`];
    expect(savedA).toBeTruthy();
    expect(savedA.remainingSec).toBe(25 * 60 - 90);
    expect(container.querySelector('[data-testid="focus-switching-hint"]')).toBeNull();

    // Switching from running Task B to Free focus with 15 min preserves Task B and starts 15 min Free focus
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    await act(async () => {
      apiRef.current!.focus.selectFocusTarget(null);
    });
    const preset15 = Array.from(
      container.querySelectorAll('[data-testid="focus-control-row"] button')
    ).find(b => b.textContent?.trim() === '15') as HTMLButtonElement;
    expect(preset15).toBeTruthy();
    await act(async () => {
      preset15.click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="focus-primary-button"]') as HTMLButtonElement).click();
    });
    expect(apiRef.current!.focus.session.itemId).toBeNull();
    expect(apiRef.current!.focus.session.status).toBe('running');
    expect(apiRef.current!.focus.session.durationSec).toBe(15 * 60);
    expect(apiRef.current!.focus.pausedByItem[`task:${taskB.id}`]?.remainingSec).toBe(25 * 60 - 30);
  });

  it('entry points (UniformTaskCard, TasksWidget, HabitCardItem, GoalCardItem) open Focus page without auto-starting', async () => {
    const task = makeTask(FOCUS_UI_SAMPLE_TASK_A.id, FOCUS_UI_SAMPLE_TASK_A.title);
    const habitNoTimer = makeHabit(FOCUS_UI_SAMPLE_HABIT.id, FOCUS_UI_SAMPLE_HABIT.name);
    const goal = makeGoal(FOCUS_UI_SAMPLE_GOAL.id, FOCUS_UI_SAMPLE_GOAL.title);
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([task]));
    localStorage.setItem('jivanos_state_v1_habits', JSON.stringify([habitNoTimer]));
    localStorage.setItem('jivanos_state_v1_goals', JSON.stringify([goal]));

    const onStartHabitTimer = vi.fn();
    const apiRef: { current: HarnessAPI | null } = { current: null };

    await act(async () => {
      root.render(
        createHarness(
          apiRef,
          <>
            <UniformTaskCard
              task={task}
              onToggleTask={vi.fn()}
              onToggleStar={vi.fn()}
              onOpenDetailTask={vi.fn()}
              onOpenEditTask={vi.fn()}
            />
            <TasksWidget />
            <HabitCardItem
              habit={habitNoTimer}
              habitIdx={0}
              groupIdx={0}
              totalInList={1}
              selectedDateStr={formatLocalDate(new Date())}
              weekDays={[]}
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
              onSelectDetail={vi.fn()}
              onToggleHabitDay={vi.fn()}
              onToggleExpandSubSteps={vi.fn()}
              onReorderHabits={vi.fn()}
              onToggleArchiveHabit={vi.fn()}
              onDeleteHabit={vi.fn()}
              onPauseSession={vi.fn()}
              onResumeSession={vi.fn()}
              onStartTimer={onStartHabitTimer}
              onAddWater={vi.fn()}
              onUpdateHabitCounter={vi.fn()}
              onToggleSubStep={vi.fn()}
            />
            <GoalCardItem
              goal={goal}
              goalIdx={0}
              colTotal={1}
              metrics={{
                linkedTasks: [],
                linkedHabits: [],
                totalCount: 0,
                completedCount: 0,
                calculatedProgress: 25,
                isCompleted: false,
                hasLinkedItems: false,
              }}
              todayStr={formatLocalDate(new Date())}
              isExpanded={false}
              isDarkMode={false}
              tags={[]}
              onToggleArchive={vi.fn()}
              onEditGoal={vi.fn()}
              onToggleExpanded={vi.fn()}
              onToggleTask={vi.fn()}
              onToggleHabitDay={vi.fn()}
              onOpenLinkEntities={vi.fn()}
            />
          </>
        )
      );
    });

    // UniformTaskCard focus button opens Focus page without starting timer
    const taskCardFocusBtn = container.querySelector(
      `button[aria-label*="Focus on"], button[aria-label*="focus"]`
    ) as HTMLButtonElement | null;
    expect(taskCardFocusBtn).toBeTruthy();
    await act(async () => {
      taskCardFocusBtn!.click();
    });
    expect(apiRef.current!.activeTab).toBe('focus');
    expect(apiRef.current!.focus.session.status).toBe('idle');

    // Reset tab & click GoalCardItem Focus button
    await act(async () => {
      apiRef.current!.actions.setActiveTab('goals');
    });
    const goalFocusBtn = container.querySelector(
      `button[aria-label="Focus on ${goal.title}"]`
    ) as HTMLButtonElement | null;
    expect(goalFocusBtn).toBeTruthy();
    await act(async () => {
      goalFocusBtn!.click();
    });
    expect(apiRef.current!.activeTab).toBe('focus');
    expect(apiRef.current!.focus.pendingTarget?.itemType).toBe('goal');
    expect(apiRef.current!.focus.pendingTarget?.itemId).toBe(goal.id);
    expect(apiRef.current!.focus.session.status).toBe('idle');

    // HabitCardItem renders Focus control even with NO timerMinutes/durationMinutes
    const habitFocusBtn = container.querySelector(
      `[data-habit-focus-btn="${habitNoTimer.id}"]`
    ) as HTMLButtonElement | null;
    expect(habitFocusBtn).toBeTruthy();
    await act(async () => {
      habitFocusBtn!.click();
    });
    expect(onStartHabitTimer).toHaveBeenCalledWith(habitNoTimer);

    // TasksWidget renders focus action opening Focus page without auto-starting
    await act(async () => {
      apiRef.current!.actions.setActiveTab('dashboard');
    });
    const widgetFocusBtns = Array.from(
      container.querySelectorAll('button[aria-label*="Focus"], button[aria-label*="focus"]')
    ) as HTMLButtonElement[];
    expect(widgetFocusBtns.length).toBeGreaterThan(0);
    await act(async () => {
      widgetFocusBtns[0].click();
    });
    expect(apiRef.current!.activeTab).toBe('focus');
    expect(apiRef.current!.focus.session.status).toBe('idle');
  });

  it('contains zero banned legacy timer identifiers, zero playSuccessChime in timer files, and exactly one formatTimer definition', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = walkSourceFiles(srcRoot);
    const bannedPatterns = [
      'setPipMode',
      'FocusBar',
      'DARK_THEMES',
      'LIGHT_THEMES',
      'VIBRANT_THEMES',
      'jivanos_pip_theme',
      'jivanos_pip_mode',
      'ActiveSessionContext',
      'TODO(N+12)',
      'FocusTimerWidget',
    ];

    const hits: string[] = [];
    const formatTimerDefs: string[] = [];
    const timerFiles = new Set([
      path.resolve(srcRoot, 'context/FocusSessionContext.tsx'),
      path.resolve(srcRoot, 'components/focus/FocusPage.tsx'),
      path.resolve(srcRoot, 'components/layout/Sidebar.tsx'),
      path.resolve(srcRoot, 'components/common/DraggablePiPWidget.tsx'),
    ]);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const token of bannedPatterns) {
        if (content.includes(token)) {
          hits.push(`${path.relative(process.cwd(), file)} contains "${token}"`);
        }
      }
      if (timerFiles.has(file) && content.includes('playSuccessChime')) {
        hits.push(`${path.relative(process.cwd(), file)} contains "playSuccessChime"`);
      }
      if (/\b(?:function|const)\s+formatTimer\b/.test(content)) {
        formatTimerDefs.push(path.relative(process.cwd(), file));
      }
    }

    expect(hits).toEqual([]);
    expect(formatTimerDefs).toEqual(['src/utils/formatTimer.ts']);
  });
});
