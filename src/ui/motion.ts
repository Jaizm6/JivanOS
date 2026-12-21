import { shouldDisableMotion } from './uiMode';
import { MOTION_TOKENS, resolveMotionDuration, resolveMotionEasing } from '../utils/motion';

export interface Transition {
  type?: 'spring' | 'tween';
  stiffness?: number;
  damping?: number;
  duration?: number;
  ease?: readonly number[] | string;
}

/**
 * Unified Motion System Tokens
 * Constraints: transform + opacity only; zero tap delays; instant under reduced motion or Minimal mode.
 */
export const MOTION_SPRINGS = {
  tap: { type: 'spring' as const, stiffness: 520, damping: 32 },
  sheet: { type: 'spring' as const, stiffness: 380, damping: 34 },
  list: { type: 'spring' as const, stiffness: 300, damping: 30 },
  pop: { type: 'spring' as const, stiffness: 600, damping: 22 },
} as const;

export const MOTION_DURATIONS = {
  fastMs: 120,
  baseMs: 200,
  slowMs: 320,
  fast: 0.12,
  base: 0.2,
  slow: 0.32,
  microMs: MOTION_TOKENS.durations.micro,
  pressMs: MOTION_TOKENS.durations.press,
  tabMs: MOTION_TOKENS.durations.tab,
  sheetOpenMs: MOTION_TOKENS.durations.sheetOpen,
  sheetCloseMs: MOTION_TOKENS.durations.sheetClose,
  toastOpenMs: MOTION_TOKENS.durations.toastOpen,
  toastCloseMs: MOTION_TOKENS.durations.toastClose,
  popMs: MOTION_TOKENS.durations.pop,
} as const;

export const MOTION_EASE = {
  standard: [0.2, 0.0, 0.0, 1.0] as [number, number, number, number],
  enter: [0.22, 1.0, 0.36, 1.0] as [number, number, number, number],
  exit: [0.3, 0.0, 0.8, 0.15] as [number, number, number, number],
} as const;

export const INSTANT_TRANSITION: Transition = {
  duration: 0,
};

export function getMotionTransition(transition: Transition): Transition {
  if (shouldDisableMotion()) {
    return INSTANT_TRANSITION;
  }
  return transition;
}

export function getSpringTransition(
  preset: keyof typeof MOTION_SPRINGS
): Transition {
  if (shouldDisableMotion()) {
    return INSTANT_TRANSITION;
  }
  return MOTION_SPRINGS[preset];
}

export { resolveMotionDuration, resolveMotionEasing, MOTION_TOKENS };
