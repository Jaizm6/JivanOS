import { useEffect, useRef } from 'react';
import {
  MOTION_TOKENS,
  clampProgress,
  resolveMotionDuration,
  resolveMotionEasing,
  type GestureSurfaceState,
} from '../utils/motion';

interface UseDrawerSwipeOptions {
  isOpen: boolean;
  setIsOpen: (next: boolean) => void;
  disabled?: boolean;
  onSwipeStateChange?: (dragging: boolean) => void;
}

interface DragState {
  active: boolean;
  mode: 'touch' | 'mouse';
  pointerId: number | null;
  startOpen: boolean;
  isEdgeStart: boolean;
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  startOffsetPx: number;
  drawerWidth: number;
  axis: 'none' | 'x' | 'y';
  hasMoved: boolean;
  maxMovedDist: number;
  machineState: GestureSurfaceState;
}

const LEFT_EDGE_PRIORITY_PX = 28;
const HORIZ_LOCK_MIN_PX = 10;
const HORIZ_INTENT_RATIO = 1.5;
const CLICK_SUPPRESS_MS = 120;

function findTouchById(list: TouchList, identifier: number | null): Touch | null {
  if (list.length === 0) return null;
  if (identifier === null) return list[0];
  for (let i = 0; i < list.length; i++) {
    if (list[i].identifier === identifier) return list[i];
  }
  return null;
}

function hasHorizontalScrollableAncestor(
  target: EventTarget | null,
  dirX: number,
  isEdgeStart: boolean
): boolean {
  // True left-edge swipes always win over inner horizontal carousels when opening
  if (isEdgeStart && dirX > 0) return false;

  let el: Element | null = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (
      el.hasAttribute('data-drawer-sidebar') ||
      el.hasAttribute('data-drawer-edge-sensor') ||
      el.hasAttribute('data-drawer-viewport')
    ) {
      return false;
    }
    const style = window.getComputedStyle(el);
    const overflowX = style.overflowX;
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 4) {
      if (dirX > 0 && el.scrollLeft > 2) return true;
      if (dirX < 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2) return true;
    }
    el = el.parentElement;
  }
  return false;
}

function isOptedOutTarget(target: EventTarget | null, isOpen: boolean): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-drawer-edge-sensor="true"]')) return false;
  if (target.closest('[data-no-drawer-swipe="true"]')) return true;
  if (
    !isOpen &&
    target.closest('[role="dialog"], [aria-modal="true"], [data-unified-modal="true"], [role="alert"]')
  ) {
    return true;
  }
  // Never block general <button> taps — horizontal swipes suppress click while taps (<=10px) pass through normally
  if (target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')) {
    return true;
  }
  return false;
}

function getCurrentDrawerOffsetPx(
  sidebarEl: HTMLElement,
  drawerWidth: number,
  fallbackOpen: boolean
): number {
  try {
    const tf = window.getComputedStyle(sidebarEl).transform;
    if (tf && tf !== 'none') {
      const matrix = new DOMMatrixReadOnly(tf);
      const offset = drawerWidth + matrix.m41;
      if (Number.isFinite(offset)) {
        return Math.max(0, Math.min(drawerWidth, offset));
      }
    }
  } catch {
    // Fallback below
  }
  return fallbackOpen ? drawerWidth : 0;
}

function syncMachineAttr(sidebar: HTMLElement | null, machineState: GestureSurfaceState) {
  if (sidebar) {
    sidebar.setAttribute('data-gesture-state', machineState);
  }
}

export function useDrawerSwipe({
  isOpen,
  setIsOpen,
  disabled = false,
  onSwipeStateChange,
}: UseDrawerSwipeOptions) {
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const setIsOpenRef = useRef(setIsOpen);
  setIsOpenRef.current = setIsOpen;

  const onSwipeStateChangeRef = useRef(onSwipeStateChange);
  onSwipeStateChangeRef.current = onSwipeStateChange;

  const settleTimerRef = useRef<number | null>(null);
  const stateSyncRafRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  // Reflect button-driven open/close state in the same unified 5-state machine attribute
  useEffect(() => {
    const sidebar = document.querySelector<HTMLElement>('[data-drawer-sidebar="true"]');
    if (!sidebar) return;
    const targetState: GestureSurfaceState = isOpen ? 'opening' : 'closing';
    syncMachineAttr(sidebar, targetState);
    const ms = resolveMotionDuration(
      isOpen ? MOTION_TOKENS.durations.drawerOpen : MOTION_TOKENS.durations.drawerClose
    );
    const timer = window.setTimeout(() => {
      syncMachineAttr(sidebar, isOpen ? 'open' : 'closed');
    }, ms);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  // Keyboard shortcuts: Ctrl+B / Cmd+B toggle, Escape close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const active = document.activeElement as HTMLElement | null;
        const isTyping = Boolean(
          active &&
            (active.tagName === 'INPUT' ||
              active.tagName === 'TEXTAREA' ||
              active.isContentEditable)
        );
        if (isTyping) return;
        e.preventDefault();
        setIsOpenRef.current(!isOpenRef.current);
      } else if (e.key === 'Escape' && isOpenRef.current) {
        setIsOpenRef.current(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Touch + Mouse real-time 1:1 drag physics using the unified 5-state machine
  useEffect(() => {
    const drag: DragState = {
      active: false,
      mode: 'touch',
      pointerId: null,
      startOpen: false,
      isEdgeStart: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastTime: 0,
      velocityX: 0,
      startOffsetPx: 0,
      drawerWidth: 296,
      axis: 'none',
      hasMoved: false,
      maxMovedDist: 0,
      machineState: isOpenRef.current ? 'open' : 'closed',
    };

    const getElements = () => {
      const sidebar = document.querySelector<HTMLElement>('[data-drawer-sidebar="true"]');
      const backdrop = document.querySelector<HTMLElement>('[data-drawer-backdrop="true"]');
      return { sidebar, backdrop };
    };

    let dragRafId: number | null = null;
    let pendingDragOffset = 0;
    let pendingDragWidth = 296;

    const cancelPendingDragFrame = () => {
      if (dragRafId !== null) {
        window.cancelAnimationFrame(dragRafId);
        dragRafId = null;
      }
    };

    const cancelPendingStateSync = () => {
      if (stateSyncRafRef.current !== null) {
        window.cancelAnimationFrame(stateSyncRafRef.current);
        stateSyncRafRef.current = null;
      }
    };

    const clearInlineStyles = () => {
      cancelPendingDragFrame();
      document.body.style.userSelect = '';
      const { sidebar, backdrop } = getElements();
      if (sidebar) {
        sidebar.style.transition = '';
        sidebar.style.transform = '';
        sidebar.style.pointerEvents = '';
      }
      if (backdrop) {
        backdrop.style.transition = '';
        backdrop.style.opacity = '';
        backdrop.style.visibility = '';
        backdrop.style.pointerEvents = '';
      }
    };

    const flushDragFrame = (offsetPx: number, drawerWidth: number) => {
      const { sidebar, backdrop } = getElements();
      const clamped = Math.max(0, Math.min(drawerWidth, offsetPx));
      const progress = clampProgress(clamped / drawerWidth);

      if (sidebar) {
        sidebar.style.transition = 'none';
        sidebar.style.transform = `translate3d(${clamped - drawerWidth}px, 0, 0)`;
        sidebar.style.pointerEvents = 'auto';
        sidebar.setAttribute('data-gesture-state', 'dragging');
        sidebar.setAttribute('data-drag-progress', progress.toFixed(3));
      }
      if (backdrop) {
        backdrop.style.transition = 'none';
        backdrop.style.visibility = progress > 0.004 ? 'visible' : 'hidden';
        backdrop.style.opacity = String(progress);
        backdrop.style.pointerEvents = progress > 0.04 ? 'auto' : 'none';
      }
    };

    const scheduleDragFrame = (offsetPx: number, drawerWidth: number, immediate = false) => {
      pendingDragOffset = offsetPx;
      pendingDragWidth = drawerWidth;
      if (immediate) {
        cancelPendingDragFrame();
        flushDragFrame(pendingDragOffset, pendingDragWidth);
        return;
      }
      if (dragRafId !== null) return;
      dragRafId = window.requestAnimationFrame(() => {
        dragRafId = null;
        if (!drag.active) return;
        flushDragFrame(pendingDragOffset, pendingDragWidth);
      });
    };

    const settleDrawer = (
      targetOpen: boolean,
      currentOffsetPx: number,
      drawerWidth: number,
      vx: number
    ) => {
      cancelPendingDragFrame();
      cancelPendingStateSync();
      document.body.style.userSelect = '';
      const { sidebar, backdrop } = getElements();
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      const targetPx = targetOpen ? drawerWidth : 0;
      const remainingRatio = Math.abs(targetPx - currentOffsetPx) / Math.max(1, drawerWidth);
      const speedBoost = Math.min(60, Math.abs(vx) * 45);
      const baseMs = targetOpen
        ? MOTION_TOKENS.durations.drawerOpen
        : MOTION_TOKENS.durations.drawerClose;
      const durationMs = resolveMotionDuration(
        Math.round(Math.max(110, Math.min(baseMs, baseMs * Math.max(0.48, remainingRatio) - speedBoost)))
      );

      // Edge-anchored panel uses strictly critically damped curve clamped [0, 1] (no overshoot)
      const easing = resolveMotionEasing(
        targetOpen ? MOTION_TOKENS.easings.criticallyDamped : MOTION_TOKENS.easings.exit,
        false
      );

      drag.machineState = targetOpen ? 'opening' : 'closing';
      syncMachineAttr(sidebar, drag.machineState);

      if (sidebar) {
        sidebar.style.transition = `transform ${durationMs}ms ${easing}`;
        sidebar.style.transform = targetOpen
          ? 'translate3d(0, 0, 0)'
          : 'translate3d(-100%, 0, 0)';
        sidebar.style.pointerEvents = targetOpen ? 'auto' : 'none';
      }
      if (backdrop) {
        backdrop.style.transition = `opacity ${durationMs}ms ${easing}`;
        backdrop.style.visibility = 'visible';
        backdrop.style.opacity = targetOpen ? '1' : '0';
        backdrop.style.pointerEvents = targetOpen ? 'auto' : 'none';
      }

      if (targetOpen !== isOpenRef.current) {
        stateSyncRafRef.current = window.requestAnimationFrame(() => {
          stateSyncRafRef.current = null;
          setIsOpenRef.current(targetOpen);
        });
      }

      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        drag.machineState = targetOpen ? 'open' : 'closed';
        syncMachineAttr(getElements().sidebar, drag.machineState);
        clearInlineStyles();
        onSwipeStateChangeRef.current?.(false);
      }, durationMs + 30);
    };

    const abortDrag = () => {
      if (!drag.active) return;
      drag.active = false;
      drag.axis = 'none';
      drag.pointerId = null;
      detachActiveListeners();
      clearInlineStyles();
      syncMachineAttr(getElements().sidebar, isOpenRef.current ? 'open' : 'closed');
      onSwipeStateChangeRef.current?.(false);
    };

    const startTracking = (
      mode: 'touch' | 'mouse',
      clientX: number,
      clientY: number,
      target: EventTarget | null,
      pointerId: number | null
    ): boolean => {
      if (disabledRef.current) return false;
      const { sidebar } = getElements();
      if (!sidebar) return false;

      const currentlyOpen = isOpenRef.current;
      if (isOptedOutTarget(target, currentlyOpen)) return false;

      const elTarget = target instanceof Element ? target : null;
      const onEdgeSensor = Boolean(elTarget?.closest('[data-drawer-edge-sensor="true"]'));
      const onSidebarOrBackdrop = Boolean(
        elTarget?.closest('[data-drawer-sidebar="true"], [data-drawer-backdrop="true"]')
      );
      const isEdgeStart = !currentlyOpen && (onEdgeSensor || clientX <= LEFT_EDGE_PRIORITY_PX);

      if (!currentlyOpen) {
        const insideEditor = Boolean(elTarget?.closest('[data-block-editor="true"]'));
        const touchThumbZone = insideEditor
          ? 24
          : Math.max(112, Math.min(168, Math.round(window.innerWidth * 0.38)));
        const mouseEdgeZone = insideEditor ? 24 : 96;
        const allowedZone = mode === 'touch' ? touchThumbZone : mouseEdgeZone;
        if (!isEdgeStart && clientX > allowedZone) return false;
      } else {
        if (!onSidebarOrBackdrop) return false;
      }

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      cancelPendingStateSync();

      const drawerWidth = Math.max(240, sidebar.getBoundingClientRect().width || 296);
      const startOffsetPx = getCurrentDrawerOffsetPx(sidebar, drawerWidth, currentlyOpen);

      drag.active = true;
      drag.mode = mode;
      drag.pointerId = pointerId;
      drag.startOpen = currentlyOpen;
      drag.isEdgeStart = isEdgeStart;
      drag.startX = clientX;
      drag.startY = clientY;
      drag.lastX = clientX;
      drag.lastTime = performance.now();
      drag.velocityX = 0;
      drag.startOffsetPx = startOffsetPx;
      drag.drawerWidth = drawerWidth;
      drag.axis = 'none';
      drag.hasMoved = false;
      drag.maxMovedDist = 0;

      return true;
    };

    const promoteTouchToActiveDrag = () => {
      window.removeEventListener('touchmove', onTouchMoveIntent, { capture: true });
      window.addEventListener('touchmove', onTouchMoveActive, { passive: false, capture: true });
    };

    const handleMove = (
      clientX: number,
      clientY: number,
      target: EventTarget | null,
      preventDefault: (() => void) | null
    ) => {
      if (!drag.active) return;

      const dx = clientX - drag.startX;
      const dy = clientY - drag.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const dist = Math.hypot(dx, dy);
      if (dist > drag.maxMovedDist) {
        drag.maxMovedDist = dist;
      }

      if (drag.axis === 'none') {
        // Yield immediately when vertical intent is present so vertical scrolling is never blocked
        if (absDy >= HORIZ_LOCK_MIN_PX && absDx <= absDy * HORIZ_INTENT_RATIO) {
          drag.axis = 'y';
          drag.active = false;
          detachActiveListeners();
          return;
        }

        if (!drag.startOpen && dx <= -4) {
          drag.active = false;
          detachActiveListeners();
          return;
        }
        if (drag.startOpen && dx >= 4) {
          drag.active = false;
          detachActiveListeners();
          return;
        }

        if (absDx < HORIZ_LOCK_MIN_PX || absDx <= absDy * HORIZ_INTENT_RATIO) {
          return;
        }

        if ((!drag.startOpen && dx < HORIZ_LOCK_MIN_PX) || (drag.startOpen && dx > -HORIZ_LOCK_MIN_PX)) {
          return;
        }

        if (hasHorizontalScrollableAncestor(target, dx, drag.isEdgeStart)) {
          drag.active = false;
          detachActiveListeners();
          return;
        }

        drag.axis = 'x';
        drag.hasMoved = true;
        drag.machineState = 'dragging';
        onSwipeStateChangeRef.current?.(true);

        if (drag.mode === 'touch') {
          promoteTouchToActiveDrag();
        } else {
          document.body.style.userSelect = 'none';
          try {
            window.getSelection()?.removeAllRanges();
          } catch {
            // ignore
          }
        }
        preventDefault?.();
        const now = performance.now();
        drag.lastX = clientX;
        drag.lastTime = now;
        scheduleDragFrame(drag.startOffsetPx + dx, drag.drawerWidth, true);
        return;
      }

      if (drag.axis === 'x') {
        preventDefault?.();
        const now = performance.now();
        const dt = now - drag.lastTime;
        const deltaX = clientX - drag.lastX;

        if (dt >= 2 && (Math.abs(deltaX) >= 0.3 || dt >= 16)) {
          const instantVx = deltaX / Math.max(1, dt);
          drag.velocityX = drag.velocityX * 0.42 + instantVx * 0.58;
          drag.lastX = clientX;
          drag.lastTime = now;
        }

        scheduleDragFrame(drag.startOffsetPx + dx, drag.drawerWidth);
      }
    };

    const handleEnd = (clientX: number, clientY?: number) => {
      if (!drag.active) return;
      const wasHorizontal = drag.axis === 'x';
      const dx = clientX - drag.startX;
      const dy = clientY !== undefined ? clientY - drag.startY : 0;
      const movedDist = Math.max(drag.maxMovedDist, Math.hypot(dx, dy));
      const vx = drag.velocityX;
      const { startOpen, startOffsetPx, drawerWidth } = drag;

      drag.active = false;
      drag.axis = 'none';
      drag.pointerId = null;
      detachActiveListeners();

      if (wasHorizontal) {
        if (movedDist > HORIZ_LOCK_MIN_PX) {
          suppressClickUntilRef.current = performance.now() + CLICK_SUPPRESS_MS;
        }
        const offsetPx = Math.max(0, Math.min(drawerWidth, startOffsetPx + dx));
        const progress = offsetPx / drawerWidth;

        // Unified velocity (>0.5 px/ms) or distance (>36% = 0.36) settle rules + gentle short flick compat
        if (!startOpen) {
          const shouldOpen =
            (vx > MOTION_TOKENS.limits.swipeVelocityPxMs ||
              progress >= MOTION_TOKENS.limits.swipeDistanceRatio ||
              dx >= 32 ||
              (vx >= 0.16 && dx >= 10)) &&
            vx > -0.25;
          settleDrawer(shouldOpen, offsetPx, drawerWidth, vx);
        } else {
          const closedRatio = 1 - progress;
          const shouldClose =
            (vx < -MOTION_TOKENS.limits.swipeVelocityPxMs ||
              closedRatio >= MOTION_TOKENS.limits.swipeDistanceRatio ||
              dx <= -32 ||
              (vx <= -0.16 && dx <= -10)) &&
            vx < 0.25;
          settleDrawer(!shouldClose, offsetPx, drawerWidth, vx);
        }
      } else {
        clearInlineStyles();
        syncMachineAttr(getElements().sidebar, isOpenRef.current ? 'open' : 'closed');
        onSwipeStateChangeRef.current?.(false);
      }
    };

    const onTouchMoveIntent = (e: TouchEvent) => {
      if (!drag.active || drag.mode !== 'touch') return;
      const t = findTouchById(e.touches, drag.pointerId);
      if (!t) return;
      handleMove(t.clientX, t.clientY, e.target, null);
    };

    const onTouchMoveActive = (e: TouchEvent) => {
      if (!drag.active || drag.mode !== 'touch') return;
      const t = findTouchById(e.touches, drag.pointerId);
      if (!t) return;
      handleMove(t.clientX, t.clientY, e.target, () => {
        if (e.cancelable) e.preventDefault();
      });
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (!drag.active || drag.mode !== 'touch') return;
      const t = findTouchById(e.changedTouches, drag.pointerId);
      if (!t && e.touches.length > 0) return;
      handleEnd(t ? t.clientX : drag.lastX, t ? t.clientY : undefined);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!drag.active || drag.mode !== 'mouse') return;
      if ((e.buttons & 1) === 0) {
        handleEnd(e.clientX, e.clientY);
        return;
      }
      handleMove(e.clientX, e.clientY, e.target, () => e.preventDefault());
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!drag.active || drag.mode !== 'mouse') return;
      handleEnd(e.clientX, e.clientY);
    };

    const detachActiveListeners = () => {
      window.removeEventListener('touchmove', onTouchMoveIntent, { capture: true });
      window.removeEventListener('touchmove', onTouchMoveActive, { capture: true });
      window.removeEventListener('touchend', onTouchEndOrCancel, { capture: true });
      window.removeEventListener('touchcancel', onTouchEndOrCancel, { capture: true });
      window.removeEventListener('mousemove', onMouseMove, { capture: true });
      window.removeEventListener('mouseup', onMouseUp, { capture: true });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (startTracking('touch', t.clientX, t.clientY, e.target, t.identifier)) {
        window.addEventListener('touchmove', onTouchMoveIntent, { passive: true, capture: true });
        window.addEventListener('touchend', onTouchEndOrCancel, { passive: true, capture: true });
        window.addEventListener('touchcancel', onTouchEndOrCancel, { passive: true, capture: true });
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if (startTracking('mouse', e.clientX, e.clientY, e.target, null)) {
        window.addEventListener('mousemove', onMouseMove, { capture: true });
        window.addEventListener('mouseup', onMouseUp, { capture: true });
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) abortDrag();
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('mousedown', onMouseDown, { capture: true });
    window.addEventListener('click', onClickCapture, { capture: true });
    window.addEventListener('blur', abortDrag);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      cancelPendingStateSync();
      detachActiveListeners();
      clearInlineStyles();
      window.removeEventListener('touchstart', onTouchStart, { capture: true });
      window.removeEventListener('mousedown', onMouseDown, { capture: true });
      window.removeEventListener('click', onClickCapture, { capture: true });
      window.removeEventListener('blur', abortDrag);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
}
