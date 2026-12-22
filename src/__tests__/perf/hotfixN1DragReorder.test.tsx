import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskItem, ScheduleItem } from '../../types';
import { formatLocalDate } from '../../utils/date';
import {
  AppProvider,
  __resetStorageWriteCacheForTest,
  flushPendingStorageWrites,
} from '../../context/AppContext';
import { ActiveSessionProvider } from '../../context/ActiveSessionContext';
import { TaskManager } from '../../components/tasks/TaskManager';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import { DRAG_LONG_PRESS_MS } from '../../hooks/useTaskDragAndDrop';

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
}

function makePointerEvent(
  type: string,
  opts: {
    pointerId?: number;
    pointerType?: string;
    clientX?: number;
    clientY?: number;
    button?: number;
  } = {}
): PointerEvent {
  const BaseEvt = typeof window.PointerEvent === 'function' ? window.PointerEvent : window.MouseEvent;
  const evt = new BaseEvt(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: opts.button ?? 0,
  }) as PointerEvent;
  Object.defineProperty(evt, 'pointerId', { value: opts.pointerId ?? 1, configurable: true });
  Object.defineProperty(evt, 'pointerType', { value: opts.pointerType ?? 'touch', configurable: true });
  return evt;
}

function makeTask(id: string, title: string, order: number, overrides: Partial<TaskItem> = {}): TaskItem {
  const today = formatLocalDate(new Date());
  return {
    id,
    title,
    status: 'todo',
    completed: false,
    priority: 'high',
    quadrant: 'urgent_important',
    dueDate: today,
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    tags: [],
    subtasks: [],
    order,
    createdAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function makeEvent(id: string, title: string, overrides: Partial<ScheduleItem> = {}): ScheduleItem {
  const today = formatLocalDate(new Date());
  return {
    id,
    title,
    date: today,
    startTime: '10:00',
    endTime: '11:00',
    category: 'work',
    priority: 'P1',
    completed: false,
    createdAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function mockRect(el: HTMLElement, top: number, height: number) {
  el.getBoundingClientRect = () =>
    ({
      top,
      bottom: top + height,
      left: 0,
      right: 320,
      width: 320,
      height,
      x: 0,
      y: top,
      toJSON: () => {},
    }) as DOMRect;
}

describe('HOTFIX N+1 — Reorder & Drag Regression Tests', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let root: Root;
  let origElementsFromPoint: typeof document.elementsFromPoint;
  let origElementFromPoint: typeof document.elementFromPoint;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installShims();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    localStorage.clear();
    __resetStorageWriteCacheForTest();
    idb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    origElementsFromPoint = document.elementsFromPoint;
    origElementFromPoint = document.elementFromPoint;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    flushPendingStorageWrites();
    container.remove();
    idb.uninstall();
    localStorage.clear();
    __resetStorageWriteCacheForTest();
    document.elementsFromPoint = origElementsFromPoint;
    document.elementFromPoint = origElementFromPoint;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function mountTasks(tasks: TaskItem[], scheduleItems: ScheduleItem[] = []) {
    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify(tasks));
    localStorage.setItem('jivanos_state_v1_schedule', JSON.stringify(scheduleItems));
    localStorage.setItem('jivanos_onboarding_dismissed_v1', 'true');
    act(() => {
      root.render(
        <AppProvider>
          <ActiveSessionProvider>
            <TaskManager initialViewMode="list" />
          </ActiveSessionProvider>
        </AppProvider>
      );
      vi.advanceTimersByTime(50);
    });
  }

  function getRenderedIds(): string[] {
    return Array.from(container.querySelectorAll('[data-task-id]')).map(
      el => el.getAttribute('data-task-id') || ''
    );
  }

  it('persists reorder for drop before/after, first/last item, and preserves hidden items in filtered lists', () => {
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = formatLocalDate(tomorrowDate);
    const seed: TaskItem[] = [
      makeTask('t1', 'First Task', 40),
      makeTask('t2', 'Second Task', 30),
      makeTask('t3', 'Third Task', 20),
      makeTask('t4', 'Hidden Upcoming', 10, { dueDate: tomorrow }),
    ];
    mountTasks(seed);

    const el1 = container.querySelector('[data-task-id="t1"]') as HTMLElement;
    const el2 = container.querySelector('[data-task-id="t2"]') as HTMLElement;
    const el3 = container.querySelector('[data-task-id="t3"]') as HTMLElement;
    expect(el1 && el2 && el3).toBeTruthy();

    mockRect(el1, 0, 60);
    mockRect(el2, 60, 60);
    mockRect(el3, 120, 60);

    // Drag FIRST (t1) AFTER LAST (t3): bottom half of el3 (y = 165)
    document.elementsFromPoint = (_x, y) => (y >= 120 ? [el3] : y >= 60 ? [el2] : [el1]);
    act(() => {
      el1.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 1, clientX: 80, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 1, clientX: 80, clientY: 165 }));
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 1, clientX: 80, clientY: 165 }));
    });
    flushPendingStorageWrites();

    const savedAfter1 = JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]') as TaskItem[];
    expect(savedAfter1.some(t => t.id === 't4')).toBe(true);
    expect(savedAfter1.find(t => t.id === 't1')).toBeTruthy();
    expect(typeof savedAfter1.find(t => t.id === 't1')?.order).toBe('number');
    expect(getRenderedIds()).toContain('t1');
    expect(getRenderedIds()).toContain('t3');
    // Dropping t1 after t3 should place t1 AFTER t3 in rendered order (highest order first!)
    expect(getRenderedIds()).toEqual(['t2', 't3', 't1']);

    // Now drag LAST (t1) BEFORE FIRST (t2): top half of el2 (y = 10)
    const el1b = container.querySelector('[data-task-id="t1"]') as HTMLElement;
    const el2b = container.querySelector('[data-task-id="t2"]') as HTMLElement;
    const el3b = container.querySelector('[data-task-id="t3"]') as HTMLElement;
    mockRect(el2b, 0, 60);
    mockRect(el3b, 60, 60);
    mockRect(el1b, 120, 60);
    document.elementsFromPoint = (_x, y) => (y >= 120 ? [el1b] : y >= 60 ? [el3b] : [el2b]);

    act(() => {
      el1b.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 2, clientX: 80, clientY: 150 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 2, clientX: 80, clientY: 15 }));
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 2, clientX: 80, clientY: 15 }));
    });
    flushPendingStorageWrites();
    expect(getRenderedIds()).toEqual(['t1', 't2', 't3']);

    // Hidden upcoming task t4 must still exist untouched in storage
    const savedAfter2 = JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]') as TaskItem[];
    expect(savedAfter2.find(t => t.id === 't4')?.dueDate).toBe(tomorrow);
  });

  it('keeps interactive controls inside a task card from starting a drag', () => {
    mountTasks([makeTask('t-int', 'Interactive Task', 10)]);
    const card = container.querySelector('[data-task-id="t-int"]') as HTMLElement;
    const checkbox = card.querySelector('button[aria-label="Mark task complete"]') as HTMLButtonElement;
    const expandBtn = card.querySelector('button[title="Expand details"]') as HTMLButtonElement;

    act(() => {
      checkbox.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 3, clientX: 20, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 50);
    });
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeNull();

    act(() => {
      expandBtn.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 4, clientX: 290, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 50);
    });
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeNull();

    // No 3-dot or 6-dot icons when collapsed
    expect(card.querySelector('[data-drag-grip="true"]')).toBeNull();
    expect(card.querySelector('svg.lucide-grip-vertical')).toBeNull();
    expect(card.querySelector('svg.lucide-more-vertical')).toBeNull();

    // Expand card and confirm Edit / Archive / Focus / Goal select / Subtask input do not start drag
    act(() => {
      expandBtn.click();
      vi.advanceTimersByTime(20);
    });
    // No 3-dot or 6-dot icons when expanded
    expect(card.querySelector('[data-drag-grip="true"]')).toBeNull();
    expect(card.querySelector('svg.lucide-grip-vertical')).toBeNull();
    expect(card.querySelector('svg.lucide-more-vertical')).toBeNull();

    const targets = [
      card.querySelector('button[title="Edit Task"]'),
      card.querySelector('button[title="Archive Task"]'),
      card.querySelector('button[title="Start 25m Focus Clock"]'),
      card.querySelector('select[title="Link task to a Goal"]'),
      card.querySelector('input[placeholder="Add step or subtask..."]'),
    ];
    targets.forEach((el, idx) => {
      expect(el, `control ${idx} should exist`).toBeTruthy();
      act(() => {
        el!.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 10 + idx, clientX: 50, clientY: 50 }));
        vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 50);
      });
      expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeNull();
    });
  });

  it('supports desktop mouse drag immediately past movement threshold and cancels fast touch swipes', () => {
    mountTasks([
      makeTask('t-m1', 'Mouse Card 1', 20),
      makeTask('t-m2', 'Mouse Card 2', 10),
    ]);
    const el1 = container.querySelector('[data-task-id="t-m1"]') as HTMLElement;
    const el2 = container.querySelector('[data-task-id="t-m2"]') as HTMLElement;
    mockRect(el1, 0, 60);
    mockRect(el2, 60, 60);

    // Fast touch swipe (>8px before hold completes) cancels drag cleanly for scrolling
    act(() => {
      el1.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 20, pointerType: 'touch', clientX: 60, clientY: 20 }));
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 20, pointerType: 'touch', clientX: 60, clientY: 45 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 50);
    });
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeNull();
    act(() => {
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 20, pointerType: 'touch', clientX: 60, clientY: 45 }));
    });

    // Desktop mouse drag activates immediately past movement threshold without waiting for long-press
    document.elementsFromPoint = (_x, y) => (y >= 60 ? [el2] : [el1]);
    act(() => {
      el1.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 21, pointerType: 'mouse', clientX: 60, clientY: 20 }));
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 21, pointerType: 'mouse', clientX: 60, clientY: 105 }));
    });
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeTruthy();

    act(() => {
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 21, pointerType: 'mouse', clientX: 60, clientY: 105 }));
    });
    expect(getRenderedIds()).toEqual(['t-m2', 't-m1']);
  });

  it('supports dragging and reordering standalone schedule events alongside tasks with persistence', () => {
    mountTasks(
      [makeTask('t-mix1', 'Task One', 20)],
      [
        makeEvent('ev-1', 'Standup Meeting', { startTime: '09:00', endTime: '09:30' }),
        makeEvent('ev-2', 'Design Review', { startTime: '14:00', endTime: '15:00' }),
      ]
    );

    const tEl = container.querySelector('[data-task-id="t-mix1"]') as HTMLElement;
    const ev1 = container.querySelector('[data-task-id="ev-1"]') as HTMLElement;
    const ev2 = container.querySelector('[data-task-id="ev-2"]') as HTMLElement;
    expect(tEl && ev1 && ev2).toBeTruthy();
    expect(ev1.getAttribute('data-drag-kind')).toBe('event');

    mockRect(tEl, 0, 60);
    mockRect(ev1, 60, 60);
    mockRect(ev2, 120, 60);

    // Drag ev-2 BEFORE t-mix1 (top half of tEl)
    document.elementsFromPoint = (_x, y) => (y >= 120 ? [ev2] : y >= 60 ? [ev1] : [tEl]);
    act(() => {
      ev2.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 30, pointerType: 'touch', clientX: 80, clientY: 140 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 30, pointerType: 'touch', clientX: 80, clientY: 15 }));
    });

    // Drag ghost should show the event title
    const ghost = document.body.querySelector('[data-drag-ghost="true"]') as HTMLElement;
    expect(ghost).toBeTruthy();
    expect(ghost.textContent).toContain('Design Review');

    act(() => {
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 30, pointerType: 'touch', clientX: 80, clientY: 15 }));
    });
    flushPendingStorageWrites();

    expect(getRenderedIds()).toEqual(['ev-2', 't-mix1', 'ev-1']);
    const savedSchedule = JSON.parse(localStorage.getItem('jivanos_state_v1_schedule') || '[]') as ScheduleItem[];
    expect(savedSchedule.find(s => s.id === 'ev-2')?.order).toBeGreaterThan(
      savedSchedule.find(s => s.id === 'ev-1')?.order ?? 0
    );
  });
});
