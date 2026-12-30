import { useCallback, useSyncExternalStore } from 'react';
import { shouldDisableMotion } from './uiMode';
import { MOTION_TOKENS, resolveMotionDuration, resolveMotionEasing } from '../utils/motion';
import { appendSafetyLog } from '../utils/appSafety';

export interface Transition {
  type?: 'spring' | 'tween';
  stiffness?: number;
  damping?: number;
  duration?: number;
  ease?: readonly number[] | string;
}

/**
 * Unified Motion System Tokens (HOTFIX N+29)
 * Constraints: transform / opacity / clip-path only; <=260ms max; exit ~30% faster than enter.
 */
export const MOTION_KIT_TOKENS = {
  press: 80,
  fast: 120,
  base: 160,
  slow: 220,
  maxMs: 260,
  reducedFade: 80,
  maxConcurrent: 12,
  maxFlipRows: 30,
  sheetEnter: 240,
  sheetExit: 160,
  popoverEnter: 140,
  popoverExit: 90,
  dialogEnter: 120,
  dialogExit: 85,
  toastEnter: 160,
  toastExit: 100,
  checkDraw: 140,
  pop: 180,
  rowExit: 150,
  tabIndicator: 200,
  cardExpand: 220,
  cardCollapse: 150,
  ease: {
    out: 'cubic-bezier(0.2, 0, 0, 1)',
    in: 'cubic-bezier(0.4, 0, 1, 1)',
    sheet: 'cubic-bezier(0.32, 0.72, 0, 1)',
  },
} as const;

export type MotionPreset = 'fadeRise' | 'fadeScale' | 'sheetUp' | 'slideTab' | 'collapseRow';
export type AnimationMode = 'full' | 'reduced' | 'off';

export const ANIMATIONS_MODE_STORAGE_KEY = 'jivanos_animations_mode_v1';
export const ANIMATIONS_MODE_EVENT = 'jivanos:animations-mode-changed';

const ALLOWED_KEYFRAME_PROPS = new Set(['transform', 'opacity', 'clipPath', 'offset', 'easing']);

const modeListeners = new Set<() => void>();
let sessionAdaptiveReduced = false;
let adaptiveWindow: number[] = [];
let currentFrames: number[] = [];
let lastRafTs = 0;
let rafId: number | null = null;
let modeListenersBound = false;

interface ActiveEntry {
  el: HTMLElement;
  anim: Animation;
  prevWillChange: string;
  settleCancel: () => void;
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

export function getEffectiveAnimationMode(): AnimationMode {
  if (typeof document !== 'undefined' && document.hidden) return 'off';
  const pref = getAnimationModePref();
  if (pref === 'off') return 'off';
  if (pref === 'reduced' || sessionAdaptiveReduced || prefersReducedMotion()) return 'reduced';
  return 'full';
}

export function syncAnimationModeToDOM(): AnimationMode {
  const mode = getEffectiveAnimationMode();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.motionMode = mode;
    document.documentElement.dataset.motionPref = getAnimationModePref();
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
      // Explicit user choice resets session adaptive fallback cleanly
      sessionAdaptiveReduced = false;
      adaptiveWindow = [];
    }
    syncAnimationModeToDOM();
    notifyModeListeners();
    window.dispatchEvent(new CustomEvent(ANIMATIONS_MODE_EVENT, { detail: mode }));
  }
  return mode;
}

function bindModeListeners(): void {
  if (modeListenersBound || typeof window === 'undefined') return;
  modeListenersBound = true;
  const sync = () => {
    syncAnimationModeToDOM();
    notifyModeListeners();
  };
  window.addEventListener(ANIMATIONS_MODE_EVENT, sync);
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === ANIMATIONS_MODE_STORAGE_KEY) sync();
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

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
}

export function recordInteractionFrameSamples(samples: number[]): boolean {
  if (samples.length === 0 || sessionAdaptiveReduced) return sessionAdaptiveReduced;
  const interactionP95 = p95(samples);
  adaptiveWindow.push(interactionP95);
  if (adaptiveWindow.length > 3) adaptiveWindow.shift();
  if (adaptiveWindow.length === 3 && adaptiveWindow.every((v) => v > 33)) {
    sessionAdaptiveReduced = true;
    syncAnimationModeToDOM();
    notifyModeListeners();
    appendSafetyLog('warn', 'motion_adaptive_reduced', `p95_last3=${adaptiveWindow.map((n) => n.toFixed(1)).join(',')}`);
  }
  return sessionAdaptiveReduced;
}

export function isAdaptiveReducedActive(): boolean {
  return sessionAdaptiveReduced;
}

export function resetAdaptiveGuardForTest(): void {
  sessionAdaptiveReduced = false;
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
  stopAdaptiveSamplerIfIdle();
}

export interface MotionKitOptions {
  duration?: number;
  easing?: string;
  direction?: 'left' | 'right';
  origin?: string;
  fromScale?: number;
  remove?: boolean;
  onDone?: () => void;
}

function buildPresetFrames(
  preset: MotionPreset,
  phase: 'enter' | 'exit',
  opts: MotionKitOptions
): { frames: Keyframe[]; duration: number; easing: string } {
  const scale = opts.fromScale ?? 0.96;
  const shiftX = opts.direction === 'left' ? -8 : 8;
  switch (preset) {
    case 'fadeRise':
      return {
        frames:
          phase === 'enter'
            ? [
                { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              ]
            : [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, 6px, 0)' },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.base : 110,
        easing: phase === 'enter' ? MOTION_KIT_TOKENS.ease.out : MOTION_KIT_TOKENS.ease.in,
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
        easing: phase === 'enter' ? MOTION_KIT_TOKENS.ease.out : MOTION_KIT_TOKENS.ease.in,
      };
    case 'sheetUp':
      return {
        frames:
          phase === 'enter'
            ? [{ transform: 'translate3d(0, 100%, 0)' }, { transform: 'translate3d(0, 0, 0)' }]
            : [{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(0, 100%, 0)' }],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.sheetEnter : MOTION_KIT_TOKENS.sheetExit,
        easing: phase === 'enter' ? MOTION_KIT_TOKENS.ease.sheet : MOTION_KIT_TOKENS.ease.in,
      };
    case 'slideTab':
      return {
        frames:
          phase === 'enter'
            ? [
                { opacity: 0, transform: `translate3d(${shiftX}px, 0, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              ]
            : [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: `translate3d(${-shiftX}px, 0, 0)` },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.base : 110,
        easing: phase === 'enter' ? MOTION_KIT_TOKENS.ease.out : MOTION_KIT_TOKENS.ease.in,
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
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: 'translate3d(0, -6px, 0)' },
              ],
        duration: phase === 'enter' ? MOTION_KIT_TOKENS.base : MOTION_KIT_TOKENS.rowExit,
        easing: phase === 'enter' ? MOTION_KIT_TOKENS.ease.out : MOTION_KIT_TOKENS.ease.in,
      };
  }
}

function runKitAnimation(
  el: HTMLElement,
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

  // Cancel any existing animation on this same element cleanly (supports rapid taps)
  const existing = activeAnims.get(el);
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

  // Concurrency cap: max 12 elements animating simultaneously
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

  const duration = Math.min(
    MOTION_KIT_TOKENS.maxMs,
    Math.max(0, mode === 'reduced' ? MOTION_KIT_TOKENS.reducedFade : durationMs)
  );
  const safeEasing = mode === 'reduced' ? 'linear' : easing;

  if (opts.origin) {
    el.style.transformOrigin = opts.origin;
  }

  const prevWillChange = el.style.willChange;
  el.style.willChange = mode === 'reduced' ? 'opacity' : 'transform, opacity';

  try {
    const anim = el.animate(frames, { duration, easing: safeEasing });
    anim.finished?.catch?.(() => {});
    let settled = false;
    const finish = (removeNode: boolean) => {
      if (settled) return;
      settled = true;
      cleanupEntry(el, anim);
      if (removeNode) el.remove();
      opts.onDone?.();
    };
    const settleCancel = () => finish(false);
    activeAnims.set(el, { el, anim, prevWillChange, settleCancel });
    startAdaptiveSampler();

    anim.onfinish = () => finish(Boolean(isExit && opts.remove));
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
  return runKitAnimation(el, spec.frames, opts.duration ?? spec.duration, opts.easing ?? spec.easing, opts, false);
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
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.12)', offset: 0.45 },
      { transform: 'scale(1)' },
    ],
    opts.duration ?? MOTION_KIT_TOKENS.pop,
    opts.easing ?? MOTION_KIT_TOKENS.ease.out,
    opts,
    false
  );
}

/**
 * Transform-only FLIP helper for visible list rows (capped at 30 moved rows).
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

  if (moved.length === 0 || moved.length > MOTION_KIT_TOKENS.maxFlipRows) return [];

  const anims: Animation[] = [];
  const duration = Math.min(MOTION_KIT_TOKENS.maxMs, opts.duration ?? MOTION_KIT_TOKENS.base);
  for (const item of moved) {
    const anim = runKitAnimation(
      item.el,
      [
        { transform: `translate3d(${Math.round(item.dx)}px, ${Math.round(item.dy)}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      duration,
      opts.easing ?? MOTION_KIT_TOKENS.ease.out,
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
  fast: 0.12,
  base: 0.16,
  slow: 0.22,
  microMs: MOTION_TOKENS.durations.micro,
  pressMs: MOTION_KIT_TOKENS.press,
  tabMs: MOTION_KIT_TOKENS.base,
  sheetOpenMs: MOTION_KIT_TOKENS.sheetEnter,
  sheetCloseMs: MOTION_KIT_TOKENS.sheetExit,
  toastOpenMs: MOTION_KIT_TOKENS.toastEnter,
  toastCloseMs: MOTION_KIT_TOKENS.toastExit,
  popMs: MOTION_KIT_TOKENS.pop,
} as const;

export const MOTION_EASE = {
  standard: [0.2, 0.0, 0.0, 1.0] as [number, number, number, number],
  enter: [0.2, 0.0, 0.0, 1.0] as [number, number, number, number],
  exit: [0.4, 0.0, 1.0, 1.0] as [number, number, number, number],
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
