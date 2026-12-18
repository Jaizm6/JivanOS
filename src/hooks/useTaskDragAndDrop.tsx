import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { TaskItem } from '../types';
import { soundEngine } from '../utils/audio';
import { haptics } from '../utils/haptics';

export interface UseTaskDragAndDropOptions {
  tasks: TaskItem[];
  onReorderTasks: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  onDropOnStage?: (draggedId: string, stageId: string) => void;
  onDropOnQuadrant?: (draggedId: string, quadId: string) => void;
  onDropOnCategory?: (draggedId: string, categoryId: string) => void;
  onDropOnProject?: (draggedId: string, projectId: string) => void;
  onDropOnGoal?: (draggedId: string, goalId: string) => void;
  onDragStateChange?: (isDragging: boolean) => void;
}

export type DragAndDropContextType = ReturnType<typeof useTaskDragAndDrop>;

export const DRAG_LONG_PRESS_MS = 250;
export const DRAG_EARLY_MOVE_CANCEL_PX = 8;

interface PointerSession {
  phase: 'pending' | 'dragging';
  pointerId: number;
  taskId: string;
  taskTitle: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  captureTarget: HTMLElement | null;
  timerId: number | null;
}

function getInferQuad(t: TaskItem): string {
  if (t.quadrant) return t.quadrant;
  if (t.priority === 'high') return 'urgent_important';
  if (t.priority === 'medium') return 'not_urgent_important';
  return 'not_urgent_not_important';
}

function resolveElementsAtPoint(x: number, y: number): Element[] {
  if (typeof document === 'undefined') return [];
  const results: Element[] = [];
  if (typeof document.elementsFromPoint === 'function') {
    try {
      const list = document.elementsFromPoint(x, y);
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (el && !el.closest('[data-drag-ghost="true"]')) {
          results.push(el);
        }
      }
    } catch {
      // Ignore synthetic coords errors
    }
  }
  const hasDropMatch = results.some(
    el => el.closest('[data-task-id], [data-drop-type]') !== null
  );
  if (!hasDropMatch && typeof document.elementFromPoint === 'function') {
    try {
      const single = document.elementFromPoint(x, y);
      if (single && !single.closest('[data-drag-ghost="true"]') && !results.includes(single)) {
        results.unshift(single);
      }
    } catch {
      // Ignore
    }
  }
  return results;
}

function autoScrollContainersNearPointer(x: number, y: number) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const EDGE_PX = 44;
  const SCROLL_Y_STEP = 8;
  const SCROLL_X_STEP = 10;

  const containers = Array.from(
    document.querySelectorAll<HTMLElement>('[data-drop-scroll="true"], [data-drop-type]')
  );
  for (let i = 0; i < containers.length; i++) {
    const el = containers[i];
    if (!el || typeof el.getBoundingClientRect !== 'function') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    // Check vertical scroll if pointer is horizontally near or within container
    if (x >= rect.left - 24 && x <= rect.right + 24 && el.scrollHeight > el.clientHeight + 2) {
      if (y >= rect.top - 12 && y <= rect.top + EDGE_PX && el.scrollTop > 0) {
        el.scrollTop = Math.max(0, el.scrollTop - SCROLL_Y_STEP);
      } else if (
        y <= rect.bottom + 12 &&
        y >= rect.bottom - EDGE_PX &&
        el.scrollTop < el.scrollHeight - el.clientHeight
      ) {
        el.scrollTop = Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + SCROLL_Y_STEP);
      }
    }

    // Check horizontal scroll if pointer is vertically near or within container
    if (y >= rect.top - 24 && y <= rect.bottom + 24 && el.scrollWidth > el.clientWidth + 2) {
      if (x >= rect.left - 12 && x <= rect.left + EDGE_PX && el.scrollLeft > 0) {
        el.scrollLeft = Math.max(0, el.scrollLeft - SCROLL_X_STEP);
      } else if (
        x <= rect.right + 12 &&
        x >= rect.right - EDGE_PX &&
        el.scrollLeft < el.scrollWidth - el.clientWidth
      ) {
        el.scrollLeft = Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + SCROLL_X_STEP);
      }
    }
  }

  // Viewport edge auto-scroll
  const winH = window.innerHeight || 0;
  if (winH > 0) {
    if (y < EDGE_PX && window.scrollY > 0) {
      window.scrollBy?.(0, -SCROLL_Y_STEP);
    } else if (y > winH - EDGE_PX) {
      window.scrollBy?.(0, SCROLL_Y_STEP);
    }
  }
}

export function useTaskDragAndDrop({
  tasks,
  onReorderTasks,
  onDropOnStage,
  onDropOnQuadrant,
  onDropOnCategory,
  onDropOnProject,
  onDropOnGoal,
  onDragStateChange,
}: UseTaskDragAndDropOptions) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'before' | 'after'>('before');
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);
  const [dragOverQuadrantId, setDragOverQuadrantId] = useState<string | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const [dragOverProjectId, setDragOverProjectId] = useState<string | null>(null);
  const [dragOverGoalId, setDragOverGoalId] = useState<string | null>(null);
  const [touchGhostPos, setTouchGhostPos] = useState<{ x: number; y: number } | null>(null);
  const [draggedTaskTitle, setDraggedTaskTitle] = useState<string | null>(null);

  const wasDraggingRef = useRef(false);
  const wasDraggingClearTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<PointerSession | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);

  // Keep latest props and live drop target state in refs so global listeners never see stale closures
  const latestRef = useRef({
    tasks,
    draggedTaskId,
    dragOverTaskId,
    dropPosition,
    dragOverStageId,
    dragOverQuadrantId,
    dragOverCategory,
    dragOverProjectId,
    dragOverGoalId,
    onReorderTasks,
    onDropOnStage,
    onDropOnQuadrant,
    onDropOnCategory,
    onDropOnProject,
    onDropOnGoal,
    onDragStateChange,
  });
  latestRef.current = {
    tasks,
    draggedTaskId,
    dragOverTaskId,
    dropPosition,
    dragOverStageId,
    dragOverQuadrantId,
    dragOverCategory,
    dragOverProjectId,
    dragOverGoalId,
    onReorderTasks,
    onDropOnStage,
    onDropOnQuadrant,
    onDropOnCategory,
    onDropOnProject,
    onDropOnGoal,
    onDragStateChange,
  };

  const clearDropTargets = useCallback(() => {
    latestRef.current.dragOverTaskId = null;
    latestRef.current.dragOverStageId = null;
    latestRef.current.dragOverQuadrantId = null;
    latestRef.current.dragOverCategory = null;
    latestRef.current.dragOverProjectId = null;
    latestRef.current.dragOverGoalId = null;
    setDragOverTaskId(null);
    setDragOverStageId(null);
    setDragOverQuadrantId(null);
    setDragOverCategory(null);
    setDragOverProjectId(null);
    setDragOverGoalId(null);
  }, []);

  const stopAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const detachGlobalListenersRef = useRef<() => void>(() => {});

  const resetDragState = useCallback(
    (preserveWasDraggingBriefly = false) => {
      const session = sessionRef.current;
      if (session) {
        if (session.timerId !== null && typeof window !== 'undefined') {
          window.clearTimeout(session.timerId);
          session.timerId = null;
        }
        if (session.captureTarget && typeof session.captureTarget.releasePointerCapture === 'function') {
          try {
            if (
              typeof session.captureTarget.hasPointerCapture !== 'function' ||
              session.captureTarget.hasPointerCapture(session.pointerId)
            ) {
              session.captureTarget.releasePointerCapture(session.pointerId);
            }
          } catch {
            // Ignore release errors when pointer already ended
          }
        }
        sessionRef.current = null;
      }

      detachGlobalListenersRef.current();
      stopAutoScrollLoop();

      const wasActive = Boolean(latestRef.current.draggedTaskId);
      latestRef.current.draggedTaskId = null;
      latestRef.current.dragOverTaskId = null;
      latestRef.current.dragOverStageId = null;
      latestRef.current.dragOverQuadrantId = null;
      latestRef.current.dragOverCategory = null;
      latestRef.current.dragOverProjectId = null;
      latestRef.current.dragOverGoalId = null;

      setDraggedTaskId(null);
      setDragOverTaskId(null);
      setDropPosition('before');
      setDragOverStageId(null);
      setDragOverQuadrantId(null);
      setDragOverCategory(null);
      setDragOverProjectId(null);
      setDragOverGoalId(null);
      setTouchGhostPos(null);
      setDraggedTaskTitle(null);

      if (wasActive) {
        latestRef.current.onDragStateChange?.(false);
      }

      if (wasDraggingClearTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(wasDraggingClearTimerRef.current);
        wasDraggingClearTimerRef.current = null;
      }

      if (preserveWasDraggingBriefly && typeof window !== 'undefined') {
        wasDraggingClearTimerRef.current = window.setTimeout(() => {
          wasDraggingRef.current = false;
          wasDraggingClearTimerRef.current = null;
        }, 180);
      } else {
        wasDraggingRef.current = false;
      }
    },
    [stopAutoScrollLoop]
  );

  const updateHitTargetsAtPoint = useCallback(
    (clientX: number, clientY: number, draggedId: string) => {
      const elems = resolveElementsAtPoint(clientX, clientY);
      if (elems.length === 0) {
        clearDropTargets();
        return;
      }

      let nextTaskId: string | null = null;
      let nextPos: 'before' | 'after' = 'before';
      let nextQuadId: string | null = null;
      let nextStageId: string | null = null;
      let nextCatId: string | null = null;
      let nextProjId: string | null = null;
      let nextGoalId: string | null = null;

      for (let i = 0; i < elems.length; i++) {
        const elem = elems[i];
        if (!nextTaskId) {
          const taskContainer = elem.closest('[data-task-id]') as HTMLElement | null;
          if (taskContainer) {
            const tId = taskContainer.getAttribute('data-task-id');
            if (tId && tId !== draggedId && typeof taskContainer.getBoundingClientRect === 'function') {
              const rect = taskContainer.getBoundingClientRect();
              const midY = rect.top + rect.height / 2;
              nextTaskId = tId;
              nextPos = clientY < midY ? 'before' : 'after';
            }
          }
        }
        if (!nextQuadId) {
          const quadEl = elem.closest('[data-drop-type="quadrant"]') as HTMLElement | null;
          if (quadEl) nextQuadId = quadEl.getAttribute('data-drop-id');
        }
        if (!nextStageId) {
          const stageEl = elem.closest('[data-drop-type="stage"]') as HTMLElement | null;
          if (stageEl) nextStageId = stageEl.getAttribute('data-drop-id');
        }
        if (!nextCatId) {
          const catEl = elem.closest('[data-drop-type="category"]') as HTMLElement | null;
          if (catEl) nextCatId = catEl.getAttribute('data-drop-id');
        }
        if (!nextProjId) {
          const projEl = elem.closest('[data-drop-type="project"]') as HTMLElement | null;
          if (projEl) nextProjId = projEl.getAttribute('data-drop-id');
        }
        if (!nextGoalId) {
          const goalEl = elem.closest('[data-drop-type="goal"]') as HTMLElement | null;
          if (goalEl) nextGoalId = goalEl.getAttribute('data-drop-id');
        }
      }

      latestRef.current.dragOverTaskId = nextTaskId;
      latestRef.current.dropPosition = nextPos;
      latestRef.current.dragOverQuadrantId = nextQuadId;
      latestRef.current.dragOverStageId = nextStageId;
      latestRef.current.dragOverCategory = nextCatId;
      latestRef.current.dragOverProjectId = nextProjId;
      latestRef.current.dragOverGoalId = nextGoalId;

      setDragOverTaskId(prev => (prev === nextTaskId ? prev : nextTaskId));
      setDropPosition(prev => (prev === nextPos ? prev : nextPos));
      setDragOverQuadrantId(prev => (prev === nextQuadId ? prev : nextQuadId));
      setDragOverStageId(prev => (prev === nextStageId ? prev : nextStageId));
      setDragOverCategory(prev => (prev === nextCatId ? prev : nextCatId));
      setDragOverProjectId(prev => (prev === nextProjId ? prev : nextProjId));
      setDragOverGoalId(prev => (prev === nextGoalId ? prev : nextGoalId));
    },
    [clearDropTargets]
  );

  const startAutoScrollLoop = useCallback(() => {
    if (typeof window === 'undefined' || autoScrollRafRef.current !== null) return;
    const tick = () => {
      const session = sessionRef.current;
      if (!session || session.phase !== 'dragging') {
        autoScrollRafRef.current = null;
        return;
      }
      autoScrollContainersNearPointer(session.lastX, session.lastY);
      autoScrollRafRef.current = window.requestAnimationFrame(tick);
    };
    autoScrollRafRef.current = window.requestAnimationFrame(tick);
  }, []);

  const activateSessionDrag = useCallback(
    (session: PointerSession) => {
      if (session.phase === 'dragging') return;
      session.phase = 'dragging';
      if (session.timerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(session.timerId);
        session.timerId = null;
      }

      if (session.captureTarget && typeof session.captureTarget.setPointerCapture === 'function') {
        try {
          session.captureTarget.setPointerCapture(session.pointerId);
        } catch {
          // Ignore environments without live pointer capture
        }
      }

      wasDraggingRef.current = true;
      latestRef.current.draggedTaskId = session.taskId;
      setDraggedTaskId(session.taskId);
      setDraggedTaskTitle(session.taskTitle || 'Task');
      setTouchGhostPos({ x: session.lastX, y: session.lastY });
      latestRef.current.onDragStateChange?.(true);

      updateHitTargetsAtPoint(session.lastX, session.lastY, session.taskId);
      startAutoScrollLoop();

      try {
        haptics.select?.();
      } catch {
        // Ignore haptic errors
      }
    },
    [startAutoScrollLoop, updateHitTargetsAtPoint]
  );

  const commitSessionDrop = useCallback(
    (session: PointerSession) => {
      // Refresh targets one final time at release coordinates so fast flings hit the exact element under pointer
      updateHitTargetsAtPoint(session.lastX, session.lastY, session.taskId);

      const cur = latestRef.current;
      const draggedId = session.taskId;
      const draggedTask = cur.tasks.find(t => t.id === draggedId);

      let didMutate = false;

      if (cur.dragOverQuadrantId) {
        const targetQuad = cur.dragOverQuadrantId;
        const currentQuad = draggedTask ? getInferQuad(draggedTask) : null;
        if (currentQuad !== targetQuad) {
          cur.onDropOnQuadrant?.(draggedId, targetQuad);
          didMutate = true;
        }
        if (cur.dragOverTaskId && cur.dragOverTaskId !== draggedId) {
          const targetTask = cur.tasks.find(t => t.id === cur.dragOverTaskId);
          if (targetTask && getInferQuad(targetTask) === targetQuad) {
            cur.onReorderTasks(draggedId, cur.dragOverTaskId, cur.dropPosition);
            didMutate = true;
          }
        }
      } else if (cur.dragOverTaskId && cur.dragOverTaskId !== draggedId) {
        const targetTask = cur.tasks.find(t => t.id === cur.dragOverTaskId);
        if (draggedTask && targetTask) {
          if (targetTask.status && draggedTask.status !== targetTask.status) {
            cur.onDropOnStage?.(draggedId, targetTask.status);
          }
          const targetQuad = getInferQuad(targetTask);
          const draggedQuad = getInferQuad(draggedTask);
          if (draggedQuad !== targetQuad) {
            cur.onDropOnQuadrant?.(draggedId, targetQuad);
          }
        }
        cur.onReorderTasks(draggedId, cur.dragOverTaskId, cur.dropPosition);
        didMutate = true;
      } else if (cur.dragOverStageId) {
        cur.onDropOnStage?.(draggedId, cur.dragOverStageId);
        didMutate = true;
      } else if (cur.dragOverCategory) {
        cur.onDropOnCategory?.(draggedId, cur.dragOverCategory);
        didMutate = true;
      } else if (cur.dragOverProjectId) {
        cur.onDropOnProject?.(draggedId, cur.dragOverProjectId);
        didMutate = true;
      } else if (cur.dragOverGoalId) {
        cur.onDropOnGoal?.(draggedId, cur.dragOverGoalId);
        didMutate = true;
      }

      if (didMutate) {
        try {
          soundEngine?.playSuccessChime?.();
          haptics.success?.();
        } catch {
          // Ignore feedback errors
        }
      }

      resetDragState(true);
    },
    [resetDragState, updateHitTargetsAtPoint]
  );

  const attachGlobalListeners = useCallback(() => {
    if (typeof window === 'undefined') return;

    const onGlobalPointerMove = (e: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;

      session.lastX = e.clientX;
      session.lastY = e.clientY;

      if (session.phase === 'pending') {
        const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
        if (dist > DRAG_EARLY_MOVE_CANCEL_PX) {
          // Movement >8px before 250ms long-press completes: cancel so scrolling works smoothly
          resetDragState(false);
        }
        return;
      }

      if (e.cancelable) e.preventDefault();
      setTouchGhostPos({ x: e.clientX, y: e.clientY });
      updateHitTargetsAtPoint(e.clientX, e.clientY, session.taskId);
    };

    const onGlobalPointerUp = (e: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;

      session.lastX = e.clientX;
      session.lastY = e.clientY;

      if (session.phase === 'pending') {
        // Short press (<250ms): never starts a drag; tap opens the task cleanly
        resetDragState(false);
        return;
      }

      commitSessionDrop(session);
    };

    const onGlobalPointerCancel = (e: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      resetDragState(true);
    };

    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sessionRef.current) {
        e.preventDefault();
        resetDragState(false);
      }
    };

    window.addEventListener('pointermove', onGlobalPointerMove, { passive: false, capture: true });
    window.addEventListener('pointerup', onGlobalPointerUp, { capture: true });
    window.addEventListener('pointercancel', onGlobalPointerCancel, { capture: true });
    window.addEventListener('keydown', onGlobalKeyDown, { capture: true });

    detachGlobalListenersRef.current = () => {
      window.removeEventListener('pointermove', onGlobalPointerMove, { capture: true });
      window.removeEventListener('pointerup', onGlobalPointerUp, { capture: true });
      window.removeEventListener('pointercancel', onGlobalPointerCancel, { capture: true });
      window.removeEventListener('keydown', onGlobalKeyDown, { capture: true });
    };
  }, [commitSessionDrop, resetDragState, updateHitTargetsAtPoint]);

  useEffect(() => {
    return () => {
      resetDragState(false);
      if (wasDraggingClearTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(wasDraggingClearTimerRef.current);
      }
    };
  }, [resetDragState]);

  const beginPointerTracking = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      taskId: string,
      title: string | undefined,
      immediate: boolean
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const target = e.target as Element | null;
      if (
        !immediate &&
        target &&
        target.closest('button, a, input, textarea, select, [role="menu"], [data-no-drag="true"]')
      ) {
        return;
      }

      // Cancel any stale session first
      if (sessionRef.current) {
        resetDragState(false);
      }

      const pointerId = typeof e.pointerId === 'number' ? e.pointerId : 1;
      const captureTarget = e.currentTarget;
      const resolvedTitle =
        title || latestRef.current.tasks.find(t => t.id === taskId)?.title || 'Task';

      const session: PointerSession = {
        phase: 'pending',
        pointerId,
        taskId,
        taskTitle: resolvedTitle,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        captureTarget,
        timerId: null,
      };
      sessionRef.current = session;
      attachGlobalListeners();

      if (immediate) {
        e.stopPropagation();
        activateSessionDrag(session);
      } else if (typeof window !== 'undefined') {
        session.timerId = window.setTimeout(() => {
          if (sessionRef.current === session && session.phase === 'pending') {
            activateSessionDrag(session);
          }
        }, DRAG_LONG_PRESS_MS);
      }
    },
    [activateSessionDrag, attachGlobalListeners, resetDragState]
  );

  const beginRef = useRef(beginPointerTracking);
  beginRef.current = beginPointerTracking;

  const getTaskItemProps = useCallback((taskId: string, title?: string) => ({
    id: `task-${taskId}`,
    'data-task-id': taskId,
    'data-task-title': title || '',
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      beginRef.current(e, taskId, title, false);
    },
  }), []);

  const rowDragHandlers = useMemo(
    () => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        const taskId = e.currentTarget.dataset.taskId;
        if (taskId) {
          beginRef.current(e, taskId, e.currentTarget.dataset.taskTitle, false);
        }
      },
    }),
    []
  );

  const getGripHandleProps = useCallback(
    (taskId: string, title?: string) => ({
      'data-drag-grip': 'true',
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        beginRef.current(e, taskId, title, true);
      },
      onClick: (e: React.MouseEvent<HTMLElement>) => {
        e.stopPropagation();
      },
      className:
        'cursor-grab active:cursor-grabbing touch-none select-none flex items-center justify-center shrink-0 text-slate-300 dark:text-zinc-600 hover:text-slate-500 dark:hover:text-zinc-300 transition-colors',
      title: 'Drag to move between quadrants',
      'aria-label': `Drag ${title || 'task'}`,
    }),
    []
  );

  const getStageDropProps = useCallback(
    (stageId: string) => ({
      'data-drop-type': 'stage',
      'data-drop-id': stageId,
    }),
    []
  );

  const getQuadrantDropProps = useCallback(
    (quadId: string) => ({
      'data-drop-type': 'quadrant',
      'data-drop-id': quadId,
    }),
    []
  );

  const getCategoryDropProps = useCallback(
    (catId: string) => ({
      'data-drop-type': 'category',
      'data-drop-id': catId,
    }),
    []
  );

  const getProjectDropProps = useCallback(
    (projId: string) => ({
      'data-drop-type': 'project',
      'data-drop-id': projId,
    }),
    []
  );

  const getGoalDropProps = useCallback(
    (goalId: string) => ({
      'data-drop-type': 'goal',
      'data-drop-id': goalId,
    }),
    []
  );

  return {
    draggedTaskId,
    dragOverTaskId,
    dropPosition,
    dragOverStageId,
    dragOverQuadrantId,
    dragOverCategory,
    dragOverProjectId,
    dragOverGoalId,
    isDragging: !!draggedTaskId,
    touchGhostPos,
    draggedTaskTitle,
    wasDraggingRef,
    resetDragState,
    getTaskItemProps,
    rowDragHandlers,
    getGripHandleProps,
    getStageDropProps,
    getQuadrantDropProps,
    getCategoryDropProps,
    getProjectDropProps,
    getGoalDropProps,
  };
}

// Floating Pointer Drag Ghost rendered into a portal via GPU translate3d
export const TouchDragGhost: React.FC<{
  pos: { x: number; y: number } | null;
  title: string | null;
}> = ({ pos, title }) => {
  if (!pos || !title || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-drag-ghost="true"
      aria-hidden="true"
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(${pos.x}px, ${pos.y - 34}px, 0) translate3d(-50%, -50%, 0)`,
      }}
      className="fixed z-[9999] pointer-events-none px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs shadow-2xl border border-indigo-400/80 flex items-center gap-2 max-w-[240px] truncate will-change-transform"
    >
      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
      <span className="truncate">{title}</span>
    </div>,
    document.body
  );
};
