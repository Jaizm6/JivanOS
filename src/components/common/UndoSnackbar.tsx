import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppActions, useAppSelector } from '../../context/AppContext';
import { MOTION_TOKENS, animateCompositor } from '../../utils/motion';
import {
  MOTION_KIT_TOKENS,
  acquireAnimationLock,
  getExitEasing,
  getSpringEasing,
  markExitStarted,
  notifyDiagnosticAnimFinish,
  notifyDiagnosticAnimStart,
  releaseAnimationLock,
  scaleMotionDuration,
} from '../../ui/motion';

export interface UndoSnackbarProps {
  className?: string;
}

/**
 * Minimal Android-style text-only completion toast.
 * Replaces the heavy bottom completion card while preserving Ctrl+Z / Cmd+Z undo support
 * and 240ms open / 200ms close Pointer Capture swipe-to-dismiss.
 */
export const UndoSnackbar: React.FC<UndoSnackbarProps> = React.memo(({ className = '' }) => {
  const undoSnackbar = useAppSelector(s => s.undoSnackbar);
  const { hideUndoSnackbar, triggerUndo } = useAppActions();
  const [renderedItem, setRenderedItem] = useState(undoSnackbar);
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastRef = useRef<HTMLDivElement | null>(null);
  const exitTokenRef = useRef(0);
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    vx: number;
  } | null>(null);

  useEffect(() => {
    if (!undoSnackbar) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      hideUndoSnackbar();
    }, 1800);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [undoSnackbar?.id, hideUndoSnackbar, undoSnackbar]);

  useLayoutEffect(() => {
    if (undoSnackbar) {
      exitTokenRef.current += 1;
      setRenderedItem(undoSnackbar);
      setDragX(0);
      setDragY(0);
      setIsDragging(false);
      return;
    }
    if (!renderedItem) return;
    const token = ++exitTokenRef.current;
    const el = toastRef.current;
    if (!el) {
      setRenderedItem(null);
      return;
    }
    el.style.pointerEvents = 'none';
    el.setAttribute('inert', '');
    el.setAttribute('aria-hidden', 'true');
    markExitStarted(el);
    acquireAnimationLock();
    const exitMs = scaleMotionDuration(MOTION_KIT_TOKENS.toastExit, 'exit');
    const exitEase = getExitEasing();
    let diagId = 0;
    const anim = animateCompositor(
      el,
      [
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.96)' },
      ],
      {
        duration: exitMs,
        easing: exitEase,
        fill: 'both',
        onFinish: () => {
          notifyDiagnosticAnimFinish(diagId, el, true);
          releaseAnimationLock();
          if (exitTokenRef.current === token) setRenderedItem(null);
        },
      }
    );
    diagId = notifyDiagnosticAnimStart('toast:undo', 'close', el, anim, MOTION_KIT_TOKENS.toastExit, exitMs, exitEase, 'reverse');
  }, [undoSnackbar, renderedItem]);

  useLayoutEffect(() => {
    if (!undoSnackbar || !toastRef.current) return;
    toastRef.current.style.pointerEvents = '';
    toastRef.current.removeAttribute('inert');
    toastRef.current.removeAttribute('aria-hidden');
    const enterMs = scaleMotionDuration(MOTION_KIT_TOKENS.toastEnter, 'enter');
    const enterEase = getSpringEasing('popover');
    const anim = animateCompositor(
      toastRef.current,
      [
        { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.96)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
      ],
      {
        duration: enterMs,
        easing: enterEase,
        fill: 'both',
      }
    );
    notifyDiagnosticAnimStart('toast:undo', 'open', toastRef.current, anim, MOTION_KIT_TOKENS.toastEnter, enterMs, enterEase, 'normal');
  }, [renderedItem?.id, undoSnackbar]);

  // Preserve silent Ctrl+Z / Cmd+Z keyboard undo while toast is visible
  useEffect(() => {
    if (!undoSnackbar) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        triggerUndo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoSnackbar, triggerUndo]);

  if (!renderedItem) return null;

  const prefix = renderedItem.type === 'habit'
    ? 'Habit done'
    : renderedItem.type === 'task'
      ? 'Task completed'
      : 'Completed';

  const toastText = `${prefix}: ${renderedItem.title || 'Item'}${renderedItem.subtitle ? ` · ${renderedItem.subtitle}` : ''}`;

  return (
    <div
      className={`fixed bottom-[76px] sm:bottom-6 left-1/2 -translate-x-1/2 z-[100000] pointer-events-none flex justify-center px-4 w-full max-w-[92vw] ${className}`}
      role="status"
      aria-live="polite"
    >
      <div
        ref={toastRef}
        data-toast="true"
        onClick={() => hideUndoSnackbar()}
        onPointerDown={e => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.stopPropagation();
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {}
          pointerStateRef.current = {
            active: true,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastTime: performance.now(),
            vx: 0,
          };
          setIsDragging(true);
        }}
        onPointerMove={e => {
          const st = pointerStateRef.current;
          if (!st?.active || st.pointerId !== e.pointerId) return;
          const now = performance.now();
          const dt = Math.max(1, now - st.lastTime);
          st.vx = st.vx * 0.35 + ((e.clientX - st.lastX) / dt) * 0.65;
          st.lastX = e.clientX;
          st.lastTime = now;
          setDragX(e.clientX - st.startX);
          setDragY(Math.max(-10, e.clientY - st.startY));
        }}
        onPointerUp={e => {
          const st = pointerStateRef.current;
          if (!st?.active || st.pointerId !== e.pointerId) return;
          try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          } catch {}
          const dx = e.clientX - st.startX;
          const dy = Math.max(-10, e.clientY - st.startY);
          const vx = Math.abs(st.vx);
          pointerStateRef.current = null;
          setIsDragging(false);

          if (Math.abs(dx) >= 36 || dy >= 22 || vx > MOTION_TOKENS.limits.swipeVelocityPxMs) {
            hideUndoSnackbar();
          } else {
            setDragX(0);
            setDragY(0);
          }
        }}
        onPointerCancel={() => {
          pointerStateRef.current = null;
          setIsDragging(false);
          setDragX(0);
          setDragY(0);
        }}
        style={
          isDragging
            ? {
                transform: `translate3d(${dragX}px, ${dragY}px, 0)`,
                opacity: Math.max(0.2, 1 - Math.max(Math.abs(dragX), Math.max(0, dragY)) / 110),
              }
            : undefined
        }
        className="pointer-events-auto select-none touch-none cursor-grab active:cursor-grabbing px-4 py-2 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-[12px] font-medium tracking-tight shadow-[0_6px_20px_rgba(0,0,0,0.22)] border border-white/10 dark:border-black/10 max-w-[86vw] truncate"
      >
        {toastText}
      </div>
    </div>
  );
});
