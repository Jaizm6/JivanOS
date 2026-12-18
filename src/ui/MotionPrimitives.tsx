import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  INSTANT_TRANSITION,
  MOTION_DURATIONS,
  MOTION_EASE,
  MOTION_SPRINGS,
} from './motion';
import { useUiMode } from './uiMode';

export interface PressableScaleProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  activeScaleClassName?: string;
}

/**
 * Instant 1-frame CSS :active feedback with zero JS press delay.
 * Scales smoothly in Funky mode and stays crisp/static in Minimal or reduced-motion mode.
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
  return (
    <button
      type={type}
      disabled={disabled}
      className={`touch-manipulation transition-transform duration-75 ${
        shouldReduceMotion || disabled ? '' : activeScaleClassName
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
 * Compositor-only (transform + opacity) sheet wrapper using `sheet` spring (380/34).
 * Ensures exiting layers set pointer-events-none and cleanly unmount on exit.
 */
export const SheetTransition: React.FC<SheetTransitionProps> = ({
  isOpen,
  children,
  className = '',
  onExitComplete,
}) => {
  const { shouldReduceMotion } = useUiMode();

  return (
    <AnimatePresence onExitComplete={onExitComplete}>
      {isOpen && (
        <motion.div
          key="sheet-transition"
          initial={shouldReduceMotion ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 14, scale: 0.985 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
            transition: shouldReduceMotion ? INSTANT_TRANSITION : MOTION_SPRINGS.sheet,
          }}
          exit={
            shouldReduceMotion
              ? { opacity: 0, transition: INSTANT_TRANSITION }
              : {
                  opacity: 0,
                  y: 10,
                  scale: 0.985,
                  pointerEvents: 'none',
                  transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.exit },
                }
          }
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export interface ListItemTransitionProps {
  children: React.ReactNode;
  className?: string;
  itemKey?: string;
}

/**
 * Enter/exit-only list row transition (`list` spring 300/30, transform + opacity only, NO layout prop).
 */
export const ListItemTransition: React.FC<ListItemTransitionProps> = ({
  children,
  className = '',
  itemKey,
}) => {
  const { shouldReduceMotion } = useUiMode();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      key={itemKey}
      initial={{ opacity: 0, y: 6 }}
      animate={{
        opacity: 1,
        y: 0,
        transition: MOTION_SPRINGS.list,
      }}
      exit={{
        opacity: 0,
        y: -4,
        pointerEvents: 'none',
        transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.exit },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export interface CompletionPopProps {
  triggeredKey: number | string | boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Snappy completion pop <=260ms (`pop` spring 600/22) for tasks, habits, doses, and bills.
 */
export const CompletionPop: React.FC<CompletionPopProps> = ({
  triggeredKey,
  children,
  className = '',
}) => {
  const { shouldReduceMotion } = useUiMode();
  const active = Boolean(triggeredKey);

  if (shouldReduceMotion) {
    return <span className={className}>{children}</span>;
  }

  return (
    <motion.span
      key={String(triggeredKey)}
      initial={active ? { scale: 0.86, opacity: 0.9 } : false}
      animate={active ? { scale: 1, opacity: 1 } : { scale: 1, opacity: 1 }}
      transition={
        active
          ? { ...MOTION_SPRINGS.pop, duration: Math.min(0.24, MOTION_DURATIONS.base + 0.04) }
          : INSTANT_TRANSITION
      }
      className={`inline-flex items-center justify-center ${className}`}
    >
      {children}
    </motion.span>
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
