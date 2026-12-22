import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAG_LONG_PRESS_MS,
  useTaskDragAndDrop,
} from '../../hooks/useTaskDragAndDrop';
import { EisenhowerGoogleBoard } from '../../components/tasks/EisenhowerGoogleBoard';
import { haptics } from '../../utils/haptics';
import { UI_MODE_STORAGE_KEY, syncUiModeToDOM } from '../../ui/uiMode';
import { EisenhowerQuadrant, TaskItem } from '../../types';
import { getQuadrantLabel } from '../../utils/taskSorter';
import {
  AppProvider,
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
  useAppActions,
  useAppSelector,
} from '../../context/AppContext';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';

type DisplayQuad = Exclude<EisenhowerQuadrant, 'neither'>;

const ALL_QUADS: DisplayQuad[] = [
  'urgent_important',
  'not_urgent_important',
  'urgent_not_important',
  'not_urgent_not_important',
];

function installTestShims() {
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
}

function makePointerEvent(
  type: string,
  opts: {
    pointerId?: number;
    pointerType?: 'touch' | 'mouse' | 'pen';
    clientX?: number;
    clientY?: number;
    button?: number;
    cancelable?: boolean;
  } = {}
): PointerEvent {
  const BaseEvt = typeof window.PointerEvent === 'function' ? window.PointerEvent : window.MouseEvent;
  const evt = new BaseEvt(type, {
    bubbles: true,
    cancelable: opts.cancelable ?? true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: opts.button ?? 0,
  }) as PointerEvent;
  Object.defineProperty(evt, 'pointerId', { value: opts.pointerId ?? 1, configurable: true });
  Object.defineProperty(evt, 'pointerType', { value: opts.pointerType ?? 'touch', configurable: true });
  return evt;
}

const LiveBoard: React.FC<{ onOpenDetail?: (task: TaskItem) => void }> = ({ onOpenDetail }) => {
  const tasks = useAppSelector(s => s.tasks);
  const { toggleTask, toggleStarTask, setTaskQuadrant } = useAppActions();

  const dnd = useTaskDragAndDrop({
    tasks,
    onReorderTasks: vi.fn(),
    onDropOnQuadrant: (id, quadId) => {
      setTaskQuadrant(id, quadId as EisenhowerQuadrant);
    },
  });

  return (
    <EisenhowerGoogleBoard
      tasks={tasks}
      onToggleTask={toggleTask}
      onToggleStar={toggleStarTask}
      onOpenEditTask={vi.fn()}
      onOpenDetailTask={onOpenDetail ?? vi.fn()}
      onAddTask={vi.fn()}
      onUpdateTaskQuadrant={setTaskQuadrant}
      matchesFilterTab={() => true}
      dndProps={dnd}
    />
  );
};

function makeRichTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 't-rich-1',
    title: 'Quarterly Strategy Review',
    description: 'Prepare final executive deck',
    notes: 'Include Q4 retention metrics and hiring plan',
    status: 'todo',
    completed: false,
    priority: 'high',
    dueDate: '2026-12-20',
    dueTime: '14:30',
    startTime: '14:00',
    endTime: '15:00',
    reminderType: 'exact',
    alerts: [{ id: 'a1', type: 'before_15m', label: '15 min before', offsetMinutes: 15, time: '14:15' }],
    quadrant: 'urgent_important',
    estimatedPomodoros: 3,
    completedPomodoros: 1,
    recurring: 'weekly',
    order: 4,
    isStarred: true,
    category: 'work',
    projectId: 'proj-q4',
    project: 'Q4 Ops',
    goalId: 'goal-exec',
    tags: ['strategy', 'leadership'],
    subtasks: [
      { id: 's1', title: 'Export metrics', completed: true },
      { id: 's2', title: 'Review slides', completed: false },
    ],
    checklist: [
      { id: 's1', title: 'Export metrics', completed: true },
      { id: 's2', title: 'Review slides', completed: false },
    ],
    dateSchedules: [
      { date: '2026-12-20', dueTime: '14:30', alerts: [{ id: 'da1', type: 'on_time', label: 'On time', offsetMinutes: 0 }] },
    ],
    createdAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-11T09:00:00.000Z',
    ...overrides,
  } as TaskItem;
}

function getPersistedTasks(): TaskItem[] {
  flushPendingStorageWrites();
  return JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]') as TaskItem[];
}

function dragViaGrip(
  container: HTMLElement,
  taskId: string,
  targetQuad: DisplayQuad,
  pointerId: number,
  pointerType: 'touch' | 'mouse' = 'touch'
) {
  const card = container.querySelector(`[data-task-id="${taskId}"]`) as HTMLElement;
  expect(card).toBeTruthy();
  const targetZone = container.querySelector(
    `[data-drop-type="quadrant"][data-drop-id="${targetQuad}"]`
  ) as HTMLElement;
  expect(targetZone).toBeTruthy();

  document.elementsFromPoint = (x: number) => (x >= 200 ? [targetZone] : [card]);

  act(() => {
    card.dispatchEvent(makePointerEvent('pointerdown', { pointerId, pointerType, clientX: 20, clientY: 20 }));
    if (pointerType === 'touch') {
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
    }
    window.dispatchEvent(makePointerEvent('pointermove', { pointerId, pointerType, clientX: 260, clientY: 100 }));
  });

  const ghost = document.body.querySelector('[data-drag-ghost="true"]') as HTMLElement;
  expect(ghost).toBeTruthy();
  expect(ghost.style.transform).toContain('scale(1.04)');
  expect(targetZone.className).toContain('ring-2');

  act(() => {
    window.dispatchEvent(makePointerEvent('pointerup', { pointerId, pointerType, clientX: 260, clientY: 100 }));
  });

  expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeNull();
  expect(targetZone.className).not.toContain('ring-2');
}

describe('Eisenhower Matrix Drag-and-Drop — Full Acceptance Suite', () => {
  let root: Root;
  let container: HTMLDivElement;
  let idb: MockIndexedDbControls;
  let origElementsFromPoint: typeof document.elementsFromPoint;

  beforeEach(() => {
    installTestShims();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    idb = installMockIndexedDb();
    __resetStorageWriteCacheForTest();
    localStorage.clear();
    localStorage.setItem(UI_MODE_STORAGE_KEY, 'funky');
    syncUiModeToDOM();
    haptics.setEnabled(true);
    origElementsFromPoint = document.elementsFromPoint;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    idb.uninstall();
    document.elementsFromPoint = origElementsFromPoint;
    __resetStorageWriteCacheForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function mountWithTasks(tasks: TaskItem[], onOpenDetail?: (task: TaskItem) => void) {
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(tasks));
    __resetStorageWriteCacheForTest();
    act(() => {
      root.render(
        <AppProvider>
          <LiveBoard onOpenDetail={onOpenDetail} />
        </AppProvider>
      );
      vi.advanceTimersByTime(30);
    });
  }

  it('preserves exact DO, PLAN, PASS, SKIP names, tags, emojis, and color identity', () => {
    mountWithTasks([]);
    const expected = [
      { id: 'urgent_important', title: 'DO', tag: '(URG & IMP)', emoji: '🚨', hexBg: '#991b1b12' },
      { id: 'not_urgent_important', title: 'PLAN', tag: '(IMP)', emoji: '⏳', hexBg: '#f59e0b12' },
      { id: 'urgent_not_important', title: 'PASS', tag: '(URG)', emoji: '⏩', hexBg: '#3b82f612' },
      { id: 'not_urgent_not_important', title: 'SKIP', tag: '(NONE)', emoji: '💤', hexBg: '#8b5cf612' },
    ];

    for (const q of expected) {
      const el = container.querySelector(`[data-drop-type="quadrant"][data-drop-id="${q.id}"]`) as HTMLElement;
      expect(el).toBeTruthy();
      expect(el.textContent).toContain(q.emoji);
      expect(el.textContent).toContain(q.title);
      expect(el.textContent).toContain(q.tag);
      const header = el.firstElementChild as HTMLElement;
      expect(header.style.backgroundColor.toLowerCase()).toBe(q.hexBg);
    }

    expect(getQuadrantLabel('urgent_important')).toMatchObject({ tag: 'DO', subLabel: 'URG & IMP' });
    expect(getQuadrantLabel('not_urgent_important')).toMatchObject({ tag: 'PLAN', subLabel: 'IMP' });
    expect(getQuadrantLabel('urgent_not_important')).toMatchObject({ tag: 'PASS', subLabel: 'URG' });
    expect(getQuadrantLabel('not_urgent_not_important')).toMatchObject({ tag: 'SKIP', subLabel: 'NONE' });
    expect(getQuadrantLabel('neither')).toMatchObject({ tag: 'SKIP', subLabel: 'NONE' });
  });

  it('moves tasks cleanly across all 12 directed quadrant transitions (including empty quadrants)', () => {
    mountWithTasks([makeRichTask({ id: 't-all-12', title: 'All Directions Task', quadrant: 'urgent_important' })]);

    const pairs: Array<[DisplayQuad, DisplayQuad]> = [];
    for (const from of ALL_QUADS) {
      for (const to of ALL_QUADS) {
        if (from !== to) pairs.push([from, to]);
      }
    }
    expect(pairs).toHaveLength(12);

    let pointerId = 100;
    for (const [from, to] of pairs) {
      // Ensure task is currently in `from` (pre-hop if needed)
      const current = getPersistedTasks().find(t => t.id === 't-all-12')!;
      if (current.quadrant !== from) {
        dragViaGrip(container, 't-all-12', from, pointerId++);
      }

      // Target quadrant is empty before drop
      const targetZone = container.querySelector(`[data-drop-type="quadrant"][data-drop-id="${to}"]`) as HTMLElement;
      expect(targetZone.querySelectorAll('[data-task-id]')).toHaveLength(0);

      // Perform drag from `from` -> `to`
      dragViaGrip(container, 't-all-12', to, pointerId++);

      // Task moved visually into `to`, no longer in `from`, no duplicates
      expect(container.querySelectorAll('[data-task-id="t-all-12"]')).toHaveLength(1);
      expect(targetZone.querySelector('[data-task-id="t-all-12"]')).toBeTruthy();
      const settledCard = targetZone.querySelector('[data-task-id="t-all-12"]') as HTMLElement;
      expect(settledCard.className).toContain('animate-eisenhower-settle');

      const saved = getPersistedTasks();
      expect(saved).toHaveLength(1);
      expect(saved[0].quadrant).toBe(to);
      expect(saved[0].priority).toBe('high');
    }
  });

  it('strictly preserves ALL task metadata except quadrant and updatedAt on move', () => {
    const original = makeRichTask();
    mountWithTasks([original]);
    const beforeMove = getPersistedTasks()[0];

    dragViaGrip(container, original.id, 'not_urgent_not_important', 21);

    const saved = getPersistedTasks();
    expect(saved).toHaveLength(1);
    const updated = saved[0];

    expect(updated.quadrant).toBe('not_urgent_not_important');
    expect(updated.updatedAt).not.toBe(beforeMove.updatedAt);

    // Strip only quadrant & updatedAt and assert exact deep equality of every other property
    const { quadrant: _oq, updatedAt: _ou, ...origRest } = beforeMove;
    const { quadrant: _uq, updatedAt: _uu, ...updRest } = updated;
    expect(updRest).toEqual(origRest);
  });

  it('handles completed tasks, rapid consecutive drags of multiple tasks, and ghost preview content', () => {
    const t1 = makeRichTask({ id: 't-active', title: 'Active Deck', quadrant: 'urgent_important', completed: false });
    const t2 = makeRichTask({
      id: 't-done',
      title: 'Archived Report',
      quadrant: 'not_urgent_important',
      completed: true,
      completedAt: '2026-12-18T12:00:00.000Z',
      priority: 'low',
    });
    mountWithTasks([t1, t2]);

    // Check ghost preview displays completed task title + date/time + strikethrough
    const doneCard = container.querySelector('[data-task-id="t-done"]') as HTMLElement;
    const passZone = container.querySelector('[data-drop-type="quadrant"][data-drop-id="urgent_not_important"]') as HTMLElement;
    document.elementsFromPoint = (x: number) => (x >= 200 ? [passZone] : [doneCard]);

    act(() => {
      doneCard.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 30, pointerType: 'touch', clientX: 20, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 30, pointerType: 'touch', clientX: 250, clientY: 90 }));
    });
    const ghost = document.body.querySelector('[data-drag-ghost="true"]') as HTMLElement;
    expect(ghost.textContent).toContain('Archived Report');
    expect(ghost.textContent).toContain('2026-12-20, 14:30');
    expect(ghost.innerHTML).toContain('line-through');
    act(() => {
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 30, pointerType: 'touch', clientX: 250, clientY: 90 }));
    });

    // Rapid consecutive drags
    dragViaGrip(container, 't-active', 'not_urgent_important', 31);
    dragViaGrip(container, 't-done', 'not_urgent_not_important', 32);
    dragViaGrip(container, 't-active', 'urgent_not_important', 33);
    dragViaGrip(container, 't-done', 'urgent_important', 34);

    const saved = getPersistedTasks();
    expect(saved).toHaveLength(2);
    const savedActive = saved.find(t => t.id === 't-active')!;
    const savedDone = saved.find(t => t.id === 't-done')!;
    expect(savedActive.quadrant).toBe('urgent_not_important');
    expect(savedActive.completed).toBe(false);
    expect(savedDone.quadrant).toBe('urgent_important');
    expect(savedDone.completed).toBe(true);
    expect(savedDone.completedAt).toBe('2026-12-18T12:00:00.000Z');
    expect(savedDone.priority).toBe('low');
  });

  it('moves a task with undefined quadrant and medium priority cleanly from DO to PLAN', () => {
    const legacy = makeRichTask({
      id: 't-undef',
      title: 'Legacy Unassigned',
      quadrant: undefined,
      priority: 'medium',
    });
    mountWithTasks([legacy]);

    // Rendered inside DO
    const doZone = container.querySelector('[data-drop-type="quadrant"][data-drop-id="urgent_important"]') as HTMLElement;
    expect(doZone.querySelector('[data-task-id="t-undef"]')).toBeTruthy();

    dragViaGrip(container, 't-undef', 'not_urgent_important', 40);

    const planZone = container.querySelector('[data-drop-type="quadrant"][data-drop-id="not_urgent_important"]') as HTMLElement;
    expect(planZone.querySelector('[data-task-id="t-undef"]')).toBeTruthy();
    const saved = getPersistedTasks()[0];
    expect(saved.quadrant).toBe('not_urgent_important');
    expect(saved.priority).toBe('medium');
  });

  it('desktop mouse drag past 8px activates immediately; dropping outside matrix cancels with zero mutation; no accidental open/toggle', () => {
    const onOpenDetail = vi.fn();
    const task = makeRichTask({ id: 't-mouse', title: 'Mouse Drag Task', quadrant: 'urgent_important' });
    mountWithTasks([task], onOpenDetail);

    const card = container.querySelector('[data-task-id="t-mouse"]') as HTMLElement;
    const planZone = container.querySelector('[data-drop-type="quadrant"][data-drop-id="not_urgent_important"]') as HTMLElement;
    const gridContainer = container.querySelector('[data-drop-scroll="true"]') as HTMLElement;

    // 1) Mouse drag over PLAN then outside matrix -> cancels without mutating
    document.elementsFromPoint = (x: number) => (x > 500 ? [] : x >= 200 ? [planZone] : [card]);
    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 50, pointerType: 'mouse', clientX: 20, clientY: 20 }));
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 50, pointerType: 'mouse', clientX: 40, clientY: 20 }));
    });
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeTruthy();
    expect(gridContainer.className).toContain('touch-none');

    act(() => {
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 50, pointerType: 'mouse', clientX: 260, clientY: 60 }));
    });
    expect(planZone.className).toContain('ring-2');

    act(() => {
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 50, pointerType: 'mouse', clientX: 900, clientY: 900 }));
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 50, pointerType: 'mouse', clientX: 900, clientY: 900 }));
      card.click();
    });

    expect(gridContainer.className).not.toContain('touch-none');
    expect(onOpenDetail).not.toHaveBeenCalled();
    expect(getPersistedTasks()[0].quadrant).toBe('urgent_important');
    expect(getPersistedTasks()[0].completed).toBe(false);

    // 2) Mouse drag into PLAN -> commits cleanly
    act(() => {
      vi.advanceTimersByTime(220);
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 51, pointerType: 'mouse', clientX: 20, clientY: 20 }));
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 51, pointerType: 'mouse', clientX: 260, clientY: 60 }));
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 51, pointerType: 'mouse', clientX: 260, clientY: 60 }));
    });
    expect(getPersistedTasks()[0].quadrant).toBe('not_urgent_important');
  });

  it('persists moved task across navigate-away/remount and full app restart', () => {
    const task = makeRichTask({ id: 't-persist', title: 'Persist Me', quadrant: 'urgent_important' });
    mountWithTasks([task]);

    dragViaGrip(container, 't-persist', 'urgent_not_important', 60);
    flushPendingStorageWrites();

    // Unmount ("navigate away / close app")
    act(() => {
      root.unmount();
    });

    // Fresh root + fresh AppProvider ("restart app")
    root = createRoot(container);
    __resetStorageWriteCacheForTest();
    act(() => {
      root.render(
        <AppProvider>
          <LiveBoard />
        </AppProvider>
      );
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS);
    });

    const passZone = container.querySelector('[data-drop-type="quadrant"][data-drop-id="urgent_not_important"]') as HTMLElement;
    expect(passZone.querySelector('[data-task-id="t-persist"]')).toBeTruthy();
    const persisted = getPersistedTasks().find(t => t.id === 't-persist')!;
    expect(persisted.quadrant).toBe('urgent_not_important');
    expect(persisted.priority).toBe('high');
    expect(persisted.notes).toBe(task.notes);
  });
});
