import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { AppProvider, flushPendingStorageWrites } from '../../context/AppContext';
import { ActiveSessionProvider } from '../../context/ActiveSessionContext';
import { UndoSnackbar } from '../../components/common/UndoSnackbar';
import { TaskManager } from '../../components/tasks/TaskManager';
import { EisenhowerGoogleBoard } from '../../components/tasks/EisenhowerGoogleBoard';
import {
  SHEET_PRIMARY_BTN_CLASS,
  SHEET_SECONDARY_BTN_CLASS,
  SheetShell,
} from '../../components/common/SheetShell';
import { FormHeroTitleCard, UnifiedFormModal } from '../../components/common/FormPrimitives';
import { useDrawerSwipe } from '../../hooks/useDrawerSwipe';
import { useTaskDragAndDrop } from '../../hooks/useTaskDragAndDrop';
import { formatLocalDate } from '../../utils/date';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';
import { TaskItem } from '../../types';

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
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = function () {};
  }
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = function () {};
  }
  if (!window.scrollTo) {
    window.scrollTo = function () {};
  }
  const origAnimate = Element.prototype.animate;
  if (typeof origAnimate === 'function' && !(origAnimate as any).__jivanosPatched) {
    const wrapped = function (this: Element, ...args: Parameters<typeof Element.prototype.animate>) {
      const anim = origAnimate.apply(this, args);
      if (anim && anim.finished && typeof anim.finished.catch === 'function') {
        anim.finished.catch(() => {});
      }
      return anim;
    };
    (wrapped as any).__jivanosPatched = true;
    Element.prototype.animate = wrapped;
  }
}

async function flushTicks(ticks = 4, delayMs = 15) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(delayMs);
    });
  }
}

function makeSampleTask(today: string): TaskItem {
  const nowIso = new Date().toISOString();
  return {
    id: 'part4-task-1',
    title: 'Instant tap responsive task',
    status: 'todo',
    completed: false,
    priority: 'medium',
    dueDate: today,
    quadrant: 'urgent_important',
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    recurring: 'none',
    order: 0,
    tags: ['work'],
    subtasks: [],
    createdAt: nowIso,
  };
}

function makeMockTouchEvent(type: string, clientX: number, clientY: number, target: EventTarget) {
  const touchObj = {
    identifier: 1,
    clientX,
    clientY,
    screenX: clientX,
    screenY: clientY,
    pageX: clientX,
    pageY: clientY,
    radiusX: 4,
    radiusY: 4,
    rotationAngle: 0,
    force: 1,
    target,
  };
  const ev = new Event(type, { bubbles: true, cancelable: true }) as any;
  ev.touches = type === 'touchend' || type === 'touchcancel' ? [] : [touchObj];
  ev.changedTouches = [touchObj];
  ev.targetTouches = ev.touches;
  Object.defineProperty(ev, 'target', { configurable: true, value: target });
  return ev as TouchEvent;
}

describe('Part 4 — Taps, Scroll, Full-Height Panels, Navigation', () => {
  let idb: MockIndexedDbControls;
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installTestShims();
    localStorage.clear();
    idb = installMockIndexedDb();
    container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 800 });
    document.body.appendChild(container);
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot!.unmount();
      });
      activeRoot = null;
    }
    flushPendingStorageWrites();
    consoleErrorSpy.mockRestore();
    container.remove();
    idb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
  });

  it('commits Eisenhower & TaskManager taps immediately (0ms delay) with synchronous DOM commit', async () => {
    const today = formatLocalDate(new Date());
    const task = makeSampleTask(today);
    const onToggleTask = vi.fn();

    const BoardHarness: React.FC = () => {
      const dndProps = useTaskDragAndDrop({
        tasks: [task],
        onReorderTasks: vi.fn(),
      });
      return (
        <MotionConfig reducedMotion="user">
          <EisenhowerGoogleBoard
            tasks={[task]}
            onToggleTask={onToggleTask}
            onToggleStar={vi.fn()}
            onOpenEditTask={vi.fn()}
            onOpenDetailTask={vi.fn()}
            onAddTask={vi.fn()}
            onUpdateTaskQuadrant={vi.fn()}
            matchesFilterTab={() => true}
            dndProps={dndProps}
          />
        </MotionConfig>
      );
    };

    activeRoot = createRoot(container);
    await act(async () => {
      activeRoot!.render(<BoardHarness />);
    });

    const boardBtn = container.querySelector(
      'button[aria-label="Mark complete"]'
    ) as HTMLButtonElement | null;
    expect(boardBtn).toBeTruthy();

    const t0 = performance.now();
    await act(async () => {
      boardBtn!.click();
    });
    const boardCommitMs = performance.now() - t0;

    expect(onToggleTask).toHaveBeenCalledTimes(1);
    expect(onToggleTask).toHaveBeenCalledWith(task.id);
    expect(boardCommitMs).toBeLessThan(150);

    await act(async () => {
      activeRoot!.unmount();
    });
    activeRoot = null;

    localStorage.setItem('jivanos_state_v1_tasks', JSON.stringify([task]));
    localStorage.setItem('jivanos_onboarding_dismissed_v1', 'true');
    activeRoot = createRoot(container);
    await act(async () => {
      activeRoot!.render(
        <MotionConfig reducedMotion="user">
          <AppProvider>
            <ActiveSessionProvider>
              <TaskManager />
              <UndoSnackbar />
            </ActiveSessionProvider>
          </AppProvider>
        </MotionConfig>
      );
    });
    await flushTicks(4, 20);

    const listBtn = container.querySelector(
      'button[aria-label="Mark task complete"], button[aria-label="Mark complete"]'
    ) as HTMLButtonElement | null;
    expect(listBtn).toBeTruthy();

    const t1 = performance.now();
    await act(async () => {
      listBtn!.click();
    });
    const listCommitMs = performance.now() - t1;

    // Task completion committed synchronously without 760ms delay -> UndoSnackbar mounts right away
    expect(document.body.textContent).toContain('Task completed');
    expect(listCommitMs).toBeLessThan(200);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    console.log(
      `[Part4] Instant tap commit: Eisenhower=${boardCommitMs.toFixed(2)}ms (was 680ms delay), TaskList=${listCommitMs.toFixed(2)}ms (was 760ms delay)`
    );
  });

  it('uses passive-first touchmove in useDrawerSwipe, yields vertical scroll, and limits click suppression to 120ms', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const setIsOpen = vi.fn();
    const onSwipeStateChange = vi.fn();
    const onClick = vi.fn();

    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });

    const SwipeHarness: React.FC = () => {
      useDrawerSwipe({
        isOpen: false,
        setIsOpen,
        onSwipeStateChange,
      });
      return (
        <div>
          <aside
            data-drawer-sidebar="true"
            ref={el => {
              if (el) {
                el.getBoundingClientRect = () =>
                  ({
                    width: 296,
                    height: 800,
                    top: 0,
                    left: -296,
                    right: 0,
                    bottom: 800,
                    x: -296,
                    y: 0,
                    toJSON: () => ({}),
                  }) as DOMRect;
              }
            }}
          />
          <button type="button" data-testid="tap-target" onClick={onClick}>
            Tap Target
          </button>
        </div>
      );
    };

    try {
      activeRoot = createRoot(container);
      await act(async () => {
        activeRoot!.render(<SwipeHarness />);
      });

      const target = container.querySelector('[data-testid="tap-target"]') as HTMLButtonElement;
      expect(target).toBeTruthy();

      // 1. Touchstart registers passive touchmove intent listener (never non-passive up front)
      addSpy.mockClear();
      await act(async () => {
        window.dispatchEvent(makeMockTouchEvent('touchstart', 18, 200, target));
      });
      const touchmoveCallsOnStart = addSpy.mock.calls.filter(([type]) => type === 'touchmove');
      expect(touchmoveCallsOnStart.length).toBe(1);
      expect((touchmoveCallsOnStart[0][2] as AddEventListenerOptions)?.passive).toBe(true);

      // 2. Vertical scroll intent yields cleanly with defaultPrevented === false
      const vertMove = makeMockTouchEvent('touchmove', 20, 245, target);
      await act(async () => {
        window.dispatchEvent(vertMove);
        window.dispatchEvent(makeMockTouchEvent('touchend', 20, 245, target));
      });
      expect(vertMove.defaultPrevented).toBe(false);
      expect(setIsOpen).not.toHaveBeenCalled();

      // 3. Micro movement <= 10px does not suppress click
      await act(async () => {
        window.dispatchEvent(makeMockTouchEvent('touchstart', 20, 200, target));
        window.dispatchEvent(makeMockTouchEvent('touchmove', 27, 200, target));
        window.dispatchEvent(makeMockTouchEvent('touchend', 27, 200, target));
        target.click();
      });
      expect(onClick).toHaveBeenCalledTimes(1);

      // 4. Clear horizontal swipe promotes touchmove, triggers drawer, suppresses click inside 120ms, restores after 130ms
      addSpy.mockClear();
      await act(async () => {
        window.dispatchEvent(makeMockTouchEvent('touchstart', 16, 200, target));
        window.dispatchEvent(makeMockTouchEvent('touchmove', 64, 202, target));
      });
      const promotedCall = addSpy.mock.calls.find(
        ([type, , opts]) =>
          type === 'touchmove' && (opts as AddEventListenerOptions | undefined)?.passive === false
      );
      expect(promotedCall).toBeTruthy();

      await act(async () => {
        window.dispatchEvent(makeMockTouchEvent('touchend', 110, 202, target));
      });
      // Immediately after horizontal swipe ends (<120ms), click is suppressed
      await act(async () => {
        target.click();
      });
      expect(onClick).toHaveBeenCalledTimes(1);

      // Wait >120ms -> click passes through again cleanly
      await vi.advanceTimersByTimeAsync(145);
      await act(async () => {
        target.click();
      });
      expect(onClick).toHaveBeenCalledTimes(2);
      expect(onSwipeStateChange).toHaveBeenCalledWith(true);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
      addSpy.mockRestore();
    }
  });

  it('unmounts closed drawer scrim overlay, sets forward/back nav direction, and restores per-tab scroll', async () => {
    const scrollToSpy = vi.fn();
    const origScrollTo = window.scrollTo;
    window.scrollTo = scrollToSpy;

    try {
      activeRoot = createRoot(container);
      await act(async () => {
        activeRoot!.render(<App />);
      });
      await flushTicks(6, 25);

      // Closed drawer mounts NO [data-drawer-backdrop="true"] and NO closed full-screen touch-none scrim
      expect(document.querySelector('[data-drawer-backdrop="true"]')).toBeNull();
      const touchNoneBackdrops = Array.from(document.querySelectorAll('.fixed.inset-0.touch-none'));
      expect(touchNoneBackdrops.length).toBe(0);

      const enterWrapper = () =>
        container.querySelector('.animate-page-enter') as HTMLDivElement | null;
      expect(enterWrapper()?.getAttribute('data-nav-dir')).toBe('forward');

      // Simulate user scrolling on Tasks tab
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 420 });
      await act(async () => {
        window.dispatchEvent(new Event('scroll'));
      });
      await flushTicks(2, 20);

      // Click BottomNav Habits button -> data-nav-dir="forward", scroll resets to 0
      const habitsBtn = Array.from(container.querySelectorAll('nav button')).find(btn =>
        btn.textContent?.includes('Habits')
      ) as HTMLButtonElement | undefined;
      expect(habitsBtn).toBeTruthy();

      await act(async () => {
        habitsBtn!.click();
      });
      await flushTicks(8, 30);

      expect(enterWrapper()?.getAttribute('data-nav-dir')).toBe('forward');
      expect(
        scrollToSpy.mock.calls.some(
          args =>
            (typeof args[0] === 'object' && args[0]?.top === 0) ||
            (args[0] === 0 && args[1] === 0)
        )
      ).toBe(true);

      // Click Navbar Back button -> data-nav-dir="back", restores prior scrollTop (~420)
      scrollToSpy.mockClear();
      const backBtn = container.querySelector('#btn-nav-back') as HTMLButtonElement | null;
      expect(backBtn).toBeTruthy();

      await act(async () => {
        backBtn!.click();
      });
      await flushTicks(8, 30);

      expect(enterWrapper()?.getAttribute('data-nav-dir')).toBe('back');
      expect(
        scrollToSpy.mock.calls.some(
          args =>
            (typeof args[0] === 'object' && args[0]?.top === 420) ||
            (args[0] === 0 && args[1] === 420)
        )
      ).toBe(true);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      window.scrollTo = origScrollTo;
    }
  });

  it('uses dvh/svh full-height sheet panels, min-h-[48px] sticky footer actions, and CSS grid title reveal', async () => {
    const Harness: React.FC = () => {
      const [title, setTitle] = useState('A fairly long task title that triggers expand toggle');
      return (
        <AppProvider>
          <SheetShell
            isOpen
            onClose={vi.fn()}
            title="Full Height Sheet"
            footer={
              <>
                <button type="button" className={SHEET_SECONDARY_BTN_CLASS}>
                  Cancel
                </button>
                <button type="button" className={SHEET_PRIMARY_BTN_CLASS}>
                  Save Changes
                </button>
              </>
            }
          >
            <div>Body content</div>
          </SheetShell>
          <UnifiedFormModal isOpen onClose={vi.fn()} title="Unified Sheet">
            <FormHeroTitleCard value={title} onChange={setTitle} placeholder="Title" />
          </UnifiedFormModal>
        </AppProvider>
      );
    };

    activeRoot = createRoot(container);
    await act(async () => {
      activeRoot!.render(<Harness />);
    });
    await flushTicks(3, 20);

    const sheetPanel = document.querySelector('[data-sheet-panel="true"]') as HTMLDivElement | null;
    expect(sheetPanel).toBeTruthy();
    expect(sheetPanel!.className).toContain('dvh');
    expect(sheetPanel!.className).toContain('svh');
    // Ensure no legacy fixed vh token (e.g. 90vh / 100vh)
    expect(/\b\d+vh\b/.test(sheetPanel!.className)).toBe(false);

    const saveBtn = Array.from(document.querySelectorAll('button')).find(btn =>
      btn.textContent?.includes('Save Changes')
    );
    expect(saveBtn?.className).toContain('min-h-[48px]');
    expect(saveBtn?.parentElement?.className).toContain('px-4');

    const toggleTitleBtn = Array.from(document.querySelectorAll('button')).find(
      btn => btn.getAttribute('title') === 'Show full title above card'
    ) as HTMLButtonElement | undefined;
    expect(toggleTitleBtn).toBeTruthy();

    await act(async () => {
      toggleTitleBtn!.click();
    });

    const expandedGrid = Array.from(document.querySelectorAll('div')).find(el =>
      el.className.includes('grid-rows-[1fr]')
    );
    expect(expandedGrid).toBeTruthy();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
