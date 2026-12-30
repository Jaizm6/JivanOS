import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { triggerMojsBurst, MojsBurstVariant } from '../../utils/visualEffects';
import { useUiMode } from '../../ui/uiMode';
import { MOTION_TOKENS, animateCompositor, useMotionProfile } from '../../utils/motion';
import { MOTION_KIT_TOKENS, getEffectiveAnimationMode, getSpringEasing, pop } from '../../ui/motion';

export interface AnimatedCheckIconProps {
  className?: string;
  strokeWidth?: number;
  animate?: boolean;
}

/**
 * Minimalist Animated Checkmark SVG using WAAPI compositor-safe draw/scale settle.
 */
export const AnimatedCheckIcon: React.FC<AnimatedCheckIconProps> = ({
  className = 'w-3.5 h-3.5',
  strokeWidth = 2.5,
  animate = true,
}) => {
  const { shouldReduceMotion } = useUiMode();
  const { reducedMotion } = useMotionProfile();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mode = getEffectiveAnimationMode();
  const shouldAnimate = animate && !shouldReduceMotion && !reducedMotion && mode === 'full';

  useLayoutEffect(() => {
    if (!shouldAnimate || !svgRef.current) return;
    pop(svgRef.current as unknown as HTMLElement, {
      duration: MOTION_KIT_TOKENS.pop,
      easing: getSpringEasing('pop'),
    });
  }, [shouldAnimate]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M4.5 12.75l6 6 9-13.5"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={shouldAnimate ? 'animate-check-draw' : undefined}
      />
    </svg>
  );
};

export interface CheckmarkCelebrationProps {
  activeKey: number | string | null;
  badgeText?: string;
  ringColor?: string;
  className?: string;
  gradient?: string;
  badgeY?: number;
  align?: 'center' | 'right' | 'left';
  // Compatibility props
  colors?: string[];
  distanceOffset?: number;
}

/**
 * Localized micro-pulse ring + horizontal floating completion pill badge,
 * synced with the global viewport-fixed Mo.js particle burst engine (max 600ms, gated in Perf Lite / reduced motion).
 */
export const CheckmarkCelebration: React.FC<CheckmarkCelebrationProps> = ({
  activeKey,
  badgeText,
  ringColor = 'border-emerald-500',
  className = '',
  gradient,
  badgeY = -28,
  align = 'center',
}) => {
  const { isMinimal, shouldReduceMotion } = useUiMode();
  const { allowParticles } = useMotionProfile();
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeKey || isMinimal || !allowParticles) return;
    const rect = anchorRef.current?.getBoundingClientRect();
    const variant: MojsBurstVariant = badgeText?.includes('🔥')
      ? 'habit'
      : 'task';
    if (rect && rect.width > 0 && rect.height > 0) {
      triggerMojsBurst({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        variant,
      });
    } else {
      triggerMojsBurst({ variant });
    }
  }, [activeKey, badgeText, isMinimal, allowParticles]);

  const alignX =
    align === 'right'
      ? '0px'
      : align === 'left'
      ? '0px'
      : '-50%';

  useLayoutEffect(() => {
    if (!activeKey || isMinimal || shouldReduceMotion || !allowParticles) return;
    if (ringRef.current) {
      animateCompositor(
        ringRef.current,
        [
          { transform: 'scale(0.92)', opacity: 0.85 },
          { transform: 'scale(1.6)', opacity: 0 },
        ],
        {
          duration: 420,
          easing: MOTION_TOKENS.easings.criticallyDamped,
        }
      );
    }
    if (badgeRef.current && badgeText) {
      animateCompositor(
        badgeRef.current,
        [
          { opacity: 0, transform: `translate3d(${alignX}, 0px, 0) scale(0.84)`, offset: 0 },
          { opacity: 1, transform: `translate3d(${alignX}, ${badgeY}px, 0) scale(1.04)`, offset: 0.25 },
          { opacity: 1, transform: `translate3d(${alignX}, ${badgeY - 3}px, 0) scale(1)`, offset: 0.72 },
          { opacity: 0, transform: `translate3d(${alignX}, ${badgeY - 6}px, 0) scale(0.96)`, offset: 1 },
        ],
        {
          duration: MOTION_TOKENS.durations.burst,
          easing: MOTION_TOKENS.easings.lite,
          floating: true,
        }
      );
    }
  }, [activeKey, badgeText, badgeY, alignX, isMinimal, shouldReduceMotion, allowParticles]);

  if (!activeKey || isMinimal || shouldReduceMotion || !allowParticles) return null;

  const defaultGradient = badgeText?.includes('🔥')
    ? 'bg-gradient-to-r from-[#ff5e00] via-[#ff7a00] to-[#ff9100] text-white shadow-lg shadow-orange-500/35 border border-white/25'
    : badgeText?.includes('✔️')
    ? 'bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 text-white shadow-lg shadow-blue-500/35 border border-white/25'
    : 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500 text-white shadow-lg shadow-emerald-500/35 border border-white/25';

  const badgeStyle = gradient || defaultGradient;

  const alignClass =
    align === 'right'
      ? 'right-0'
      : align === 'left'
      ? 'left-0'
      : 'left-1/2';

  return (
    <div
      ref={anchorRef}
      className={`absolute inset-0 pointer-events-none flex items-center justify-center overflow-visible z-50 ${className}`}
    >
      {/* Localized Micro-Pulse Ring */}
      <div
        ref={ringRef}
        key={`pulse-ring-${activeKey}`}
        className={`absolute inset-0 rounded-[inherit] border-2 ${ringColor} pointer-events-none`}
      />

      {/* Strictly HORIZONTAL Floating Pill Badge */}
      {badgeText && (
        <div
          ref={badgeRef}
          key={`badge-${activeKey}`}
          className={`absolute ${alignClass} -top-1 px-2.5 py-0.5 rounded-full text-xs font-bold tracking-tight whitespace-nowrap inline-flex flex-row flex-nowrap items-center justify-center gap-1 pointer-events-none z-50 w-max min-w-max shadow-md select-none ${badgeStyle}`}
          style={{
            whiteSpace: 'nowrap',
            width: 'max-content',
            minWidth: 'max-content',
            display: 'inline-flex',
            flexDirection: 'row',
            flexWrap: 'nowrap',
          }}
        >
          <span className="whitespace-nowrap inline-block select-none" style={{ whiteSpace: 'nowrap' }}>
            {badgeText}
          </span>
        </div>
      )}
    </div>
  );
};
