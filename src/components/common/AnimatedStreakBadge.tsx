import React, { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { Flame } from 'lucide-react';
import { MOTION_TOKENS, animateCompositor, useMotionProfile } from '../../utils/motion';

export interface AnimatedStreakBadgeProps {
  streak: number;
  isCompleted?: boolean;
  isAnimating?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  showZero?: boolean;
  label?: string;
  onClick?: (e: React.MouseEvent) => void;
  tooltipText?: string;
  variant?: 'badge' | 'inline';
}

/**
 * AnimatedStreakBadge: A delightful, animated streak counter for tasks and habits
 * driven by shared compositor WAAPI (180ms floating pop / 600ms badge).
 */
export const AnimatedStreakBadge: React.FC<AnimatedStreakBadgeProps> = ({
  streak,
  isCompleted = false,
  isAnimating = false,
  size = 'xs',
  className = '',
  showZero = false,
  label = '',
  onClick,
  tooltipText,
  variant = 'inline',
}) => {
  const { allowParticles } = useMotionProfile();
  const [showPop, setShowPop] = useState(false);
  const prevCompletedRef = useRef<boolean>(isCompleted);
  const prevStreakRef = useRef<number>(streak);

  const plusOneRef = useRef<HTMLSpanElement | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const flameRef = useRef<HTMLSpanElement | null>(null);
  const rippleRef = useRef<HTMLSpanElement | null>(null);
  const digitRef = useRef<HTMLSpanElement | null>(null);

  // Trigger positive reinforcement pulse when task or habit completes or streak increases
  useEffect(() => {
    const wasCompleted = prevCompletedRef.current;
    const prevStreak = prevStreakRef.current;

    if (!isCompleted && streak <= 0) {
      setShowPop(false);
      return;
    }

    if ((!wasCompleted && isCompleted) || (streak > prevStreak && prevStreak > 0)) {
      if (!allowParticles) return;
      setShowPop(true);
      const timer = setTimeout(() => setShowPop(false), MOTION_TOKENS.durations.burst);
      return () => clearTimeout(timer);
    }
  }, [isCompleted, streak, allowParticles]);

  useEffect(() => {
    prevCompletedRef.current = isCompleted;
    prevStreakRef.current = streak;
  }, [isCompleted, streak]);

  useLayoutEffect(() => {
    if (!showPop) return;
    if (plusOneRef.current) {
      animateCompositor(
        plusOneRef.current,
        [
          { opacity: 0, transform: 'translate3d(-50%, 4px, 0) scale(0.75)', offset: 0 },
          { opacity: 1, transform: 'translate3d(-50%, -12px, 0) scale(1.1)', offset: 0.25 },
          { opacity: 1, transform: 'translate3d(-50%, -15px, 0) scale(1)', offset: 0.72 },
          { opacity: 0, transform: 'translate3d(-50%, -18px, 0) scale(0.88)', offset: 1 },
        ],
        {
          duration: MOTION_TOKENS.durations.burst,
          easing: MOTION_TOKENS.easings.lite,
          floating: true,
        }
      );
    }
    if (mainRef.current) {
      animateCompositor(
        mainRef.current,
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.16)' },
          { transform: 'scale(1)' },
        ],
        {
          duration: MOTION_TOKENS.durations.pop,
          easing: MOTION_TOKENS.easings.floatingOvershoot,
          floating: true,
        }
      );
    }
    if (flameRef.current) {
      animateCompositor(
        flameRef.current,
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.22)' },
          { transform: 'scale(1)' },
        ],
        {
          duration: MOTION_TOKENS.durations.pop,
          easing: MOTION_TOKENS.easings.floatingOvershoot,
          floating: true,
        }
      );
    }
    if (rippleRef.current) {
      animateCompositor(
        rippleRef.current,
        [
          { transform: 'scale(0.7)', opacity: 0.75 },
          { transform: 'scale(1.9)', opacity: 0 },
        ],
        {
          duration: 400,
          easing: MOTION_TOKENS.easings.criticallyDamped,
        }
      );
    }
    if (digitRef.current) {
      animateCompositor(
        digitRef.current,
        [
          { transform: 'translate3d(0, 3px, 0)', opacity: 0 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        ],
        {
          duration: MOTION_TOKENS.durations.micro,
          easing: MOTION_TOKENS.easings.standard,
        }
      );
    }
  }, [showPop]);

  // If streak is 0 and showZero is false, hide
  if (streak <= 0 && !showZero && !isCompleted && !isAnimating) {
    return null;
  }

  // Display streak count (at least 1 if completed or animating)
  const displayStreak = Math.max(isCompleted || isAnimating ? 1 : 0, streak);
  const isActive = isCompleted || showPop || displayStreak > 0;

  const sizeClasses = {
    xs: {
      container: 'gap-1 text-[12px]',
      icon: 'w-3.5 h-3.5',
      label: 'text-[11px]',
    },
    sm: {
      container: 'gap-1 text-[13.5px]',
      icon: 'w-4 h-4',
      label: 'text-[12px]',
    },
    md: {
      container: 'gap-1.5 text-[15px]',
      icon: 'w-[18px] h-[18px]',
      label: 'text-[13px]',
    },
  }[size];

  const defaultTooltip = `${displayStreak} day consistency streak! ${
    isCompleted
      ? 'Completed today • Streak safe!'
      : 'Complete to keep your daily momentum going!'
  }`;

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex items-center select-none ${className}`}
      title={tooltipText || defaultTooltip}
      data-variant={variant}
    >
      {/* Floating "+1" celebratory reinforcement */}
      {showPop && (
        <span
          ref={plusOneRef}
          key="plus-one-badge"
          className="absolute -top-3.5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-amber-500 dark:text-amber-400 pointer-events-none whitespace-nowrap z-30 flex items-center gap-0.5"
        >
          +1<Flame className="w-3 h-3 text-amber-500 dark:text-amber-400 inline" strokeWidth={2.2} />
        </span>
      )}

      {/* Main Clean Unboxed Streak Display (Outlined Amber Flame + Tabular Count) */}
      <div
        ref={mainRef}
        className={`relative inline-flex items-center leading-none tracking-tight transition-colors duration-[140ms] shrink-0 ${sizeClasses.container}`}
      >
        <span
          ref={flameRef}
          className="relative inline-flex items-center justify-center shrink-0"
        >
          {showPop && (
            <span
              ref={rippleRef}
              key="streak-ripple"
              className="absolute inset-0 rounded-full bg-amber-400/35 pointer-events-none"
            />
          )}
          <Flame
            strokeWidth={2.15}
            className={`${sizeClasses.icon} fill-none transition-colors duration-[140ms] ${
              isActive
                ? 'text-amber-500 dark:text-amber-400'
                : 'text-slate-400 dark:text-zinc-500'
            }`}
          />
        </span>

        <span
          ref={digitRef}
          className={`font-sans font-semibold leading-none inline-block tabular-nums transition-colors duration-[140ms] ${
            showPop
              ? 'text-amber-600 dark:text-amber-400'
              : isActive
              ? 'text-slate-600 dark:text-zinc-300'
              : 'text-slate-400 dark:text-zinc-500'
          }`}
        >
          {displayStreak}
          {label && (
            <span className={`${sizeClasses.label} font-medium opacity-80 ml-0.5`}>
              {label}
            </span>
          )}
        </span>
      </div>
    </div>
  );
};
