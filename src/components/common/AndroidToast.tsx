import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { animateCompositor, MOTION_TOKENS } from '../../utils/motion';
import {
  MOTION_KIT_TOKENS,
  acquireAnimationLock,
  cancelAll,
  getExitEasing,
  getSpringEasing,
  markExitStarted,
  notifyDiagnosticAnimFinish,
  notifyDiagnosticAnimStart,
  releaseAnimationLock,
  scaleMotionDuration,
} from '../../ui/motion';

export interface AndroidToastPayload {
  id: number;
  message: string;
  durationMs?: number;
  variant?: 'default' | 'success' | 'error';
}

const ANDROID_TOAST_EVENT = 'jivan_android_toast';

export function showAndroidToast(
  message: string,
  durationMs = 1350,
  variant: 'default' | 'success' | 'error' = 'default'
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<AndroidToastPayload>(ANDROID_TOAST_EVENT, {
      detail: {
        id: Date.now() + Math.random(),
        message,
        durationMs,
        variant,
      },
    })
  );
}

export const AndroidToastContainer: React.FC = () => {
  const [toast, setToast] = useState<AndroidToastPayload | null>(null);
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const dismissTokenRef = useRef(0);
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    vx: number;
  } | null>(null);

  const clearTimers = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const dismissNow = useCallback((exitX = 0, exitY = 8) => {
    clearTimers();
    const token = ++dismissTokenRef.current;
    const el = cardRef.current;
    if (!el) {
      setToast(null);
      setDragX(0);
      setDragY(0);
      setIsDragging(false);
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
        { transform: `translate3d(${exitX}px, ${exitY === 8 ? 0 : exitY}px, 0) scale(1)`, opacity: 1 },
        { transform: `translate3d(${exitX * 1.4}px, ${exitY === 8 ? 12 : exitY + 12}px, 0) scale(0.96)`, opacity: 0 },
      ],
      {
        duration: exitMs,
        easing: exitEase,
        fill: 'both',
        onFinish: () => {
          notifyDiagnosticAnimFinish(diagId, el, true);
          releaseAnimationLock();
          if (dismissTokenRef.current !== token) return;
          setToast(null);
          setDragX(0);
          setDragY(0);
          setIsDragging(false);
        },
      }
    );
    diagId = notifyDiagnosticAnimStart('toast:android', 'close', el, anim, MOTION_KIT_TOKENS.toastExit, exitMs, exitEase, 'reverse');
  }, [clearTimers]);

  const scheduleAutoDismiss = useCallback(
    (durationMs: number) => {
      clearTimers();
      dismissTimerRef.current = window.setTimeout(() => {
        dismissNow();
      }, durationMs);
    },
    [clearTimers, dismissNow]
  );

  useEffect(() => {
    const handleEvent = (e: Event) => {
      const custom = e as CustomEvent<AndroidToastPayload>;
      if (!custom.detail?.message) return;
      dismissTokenRef.current += 1;
      clearTimers();
      setDragX(0);
      setDragY(0);
      setIsDragging(false);
      setToast(custom.detail);
      scheduleAutoDismiss(custom.detail.durationMs ?? 1350);
    };

    window.addEventListener(ANDROID_TOAST_EVENT, handleEvent);
    return () => {
      window.removeEventListener(ANDROID_TOAST_EVENT, handleEvent);
      clearTimers();
    };
  }, [clearTimers, scheduleAutoDismiss]);

  useLayoutEffect(() => {
    if (!toast || !cardRef.current) return;
    cardRef.current.style.pointerEvents = '';
    const enterMs = scaleMotionDuration(MOTION_KIT_TOKENS.toastEnter, 'enter');
    const enterEase = getSpringEasing('popover');
    const anim = animateCompositor(
      cardRef.current,
      [
        { transform: 'translate3d(0, 12px, 0) scale(0.96)', opacity: 0 },
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
      ],
      {
        duration: enterMs,
        easing: enterEase,
        fill: 'both',
      }
    );
    notifyDiagnosticAnimStart('toast:android', 'open', cardRef.current, anim, MOTION_KIT_TOKENS.toastEnter, enterMs, enterEase, 'normal');
  }, [toast?.id]);

  useEffect(() => {
    return () => {
      cancelAll(cardRef.current);
    };
  }, []);

  if (!toast) return null;

  const dragDistance = Math.max(Math.abs(dragX), Math.max(0, dragY));
  const dragOpacity = isDragging ? Math.max(0.2, 1 - dragDistance / 110) : 1;

  return (
    <div
      data-no-drawer-swipe="true"
      className="fixed bottom-[76px] sm:bottom-6 left-1/2 -translate-x-1/2 z-[100000] pointer-events-none flex justify-center px-4"
      role="status"
      aria-live="polite"
    >
      <div
        ref={cardRef}
        data-toast="true"
        onPointerDown={e => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.stopPropagation();
          clearTimers();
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
          setDragY(Math.max(-12, e.clientY - st.startY));
        }}
        onPointerUp={e => {
          const st = pointerStateRef.current;
          if (!st?.active || st.pointerId !== e.pointerId) return;
          try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          } catch {}
          const dx = e.clientX - st.startX;
          const dy = Math.max(-12, e.clientY - st.startY);
          const vx = Math.abs(st.vx);
          pointerStateRef.current = null;
          setIsDragging(false);

          if (Math.abs(dx) >= 36 || dy >= 22 || vx > MOTION_TOKENS.limits.swipeVelocityPxMs) {
            dismissNow(dx, dy);
          } else {
            setDragX(0);
            setDragY(0);
            scheduleAutoDismiss(900);
          }
        }}
        onPointerCancel={e => {
          if (!pointerStateRef.current?.active) return;
          try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          } catch {}
          pointerStateRef.current = null;
          setIsDragging(false);
          setDragX(0);
          setDragY(0);
          scheduleAutoDismiss(900);
        }}
        style={
          isDragging
            ? {
                transform: `translate3d(${dragX}px, ${dragY}px, 0)`,
                opacity: dragOpacity,
              }
            : undefined
        }
        className={`pointer-events-auto select-none touch-none cursor-grab active:cursor-grabbing px-4 py-2 rounded-full text-[12px] font-semibold tracking-tight shadow-[0_6px_20px_rgba(0,0,0,0.22)] border max-w-[86vw] truncate ${
          toast.variant === 'error'
            ? 'bg-rose-600 text-white border-rose-500/40'
            : toast.variant === 'success'
            ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-500/30'
            : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-white/10 dark:border-black/10'
        }`}
      >
        {toast.message}
      </div>
    </div>
  );
};
