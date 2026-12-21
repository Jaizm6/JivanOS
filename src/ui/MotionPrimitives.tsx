import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MOTION_DURATIONS } from './motion';
import { useUiMode } from './uiMode';
import {
  MOTION_TOKENS,
  animateCompositor,
  cancelElementAnimation,
  useMotionProfile,
} from '../utils/motion';

export interface PressableScaleProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  activeScaleClassName?: string;
}

/**
 * 160ms compositor-only press feedback with scale(0.97) on :active.
 * Uses opacity-only fade in reduced motion and 150ms ease-out in Perf Lite.
 */
export const PressableScale: React.FC<PressableScaleProps> = ({
  children,
  className = '',
  activeScaleClassName = 'active:scale-[0.97]',
  disabled,
  type = 'button',
  ...rest
}) => {
  const { shouldReduceMotion } = useUiMode();
  const { reducedMotion } = useMotionProfile();
  const staticMode = shouldReduceMotion || reducedMotion || disabled;

  return (
    <button
      type={type}
      disabled={disabled}
      className={`touch-manipulation transition-transform duration-[160ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
        staticMode ? '' : activeScaleClassName
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

export interface SheetTransitionProps {
  isOpen: boolean;
  children: React.ReactNode;
  className?: string;
  onExitComplete?: () => void;
}

/**
 * Compositor-only (transform + opacity) sheet wrapper using WAAPI.
 * Uses critically damped curve clamped strictly to [0, 1] (260ms open, 225ms close).
 * Unmounts cleanly on exit while setting pointer-events-none during exit.
 */
export const SheetTransition: React.FC<SheetTransitionProps> = ({
  isOpen,
  children,
  className = '',
  onExitComplete,
}) => {
  const { shouldReduceMotion } = useUiMode();
  const { reducedMotion } = useMotionProfile();
  const [rendered, setRendered] = useState(isOpen);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onExitCompleteRef = useRef(onExitComplete);
  onExitCompleteRef.current = onExitComplete;
  const exitTokenRef = useRef(0);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (isOpen) {
      exitTokenRef.current += 1;
      if (!rendered) {
        setRendered(true);
        return;
      }
      if (!el) return;
      el.style.pointerEvents = '';
      if (shouldReduceMotion && !reducedMotion) {
        cancelElementAnimation(el);
        el.style.opacity = '1';
        el.style.transform = 'none';
        return;
      }
      animateCompositor(
        el,
        [
          {
            opacity: 0,
            transform: `translate3d(0, ${MOTION_TOKENS.distances.sheetTranslatePx}px, 0) scale(0.985)`,
          },
          {
            opacity: 1,
            transform: 'translate3d(0, 0, 0) scale(1)',
          },
        ],
        {
          duration: MOTION_TOKENS.durations.sheetOpen,
          easing: MOTION_TOKENS.easings.criticallyDamped,
          floating: false,
        }
      );
      return;
    }

    if (!rendered) return;
    if (!el || (shouldReduceMotion && !reducedMotion)) {
      setRendered(false);
      onExitCompleteRef.current?.();
      return;
    }

    const token = ++exitTokenRef.current;
    el.style.pointerEvents = 'none';
    animateCompositor(
      el,
      [
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.985)' },
      ],
      {
        duration: MOTION_TOKENS.durations.sheetClose,
        easing: MOTION_TOKENS.easings.exit,
        floating: false,
        onFinish: () => {
          if (exitTokenRef.current !== token) return;
          setRendered(false);
          onExitCompleteRef.current?.();
        },
      }
    );
  }, [isOpen, rendered, shouldReduceMotion, reducedMotion]);

  useEffect(() => {
    const el = containerRef.current;
    return () => {
      cancelElementAnimation(el);
    };
  }, []);

  if (!rendered) return null;

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
};

export interface ListItemTransitionProps {
  children: React.ReactNode;
  className?: string;
  itemKey?: string;
  index?: number;
}

/**
 * Calm first-render list row transition (transform + opacity only).
 */
export const ListItemTransition: React.FC<ListItemTransitionProps> = ({
  children,
  className = '',
  index = 0,
}) => {
  const { shouldReduceMotion } = useUiMode();
  const { allowStagger } = useMotionProfile();
  const elRef = useRef<HTMLDivElement | null>(null);
  const mountedOnceRef = useRef(false);

  useLayoutEffect(() => {
    if (mountedOnceRef.current) return;
    mountedOnceRef.current = true;
    const el = elRef.current;
    if (!el || shouldReduceMotion) return;
    const delay =
      allowStagger && index < MOTION_TOKENS.limits.maxStaggerItems
        ? index * MOTION_TOKENS.durations.staggerStep
        : 0;
    animateCompositor(
      el,
      [
        { opacity: 0, transform: `translate3d(0, ${MOTION_TOKENS.distances.tabTranslatePx}px, 0)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ],
      {
        duration: MOTION_TOKENS.durations.tab,
        easing: MOTION_TOKENS.easings.criticallyDamped,
        delay,
      }
    );
  }, [allowStagger, index, shouldReduceMotion]);

  return (
    <div ref={elRef} className={className}>
      {children}
    </div>
  );
};

export interface CompletionPopProps {
  triggeredKey: number | string | boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Snappy 180ms badge/star pop (`floatingOvershoot`) for floating elements.
 */
export const CompletionPop: React.FC<CompletionPopProps> = ({
  triggeredKey,
  children,
  className = '',
}) => {
  const { shouldReduceMotion } = useUiMode();
  const { reducedMotion } = useMotionProfile();
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const prevKeyRef = useRef(triggeredKey);

  useLayoutEffect(() => {
    const prev = prevKeyRef.current;
    prevKeyRef.current = triggeredKey;
    const active = Boolean(triggeredKey);
    const el = spanRef.current;
    if (!el || !active || prev === triggeredKey) return;
    if (shouldReduceMotion && !reducedMotion) return;

    animateCompositor(
      el,
      [
        { transform: 'scale(0.86)', opacity: 0.9 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      {
        duration: MOTION_TOKENS.durations.pop,
        easing: MOTION_TOKENS.easings.floatingOvershoot,
        floating: true,
      }
    );
  }, [triggeredKey, shouldReduceMotion, reducedMotion]);

  return (
    <span ref={spanRef} className={`inline-flex items-center justify-center ${className}`}>
      {children}
    </span>
  );
};

export interface CountUpProps {
  value: number;
  durationMs?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  formatter?: (val: number) => string;
  className?: string;
}

/**
 * Non-blocking animated hero counter (snaps synchronously in Minimal / reduced-motion mode).
 */
export const CountUp: React.FC<CountUpProps> = ({
  value,
  durationMs = MOTION_DURATIONS.slowMs,
  decimals = 0,
  prefix = '',
  suffix = '',
  formatter,
  className = '',
}) => {
  const { shouldReduceMotion } = useUiMode();
  const [displayValue, setDisplayValue] = useState<number>(value);
  const prevValueRef = useRef<number>(value);

  useEffect(() => {
    const startVal = prevValueRef.current;
    prevValueRef.current = value;

    if (
      shouldReduceMotion ||
      startVal === value ||
      durationMs <= 0 ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      setDisplayValue(value);
      return;
    }

    let rafId = 0;
    const t0 = performance.now();
    const clampedMs = Math.min(MOTION_DURATIONS.slowMs, Math.max(120, durationMs));

    const tick = (now: number) => {
      const progress = Math.min(1, (now - t0) / clampedMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(startVal + (value - startVal) * eased);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplayValue(value);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, durationMs, shouldReduceMotion]);

  const formatted = formatter
    ? formatter(shouldReduceMotion ? value : displayValue)
    : (shouldReduceMotion ? value : displayValue).toFixed(decimals);

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};
