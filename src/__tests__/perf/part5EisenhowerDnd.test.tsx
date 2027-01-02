import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAG_LONG_PRESS_MS,
  TouchDragGhost,
  useTaskDragAndDrop,
} from '../../hooks/useTaskDragAndDrop';
import { EisenhowerGoogleBoard } from '../../components/tasks/EisenhowerGoogleBoard';
import { haptics } from '../../utils/haptics';
import { UI_MODE_STORAGE_KEY, syncUiModeToDOM } from '../../ui/uiMode';
import { EisenhowerQuadrant, TaskItem } from '../../types';
import { AppProvider, flushPendingStorageWrites, useAppActions, useAppSelector } from '../../context/AppContext';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';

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
    pointerType?: string;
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

function makeTask(id: string, title: string, quadrant: EisenhowerQuadrant): TaskItem {
  return {
    id,
    title,
    status: 'todo',
    completed: false,
    priority: quadrant === 'urgent_important' ? 'high' : 'medium',
    dueDate: '2026-12-18',
    quadrant,
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    order: 0,
    tags: [],
    subtasks: [],
    createdAt: '2026-12-18T00:00:00.000Z',
  };
}

describe('Part 5 — Restore Eisenhower Drag-and-Drop (Pointer Events)', () => {
  let root: Root;
  let container: HTMLDivElement;
  let idb: MockIndexedDbControls;
  let origElementsFromPoint: typeof document.elementsFromPoint;
  let origElementFromPoint: typeof document.elementFromPoint;

  beforeEach(() => {
    installTestShims();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    idb = installMockIndexedDb();
    localStorage.clear();
    localStorage.setItem(UI_MODE_STORAGE_KEY, 'funky');
    syncUiModeToDOM();
    haptics.setEnabled(true);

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
    container.remove();
    idb.uninstall();
    document.elementsFromPoint = origElementsFromPoint;
    document.elementFromPoint = origElementFromPoint;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('short press (<long-press) opens task detail and does not start drag', () => {
    const onOpenDetail = vi.fn();
    const onUpdateQuadrant = vi.fn();

    const Harness: React.FC = () => {
      const [tasks] = useState<TaskItem[]>([
        makeTask('t-tap', 'Quick Tap Task', 'urgent_important'),
      ]);
      const dnd = useTaskDragAndDrop({
        tasks,
        onReorderTasks: vi.fn(),
        onDropOnQuadrant: onUpdateQuadrant,
      });
      return (
        <EisenhowerGoogleBoard
          tasks={tasks}
          onToggleTask={vi.fn()}
          onToggleStar={vi.fn()}
          onOpenEditTask={vi.fn()}
          onOpenDetailTask={onOpenDetail}
          onAddTask={vi.fn()}
          onUpdateTaskQuadrant={onUpdateQuadrant}
          matchesFilterTab={() => true}
          dndProps={dnd}
        />
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const card = container.querySelector('[data-task-id="t-tap"]') as HTMLElement;
    expect(card).toBeTruthy();
    const titleSpan = card.querySelector('p > span') as HTMLElement;
    expect(titleSpan).toBeTruthy();

    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { clientX: 50, clientY: 50 }));
      vi.advanceTimersByTime(100);
      window.dispatchEvent(makePointerEvent('pointerup', { clientX: 50, clientY: 50 }));
      titleSpan.click();
    });

    expect(document.querySelector('[data-drag-ghost="true"]')).toBeNull();
    expect(onUpdateQuadrant).not.toHaveBeenCalled();
    expect(onOpenDetail).toHaveBeenCalledTimes(1);
    expect(onOpenDetail.mock.calls[0][0].id).toBe('t-tap');
  });

  it('cancels pending long-press when pointer moves >8px before 250ms so scrolling works', () => {
    const onDropQuad = vi.fn();

    const Harness: React.FC = () => {
      const [tasks] = useState<TaskItem[]>([
        makeTask('t-scroll', 'Scroll Cancel Task', 'urgent_important'),
      ]);
      const dnd = useTaskDragAndDrop({
        tasks,
        onReorderTasks: vi.fn(),
        onDropOnQuadrant: onDropQuad,
      });
      return (
        <EisenhowerGoogleBoard
          tasks={tasks}
          onToggleTask={vi.fn()}
          onToggleStar={vi.fn()}
          onOpenEditTask={vi.fn()}
          onOpenDetailTask={vi.fn()}
          onAddTask={vi.fn()}
          onUpdateTaskQuadrant={onDropQuad}
          matchesFilterTab={() => true}
          dndProps={dnd}
        />
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const card = container.querySelector('[data-task-id="t-scroll"]') as HTMLElement;
    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { clientX: 40, clientY: 40 }));
      // Move >8px before 250ms elapses
      window.dispatchEvent(makePointerEvent('pointermove', { clientX: 40, clientY: 55 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 50);
    });

    expect(document.querySelector('[data-drag-ghost="true"]')).toBeNull();
    act(() => {
      window.dispatchEvent(makePointerEvent('pointerup', { clientX: 40, clientY: 55 }));
    });
    expect(onDropQuad).not.toHaveBeenCalled();
  });

  it('long-press >=250ms sets pointer capture, renders portal translate3d ghost, highlights drop quadrant, drops into target, persists, and fires haptics', () => {
    const selectSpy = vi.spyOn(haptics, 'select');
    const successSpy = vi.spyOn(haptics, 'success');

    const LiveAppBoardHarness: React.FC = () => {
      const tasks = useAppSelector(s => s.tasks);
      const { setTasks, toggleTask, toggleStarTask, setTaskQuadrant } = useAppActions();

      React.useEffect(() => {
        setTasks([makeTask('t-dnd-live', 'Move Me Task', 'urgent_important')]);
      }, [setTasks]);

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
          onOpenDetailTask={vi.fn()}
          onAddTask={vi.fn()}
          onUpdateTaskQuadrant={setTaskQuadrant}
          matchesFilterTab={() => true}
          dndProps={dnd}
        />
      );
    };

    act(() => {
      root.render(
        <AppProvider>
          <LiveAppBoardHarness />
        </AppProvider>
      );
      vi.advanceTimersByTime(50);
    });

    const card = container.querySelector('[data-task-id="t-dnd-live"]') as HTMLElement;
    const captureSpy = vi.fn();
    const releaseSpy = vi.fn();
    card.setPointerCapture = captureSpy;
    card.releasePointerCapture = releaseSpy;
    card.hasPointerCapture = () => true;

    const targetDropZone = container.querySelector(
      '[data-drop-type="quadrant"][data-drop-id="not_urgent_important"]'
    ) as HTMLElement;
    expect(targetDropZone).toBeTruthy();

    document.elementsFromPoint = (x: number, _y: number) =>
      x > 250 ? [targetDropZone] : [card];

    // Advance clock before long-press so 30ms haptic throttle is clear
    act(() => {
      vi.advanceTimersByTime(50);
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 7, clientX: 60, clientY: 60 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
    });

    expect(captureSpy).toHaveBeenCalledWith(7);
    expect(selectSpy).toHaveBeenCalled();

    const ghost = document.body.querySelector('[data-drag-ghost="true"]') as HTMLElement;
    expect(ghost).toBeTruthy();
    expect(ghost.style.transform).toContain('translate3d(');
    expect(ghost.textContent).toContain('Move Me Task');

    // Drag over target quadrant -> highlight activeDropClass applies
    act(() => {
      vi.advanceTimersByTime(50);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 7, clientX: 320, clientY: 80 }));
    });

    const targetSection = targetDropZone.closest('[data-drop-type="quadrant"]');
    expect(targetSection).toBeTruthy();
    expect(targetSection?.className).toContain('ring-2');
    expect(targetSection?.className).toContain('--level-2-dot');

    // Release pointer -> moves quadrant, fires success haptic, clears ghost & highlight
    act(() => {
      vi.advanceTimersByTime(50);
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 7, clientX: 320, clientY: 80 }));
    });

    expect(successSpy).toHaveBeenCalled();
    expect(releaseSpy).toHaveBeenCalledWith(7);
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeNull();
    expect(targetSection?.className).not.toContain('ring-2');

    // Card is now rendered under PLAN quadrant and persisted in localStorage
    expect(targetDropZone.querySelector('[data-task-id="t-dnd-live"]')).toBeTruthy();
    flushPendingStorageWrites();
    const persisted = JSON.parse(localStorage.getItem('jivanos_state_v1_tasks') || '[]') as TaskItem[];
    const savedTask = persisted.find(t => t.id === 't-dnd-live');
    expect(savedTask?.quadrant).toBe('not_urgent_important');
    expect(savedTask?.priority).toBe('high');
    expect(savedTask?.updatedAt).toBeTruthy();
  });

  it('whole-card drag works in both grid2x2 and columns modes without stale closure drops', () => {
    const dropped: Array<{ id: string; quad: string }> = [];

    const Harness: React.FC = () => {
      const [tasks, setTasks] = useState<TaskItem[]>([
        makeTask('t-whole', 'Whole Card Task', 'urgent_important'),
      ]);
      const dnd = useTaskDragAndDrop({
        tasks,
        onReorderTasks: vi.fn(),
        onDropOnQuadrant: (id, q) => {
          dropped.push({ id, quad: q });
          setTasks(prev =>
            prev.map(t => (t.id === id ? { ...t, quadrant: q as EisenhowerQuadrant } : t))
          );
        },
      });
      return (
        <EisenhowerGoogleBoard
          tasks={tasks}
          onToggleTask={vi.fn()}
          onToggleStar={vi.fn()}
          onOpenEditTask={vi.fn()}
          onOpenDetailTask={vi.fn()}
          onAddTask={vi.fn()}
          onUpdateTaskQuadrant={(id, q) => {
            setTasks(prev => prev.map(t => (t.id === id ? { ...t, quadrant: q } : t)));
          }}
          matchesFilterTab={() => true}
          dndProps={dnd}
        />
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    // 1) grid2x2 whole-card mouse drag to PASS (urgent_not_important)
    let card = container.querySelector('[data-task-id="t-whole"]') as HTMLElement;
    expect(card).toBeTruthy();
    const passZone = container.querySelector(
      '[data-drop-type="quadrant"][data-drop-id="urgent_not_important"]'
    ) as HTMLElement;
    document.elementsFromPoint = (x: number) => (x > 200 ? [passZone] : [card]);

    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 2, pointerType: 'mouse', clientX: 20, clientY: 20 }));
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 2, pointerType: 'mouse', clientX: 280, clientY: 160 }));
    });
    expect(document.body.querySelector('[data-drag-ghost="true"]')).toBeTruthy();

    act(() => {
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 2, pointerType: 'mouse', clientX: 280, clientY: 160 }));
    });
    expect(dropped).toEqual([{ id: 't-whole', quad: 'urgent_not_important' }]);

    // 2) Switch to 4 Columns Board mode and drag via touch long-press to SKIP (not_urgent_not_important)
    const boardBtn = container.querySelector('button[title="4 Columns Board"]') as HTMLButtonElement;
    act(() => {
      boardBtn.click();
    });

    card = container.querySelector('[data-task-id="t-whole"]') as HTMLElement;
    const skipZone = container.querySelector(
      '[data-drop-type="quadrant"][data-drop-id="not_urgent_not_important"]'
    ) as HTMLElement;
    document.elementsFromPoint = (x: number) => (x > 400 ? [skipZone] : [card]);

    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 3, pointerType: 'touch', clientX: 30, clientY: 30 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 460, clientY: 90 }));
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 3, pointerType: 'touch', clientX: 460, clientY: 90 }));
    });
    expect(dropped).toEqual([
      { id: 't-whole', quad: 'urgent_not_important' },
      { id: 't-whole', quad: 'not_urgent_not_important' },
    ]);
  });

  it('Escape, pointercancel, and dropping outside quadrants cancel cleanly and clear highlight', () => {
    const onDropQuad = vi.fn();

    const Harness: React.FC = () => {
      const [tasks] = useState<TaskItem[]>([
        makeTask('t-cancel', 'Cancel Me', 'urgent_important'),
      ]);
      const dnd = useTaskDragAndDrop({
        tasks,
        onReorderTasks: vi.fn(),
        onDropOnQuadrant: onDropQuad,
      });
      return (
        <EisenhowerGoogleBoard
          tasks={tasks}
          onToggleTask={vi.fn()}
          onToggleStar={vi.fn()}
          onOpenEditTask={vi.fn()}
          onOpenDetailTask={vi.fn()}
          onAddTask={vi.fn()}
          onUpdateTaskQuadrant={onDropQuad}
          matchesFilterTab={() => true}
          dndProps={dnd}
        />
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const card = container.querySelector('[data-task-id="t-cancel"]') as HTMLElement;
    const planSection = container.querySelector(
      '[data-drop-type="quadrant"][data-drop-id="not_urgent_important"]'
    ) as HTMLElement;

    // 1) Escape cancels while over PLAN highlight
    document.elementsFromPoint = () => [planSection];
    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 20, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 10, pointerType: 'touch', clientX: 220, clientY: 50 }));
    });
    expect(planSection.className).toContain('ring-2');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(planSection.className).not.toContain('ring-2');
    expect(document.querySelector('[data-drag-ghost="true"]')).toBeNull();
    expect(onDropQuad).not.toHaveBeenCalled();

    // 2) pointercancel clears highlight and ghost
    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 20, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 220, clientY: 50 }));
    });
    expect(planSection.className).toContain('ring-2');
    act(() => {
      window.dispatchEvent(makePointerEvent('pointercancel', { pointerId: 11, pointerType: 'touch', clientX: 220, clientY: 50 }));
    });
    expect(planSection.className).not.toContain('ring-2');
    expect(onDropQuad).not.toHaveBeenCalled();

    // 3) Drop outside any quadrant (empty elementsFromPoint) does not move
    document.elementsFromPoint = () => [];
    act(() => {
      card.dispatchEvent(makePointerEvent('pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 20, clientY: 20 }));
      vi.advanceTimersByTime(DRAG_LONG_PRESS_MS + 10);
      window.dispatchEvent(makePointerEvent('pointermove', { pointerId: 12, pointerType: 'touch', clientX: 900, clientY: 900 }));
      window.dispatchEvent(makePointerEvent('pointerup', { pointerId: 12, pointerType: 'touch', clientX: 900, clientY: 900 }));
    });
    expect(onDropQuad).not.toHaveBeenCalled();
    expect(document.querySelector('[data-drag-ghost="true"]')).toBeNull();
  });

  it('does not render 3-dot action menu or 6-dot grip handle icons on Eisenhower cards', () => {
    const Harness: React.FC = () => {
      const [tasks] = useState<TaskItem[]>([
        makeTask('t-clean', 'Clean Card Task', 'urgent_important'),
      ]);
      const dnd = useTaskDragAndDrop({
        tasks,
        onReorderTasks: vi.fn(),
        onDropOnQuadrant: vi.fn(),
      });
      return (
        <EisenhowerGoogleBoard
          tasks={tasks}
          onToggleTask={vi.fn()}
          onToggleStar={vi.fn()}
          onOpenEditTask={vi.fn()}
          onOpenDetailTask={vi.fn()}
          onAddTask={vi.fn()}
          onUpdateTaskQuadrant={vi.fn()}
          matchesFilterTab={() => true}
          dndProps={dnd}
        />
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    expect(container.querySelector('[data-drag-grip="true"]')).toBeNull();
    expect(container.querySelector('svg.lucide-grip-vertical')).toBeNull();
    expect(container.querySelector('button[aria-label="Task actions"]')).toBeNull();
    expect(container.querySelector('svg.lucide-more-vertical')).toBeNull();
    expect(container.querySelector('[role="menu"][aria-label="Move to..."]')).toBeNull();
  });
});
