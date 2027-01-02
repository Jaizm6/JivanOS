// @vitest-environment happy-dom
import React, { act, Profiler, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskListRow } from '../../components/tasks/TaskListRows';
import { HabitCardItem } from '../../components/habits/HabitCardItem';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import { AnchoredPopover } from '../../components/common/AnchoredPopover';
import {
  ONE_PIECE_MAX_WARM_ROWS,
  clearAllWarmExpandablesForTest,
  getWarmExpandableCount,
  registerWarmExpandable,
  useOnePieceExpand,
} from '../../hooks/useOnePieceExpand';
import type { AppTag, Goal, Habit, TaskItem } from '../../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FROZEN_NOW = new Date(2026, 11, 29, 9, 0, 0, 0);
const TODAY_STR = '2026-12-29';

const SAMPLE_GOALS: Goal[] = [
  {
    id: 'goal_1',
    title: 'Launch v5',
    targetDate: '2027-01-31',
    category: 'work',
    progress: 40,
    status: 'on_track',
    color: '#4f46e5',
    milestones: [],
    createdAt: FROZEN_NOW.toISOString(),
  },
];

const SAMPLE_TAGS: AppTag[] = [{ id: 'tag_work', name: 'work', color: '#4f46e5' }];

function makeTask(id: string, overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id,
    title: `Task ${id}`,
    priority: 'high',
    status: 'todo',
    quadrant: 'urgent_important',
    dueDate: TODAY_STR,
    dueTime: '14:00',
    completed: false,
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    recurring: 'daily',
    tags: ['work'],
    goalId: 'goal_1',
    isStarred: false,
    notes: 'Multi-line context notes',
    subtasks: [
      { id: `${id}_s1`, title: 'Subtask 1', completed: true },
      { id: `${id}_s2`, title: 'Subtask 2', completed: false },
    ],
    order: 0,
    createdAt: FROZEN_NOW.toISOString(),
    ...overrides,
  };
}

function makeHabit(id: string): Habit {
  return {
    id,
    name: `Habit ${id}`,
    icon: '🧘',
    category: 'health',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    currentStreak: 4,
    bestStreak: 12,
    completionHistory: {},
    notes: 'Habit notes visible on frame 1',
    color: '#10b981',
    createdAt: '2026-12-01',
    tags: ['health'],
    habitType: 'boolean',
    subSteps: [
      { id: `${id}_st1`, text: 'Warm up', completed: true },
      { id: `${id}_st2`, text: 'Main set', completed: false },
    ],
    order: 0,
  };
}

interface StubAnim {
  el: Element;
  keyframes: Keyframe[] | PropertyIndexedKeyframes | null;
  options: number | KeyframeAnimationOptions | undefined;
  onfinish: ((ev: Event) => void) | null;
  oncancel: ((ev: Event) => void) | null;
  canceled: boolean;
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
      canceled: false,
      finished: Promise.resolve({} as Animation),
      cancel() {
        if (this.canceled) return;
        this.canceled = true;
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

function mockElementRect(el: Element, rect: Partial<DOMRect>) {
  const full = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 360,
    bottom: 0,
    width: 360,
    height: 0,
    toJSON: () => ({}),
    ...rect,
  } as DOMRect;
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => full,
  });
}

describe('HOTFIX N+28 — One-Piece Card Open/Close Budgets', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
    clearAllWarmExpandablesForTest();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.querySelectorAll('[data-one-piece-ghost="true"]').forEach((g) => g.remove());
    clearAllWarmExpandablesForTest();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('commits exactly 1 time on expand and 1 time on collapse for TaskListRow (0 on sibling) and shows all sections on frame 1', async () => {
    const taskA = makeTask('a');
    const taskB = makeTask('b');
    const commits: Record<string, number> = { a: 0, b: 0 };

    const noop = () => {};
    const noopStr = (_s: string) => {};
    const noopTwo = (_a: string, _b: string) => {};
    const noopTask = (_t: TaskItem) => {};
    const noopFocus = (_t: TaskItem) => {};
    const noopPtr = () => {};
    const noopRowClick = () => {};

    const TrackedTaskRow = React.memo(
      ({
        task,
        isExpanded,
        onToggleExpand,
      }: {
        task: TaskItem;
        isExpanded: boolean;
        onToggleExpand: (id: string) => void;
      }) => (
        <Profiler
          id={task.id}
          onRender={() => {
            commits[task.id] += 1;
          }}
        >
          <TaskListRow
            task={task}
            todayStr={TODAY_STR}
            groupRadiusClass="rounded-2xl"
            isExpanded={isExpanded}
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
            goals={SAMPLE_GOALS}
            tags={SAMPLE_TAGS}
            uiMode="minimal"
            onRowPointerDown={noopPtr}
            onRowClick={noopRowClick}
            onToggleBulkId={noopStr}
            onToggleTaskWithAnim={noopStr}
            onToggleExpand={onToggleExpand}
            onToggleArchiveTask={noopTask}
            onToggleSubtask={noopTwo}
            onInlineSubtaskChange={noopTwo}
            onAddInlineSubtask={noopTask}
            onCycleEisenhower={noopTask}
            onTagFilterClick={noopStr}
            onUpdateTaskGoal={(_t: TaskItem, _g: string) => {}}
            onOpenEditTask={noopTask}
            onFocusAction={noopFocus}
          />
        </Profiler>
      )
    );
    TrackedTaskRow.displayName = 'TrackedTaskRow';

    const Harness: React.FC = () => {
      const [expandedId, setExpandedId] = useState<string | null>(null);
      const handleToggleExpand = React.useCallback((id: string) => {
        setExpandedId((prev) => (prev === id ? null : id));
      }, []);
      return (
        <div>
          {[taskA, taskB].map((t) => (
            <TrackedTaskRow
              key={t.id}
              task={t}
              isExpanded={expandedId === t.id}
              onToggleExpand={handleToggleExpand}
            />
          ))}
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    commits.a = 0;
    commits.b = 0;

    const btnA = container.querySelector('[data-task-id="a"] button[aria-expanded]') as HTMLButtonElement;
    expect(btnA.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      btnA.click();
    });

    expect(commits.a).toBe(1);
    expect(commits.b).toBe(0);
    expect(btnA.getAttribute('aria-expanded')).toBe('true');

    // All sections must exist synchronously on first frame after tap (no staged mounting!)
    const rowA = container.querySelector('[data-task-id="a"]') as HTMLElement;
    for (const section of ['root', 'checklist', 'notes', 'chips', 'actions']) {
      expect(
        rowA.querySelector(`[data-expanded-section="${section}"]`),
        `section=${section} must exist immediately on expand`
      ).not.toBeNull();
    }

    commits.a = 0;
    commits.b = 0;
    await act(async () => {
      btnA.click();
    });
    expect(commits.a).toBe(1);
    expect(commits.b).toBe(0);
    expect(btnA.getAttribute('aria-expanded')).toBe('false');
  });

  it('commits exactly 1 time on expand and 1 time on collapse for HabitCardItem (0 on sibling)', async () => {
    const habitA = makeHabit('ha');
    const habitB = makeHabit('hb');
    const commits: Record<string, number> = { ha: 0, hb: 0 };
    const noop = () => {};

    const TrackedHabitRow = React.memo(
      ({
        habit,
        isExpanded,
        onToggleExpand,
      }: {
        habit: Habit;
        isExpanded: boolean;
        onToggleExpand: (id: string) => void;
      }) => (
        <Profiler
          id={habit.id}
          onRender={() => {
            commits[habit.id] += 1;
          }}
        >
          <HabitCardItem
            habit={habit}
            habitIdx={0}
            groupIdx={0}
            totalInList={2}
            selectedDateStr={TODAY_STR}
            weekDays={[]}
            isDarkMode={false}
            canDrag={false}
            isCheckedToday={false}
            isSubStepsExpanded={isExpanded}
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
            uiMode="minimal"
            onSelectDetail={noop}
            onToggleHabitDay={noop}
            onToggleExpandSubSteps={onToggleExpand}
            onReorderHabits={noop}
            onToggleArchiveHabit={noop}
            onDeleteHabit={noop}
            onPauseSession={noop}
            onResumeSession={noop}
            onStartTimer={noop}
            onAddWater={noop}
            onUpdateHabitCounter={noop}
            onToggleSubStep={noop}
          />
        </Profiler>
      )
    );
    TrackedHabitRow.displayName = 'TrackedHabitRow';

    const Harness: React.FC = () => {
      const [expandedId, setExpandedId] = useState<string | null>(null);
      const handleToggleExpand = React.useCallback((id: string) => {
        setExpandedId((prev) => (prev === id ? null : id));
      }, []);
      return (
        <div>
          {[habitA, habitB].map((h) => (
            <TrackedHabitRow
              key={h.id}
              habit={h}
              isExpanded={expandedId === h.id}
              onToggleExpand={handleToggleExpand}
            />
          ))}
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    commits.ha = 0;
    commits.hb = 0;

    const btnA = container.querySelector('button[aria-expanded]') as HTMLButtonElement;
    await act(async () => {
      btnA.click();
    });
    expect(commits.ha).toBe(1);
    expect(commits.hb).toBe(0);
    expect(btnA.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[data-expanded-section="root"]')).not.toBeNull();

    commits.ha = 0;
    commits.hb = 0;
    await act(async () => {
      btnA.click();
    });
    expect(commits.ha).toBe(1);
    expect(commits.hb).toBe(0);
    expect(btnA.getAttribute('aria-expanded')).toBe('false');
  });

  it('removes collapse ghost on fallback finish/cancel, uses zero ghosts on Grid mode, and handles rapid double-tap cleanly', async () => {
    const stub = installStubAnimations();
    const { setExpandModeForTest } = await import('../../hooks/useOnePieceExpand');

    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <div className="relative" data-testid="card">
            <button type="button" data-testid="toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              Toggle
            </button>
            <SmoothCollapse isOpen={open} onePiece>
              <div data-testid="content" style={{ height: '140px' }}>
                Body content
              </div>
            </SmoothCollapse>
          </div>
          <div data-testid="sibling">Sibling row</div>
        </div>
      );
    };

    // 1) Default Grid mode: zero ghosts, in-flow grid-template-rows collapse, rapid double-tap retargets cleanly
    await act(async () => {
      root.render(<Harness />);
    });

    const toggle = container.querySelector('[data-testid="toggle"]') as HTMLButtonElement;
    const collapseRoot = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    mockElementRect(collapseRoot, { top: 40, bottom: 180, height: 140 });

    await act(async () => {
      toggle.click();
    });
    expect(collapseRoot.style.gridTemplateRows).toBe('1fr');

    await act(async () => {
      toggle.click();
    });
    expect(collapseRoot.style.gridTemplateRows).toBe('0fr');
    expect(container.querySelectorAll('[data-one-piece-ghost="true"]').length).toBe(0);
    // Still mounted until transitionend settles
    expect(container.querySelectorAll('[data-testid="content"]').length).toBe(1);

    await act(async () => {
      const ev = new Event('transitionend');
      Object.defineProperty(ev, 'propertyName', { value: 'grid-template-rows' });
      collapseRoot.dispatchEvent(ev);
    });
    expect(container.querySelectorAll('[data-testid="content"]').length).toBe(0);

    // Rapid double tap on Grid leaves 1 body & 0 stale ghosts
    await act(async () => {
      toggle.click(); // open
      toggle.click(); // close
      toggle.click(); // open again
    });
    expect(container.querySelectorAll('[data-one-piece-ghost="true"]').length).toBe(0);
    expect(container.querySelectorAll('[data-testid="content"]').length).toBe(1);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    // 2) Fallback mode: removes collapse ghost on both finish and cancel
    setExpandModeForTest('fallback');
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<Harness />);
    });
    const fbToggle = container.querySelector('[data-testid="toggle"]') as HTMLButtonElement;
    const fbCollapse = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    mockElementRect(fbCollapse, { top: 40, bottom: 180, height: 140 });

    await act(async () => {
      fbToggle.click();
    });
    await act(async () => {
      fbToggle.click();
    });
    const ghostFinish = container.querySelector('[data-one-piece-ghost="true"]');
    expect(ghostFinish).not.toBeNull();
    const finishAnim = stub.created.find((a) => a.el === ghostFinish);
    expect(finishAnim).toBeDefined();
    finishAnim!.finish();
    expect(container.querySelector('[data-one-piece-ghost="true"]')).toBeNull();

    stub.created.length = 0;
    await act(async () => {
      fbToggle.click();
    });
    await act(async () => {
      fbToggle.click();
    });
    const ghostCancel = container.querySelector('[data-one-piece-ghost="true"]');
    expect(ghostCancel).not.toBeNull();
    const cancelAnim = stub.created.find((a) => a.el === ghostCancel);
    cancelAnim!.cancel();
    expect(container.querySelector('[data-one-piece-ghost="true"]')).toBeNull();

    setExpandModeForTest(null);
    stub.restore();
  });

  it('uses 220ms transition in Reduced mode, skips ghosts on grid path, and skips sibling slide on fallback when delta > viewportHeight', async () => {
    const stub = installStubAnimations();
    const { setExpandModeForTest } = await import('../../hooks/useOnePieceExpand');
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 });

    const ReducedHarness: React.FC<{ reduced: boolean }> = ({ reduced }) => {
      const [open, setOpen] = useState(false);
      const { rootRef, innerRef } = useOnePieceExpand({
        isOpen: open,
        reducedMotionOverride: reduced,
      });
      return (
        <div>
          <div className="relative">
            <button type="button" data-testid="t" onClick={() => setOpen((v) => !v)}>
              T
            </button>
            <div ref={rootRef} data-testid="r">
              <div ref={innerRef}>Tall body</div>
            </div>
          </div>
          <div data-testid="sib">Sibling</div>
        </div>
      );
    };

    // 1) Grid path Reduced mode -> 220ms transition, 0 WAAPI ghosts
    await act(async () => {
      root.render(<ReducedHarness reduced={true} />);
    });
    const r1 = container.querySelector('[data-testid="r"]') as HTMLElement;
    mockElementRect(r1, { top: 0, bottom: 160, height: 160 });
    await act(async () => {
      (container.querySelector('[data-testid="t"]') as HTMLButtonElement).click();
    });
    expect(r1.style.transition).toContain('220ms');
    await act(async () => {
      (container.querySelector('[data-testid="t"]') as HTMLButtonElement).click();
    });
    expect(r1.style.gridTemplateRows).toBe('0fr');
    expect(r1.style.transition).toContain('220ms');

    // 2) Fallback mode large delta > viewportHeight (600 > 400) -> sibling row NOT animated
    setExpandModeForTest('fallback');
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<ReducedHarness reduced={false} />);
    });
    const r2 = container.querySelector('[data-testid="r"]') as HTMLElement;
    mockElementRect(r2, { top: 0, bottom: 600, height: 600 });
    const sib = container.querySelector('[data-testid="sib"]') as HTMLElement;
    mockElementRect(sib, { top: 610, bottom: 660, height: 50 });

    await act(async () => {
      (container.querySelector('[data-testid="t"]') as HTMLButtonElement).click();
    });
    expect(stub.created.some((a) => a.el === sib)).toBe(false);
    expect(stub.created.some((a) => a.el === r2)).toBe(true);

    setExpandModeForTest(null);
    stub.restore();
  });

  it('evicts warm bodies when LRU exceeds 10 or IntersectionObserver reports far off-screen', async () => {
    const evicted: string[] = [];
    for (let i = 0; i < ONE_PIECE_MAX_WARM_ROWS + 2; i += 1) {
      registerWarmExpandable(`row_${i}`, () => evicted.push(`row_${i}`));
    }
    expect(getWarmExpandableCount()).toBe(ONE_PIECE_MAX_WARM_ROWS);
    expect(evicted).toEqual(['row_0', 'row_1']);

    // IntersectionObserver eviction test
    let ioCallback: ((entries: IntersectionObserverEntry[]) => void) | null = null;
    const origIO = globalThis.IntersectionObserver;
    let disconnectCount = 0;

    globalThis.IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb as unknown as (entries: IntersectionObserverEntry[]) => void;
      }
      observe() {}
      unobserve() {}
      disconnect() {
        disconnectCount += 1;
      }
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;

    const onEvict = vi.fn();
    await act(async () => {
      root.render(
        <SmoothCollapse isOpen={false} onePiece isWarm warmId="io_row" onWarmEvict={onEvict}>
          <div>Warm body</div>
        </SmoothCollapse>
      );
    });

    expect(ioCallback).not.toBeNull();
    ioCallback!([{ isIntersecting: false } as IntersectionObserverEntry]);
    expect(onEvict).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
    expect(disconnectCount).toBeGreaterThanOrEqual(1);
    root = createRoot(container);
    globalThis.IntersectionObserver = origIO;
  });

  it('opening an AnchoredPopover inside an expanded card causes 0 card-body re-renders', async () => {
    let bodyRenders = 0;

    const CardBody: React.FC = React.memo(() => {
      const [open, setOpen] = useState(false);
      const triggerRef = React.useRef<HTMLButtonElement | null>(null);
      bodyRenders += 1;
      return (
        <div>
          <button ref={triggerRef} type="button" data-testid="pop-trigger" onClick={() => setOpen((v) => !v)}>
            Open Menu
          </button>
          <AnchoredPopover
            isOpen={open}
            onClose={() => setOpen(false)}
            anchorRef={triggerRef}
            role="menu"
          >
            <button type="button" role="menuitem" onClick={() => setOpen(false)}>
              Option A
            </button>
          </AnchoredPopover>
        </div>
      );
    });
    CardBody.displayName = 'CardBody';

    let siblingBodyRenders = 0;
    const HeavyCardBody: React.FC = React.memo(() => {
      siblingBodyRenders += 1;
      return <div data-testid="heavy-body">Heavy checklist & notes</div>;
    });
    HeavyCardBody.displayName = 'HeavyCardBody';

    await act(async () => {
      root.render(
        <SmoothCollapse isOpen={true} onePiece>
          <CardBody />
          <HeavyCardBody />
        </SmoothCollapse>
      );
    });

    siblingBodyRenders = 0;
    bodyRenders = 0;
    const trigger = container.querySelector('[data-testid="pop-trigger"]') as HTMLButtonElement;
    await act(async () => {
      trigger.click();
    });
    expect(siblingBodyRenders).toBe(0);
    expect(bodyRenders).toBe(1);
  });

  it('cancels animations and leaves 0 stale ghosts on fallback unmount', async () => {
    const stub = installStubAnimations();
    const { setExpandModeForTest } = await import('../../hooks/useOnePieceExpand');
    setExpandModeForTest('fallback');
    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div className="relative">
          <button type="button" data-testid="u-toggle" onClick={() => setOpen((v) => !v)}>
            T
          </button>
          <SmoothCollapse isOpen={open} onePiece>
            <div style={{ height: '100px' }}>Content</div>
          </SmoothCollapse>
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });
    const r = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    mockElementRect(r, { top: 0, bottom: 100, height: 100 });

    await act(async () => {
      (container.querySelector('[data-testid="u-toggle"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="u-toggle"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-one-piece-ghost="true"]')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
    expect(stub.created.every((a) => a.canceled || a.el === r)).toBe(true);
    expect(document.querySelector('[data-one-piece-ghost="true"]')).toBeNull();

    setExpandModeForTest(null);
    root = createRoot(container);
    stub.restore();
  });
});
