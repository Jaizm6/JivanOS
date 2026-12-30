import { useCallback, useSyncExternalStore } from 'react';
import { shouldDisableMotion } from './uiMode';
import { MOTION_TOKENS, resolveMotionDuration, resolveMotionEasing } from '../utils/motion';
import { appendSafetyLog } from '../utils/appSafety';
import { centralScheduler } from '../utils/centralScheduler';

export interface Transition {
  type?: 'spring' | 'tween';
  stiffness?: number;
  damping?: number;
  duration?: number;
  ease?: readonly number[] | string;
}

/**
 * Unified Fluid Spring-Style Motion Tokens (HOTFIX N+30)
 * - transform / opacity / clip-path only (plus SVG stroke-dashoffset tick draw).
 * - Enter: 200-480ms (press-in 120ms); Exit: 80-90% of enter; Max: 480ms.
 * - Damped-spring linear() easings sampled at 48 pts once at module load, overshoot <= 4%.
 */
export const MOTION_KIT_TOKENS = {
  pressIn: 120,
  press: 120,
  pressRelease: 240,
  fast: 220,
  base: 320,
  slow: 420,
  sheet: 440,
  minEnterMs: 200,
  maxMs: 480,
  reducedFade: 200,
  minReducedMs: 160,
  maxConcurrent: 24,
  groupThreshold: 12,
  maxFlipRows: 30,
  animationWindowPadMs: 50,
  sheetEnter: 440,
  sheetExit: 374,
  popoverEnter: 240,
  popoverExit: 200,
  dialogEnter: 320,
  dialogExit: 272,
  toastEnter: 280,
  toastExit: 240,
  tabEnter: 320,
  tabExit: 272,
  tabOverlapExitFactor: 0.7,
  checkDraw: 200,
  pop: 280,
  rowEnter: 280,
  rowExit: 240,
  rowSlide: 300,
  rowStaggerMs: 24,
  maxStaggerRows: 8,
  maxStaggerTotalMs: 190,
  tabIndicator: 320,
  cardExpand: 320,
  cardCollapse: 272,
  fallbackEnter: 'cubic-bezier(0.22, 1, 0.36, 1)',
  fallbackExit: 'cubic-bezier(0.4, 0, 0.2, 1)',
  ease: {
    out: 'cubic-bezier(0.22, 1, 0.36, 1)',
    in: 'cubic-bezier(0.4, 0, 0.2, 1)',
    sheet: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
} as const;

export type SpringPresetKey = 'popover' | 'card' | 'tab' | 'sheet' | 'pressRelease' | 'pop';
export type MotionPreset = 'fadeRise' | 'fadeScale' | 'sheetUp' | 'slideTab' | 'collapseRow';
export type AnimationMode = 'full' | 'reduced' | 'off';
export type AnimationSpeed = 'quick' | 'normal' | 'relaxed';

export const ANIMATIONS_MODE_STORAGE_KEY = 'jivanos_animations_mode_v1';
export const ANIMATIONS_MODE_EVENT = 'jivanos:animations-mode-changed';
export const ANIMATIONS_SPEED_STORAGE_KEY = 'jivanos_animations_speed_v1';
export const ANIMATIONS_SPEED_EVENT = 'jivanos:animations-speed-changed';

export const ANIMATION_SPEED_MULTIPLIERS: Record<AnimationSpeed, number> = {
  quick: 0.8,
  normal: 1.0,
  relaxed: 1.25,
};

export const SPRING_CONFIGS: Record<SpringPresetKey, { dampingRatio: number; durationMs: number }> = {
  popover: { dampingRatio: 0.82, durationMs: 240 },
  card: { dampingRatio: 0.9, durationMs: 320 },
  tab: { dampingRatio: 0.95, durationMs: 320 },
  sheet: { dampingRatio: 0.95, durationMs: 440 },
  pressRelease: { dampingRatio: 0.7, durationMs: 240 },
  pop: { dampingRatio: 0.6, durationMs: 280 },
};

const SPRING_SAMPLE_COUNT = 48;
const MAX_OVERSHOOT = 0.04;

/**
 * Generates normalized damped-spring step response samples [0..1] (length 48).
 * Caps any overshoot to <= 4% of travel and guarantees final sample === 1.
 */
export function sampleSpringResponse(dampingRatio: number, count = SPRING_SAMPLE_COUNT): number[] {
  const z = Math.max(0.3, Math.min(0.999, dampingRatio));
  const sq = Math.sqrt(1 - z * z);
  const wn = Math.max(6.8, 5.2 / z);
  const raw: number[] = [];
  let maxVal = 1;
  for (let i = 0; i < count; i += 1) {
    if (i === 0) {
      raw.push(0);
      continue;
    }
    if (i === count - 1) {
      raw.push(1);
      continue;
    }
    const t = i / (count - 1);
    const val = 1 - Math.exp(-z * wn * t) * (Math.cos(wn * sq * t) + (z / sq) * Math.sin(wn * sq * t));
    if (val > maxVal) maxVal = val;
    raw.push(val);
  }
  const excess = maxVal - 1;
  const scale = excess > MAX_OVERSHOOT ? MAX_OVERSHOOT / excess : 1;
  return raw.map((v, idx) => {
    if (idx === 0) return 0;
    if (idx === count - 1) return 1;
    const clamped = v > 1 ? 1 + (v - 1) * scale : v;
    return Number(Math.max(0, Math.min(1 + MAX_OVERSHOOT, clamped)).toFixed(3));
  });
}

function samplesToLinear(samples: number[]): string {
  return `linear(${samples.join(', ')})`;
}

// Computed once at module load
export const SPRING_LINEAR_STRINGS: Record<SpringPresetKey, string> = {
  popover: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.popover.dampingRatio)),
  card: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.card.dampingRatio)),
  tab: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.tab.dampingRatio)),
  sheet: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.sheet.dampingRatio)),
  pressRelease: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.pressRelease.dampingRatio)),
  pop: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.pop.dampingRatio)),
};

export function supportsLinearEasing(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  try {
    return CSS.supports('animation-timing-function', 'linear(0, 1)');
  } catch {
    return false;
  }
}

export function getSpringEasing(key: SpringPresetKey): string {
  return supportsLinearEasing() ? SPRING_LINEAR_STRINGS[key] : MOTION_KIT_TOKENS.fallbackEnter;
}

export function getExitEasing(): string {
  return MOTION_KIT_TOKENS.fallbackExit;
}

const ALLOWED_KEYFRAME_PROPS = new Set(['transform', 'opacity', 'clipPath', 'offset', 'easing']);

const modeListeners = new Set<() => void>();
let sessionAdaptiveReduced = false;
let adaptiveToastShown = false;
let adaptiveWindow: number[] = [];
let currentFrames: number[] = [];
let lastRafTs = 0;
let rafId: number | null = null;
let modeListenersBound = false;
let lockHeldCount = 0;

interface ActiveEntry {
  el: HTMLElement;
  anim: Animation;
  preset: MotionPreset | 'pop' | 'flip' | 'group';
  isExit: boolean;
  duration: number;
  startTime: number;
  prevWillChange: string;
  removeOnFinish: boolean;
  settleCancel: () => void;
  onFinishSwap?: (nextIsExit: boolean, nextRemove: boolean) => void;
}

const activeAnims = new Map<HTMLElement, ActiveEntry>();

function notifyModeListeners(): void {
  modeListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Never break sibling subscribers
    }
  });
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function acquireAnimationLock(): void {
  lockHeldCount += 1;
  if (lockHeldCount === 1) {
    centralScheduler.beginInteraction(MOTION_KIT_TOKENS.animationWindowPadMs);
  }
}

export function releaseAnimationLock(): void {
  if (lockHeldCount <= 0) return;
  lockHeldCount -= 1;
  if (lockHeldCount === 0) {
    centralScheduler.endInteraction(MOTION_KIT_TOKENS.animationWindowPadMs);
  }
}

export function getAnimationModePref(): AnimationMode {
  if (typeof window === 'undefined') return 'full';
  try {
    const raw = window.localStorage.getItem(ANIMATIONS_MODE_STORAGE_KEY);
    if (raw === 'full' || raw === 'reduced' || raw === 'off') return raw;
  } catch {
    // Ignore storage read errors
  }
  return 'full';
}

export function getAnimationSpeedPref(): AnimationSpeed {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = window.localStorage.getItem(ANIMATIONS_SPEED_STORAGE_KEY);
    if (raw === 'quick' || raw === 'normal' || raw === 'relaxed') return raw;
  } catch {
    // Ignore storage read errors
  }
  return 'normal';
}

export function scaleMotionDuration(
  baseMs: number,
  kind: 'enter' | 'exit' | 'pressIn' = 'enter',
  speedOverride?: AnimationSpeed
): number {
  const speed = speedOverride ?? getAnimationSpeedPref();
  const raw = Math.round(baseMs * ANIMATION_SPEED_MULTIPLIERS[speed]);
  if (kind === 'pressIn') return Math.max(80, Math.min(180, raw));
  if (kind === 'exit') return Math.max(160, Math.min(432, raw));
  return Math.max(MOTION_KIT_TOKENS.minEnterMs, Math.min(MOTION_KIT_TOKENS.maxMs, raw));
}

export function getEffectiveAnimationMode(): AnimationMode {
  if (typeof document !== 'undefined' && document.hidden) return 'off';
  const pref = getAnimationModePref();
  if (pref === 'off') return 'off';
  if (pref === 'reduced' || sessionAdaptiveReduced || prefersReducedMotion()) return 'reduced';
  return 'full';
}

export function syncAnimationModeToDOM(): AnimationMode {
  const mode = getEffectiveAnimationMode();
  const speed = getAnimationSpeedPref();
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.motionMode = mode;
    root.dataset.motionPref = getAnimationModePref();
    root.dataset.motionSpeed = speed;
    root.style.setProperty('--motion-press', `${scaleMotionDuration(MOTION_KIT_TOKENS.pressIn, 'pressIn', speed)}ms`);
    root.style.setProperty('--motion-press-release', `${scaleMotionDuration(MOTION_KIT_TOKENS.pressRelease, 'enter', speed)}ms`);
    root.style.setProperty('--motion-fast', `${scaleMotionDuration(MOTION_KIT_TOKENS.fast, 'enter', speed)}ms`);
    root.style.setProperty('--motion-base', `${scaleMotionDuration(MOTION_KIT_TOKENS.base, 'enter', speed)}ms`);
    root.style.setProperty('--motion-slow', `${scaleMotionDuration(MOTION_KIT_TOKENS.slow, 'enter', speed)}ms`);
    root.style.setProperty('--motion-sheet', `${scaleMotionDuration(MOTION_KIT_TOKENS.sheet, 'enter', speed)}ms`);
    root.style.setProperty('--ease-spring-popover', getSpringEasing('popover'));
    root.style.setProperty('--ease-spring-card', getSpringEasing('card'));
    root.style.setProperty('--ease-spring-tab', getSpringEasing('tab'));
    root.style.setProperty('--ease-spring-sheet', getSpringEasing('sheet'));
    root.style.setProperty('--ease-spring-press', getSpringEasing('pressRelease'));
    root.style.setProperty('--ease-spring-pop', getSpringEasing('pop'));
  }
  return mode;
}

export function setAnimationModePref(mode: AnimationMode): AnimationMode {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ANIMATIONS_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage quota errors
    }
    if (mode === 'full') {
      sessionAdaptiveReduced = false;
      adaptiveWindow = [];
      adaptiveToastShown = false;
    }
    syncAnimationModeToDOM();
    notifyModeListeners();
    window.dispatchEvent(new CustomEvent(ANIMATIONS_MODE_EVENT, { detail: mode }));
  }
  return mode;
}

export function setAnimationSpeedPref(speed: AnimationSpeed): AnimationSpeed {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ANIMATIONS_SPEED_STORAGE_KEY, speed);
    } catch {
      // Ignore storage quota errors
    }
    syncAnimationModeToDOM();
    notifyModeListeners();
    window.dispatchEvent(new CustomEvent(ANIMATIONS_SPEED_EVENT, { detail: speed }));
  }
  return speed;
}

function bindModeListeners(): void {
  if (modeListenersBound || typeof window === 'undefined') return;
  modeListenersBound = true;
  const sync = () => {
    syncAnimationModeToDOM();
    notifyModeListeners();
  };
  window.addEventListener(ANIMATIONS_MODE_EVENT, sync);
  window.addEventListener(ANIMATIONS_SPEED_EVENT, sync);
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === ANIMATIONS_MODE_STORAGE_KEY || e.key === ANIMATIONS_SPEED_STORAGE_KEY) sync();
  });
  try {
    window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', sync);
  } catch {
    // Unsupported listener
  }
}

export function subscribeAnimationMode(listener: () => void): () => void {
  bindModeListeners();
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

export function useAnimationMode(): {
  pref: AnimationMode;
  effective: AnimationMode;
  setMode: (mode: AnimationMode) => void;
} {
  const pref = useSyncExternalStore(subscribeAnimationMode, getAnimationModePref, () => 'full' as AnimationMode);
  const effective = useSyncExternalStore(subscribeAnimationMode, getEffectiveAnimationMode, () => 'full' as AnimationMode);
  const setMode = useCallback((mode: AnimationMode) => {
    setAnimationModePref(mode);
  }, []);
  return { pref, effective, setMode };
}

export function useAnimationSpeed(): {
  speed: AnimationSpeed;
  setSpeed: (speed: AnimationSpeed) => void;
} {
  const speed = useSyncExternalStore(subscribeAnimationMode, getAnimationSpeedPref, () => 'normal' as AnimationSpeed);
  const setSpeed = useCallback((next: AnimationSpeed) => {
    setAnimationSpeedPref(next);
  }, []);
  return { speed, setSpeed };
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
}

/**
 * Adaptive guard (N+30): switches to Reduced ONLY after 5 consecutive animated
 * interactions with frame time p95 > 50ms, logs anonymously, and emits a one-time toast.
 */
export function recordInteractionFrameSamples(samples: number[]): boolean {
  if (samples.length === 0 || sessionAdaptiveReduced) return sessionAdaptiveReduced;
  const interactionP95 = p95(samples);
  adaptiveWindow.push(interactionP95);
  if (adaptiveWindow.length > 5) adaptiveWindow.shift();
  if (adaptiveWindow.length === 5 && adaptiveWindow.every((v) => v > 50)) {
    sessionAdaptiveReduced = true;
    syncAnimationModeToDOM();
    notifyModeListeners();
    appendSafetyLog('warn', 'motion_adaptive_reduced', `p95_last5=${adaptiveWindow.map((n) => n.toFixed(1)).join(',')}`);
    if (!adaptiveToastShown && typeof window !== 'undefined') {
      adaptiveToastShown = true;
      window.dispatchEvent(
        new CustomEvent('jivan_android_toast', {
          detail: {
            id: Date.now() + Math.random(),
            message: 'Animations reduced to keep things smooth. Change this in Settings.',
            durationMs: 3200,
            variant: 'default',
          },
        })
      );
    }
  }
  return sessionAdaptiveReduced;
}

export function isAdaptiveReducedActive(): boolean {
  return sessionAdaptiveReduced;
}

export function resetAdaptiveGuardForTest(): void {
  sessionAdaptiveReduced = false;
  adaptiveToastShown = false;
  adaptiveWindow = [];
  currentFrames = [];
  lastRafTs = 0;
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

export function getActiveAnimationCount(): number {
  return activeAnims.size;
}

function getEntryProgress(entry: ActiveEntry): number {
  try {
    if (typeof entry.anim.currentTime === 'number' && entry.duration > 0) {
      return Math.max(0, Math.min(1, entry.anim.currentTime / entry.duration));
    }
  } catch {
    // Fallback to wall clock
  }
  const elapsed = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - entry.startTime);
  return entry.duration > 0 ? Math.max(0, Math.min(1, elapsed / entry.duration)) : 1;
}

function stopAdaptiveSamplerIfIdle(): void {
  if (activeAnims.size > 0) return;
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (currentFrames.length > 0) {
    recordInteractionFrameSamples(currentFrames);
    currentFrames = [];
  }
  lastRafTs = 0;
}

function startAdaptiveSampler(): void {
  if (rafId !== null || sessionAdaptiveReduced || typeof requestAnimationFrame !== 'function') return;
  if (getAnimationModePref() !== 'full') return;
  lastRafTs = 0;
  const step = (ts: number) => {
    if (lastRafTs > 0) {
      const dt = ts - lastRafTs;
      if (dt > 0 && dt < 1000) currentFrames.push(dt);
    }
    lastRafTs = ts;
    if (activeAnims.size > 0) {
      rafId = requestAnimationFrame(step);
    } else {
      rafId = null;
      stopAdaptiveSamplerIfIdle();
    }
  };
  rafId = requestAnimationFrame(step);
}

function sanitizeKeyframes(frames: Keyframe[], mode: AnimationMode): Keyframe[] {
  return frames.map((kf) => {
    const out: Keyframe = {};
    for (const [key, val] of Object.entries(kf)) {
      if (!ALLOWED_KEYFRAME_PROPS.has(key) || val === undefined) continue;
      if (mode === 'reduced' && (key === 'transform' || key === 'clipPath')) continue;
      out[key] = val;
    }
    if (mode === 'reduced' && out.opacity === undefined) out.opacity = 1;
    return out;
  });
}

function cleanupEntry(el: HTMLElement, anim?: Animation): void {
  const rec = activeAnims.get(el);
  if (!rec) return;
  if (anim && rec.anim !== anim) return;
  activeAnims.delete(el);
  el.style.willChange = rec.prevWillChange;
  releaseAnimationLock();
  stopAdaptiveSamplerIfIdle();
}

export interface MotionKitOptions {
  duration?: number;
  easing?: string;
  direction?: 'left' | 'right';
  origin?: string;
  fromScale?: number;
  delay?: number;
  remove?: boolean;
  onDone?: () => void;
}

function buildPresetFrames(
  preset: MotionPreset,
  phase: 'enter' | 'exit',
  opts: MotionKitOptions
): { frames: Keyframe[]; duration: number; easing: string } {
  const scale = opts.fromScale ?? (preset === 'fadeScale' ? 0.92 : 0.96);
  const shiftEnter = opts.direction === 'left' ? '-6%' : '6%';
  const shiftExit = opts.direction === 'left' ? '3%' : '-3%';
  switch (preset) {
    case 'fadeRise':
      return {
        frames:
          phase === 'enter'
            ? [
                { opacity: 0, transform: 'translate3d(0, 12px, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              ]
            : [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.rowEnter : MOTION_KIT_TOKENS.rowExit,
        easing: phase === 'enter' ? getSpringEasing('card') : getExitEasing(),
      };
    case 'fadeScale':
      return {
        frames:
          phase === 'enter'
            ? [
                { opacity: 0, transform: `scale(${scale})` },
                { opacity: 1, transform: 'scale(1)' },
              ]
            : [
                { opacity: 1, transform: 'scale(1)' },
                { opacity: 0, transform: `scale(${scale})` },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.popoverEnter : MOTION_KIT_TOKENS.popoverExit,
        easing: phase === 'enter' ? getSpringEasing('popover') : getExitEasing(),
      };
    case 'sheetUp':
      return {
        frames:
          phase === 'enter'
            ? [{ transform: 'translate3d(0, 100%, 0)' }, { transform: 'translate3d(0, 0, 0)' }]
            : [{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(0, 100%, 0)' }],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.sheetEnter : MOTION_KIT_TOKENS.sheetExit,
        easing: phase === 'enter' ? getSpringEasing('sheet') : getExitEasing(),
      };
    case 'slideTab':
      return {
        frames:
          phase === 'enter'
            ? [
                { opacity: 0, transform: `translate3d(${shiftEnter}, 0, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              ]
            : [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: `translate3d(${shiftExit}, 0, 0)` },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.tabEnter : MOTION_KIT_TOKENS.tabExit,
        easing: phase === 'enter' ? getSpringEasing('tab') : getExitEasing(),
      };
    case 'collapseRow':
    default:
      return {
        frames:
          phase === 'enter'
            ? [
                { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
                { opacity: 1, clipPath: 'inset(0 0 0% 0)' },
              ]
            : [
                { opacity: 1, clipPath: 'inset(0 0 0% 0)' },
                { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.rowEnter : MOTION_KIT_TOKENS.rowExit,
        easing: phase === 'enter' ? getSpringEasing('card') : getExitEasing(),
      };
  }
}

function runKitAnimation(
  el: HTMLElement,
  preset: ActiveEntry['preset'],
  rawFrames: Keyframe[],
  durationMs: number,
  easing: string,
  opts: MotionKitOptions = {},
  isExit = false
): Animation | null {
  const mode = getEffectiveAnimationMode();
  if (mode === 'off' || typeof el.animate !== 'function') {
    if (isExit && opts.remove) el.remove();
    opts.onDone?.();
    return null;
  }

  // INTERRUPTIBLE: if same preset is running in opposite direction, reverse smoothly from live progress
  const existing = activeAnims.get(el);
  if (existing && existing.preset === preset && existing.isExit !== isExit) {
    if (typeof existing.anim.reverse === 'function') {
      const liveProg = getEntryProgress(existing);
      existing.isExit = isExit;
      existing.removeOnFinish = Boolean(isExit && opts.remove);
      existing.onFinishSwap?.(isExit, existing.removeOnFinish);
      try {
        existing.anim.reverse();
        if (typeof existing.anim.currentTime === 'number') {
          const targetT = Math.max(0, Math.min(existing.duration, liveProg * existing.duration));
          existing.anim.currentTime = targetT;
        }
        const prevOnDone = opts.onDone;
        existing.anim.onfinish = () => {
          cleanupEntry(el, existing.anim);
          if (existing.removeOnFinish) el.remove();
          prevOnDone?.();
        };
        return existing.anim;
      } catch {
        // Fall through to clean replacement below
      }
    }
  }

  // Clean replacement when preset changes or animation cannot reverse
  if (existing) {
    existing.anim.onfinish = null;
    existing.anim.oncancel = null;
    existing.anim.finished?.catch?.(() => {});
    try {
      existing.anim.cancel();
    } catch {
      // Already finished
    }
    cleanupEntry(el, existing.anim);
    existing.settleCancel();
  }

  // Concurrency cap: max 24 individual elements animating simultaneously
  if (activeAnims.size >= MOTION_KIT_TOKENS.maxConcurrent) {
    if (isExit && opts.remove) el.remove();
    opts.onDone?.();
    return null;
  }

  const frames = sanitizeKeyframes(rawFrames, mode);
  if (mode === 'reduced' && frames.length >= 2) {
    frames[0] = { opacity: isExit ? 1 : 0 };
    frames[frames.length - 1] = { opacity: isExit ? 0 : 1 };
  }

  const scaledDuration = scaleMotionDuration(durationMs, isExit ? 'exit' : 'enter');
  // Reduced keeps >= 160ms opacity fades (no faster than Normal's floor)
  const duration =
    mode === 'reduced'
      ? Math.max(MOTION_KIT_TOKENS.minReducedMs, scaledDuration)
      : scaledDuration;
  const safeEasing = mode === 'reduced' ? 'ease-out' : easing;
  const delay = mode === 'reduced' ? 0 : Math.max(0, opts.delay ?? 0);

  if (opts.origin) {
    el.style.transformOrigin = opts.origin;
  }

  const prevWillChange = el.style.willChange;
  el.style.willChange = mode === 'reduced' ? 'opacity' : 'transform, opacity';

  try {
    const anim = el.animate(frames, {
      duration,
      easing: safeEasing,
      delay,
      fill: 'both',
    });
    anim.finished?.catch?.(() => {});
    let settled = false;
    let shouldRemove = Boolean(isExit && opts.remove);
    const finish = (removeNode: boolean) => {
      if (settled) return;
      settled = true;
      cleanupEntry(el, anim);
      if (removeNode) el.remove();
      opts.onDone?.();
    };
    const settleCancel = () => finish(false);
    const entry: ActiveEntry = {
      el,
      anim,
      preset,
      isExit,
      duration,
      startTime: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      prevWillChange,
      removeOnFinish: shouldRemove,
      settleCancel,
      onFinishSwap: (_nextExit, nextRemove) => {
        shouldRemove = nextRemove;
      },
    };
    activeAnims.set(el, entry);
    acquireAnimationLock();
    startAdaptiveSampler();

    anim.onfinish = () => finish(entry.removeOnFinish);
    anim.oncancel = settleCancel;
    return anim;
  } catch {
    el.style.willChange = prevWillChange;
    if (isExit && opts.remove) el.remove();
    opts.onDone?.();
    return null;
  }
}

export function enter(
  el: HTMLElement | null,
  preset: MotionPreset = 'fadeRise',
  opts: MotionKitOptions = {}
): Animation | null {
  if (!el) {
    opts.onDone?.();
    return null;
  }
  const spec = buildPresetFrames(preset, 'enter', opts);
  return runKitAnimation(el, preset, spec.frames, opts.duration ?? spec.duration, opts.easing ?? spec.easing, opts, false);
}

export function exit(
  el: HTMLElement | null,
  preset: MotionPreset = 'fadeRise',
  opts: MotionKitOptions = {}
): Promise<void> {
  if (!el) {
    opts.onDone?.();
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const spec = buildPresetFrames(preset, 'exit', opts);
    const anim = runKitAnimation(
      el,
      preset,
      spec.frames,
      opts.duration ?? spec.duration,
      opts.easing ?? spec.easing,
      {
        ...opts,
        onDone: () => {
          opts.onDone?.();
          resolve();
        },
      },
      true
    );
    if (!anim) resolve();
  });
}

export function pop(el: HTMLElement | null, opts: MotionKitOptions = {}): Animation | null {
  if (!el) {
    opts.onDone?.();
    return null;
  }
  return runKitAnimation(
    el,
    'pop',
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.12)', offset: 0.45 },
      { transform: 'scale(1)' },
    ],
    opts.duration ?? MOTION_KIT_TOKENS.pop,
    opts.easing ?? getSpringEasing('pop'),
    opts,
    false
  );
}

/**
 * Animates a list container as one coherent layer when more than 12 rows move,
 * preventing mixed animated/snapped rows.
 */
export function animateGroup(
  container: HTMLElement | null,
  opts: MotionKitOptions = {}
): Animation | null {
  if (!container) {
    opts.onDone?.();
    return null;
  }
  return runKitAnimation(
    container,
    'group',
    [
      { opacity: 0.72, transform: 'translate3d(0, 10px, 0)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ],
    opts.duration ?? MOTION_KIT_TOKENS.rowSlide,
    opts.easing ?? getSpringEasing('card'),
    opts,
    false
  );
}

/**
 * Transform-only FLIP helper for visible list rows.
 * If > 12 rows move (up to 30), animates their common parent container as ONE layer
 * so rows never look partially animated.
 */
export function flip(
  rowsBefore: Map<HTMLElement, DOMRect>,
  rowsAfter: Map<HTMLElement, DOMRect>,
  opts: MotionKitOptions = {}
): Animation[] {
  const mode = getEffectiveAnimationMode();
  if (mode !== 'full') return [];

  const moved: Array<{ el: HTMLElement; dx: number; dy: number }> = [];
  rowsAfter.forEach((after, el) => {
    const before = rowsBefore.get(el);
    if (!before) return;
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      moved.push({ el, dx, dy });
    }
  });

  if (moved.length === 0) return [];

  // > 12 moved rows: animate container as ONE group layer instead of skipping rows
  if (moved.length > MOTION_KIT_TOKENS.groupThreshold) {
    const parent = moved[0].el.parentElement;
    if (parent) {
      const avgDy = moved.reduce((sum, m) => sum + m.dy, 0) / moved.length;
      const gAnim = runKitAnimation(
        parent,
        'group',
        [
          { transform: `translate3d(0, ${Math.round(avgDy)}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        opts.duration ?? MOTION_KIT_TOKENS.rowSlide,
        opts.easing ?? getSpringEasing('card'),
        opts,
        false
      );
      return gAnim ? [gAnim] : [];
    }
    return [];
  }

  const anims: Animation[] = [];
  const duration = opts.duration ?? MOTION_KIT_TOKENS.rowSlide;
  for (const item of moved) {
    const anim = runKitAnimation(
      item.el,
      'flip',
      [
        { transform: `translate3d(${Math.round(item.dx)}px, ${Math.round(item.dy)}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      duration,
      opts.easing ?? getSpringEasing('card'),
      {},
      false
    );
    if (anim) anims.push(anim);
  }
  return anims;
}

export function cancelAll(root?: ParentNode | null): void {
  const entries = Array.from(activeAnims.values());
  for (const entry of entries) {
    if (root && !root.contains(entry.el) && root !== entry.el) continue;
    entry.anim.onfinish = null;
    entry.anim.oncancel = null;
    entry.anim.finished?.catch?.(() => {});
    try {
      entry.anim.cancel();
    } catch {
      // Already finished or detached
    }
    cleanupEntry(entry.el, entry.anim);
    entry.settleCancel();
  }
}

/* ============================================================================
 * BACKWARD-COMPATIBLE EXPORTS (Used by existing Part 6 / motion primitives)
 * ============================================================================ */
export const MOTION_SPRINGS = {
  tap: { type: 'spring' as const, stiffness: 520, damping: 32 },
  sheet: { type: 'spring' as const, stiffness: 380, damping: 34 },
  list: { type: 'spring' as const, stiffness: 300, damping: 30 },
  pop: { type: 'spring' as const, stiffness: 600, damping: 22 },
} as const;

export const MOTION_DURATIONS = {
  fastMs: MOTION_KIT_TOKENS.fast,
  baseMs: MOTION_KIT_TOKENS.base,
  slowMs: MOTION_KIT_TOKENS.slow,
  fast: 0.22,
  base: 0.32,
  slow: 0.42,
  microMs: MOTION_TOKENS.durations.micro,
  pressMs: MOTION_KIT_TOKENS.pressIn,
  tabMs: MOTION_KIT_TOKENS.tabEnter,
  sheetOpenMs: MOTION_KIT_TOKENS.sheetEnter,
  sheetCloseMs: MOTION_KIT_TOKENS.sheetExit,
  toastOpenMs: MOTION_KIT_TOKENS.toastEnter,
  toastCloseMs: MOTION_KIT_TOKENS.toastExit,
  popMs: MOTION_KIT_TOKENS.pop,
} as const;

export const MOTION_EASE = {
  standard: [0.22, 1.0, 0.36, 1.0] as [number, number, number, number],
  enter: [0.22, 1.0, 0.36, 1.0] as [number, number, number, number],
  exit: [0.4, 0.0, 0.2, 1.0] as [number, number, number, number],
} as const;

export const INSTANT_TRANSITION: Transition = { duration: 0 };

export function getMotionTransition(transition: Transition): Transition {
  if (shouldDisableMotion() || getEffectiveAnimationMode() === 'off') return INSTANT_TRANSITION;
  return transition;
}

export function getSpringTransition(preset: keyof typeof MOTION_SPRINGS): Transition {
  if (shouldDisableMotion() || getEffectiveAnimationMode() === 'off') return INSTANT_TRANSITION;
  return MOTION_SPRINGS[preset];
}

export { resolveMotionDuration, resolveMotionEasing, MOTION_TOKENS };
