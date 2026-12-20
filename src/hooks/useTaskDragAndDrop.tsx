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

export interface DragGhostPreview {
  title: string;
  completed?: boolean;
  dueDate?: string;
  dueTime?: string;
  quadrant?: string;
}

interface PointerSession {
  phase: 'pending' | 'dragging';
  pointerId: number;
  taskId: string;
  taskTitle: string;
  sourceQuadId: string | null;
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

function buildGhostPreview(task: TaskItem | undefined, fallbackTitle: string, sourceQuadId: string | null): DragGhostPreview {
  if (!task) {
    return { title: fallbackTitle || 'Task', quadrant: sourceQuadId || undefined };
  }
  return {
    title: task.title || fallbackTitle || 'Task',
    completed: Boolean(task.completed),
    dueDate: task.dueDate || undefined,
    dueTime: task.dueTime || undefined,
    quadrant: sourceQuadId || task.quadrant || 'urgent_important',
  };
}

const GHOST_QUAD_STYLES: Record<string, { border: string; checkBorder: string; checkBg: string }> = {
  urgent_important: {
    border: 'border-red-600/45 dark:border-red-500/50',
    checkBorder: 'border-red-600 dark:border-red-500',
    checkBg: 'bg-red-600 dark:bg-red-700',
  },
  not_urgent_important: {
    border: 'border-amber-500/45 dark:border-amber-500/50',
    checkBorder: 'border-amber-500',
    checkBg: 'bg-amber-500',
  },
  urgent_not_important: {
    border: 'border-blue-500/45 dark:border-blue-500/50',
    checkBorder: 'border-blue-500',
    checkBg: 'bg-blue-500',
  },
  not_urgent_not_important: {
    border: 'border-violet-500/45 dark:border-violet-500/50',
    checkBorder: 'border-violet-500',
    checkBg: 'bg-violet-500',
  },
  neither: {
    border: 'border-violet-500/45 dark:border-violet-500/50',
    checkBorder: 'border-violet-500',
    checkBg: 'bg-violet-500',
  },
};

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

let activeGhostEl: HTMLDivElement | null = null;

function applyGhostTransform(x: number, y: number) {
  if (activeGhostEl) {
    activeGhostEl.style.transform = `translate3d(${x}px, ${y - 34}px, 0) translate3d(-50%, -50%, 0) scale(1.03)`;
  }
}

function collectScrollableContainers(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  const seen = new Set<HTMLElement>();
  const nodes = document.querySelectorAll<HTMLElement>('[data-drop-scroll="true"]');
  const list: HTMLElement[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el && !seen.has(el)) {
      seen.add(el);
      list.push(el);
    }
  }
  return list;
}

function autoScrollContainersNearPointer(x: number, y: number, containers: HTMLElement[]) {
  if (typeof window === 'undefined' || containers.length === 0) return;
  const EDGE_PX = 52;
  const MIN_STEP = 3;
  const MAX_STEP = 14;

  // Read phase: batch all getBoundingClientRect() + scroll metrics BEFORE writing any scrollTop/scrollLeft
  const writes: Array<{ el: HTMLElement; nextTop?: number; nextLeft?: number }> = [];

  for (let i = 0; i < containers.length; i++) {
    const el = containers[i];
    if (!el || !el.isConnected || typeof el.getBoundingClientRect !== 'function') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    let nextTop: number | undefined;
    let nextLeft: number | undefined;

    if (x >= rect.left - 24 && x <= rect.right + 24 && el.scrollHeight > el.clientHeight + 2) {
      const topDist = y - rect.top;
      const bottomDist = rect.bottom - y;
      if (y >= rect.top - 12 && topDist <= EDGE_PX && el.scrollTop > 0) {
        const ratio = Math.min(1, Math.max(0, (EDGE_PX - topDist) / EDGE_PX));
        const step = MIN_STEP + (MAX_STEP - MIN_STEP) * ratio;
        nextTop = Math.max(0, el.scrollTop - step);
      } else if (
        y <= rect.bottom + 12 &&
        bottomDist <= EDGE_PX &&
        el.scrollTop < el.scrollHeight - el.clientHeight
      ) {
        const ratio = Math.min(1, Math.max(0, (EDGE_PX - bottomDist) / EDGE_PX));
        const step = MIN_STEP + (MAX_STEP - MIN_STEP) * ratio;
        nextTop = Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + step);
      }
    }

    if (y >= rect.top - 24 && y <= rect.bottom + 24 && el.scrollWidth > el.clientWidth + 2) {
      const leftDist = x - rect.left;
      const rightDist = rect.right - x;
      if (x >= rect.left - 12 && leftDist <= EDGE_PX && el.scrollLeft > 0) {
        const ratio = Math.min(1, Math.max(0, (EDGE_PX - leftDist) / EDGE_PX));
        const step = MIN_STEP + (MAX_STEP - MIN_STEP) * ratio;
        nextLeft = Math.max(0, el.scrollLeft - step);
      } else if (
        x <= rect.right + 12 &&
        rightDist <= EDGE_PX &&
        el.scrollLeft < el.scrollWidth - el.clientWidth
      ) {
        const ratio = Math.min(1, Math.max(0, (EDGE_PX - rightDist) / EDGE_PX));
        const step = MIN_STEP + (MAX_STEP - MIN_STEP) * ratio;
        nextLeft = Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + step);
      }
    }

    if (nextTop !== undefined || nextLeft !== undefined) {
      writes.push({ el, nextTop, nextLeft });
    }
  }

  // Write phase: mutate scroll positions without triggering interleaved layout reads
  for (let i = 0; i < writes.length; i++) {
    const w = writes[i];
    if (w.nextTop !== undefined) w.el.scrollTop = w.nextTop;
    if (w.nextLeft !== undefined) w.el.scrollLeft = w.nextLeft;
  }

  // Viewport edge auto-scroll
  const winH = window.innerHeight || 0;
  if (winH > 0) {
    if (y < EDGE_PX && window.scrollY > 0) {
      const ratio = Math.min(1, Math.max(0, (EDGE_PX - y) / EDGE_PX));
      window.scrollBy?.(0, -(MIN_STEP + (MAX_STEP - MIN_STEP) * ratio));
    } else if (y > winH - EDGE_PX) {
      const ratio = Math.min(1, Math.max(0, (EDGE_PX - (winH - y)) / EDGE_PX));
      window.scrollBy?.(0, MIN_STEP + (MAX_STEP - MIN_STEP) * ratio);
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
  const [draggedTaskPreview, setDraggedTaskPreview] = useState<DragGhostPreview | null>(null);
  const [justDroppedTaskId, setJustDroppedTaskId] = useState<string | null>(null);

  const wasDraggingRef = useRef(false);
  const wasDraggingClearTimerRef = useRef<number | null>(null);
  const justDroppedClearTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<PointerSession | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const hitTestRafRef = useRef<number | null>(null);
  const pendingHitPointRef = useRef<{ x: number; y: number; taskId: string } | null>(null);
  const cachedScrollContainersRef = useRef<HTMLElement[]>([]);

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
    setDragOverTaskId(prev => (prev === null ? prev : null));
    setDragOverStageId(prev => (prev === null ? prev : null));
    setDragOverQuadrantId(prev => (prev === null ? prev : null));
    setDragOverCategory(prev => (prev === null ? prev : null));
    setDragOverProjectId(prev => (prev === null ? prev : null));
    setDragOverGoalId(prev => (prev === null ? prev : null));
  }, []);

  const stopAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
    if (hitTestRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(hitTestRafRef.current);
      hitTestRafRef.current = null;
    }
    pendingHitPointRef.current = null;
    cachedScrollContainersRef.current = [];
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
      setDraggedTaskPreview(null);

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

      const cur = latestRef.current;
      const taskChanged = cur.dragOverTaskId !== nextTaskId;
      const posChanged = cur.dropPosition !== nextPos;
      const quadChanged = cur.dragOverQuadrantId !== nextQuadId;
      const stageChanged = cur.dragOverStageId !== nextStageId;
      const catChanged = cur.dragOverCategory !== nextCatId;
      const projChanged = cur.dragOverProjectId !== nextProjId;
      const goalChanged = cur.dragOverGoalId !== nextGoalId;

      if (!taskChanged && !posChanged && !quadChanged && !stageChanged && !catChanged && !projChanged && !goalChanged) {
        return;
      }

      cur.dragOverTaskId = nextTaskId;
      cur.dropPosition = nextPos;
      cur.dragOverQuadrantId = nextQuadId;
      cur.dragOverStageId = nextStageId;
      cur.dragOverCategory = nextCatId;
      cur.dragOverProjectId = nextProjId;
      cur.dragOverGoalId = nextGoalId;

      if (taskChanged) setDragOverTaskId(nextTaskId);
      if (posChanged) setDropPosition(nextPos);
      if (quadChanged) setDragOverQuadrantId(nextQuadId);
      if (stageChanged) setDragOverStageId(nextStageId);
      if (catChanged) setDragOverCategory(nextCatId);
      if (projChanged) setDragOverProjectId(nextProjId);
      if (goalChanged) setDragOverGoalId(nextGoalId);
    },
    [clearDropTargets]
  );

  // Leading-edge rAF coalescing: immediate response on first move in a frame,
  // at most 1 hit-test per display frame under rapid 120Hz/240Hz pointer streams.
  const scheduleHitTest = useCallback(
    (clientX: number, clientY: number, draggedId: string) => {
      if (hitTestRafRef.current === null) {
        updateHitTargetsAtPoint(clientX, clientY, draggedId);
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          hitTestRafRef.current = window.requestAnimationFrame(() => {
            hitTestRafRef.current = null;
            const pending = pendingHitPointRef.current;
            pendingHitPointRef.current = null;
            if (pending && sessionRef.current?.phase === 'dragging') {
              updateHitTargetsAtPoint(pending.x, pending.y, pending.taskId);
            }
          });
        }
      } else {
        pendingHitPointRef.current = { x: clientX, y: clientY, taskId: draggedId };
      }
    },
    [updateHitTargetsAtPoint]
  );

  const startAutoScrollLoop = useCallback(() => {
    if (typeof window === 'undefined' || autoScrollRafRef.current !== null) return;
    cachedScrollContainersRef.current = collectScrollableContainers();
    const tick = () => {
      const session = sessionRef.current;
      if (!session || session.phase !== 'dragging') {
        autoScrollRafRef.current = null;
        return;
      }
      autoScrollContainersNearPointer(
        session.lastX,
        session.lastY,
        cachedScrollContainersRef.current
      );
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

      const taskObj = latestRef.current.tasks.find(t => t.id === session.taskId);
      wasDraggingRef.current = true;
      latestRef.current.draggedTaskId = session.taskId;
      setDraggedTaskId(session.taskId);
      setDraggedTaskTitle(session.taskTitle || 'Task');
      setDraggedTaskPreview(buildGhostPreview(taskObj, session.taskTitle, session.sourceQuadId));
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

      try {
        if (session.sourceQuadId !== null) {
          // Eisenhower Matrix drag: only mutate if released over a valid quadrant.
          // Dropping outside any quadrant leaves the task untouched and returns it cleanly.
          if (cur.dragOverQuadrantId) {
            const targetQuad = cur.dragOverQuadrantId;
            if (session.sourceQuadId !== targetQuad) {
              cur.onDropOnQuadrant?.(draggedId, targetQuad);
              didMutate = true;
            } else if (cur.dragOverTaskId && cur.dragOverTaskId !== draggedId) {
              const targetTask = cur.tasks.find(t => t.id === cur.dragOverTaskId);
              if (targetTask) {
                cur.onReorderTasks(draggedId, cur.dragOverTaskId, cur.dropPosition);
                didMutate = true;
              }
            }
          }
        } else if (cur.dragOverQuadrantId) {
          const targetQuad = cur.dragOverQuadrantId;
          const currentQuad = draggedTask ? getInferQuad(draggedTask) : null;
          if (currentQuad !== targetQuad) {
            cur.onDropOnQuadrant?.(draggedId, targetQuad);
            didMutate = true;
          }
          if (cur.dragOverTaskId && cur.dragOverTaskId !== draggedId) {
            const targetTask = cur.tasks.find(t => t.id === cur.dragOverTaskId);
            if (targetTask && getInferQuad(targetTask) === targetQuad && currentQuad === targetQuad) {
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
      } catch {
        // Keep drag teardown safe if a persistence/update handler fails unexpectedly
        didMutate = false;
      }

      if (didMutate) {
        if (justDroppedClearTimerRef.current !== null && typeof window !== 'undefined') {
          window.clearTimeout(justDroppedClearTimerRef.current);
          justDroppedClearTimerRef.current = null;
        }
        setJustDroppedTaskId(draggedId);
        if (typeof window !== 'undefined') {
          justDroppedClearTimerRef.current = window.setTimeout(() => {
            setJustDroppedTaskId(prev => (prev === draggedId ? null : prev));
            justDroppedClearTimerRef.current = null;
          }, 320);
        }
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
          if (e.pointerType === 'mouse') {
            // Desktop mouse dragging activates immediately past threshold
            if (e.cancelable) e.preventDefault();
            activateSessionDrag(session);
          } else {
            // Touch movement >8px before 250ms long-press completes: cancel so scrolling works smoothly
            resetDragState(false);
          }
        }
        return;
      }

      if (e.cancelable) e.preventDefault();
      // Direct GPU transform mutation — zero React re-render per pointer pixel!
      applyGhostTransform(e.clientX, e.clientY);
      scheduleHitTest(e.clientX, e.clientY, session.taskId);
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
  }, [activateSessionDrag, commitSessionDrop, resetDragState, scheduleHitTest]);

  useEffect(() => {
    return () => {
      resetDragState(false);
      if (wasDraggingClearTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(wasDraggingClearTimerRef.current);
      }
      if (justDroppedClearTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(justDroppedClearTimerRef.current);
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

      const sourceQuadEl =
        typeof captureTarget?.closest === 'function'
          ? (captureTarget.closest('[data-drop-type="quadrant"]') as HTMLElement | null)
          : null;
      const sourceQuadId = sourceQuadEl?.getAttribute('data-drop-id') || null;

      const session: PointerSession = {
        phase: 'pending',
        pointerId,
        taskId,
        taskTitle: resolvedTitle,
        sourceQuadId,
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

  return useMemo(
    () => ({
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
      draggedTaskPreview,
      justDroppedTaskId,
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
    }),
    [
      draggedTaskId,
      dragOverTaskId,
      dropPosition,
      dragOverStageId,
      dragOverQuadrantId,
      dragOverCategory,
      dragOverProjectId,
      dragOverGoalId,
      touchGhostPos,
      draggedTaskTitle,
      draggedTaskPreview,
      justDroppedTaskId,
      resetDragState,
      getTaskItemProps,
      rowDragHandlers,
      getGripHandleProps,
      getStageDropProps,
      getQuadrantDropProps,
      getCategoryDropProps,
      getProjectDropProps,
      getGoalDropProps,
    ]
  );
}

// Floating Pointer Drag Ghost rendered into a portal via GPU translate3d
export const TouchDragGhost: React.FC<{
  pos: { x: number; y: number } | null;
  title: string | null;
  preview?: DragGhostPreview | null;
}> = React.memo(({ pos, title, preview }) => {
  const refCallback = useCallback((el: HTMLDivElement | null) => {
    activeGhostEl = el;
  }, []);

  useEffect(() => {
    return () => {
      activeGhostEl = null;
    };
  }, []);

  const displayTitle = preview?.title || title;
  if (!pos || !displayTitle || typeof document === 'undefined') return null;

  const qStyle =
    (preview?.quadrant && GHOST_QUAD_STYLES[preview.quadrant]) ||
    {
      border: 'border-indigo-400/70 dark:border-indigo-500/60',
      checkBorder: 'border-indigo-500',
      checkBg: 'bg-indigo-600',
    };
  const isCompleted = Boolean(preview?.completed);
  const metaText = preview?.dueDate
    ? preview.dueTime
      ? `${preview.dueDate}, ${preview.dueTime}`
      : preview.dueDate
    : preview?.dueTime || '';

  return createPortal(
    <div
      ref={refCallback}
      data-drag-ghost="true"
      aria-hidden="true"
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(${pos.x}px, ${pos.y - 34}px, 0) translate3d(-50%, -50%, 0) scale(1.03)`,
      }}
      className={`fixed z-[9999] pointer-events-none px-2.5 py-2 rounded-[10px] bg-white dark:bg-[#18181b] text-slate-800 dark:text-zinc-100 shadow-2xl border ${qStyle.border} flex items-center gap-2 min-w-[140px] max-w-[240px] will-change-transform ring-1 ring-black/5 dark:ring-white/10`}
    >
      <span
        className={`w-[18px] h-[18px] rounded-[5px] border-[2px] flex items-center justify-center shrink-0 ${
          isCompleted ? `${qStyle.checkBg} ${qStyle.checkBorder} text-white` : `${qStyle.checkBorder} bg-transparent`
        }`}
      >
        {isCompleted && (
          <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 6.2 5 8.7 9.5 3.5" />
          </svg>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div
          className={`text-[13px] leading-[17px] font-normal truncate ${
            isCompleted ? 'line-through text-slate-400 dark:text-zinc-500' : 'text-slate-800 dark:text-zinc-100'
          }`}
        >
          {displayTitle}
        </div>
        {metaText && (
          <div className="text-[10.5px] leading-[14px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {metaText}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
});
