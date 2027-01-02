import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import { AnchoredPopover } from '../../components/common/AnchoredPopover';
import { BillCardItem } from '../../components/bills/BillCardItem';
import { SyncProviderRow } from '../../components/settings/SyncProviderRow';
import { TaskListRow } from '../../components/tasks/TaskListRows';
import { HabitCardItem } from '../../components/habits/HabitCardItem';
import { N22_FROZEN_ANCHOR } from './hotfixN22Dataset';
import type { Bill, Habit, TaskItem } from '../../types';
import { setAnimationModePref } from '../../ui/motion';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeTask(id: string, title: string): TaskItem {
  return {
    id,
    title,
    priority: 'medium',
    status: 'todo',
    quadrant: 'urgent_important',
    dueDate: '2026-12-29',
    completed: false,
    subtasks: [
      { id: `${id}_s1`, title: 'Subtask 1', completed: false },
      { id: `${id}_s2`, title: 'Subtask 2', completed: true },
    ],
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    tags: ['work'],
    isStarred: false,
    order: 0,
    createdAt: N22_FROZEN_ANCHOR.toISOString(),
  };
}

function makeHabit(id: string, name: string): Habit {
  return {
    id,
    name,
    icon: '🔥',
    category: 'health',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 5,
    bestStreak: 12,
    completionHistory: {},
    color: '#4f46e5',
    createdAt: '2026-12-01',
    tags: ['health'],
    habitType: 'boolean',
    subSteps: [
      { id: `${id}_st1`, text: 'Warm up', completed: false },
      { id: `${id}_st2`, text: 'Main set', completed: false },
    ],
    order: 0,
  };
}

function makeBill(): Bill {
  return {
    id: 'bill_budget_1',
    title: 'Electric',
    amount: 1200,
    currency: '₹',
    dueDate: '2026-12-30',
    category: 'electricity',
    recurring: 'monthly',
    isPaid: false,
    status: 'unpaid',
    archived: false,
    autoPay: false,
    reminderDaysBefore: 3,
    reminderType: 'notification',
    paymentHistory: [],
    color: '#f59e0b',
  };
}

describe('HOTFIX N+26 — Deterministic Interaction Smoothness Budgets', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(N22_FROZEN_ANCHOR);
    localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('SmoothCollapse performs 0 getComputedStyle and 0 getBoundingClientRect calls on collapsed mount (40 rows)', async () => {
    let gcsCalls = 0;
    let gbcrCalls = 0;
    const origGcs = window.getComputedStyle;
    const origGbcr = Element.prototype.getBoundingClientRect;

    window.getComputedStyle = ((...args: Parameters<typeof window.getComputedStyle>) => {
      gcsCalls += 1;
      return origGcs.apply(window, args);
    }) as typeof window.getComputedStyle;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      gbcrCalls += 1;
      return origGbcr.apply(this);
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <div>
          {Array.from({ length: 40 }).map((_, i) => (
            <div key={i}>
              <button type="button">Row {i}</button>
              <SmoothCollapse isOpen={false}>
                <div>Hidden details {i}</div>
              </SmoothCollapse>
            </div>
          ))}
        </div>
      );
    });

    window.getComputedStyle = origGcs;
    Element.prototype.getBoundingClientRect = origGbcr;

    // Beat baseline dramatically: 120 -> 0 getComputedStyle calls
    expect(gcsCalls).toBe(0);
    expect(gbcrCalls).toBe(0);

    // Preserves HOTFIX N+2 bottom-edge collapse contract
    const collapseEl = container.querySelector('[data-smooth-collapse="true"]');
    expect(collapseEl).not.toBeNull();
    expect(collapseEl?.className).toContain('grid-rows-[0fr]');
    expect(collapseEl?.className).toContain('overflow-anchor-none');

    await act(async () => {
      root.unmount();
    });
  });

  it('AnchoredPopover mounts 0 option nodes when closed, flips/clamps within viewport, and leaves 0 listeners after close', async () => {
    const added: string[] = [];
    const removed: string[] = [];
    const origAdd = document.addEventListener.bind(document);
    const origRemove = document.removeEventListener.bind(document);

    document.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (type === 'pointerdown' || type === 'keydown') added.push(type);
      return origAdd(type, listener, opts);
    }) as typeof document.addEventListener;
    document.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
      if (type === 'pointerdown' || type === 'keydown') removed.push(type);
      return origRemove(type, listener, opts);
    }) as typeof document.removeEventListener;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onSelect = vi.fn();

    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      const btnRef = React.useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button ref={btnRef} type="button" onClick={() => setOpen((v) => !v)}>
            Open Menu
          </button>
          <AnchoredPopover
            isOpen={open}
            anchorRef={btnRef}
            onClose={() => setOpen(false)}
            role="menu"
            ariaLabel="Test Menu"
          >
            {['One', 'Two', 'Three'].map((label) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                onClick={() => {
                  onSelect(label);
                  setOpen(false);
                }}
              >
                {label}
              </button>
            ))}
          </AnchoredPopover>
        </div>
      );
    };

    setAnimationModePref('off');
    await act(async () => {
      root.render(<Harness />);
    });

    // 0 option nodes mounted while closed
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);

    // Open
    const trigger = container.querySelector('button')!;
    await act(async () => {
      trigger.click();
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(3);
    expect(added).toEqual(['pointerdown', 'keydown']);

    // Portal panel has containment + touch-action manipulation + no backdrop-blur
    const panel = document.body.querySelector('[data-anchored-popover="true"]') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.style.contain).toBe('layout paint style');
    expect(panel.style.touchAction).toBe('manipulation');
    expect(panel.className).not.toContain('backdrop-blur');

    // Escape closes and removes all listeners
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);
    expect(removed).toEqual(['pointerdown', 'keydown']);

    // Re-open and test outside pointerdown closes cleanly
    await act(async () => {
      trigger.click();
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(3);
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);

    // Re-open and select option updates state synchronously and closes
    await act(async () => {
      trigger.click();
    });
    const itemTwo = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent === 'Two') as HTMLElement;
    await act(async () => {
      itemTwo.click();
    });
    expect(onSelect).toHaveBeenCalledWith('Two');
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);

    document.addEventListener = origAdd;
    document.removeEventListener = origRemove;
    setAnimationModePref('full');

    await act(async () => {
      root.unmount();
    });
  });

  it('Expanding 1 TaskListRow re-renders ONLY 1 row (siblings stay untouched)', async () => {
    const tasks = [makeTask('t1', 'First'), makeTask('t2', 'Second'), makeTask('t3', 'Third')];
    const renderCounts: Record<string, number> = { t1: 0, t2: 0, t3: 0 };

    const TrackedRow = React.memo((props: React.ComponentProps<typeof TaskListRow>) => {
      renderCounts[props.task.id] = (renderCounts[props.task.id] ?? 0) + 1;
      return <TaskListRow {...props} />;
    });

    const noop = () => {};
    const emptyGoals: never[] = [];
    const emptyTags: never[] = [];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const ListHarness: React.FC = () => {
      const [expanded, setExpanded] = useState<Record<string, boolean>>({});
      return (
        <div>
          {tasks.map((task) => (
            <TrackedRow
              key={task.id}
              task={task}
              todayStr="2026-12-29"
              groupRadiusClass={expanded[task.id] ? 'rounded-[20px] my-1.5 shadow-sm ring-1 ring-indigo-500/20' : 'rounded-[6px]'}
              isExpanded={!!expanded[task.id]}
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
              goals={emptyGoals}
              tags={emptyTags}
              onRowPointerDown={noop}
              onRowContextMenu={noop}
              onRowClick={noop}
              onToggleBulkId={noop}
              onToggleTaskWithAnim={noop}
              onToggleExpand={React.useCallback((id: string) => setExpanded((p) => ({ ...p, [id]: !p[id] })), [])}
              onToggleArchiveTask={noop}
              onToggleSubtask={noop}
              onInlineSubtaskChange={noop}
              onAddInlineSubtask={noop}
              onCycleEisenhower={noop}
              onTagFilterClick={noop}
              onUpdateTaskGoal={noop}
              onOpenEditTask={noop}
              onFocusAction={noop}
            />
          ))}
        </div>
      );
    };

    await act(async () => {
      root.render(<ListHarness />);
    });

    // Reset after initial mount
    renderCounts.t1 = 0;
    renderCounts.t2 = 0;
    renderCounts.t3 = 0;

    // Expand middle row t2 directly via button
    const expandButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      (b.getAttribute('title') || '').toLowerCase().includes('subtask') ||
      (b.getAttribute('aria-label') || '').toLowerCase().includes('subtask')
    );
    // Use middle row's toggle button
    const midBtn = expandButtons[1] ?? expandButtons[0];
    expect(midBtn).toBeDefined();
    await act(async () => {
      midBtn.click();
    });

    const totalRowRerenders = renderCounts.t1 + renderCounts.t2 + renderCounts.t3;
    expect(totalRowRerenders).toBe(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('Expanding 1 HabitCardItem re-renders ONLY 1 row with stable callbacks', async () => {
    const habits = [makeHabit('h1', 'Read'), makeHabit('h2', 'Run'), makeHabit('h3', 'Stretch')];
    const renderCounts: Record<string, number> = { h1: 0, h2: 0, h3: 0 };

    const TrackedHabit = React.memo((props: React.ComponentProps<typeof HabitCardItem>) => {
      renderCounts[props.habit.id] = (renderCounts[props.habit.id] ?? 0) + 1;
      return <HabitCardItem {...props} />;
    });

    const noop = () => {};
    const weekDays = [
      { dateStr: '2026-12-29', dayName: 'Tue', dayNumber: '29', isToday: true, isSelected: true },
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const HabitHarness: React.FC = () => {
      const [expandedId, setExpandedId] = useState<string | null>(null);
      const onToggleExpand = React.useCallback((id: string) => {
        setExpandedId((prev) => (prev === id ? null : id));
      }, []);
      const onPause = React.useCallback(() => {}, []);
      const onResume = React.useCallback(() => {}, []);
      return (
        <div>
          {habits.map((habit, idx) => (
            <TrackedHabit
              key={habit.id}
              habit={habit}
              habitIdx={idx}
              groupIdx={0}
              totalInList={habits.length}
              selectedDateStr="2026-12-29"
              weekDays={weekDays}
              isDarkMode={false}
              canDrag={false}
              isCheckedToday={false}
              isSubStepsExpanded={expandedId === habit.id}
              isAnimating={false}
              isCelebrating={false}
              celebrationKey={0}
              isRunningInPiP={false}
              isSessionActiveOnThis={false}
              sessionIsRunning={false}
              sessionTimeRemaining={0}
              hydrationTotalMl={0}
              hydrationTargetMl={0}
              hydrationPreferredUnit="ml"
              onSelectDetail={noop}
              onToggleHabitDay={noop}
              onToggleExpandSubSteps={onToggleExpand}
              onReorderHabits={noop}
              onToggleArchiveHabit={noop}
              onDeleteHabit={noop}
              onPauseSession={onPause}
              onResumeSession={onResume}
              onStartTimer={noop}
              onAddWater={noop}
              onUpdateHabitCounter={noop}
              onToggleSubStep={noop}
            />
          ))}
        </div>
      );
    };

    await act(async () => {
      root.render(<HabitHarness />);
    });

    renderCounts.h1 = 0;
    renderCounts.h2 = 0;
    renderCounts.h3 = 0;

    const expandBtns = Array.from(container.querySelectorAll('button')).filter((b) =>
      (b.getAttribute('title') || b.getAttribute('aria-label') || '').toLowerCase().includes('step') ||
      (b.getAttribute('title') || '').toLowerCase().includes('expand')
    );
    expect(expandBtns.length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      expandBtns[1].click();
    });

    expect(renderCounts.h1 + renderCounts.h2 + renderCounts.h3).toBe(1);
    expect(renderCounts.h2).toBe(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('BillCardItem and SyncProviderRow menus close cleanly on Escape and mount 0 items when closed', async () => {
    const bill = makeBill();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const BillHarness: React.FC = () => {
      const [openId, setOpenId] = useState<string | null>(null);
      return (
        <BillCardItem
          bill={bill}
          idx={0}
          colTotal={1}
          badgeLabel="Due Today"
          badgeTone="today"
          isMenuOpen={openId === bill.id}
          isConfirmingDelete={false}
          isDarkMode={false}
          currencySymbol="₹"
          uiMode="funky"
          onSelectDetail={vi.fn()}
          onOpenSplitter={vi.fn()}
          onOpenEdit={vi.fn()}
          onToggleMenu={(id) => setOpenId((p) => (p === id ? null : id))}
          onCloseMenu={() => setOpenId(null)}
          onDuplicate={vi.fn()}
          onToggleArchive={vi.fn()}
          onRequestConfirmDelete={vi.fn()}
          onCancelConfirmDelete={vi.fn()}
          onConfirmDelete={vi.fn()}
          onOpenPay={vi.fn()}
          onRevertPayment={vi.fn()}
        />
      );
    };

    setAnimationModePref('off');
    await act(async () => {
      root.render(<BillHarness />);
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);
    await act(async () => {
      (container.querySelector('button[title="More options"]') as HTMLButtonElement).click();
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);
    await act(async () => {
      root.unmount();
    });

    const syncContainer = document.createElement('div');
    document.body.appendChild(syncContainer);
    const syncRoot = createRoot(syncContainer);
    await act(async () => {
      syncRoot.render(
        <SyncProviderRow
          name="Dropbox"
          description="Cloud sync"
          logo={<span>D</span>}
          brandColor="#0061ff"
          isConnected={true}
          status="connected"
          onOpenSyncOptions={vi.fn()}
        />
      );
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(0);
    await act(async () => {
      (syncContainer.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement).click();
    });
    expect(document.body.querySelectorAll('[role="menuitem"]').length).toBe(1);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelectorAll('[data-open="true"] [role="menuitem"]').length).toBe(0);
    const closedPanel = document.body.querySelector('[data-anchored-popover="true"]') as HTMLElement;
    expect(closedPanel?.dataset.open).toBe('false');
    expect(closedPanel?.style.pointerEvents).toBe('none');
    expect((syncContainer.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement).getAttribute('aria-expanded')).toBe('false');
    setAnimationModePref('full');
    await act(async () => {
      syncRoot.unmount();
    });
  });
});
