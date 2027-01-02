import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isLowEffectsDevice } from './effectCapabilities';
import { centralScheduler } from './centralScheduler';

/**
 * ============================================================================
 * JIVANOS SHARED ZERO-DEPENDENCY MOTION SYSTEM (WAAPI + CSS Transitions)
 * ============================================================================
 * Rules enforced globally:
 * 1. Compositor-only: animate ONLY `transform` and `opacity` (+ CSS Grid 0fr -> 1fr collapse).
 * 2. Shared duration & easing tokens (micro 140ms, press 160ms scale(0.97), tabs 160ms,
 *    drawers/sheets 260ms/225ms, toasts 240ms/200ms, pop 180ms, bursts <= 20 particles / 600ms).
 * 3. Floating overshoot cubic-bezier(0.34, 1.56, 0.64, 1) ONLY on floating elements;
 *    edge-anchored panels & bottom sheets use a critically damped curve clamped [0, 1].
 * 4. Unified 5-state gesture & button machine: closed | dragging(0..1) | opening | open | closing.
 * 5. First-render-only stagger (max 12 items, 20ms apart), synchronous cached-image read,
 *    prefers-reduced-motion (100ms opacity fade only), Performance Lite (data-perf="lite", 150ms ease-out).
 */

export const MOTION_TOKENS = {
  durations: {
    micro: 140,
    press: 160,
    tab: 160,
    innerTab: 160,
    drawerOpen: 460,
    drawerClose: 440,
    sheetOpen: 460,
    sheetClose: 440,
    toastOpen: 240,
    toastClose: 240,
    pop: 280,
    burst: 600,
    staggerStep: 20,
    reducedFade: 220,
    perfLite: 150,
  },
  distances: {
    tabTranslatePx: 6,
    innerTabSlidePx: 8,
    sheetTranslatePx: 18,
  },
  limits: {
    maxStaggerItems: 12,
    maxBurstParticles: 20,
    swipeVelocityPxMs: 0.5,
    swipeDistanceRatio: 0.36,
    pressScale: 0.97,
  },
  easings: {
    /** Overshoot spring — ONLY allowed on floating elements (buttons, chips, cards). */
    floatingOvershoot: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    /** Critically damped curve clamped strictly to [0, 1] — NO overshoot past screen edges. */
    criticallyDamped: 'cubic-bezier(0.22, 1, 0.36, 1)',
    standard: 'cubic-bezier(0.2, 0, 0, 1)',
    exit: 'cubic-bezier(0.32, 0, 0.68, 1)',
    lite: 'ease-out',
    linear: 'linear',
  },
} as const;

export type PerfLitePreference = 'auto' | 'on' | 'off';
export type GestureSurfaceState = 'closed' | 'dragging' | 'opening' | 'open' | 'closing';

export interface MotionProfileSnapshot {
  reducedMotion: boolean;
  perfPreference: PerfLitePreference;
  perfLite: boolean;
  allowSprings: boolean;
  allowStagger: boolean;
  allowParticles: boolean;
}

export const PERF_LITE_STORAGE_KEY = 'jivanos_perf_lite_v1';
export const PERF_LITE_CHANGED_EVENT = 'jivanos:perf-lite-changed';

const profileListeners = new Set<() => void>();
let profileListenersAttached = false;
let cachedProfileSnapshot: MotionProfileSnapshot | null = null;

export function prefersReducedMotionQuery(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function getPerfLitePreference(): PerfLitePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(PERF_LITE_STORAGE_KEY);
    if (raw === 'auto' || raw === 'on' || raw === 'off') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

function isMinimalUiAttributeSet(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.uiMode === 'minimal';
}

export function resolvePerfLiteEffective(
  pref: PerfLitePreference = getPerfLitePreference()
): boolean {
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return isLowEffectsDevice() || isMinimalUiAttributeSet();
}

export function syncPerfLiteToDOM(): boolean {
  const pref = getPerfLitePreference();
  const isLite = resolvePerfLiteEffective(pref);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.perf = isLite ? 'lite' : 'full';
    document.documentElement.dataset.perfPref = pref;
  }
  return isLite;
}

function notifyMotionProfileListeners(): void {
  cachedProfileSnapshot = null;
  profileListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function attachMotionProfileListeners(): void {
  if (profileListenersAttached || typeof window === 'undefined') return;
  profileListenersAttached = true;

  const onSyncEvent = () => {
    syncPerfLiteToDOM();
    notifyMotionProfileListeners();
  };

  window.addEventListener(PERF_LITE_CHANGED_EVENT, onSyncEvent);
  window.addEventListener('jivanos:ui-mode-changed', onSyncEvent);
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === PERF_LITE_STORAGE_KEY || e.key === 'jivanos_ui_mode_v1') {
      onSyncEvent();
    }
  });

  try {
    if (typeof window.matchMedia === 'function') {
      window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', onSyncEvent);
    }
  } catch {
    // Ignore unsupported matchMedia listeners
  }
}

export function setPerfLitePreference(pref: PerfLitePreference): PerfLitePreference {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PERF_LITE_STORAGE_KEY, pref);
    } catch {
      // Ignore storage quota errors
    }
    syncPerfLiteToDOM();
    notifyMotionProfileListeners();
    window.dispatchEvent(new CustomEvent(PERF_LITE_CHANGED_EVENT, { detail: pref }));
  }
  return pref;
}

export function getMotionProfile(): MotionProfileSnapshot {
  const reducedMotion = prefersReducedMotionQuery();
  const perfPreference = getPerfLitePreference();
  const perfLite = resolvePerfLiteEffective(perfPreference);
  const allowSprings = !reducedMotion && !perfLite;
  const allowStagger = !reducedMotion && !perfLite;
  const allowParticles = !reducedMotion && !perfLite && !isMinimalUiAttributeSet();

  if (
    cachedProfileSnapshot &&
    cachedProfileSnapshot.reducedMotion === reducedMotion &&
    cachedProfileSnapshot.perfPreference === perfPreference &&
    cachedProfileSnapshot.perfLite === perfLite &&
    cachedProfileSnapshot.allowSprings === allowSprings &&
    cachedProfileSnapshot.allowStagger === allowStagger &&
    cachedProfileSnapshot.allowParticles === allowParticles
  ) {
    return cachedProfileSnapshot;
  }

  cachedProfileSnapshot = {
    reducedMotion,
    perfPreference,
    perfLite,
    allowSprings,
    allowStagger,
    allowParticles,
  };
  return cachedProfileSnapshot;
}

const SERVER_MOTION_PROFILE: MotionProfileSnapshot = {
  reducedMotion: false,
  perfPreference: 'auto',
  perfLite: false,
  allowSprings: true,
  allowStagger: true,
  allowParticles: true,
};

export function subscribeMotionProfile(listener: () => void): () => void {
  attachMotionProfileListeners();
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}

export function useMotionProfile(): MotionProfileSnapshot & {
  setPerfPreference: (pref: PerfLitePreference) => void;
} {
  const snap = useSyncExternalStore(
    subscribeMotionProfile,
    getMotionProfile,
    () => SERVER_MOTION_PROFILE
  );
  const setPerfPreference = useCallback((pref: PerfLitePreference) => {
    setPerfLitePreference(pref);
  }, []);
  return { ...snap, setPerfPreference };
}

/**
 * Critically damped spring curve normalized and clamped strictly to [0, 1].
 * Guarantees ZERO overshoot past screen edges for drawers, bottom sheets, and modals.
 */
export function sampleCriticallyDamped(t: number, omega = 9.5): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const raw = 1 - (1 + omega * t) * Math.exp(-omega * t);
  const norm = 1 - (1 + omega) * Math.exp(-omega);
  const scaled = norm > 0 ? raw / norm : t;
  return Math.max(0, Math.min(1, scaled));
}

export function createCriticallyDampedTransformFrames(
  fromTransform: string,
  toTransform: string,
  fromOpacity = 0,
  toOpacity = 1
): Keyframe[] {
  return [
    { transform: fromTransform, opacity: fromOpacity },
    { transform: toTransform, opacity: toOpacity },
  ];
}

export type CompositorKeyframe = {
  transform?: string;
  opacity?: number;
  offset?: number;
  easing?: string;
};

export interface CompositorAnimateOptions {
  duration?: number;
  easing?: string;
  delay?: number;
  fill?: FillMode;
  fromProgress?: number;
  toProgress?: number;
  /** Floating elements (buttons, chips, cards) may opt into overshoot easing when allowed. */
  floating?: boolean;
  onFinish?: () => void;
}

interface ActiveAnimRecord {
  anim: Animation;
  fromProgress: number;
  toProgress: number;
  duration: number;
  cancelCleanup?: () => void;
}

const activeElementAnims = new WeakMap<HTMLElement, ActiveAnimRecord>();

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Returns the live normalized progress [0, 1] of any in-flight compositor animation,
 * enabling seamless mid-flight interruption and reversal.
 */
export function getActiveAnimationProgress(el: HTMLElement | null, fallbackProgress: number): number {
  if (!el) return clampProgress(fallbackProgress);
  const record = activeElementAnims.get(el);
  if (!record) return clampProgress(fallbackProgress);
  const { anim, fromProgress, toProgress, duration } = record;
  try {
    if (anim.playState === 'finished') {
      return clampProgress(toProgress);
    }
    const rawTime = typeof anim.currentTime === 'number' ? anim.currentTime : 0;
    const t = duration > 0 ? clampProgress(rawTime / duration) : 1;
    return clampProgress(fromProgress + (toProgress - fromProgress) * t);
  } catch {
    return clampProgress(fallbackProgress);
  }
}

export function cancelElementAnimation(el: HTMLElement | null): void {
  if (!el) return;
  const record = activeElementAnims.get(el);
  if (!record) return;
  record.cancelCleanup?.();
  try {
    record.anim.cancel();
  } catch {
    // Ignore already finished / detached WAAPI animation
  }
  activeElementAnims.delete(el);
}

/**
 * Compositor-only WAAPI runner.
 * - Strips non-compositor properties cleanly (only `transform` and `opacity` are forwarded).
 * - Under `prefers-reduced-motion: reduce`: runs a 100ms opacity fade only (zero springs/transforms).
 * - Under `Performance Lite` (`data-perf="lite"`): runs a plain 150ms `ease-out` without overshoot.
 */
export function animateCompositor(
  el: HTMLElement | null,
  keyframes: CompositorKeyframe[],
  options: CompositorAnimateOptions = {}
): Animation | null {
  const motionModeOff =
    typeof document !== 'undefined' && document.documentElement.dataset.motionMode === 'off';
  if (!el || keyframes.length === 0 || motionModeOff) {
    options.onFinish?.();
    return null;
  }

  const profile = getMotionProfile();
  const safeFrames: Keyframe[] = keyframes.map((kf) => {
    const frame: Keyframe = {};
    if (!profile.reducedMotion && kf.transform !== undefined) {
      frame.transform = kf.transform;
    }
    if (kf.opacity !== undefined) {
      frame.opacity = kf.opacity;
    } else if (profile.reducedMotion) {
      frame.opacity = 1;
    }
    if (kf.offset !== undefined) frame.offset = kf.offset;
    if (kf.easing !== undefined && !profile.reducedMotion && !profile.perfLite) {
      frame.easing = kf.easing;
    }
    return frame;
  });

  if (profile.reducedMotion && safeFrames.length >= 2) {
    const first = safeFrames[0];
    const last = safeFrames[safeFrames.length - 1];
    if (first.opacity === undefined) first.opacity = 0;
    if (last.opacity === undefined) last.opacity = 1;
  }

  const duration = profile.reducedMotion
    ? MOTION_TOKENS.durations.reducedFade
    : profile.perfLite
    ? MOTION_TOKENS.durations.perfLite
    : Math.max(0, options.duration ?? MOTION_TOKENS.durations.tab);

  const requestedEasing = options.easing ?? MOTION_TOKENS.easings.criticallyDamped;
  const easing = profile.reducedMotion
    ? MOTION_TOKENS.easings.exit
    : profile.perfLite
    ? MOTION_TOKENS.easings.lite
    : !options.floating && requestedEasing === MOTION_TOKENS.easings.floatingOvershoot
    ? MOTION_TOKENS.easings.criticallyDamped
    : requestedEasing;

  const delay = profile.reducedMotion || profile.perfLite ? 0 : Math.max(0, options.delay ?? 0);

  cancelElementAnimation(el);

  if (typeof el.animate !== 'function' || duration === 0) {
    const lastFrame = safeFrames[safeFrames.length - 1];
    if (lastFrame.opacity !== undefined) {
      el.style.opacity = String(lastFrame.opacity);
    }
    if (!profile.reducedMotion && lastFrame.transform !== undefined) {
      el.style.transform = String(lastFrame.transform);
    }
    options.onFinish?.();
    return null;
  }

  try {
    const prevWillChange =
      el.style.willChange === 'transform, opacity' ? '' : el.style.willChange;
    el.style.willChange = 'transform, opacity';

    const anim = el.animate(safeFrames, {
      duration,
      easing,
      delay,
      fill: options.fill ?? 'both',
    });

    // Guard against happy-dom AbortError promise rejection when cancelled
    void anim.finished?.catch(() => {});

    let settled = false;
    let fallbackTimer: number | null = null;

    const finalize = () => {
      if (settled) return;
      settled = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      const curr = activeElementAnims.get(el);
      if (curr?.anim === anim) {
        activeElementAnims.delete(el);
        el.style.willChange = prevWillChange;
      }
      options.onFinish?.();
    };

    const cancelCleanup = () => {
      settled = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    activeElementAnims.set(el, {
      anim,
      fromProgress: clampProgress(options.fromProgress ?? 0),
      toProgress: clampProgress(options.toProgress ?? 1),
      duration,
      cancelCleanup,
    });

    anim.onfinish = finalize;

    anim.oncancel = () => {
      cancelCleanup();
      const curr = activeElementAnims.get(el);
      if (curr?.anim === anim) {
        activeElementAnims.delete(el);
        el.style.willChange = prevWillChange;
      }
    };

    // Safety fallback for environments (e.g. happy-dom) where WAAPI onfinish isn't driven by RAF
    if (typeof window !== 'undefined' && options.onFinish) {
      fallbackTimer = window.setTimeout(finalize, duration + delay + 12);
    }

    return anim;
  } catch {
    options.onFinish?.();
    return null;
  }
}

/**
 * Resolves the duration for any semantic surface action respecting reduced motion and Perf Lite.
 */
export function resolveMotionDuration(ms: number): number {
  const profile = getMotionProfile();
  if (profile.reducedMotion) return MOTION_TOKENS.durations.reducedFade;
  if (profile.perfLite) return MOTION_TOKENS.durations.perfLite;
  return ms;
}

/**
 * Resolves easing respecting accessibility & floating-only overshoot rules.
 */
export function resolveMotionEasing(easing: string, floating = false): string {
  const profile = getMotionProfile();
  if (profile.reducedMotion) return MOTION_TOKENS.easings.linear;
  if (profile.perfLite) return MOTION_TOKENS.easings.lite;
  if (!floating && easing === MOTION_TOKENS.easings.floatingOvershoot) {
    return MOTION_TOKENS.easings.criticallyDamped;
  }
  return easing;
}

/**
 * ============================================================================
 * UNIFIED 5-STATE GESTURE & BUTTON CONTROLLER
 * ============================================================================
 * Drives BOTH button open/close AND 1:1 Pointer Capture swipe through the SAME
 * state machine: 'closed' | 'dragging' | 'opening' | 'open' | 'closing'.
 */
export type GestureAxis = 'x' | 'y';

export interface GestureSurfaceSnapshot {
  state: GestureSurfaceState;
  progress: number; // strictly [0, 1], 1 = open, 0 = closed
  isOpen: boolean;
  isDragging: boolean;
}

export interface UnifiedGestureConfig {
  axis: GestureAxis;
  /** Positive drag moves toward closing (e.g., right toast swipe: 1, bottom sheet down: 1, left drawer close swipe: -1, right drawer close swipe: 1) */
  closeDirection: 1 | -1;
  /** Maximum travel distance in px; falls back to element dimension or fallbackSpanPx */
  spanPx?: number;
  fallbackSpanPx?: number;
  openDurationMs?: number;
  closeDurationMs?: number;
  openEasing?: string;
  closeEasing?: string;
  velocityThresholdPxMs?: number;
  distanceThresholdRatio?: number;
  onOpenStateChange?: (nextOpen: boolean) => void;
  onStateSnapshot?: (snap: GestureSurfaceSnapshot) => void;
  /** Optional hook to apply custom 1:1 drag transforms (e.g., backdrop opacity). */
  onProgressFrame?: (progress: number) => void;
}

export interface UnifiedGestureController {
  getSnapshot: () => GestureSurfaceSnapshot;
  open: () => void;
  close: () => void;
  setOpen: (next: boolean) => void;
  toggle: () => void;
  attachElement: (el: HTMLElement | null) => void;
  getDragHandlers: () => {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  };
  destroy: () => void;
}

export function createUnifiedGestureController(
  config: UnifiedGestureConfig
): UnifiedGestureController {
  const {
    axis,
    closeDirection,
    fallbackSpanPx = 320,
    openDurationMs = MOTION_TOKENS.durations.sheetOpen,
    closeDurationMs = MOTION_TOKENS.durations.sheetClose,
    openEasing = MOTION_TOKENS.easings.criticallyDamped,
    closeEasing = MOTION_TOKENS.easings.exit,
    velocityThresholdPxMs = MOTION_TOKENS.limits.swipeVelocityPxMs,
    distanceThresholdRatio = MOTION_TOKENS.limits.swipeDistanceRatio,
  } = config;

  let targetEl: HTMLElement | null = null;
  let state: GestureSurfaceState = 'closed';
  let progress = 0; // 0 = closed, 1 = open
  let settleToken = 0;

  let pointerActive = false;
  let pointerId: number | null = null;
  let startCoord = 0;
  let lastCoord = 0;
  let lastTime = 0;
  let velocityPxMs = 0;
  let pointerSamples: Array<{ t: number; coord: number }> = [];
  let dragStartProgress = 1;
  let lockedAxis = false;
  let activeSettleLock = false;

  const getSpanPx = (): number => {
    if (config.spanPx && config.spanPx > 0) return config.spanPx;
    if (targetEl) {
      const rect = targetEl.getBoundingClientRect();
      const dim = axis === 'x' ? rect.width : rect.height;
      if (dim > 24) return dim;
    }
    return fallbackSpanPx;
  };

  const progressToTransform = (p: number): string => {
    const clamped = clampProgress(p);
    const span = getSpanPx();
    const closedOffsetPx = closeDirection * span;
    const currentOffsetPx = closedOffsetPx * (1 - clamped);
    return axis === 'x'
      ? `translate3d(${currentOffsetPx.toFixed(2)}px, 0, 0)`
      : `translate3d(0, ${currentOffsetPx.toFixed(2)}px, 0)`;
  };

  const getSnapshot = (): GestureSurfaceSnapshot => ({
    state,
    progress,
    isOpen: state === 'open' || state === 'opening',
    isDragging: state === 'dragging',
  });

  const emitSnapshot = () => {
    config.onStateSnapshot?.(getSnapshot());
  };

  const applyImmediateFrame = (p: number) => {
    progress = clampProgress(p);
    if (targetEl) {
      cancelElementAnimation(targetEl);
      targetEl.style.transform = progressToTransform(progress);
      targetEl.style.opacity = '1';
    }
    config.onProgressFrame?.(progress);
    emitSnapshot();
  };

  const settleTo = (targetOpen: boolean, releaseVelocityPxMs = 0) => {
    settleToken += 1;
    const myToken = settleToken;
    const currentP = targetEl
      ? state === 'dragging'
        ? progress
        : getActiveAnimationProgress(targetEl, progress)
      : progress;
    const targetP = targetOpen ? 1 : 0;

    state = targetOpen ? 'opening' : 'closing';
    progress = currentP;
    emitSnapshot();

    const remainingRatio = Math.max(0.15, Math.abs(targetP - currentP));
    const speedBoost = Math.min(90, Math.abs(releaseVelocityPxMs) * 45);
    const rawDuration = targetOpen ? openDurationMs : closeDurationMs;
    const minSettle = Math.min(240, rawDuration);
    const adjustedMs = resolveMotionDuration(
      Math.max(minSettle, Math.min(480, Math.round(rawDuration * remainingRatio - speedBoost)))
    );

    const fromTf = progressToTransform(currentP);
    const toTf = progressToTransform(targetP);
    const fromOp = currentP <= 0.01 && targetOpen ? 0 : 1;
    const toOp = targetOpen ? 1 : currentP < 0.2 ? 0 : 0.92;

    config.onProgressFrame?.(targetP);

    if (!targetEl) {
      progress = targetP;
      state = targetOpen ? 'open' : 'closed';
      emitSnapshot();
      return;
    }

    const lockPadMs = 50;
    if (!activeSettleLock) {
      activeSettleLock = true;
      centralScheduler.beginInteraction(adjustedMs + lockPadMs);
    }

    animateCompositor(
      targetEl,
      [
        { transform: fromTf, opacity: fromOp },
        { transform: toTf, opacity: toOp },
      ],
      {
        duration: adjustedMs,
        easing: targetOpen ? openEasing : closeEasing,
        fromProgress: currentP,
        toProgress: targetP,
        floating: false,
        onFinish: () => {
          if (myToken !== settleToken) return;
          if (activeSettleLock) {
            activeSettleLock = false;
            centralScheduler.endInteraction(lockPadMs);
          }
          progress = targetP;
          state = targetOpen ? 'open' : 'closed';
          if (targetEl) {
            targetEl.style.transform = targetOpen ? 'translate3d(0, 0, 0)' : toTf;
            targetEl.style.opacity = targetOpen ? '1' : '0';
          }
          emitSnapshot();
        },
      }
    );
  };

  const setOpen = (next: boolean) => {
    if (next) {
      if (state === 'open' || state === 'opening') return;
      settleTo(true, 0);
      config.onOpenStateChange?.(true);
    } else {
      if (state === 'closed' || state === 'closing') return;
      settleTo(false, 0);
      config.onOpenStateChange?.(false);
    }
  };

  const open = () => setOpen(true);
  const close = () => setOpen(false);
  const toggle = () => setOpen(!(state === 'open' || state === 'opening'));

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const coord = axis === 'x' ? e.clientX : e.clientY;
    const currentProgress = getActiveAnimationProgress(targetEl, progress);
    cancelElementAnimation(targetEl);

    pointerActive = true;
    pointerId = e.pointerId;
    startCoord = coord;
    const now = performance.now();
    lastCoord = coord;
    lastTime = now;
    velocityPxMs = 0;
    pointerSamples = [{ t: now, coord }];
    dragStartProgress = currentProgress;
    lockedAxis = false;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic events without active pointerId can throw NotFoundError
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!pointerActive || (pointerId !== null && e.pointerId !== pointerId)) return;
    const coord = axis === 'x' ? e.clientX : e.clientY;
    const deltaPx = coord - startCoord;

    if (!lockedAxis) {
      if (Math.abs(deltaPx) < 6) return;
      lockedAxis = true;
      state = 'dragging';
    }

    const now = performance.now();
    pointerSamples.push({ t: now, coord });
    const cutoff = now - 100;
    while (pointerSamples.length > 2 && pointerSamples[0].t < cutoff) {
      pointerSamples.shift();
    }
    const oldest = pointerSamples[0];
    const dt = Math.max(1, now - oldest.t);
    velocityPxMs = (coord - oldest.coord) / dt;
    lastCoord = coord;
    lastTime = now;

    const span = getSpanPx();
    const rawProgress = dragStartProgress - (deltaPx * closeDirection) / Math.max(1, span);
    // Rubber-band resistance when dragging past open (1) or closed (0) limits
    if (rawProgress > 1) {
      progress = 1;
      if (targetEl) {
        cancelElementAnimation(targetEl);
        const overPx = (rawProgress - 1) * span * 0.25;
        const offsetPx = -closeDirection * Math.min(48, overPx);
        targetEl.style.transform =
          axis === 'x'
            ? `translate3d(${offsetPx.toFixed(2)}px, 0, 0)`
            : `translate3d(0, ${offsetPx.toFixed(2)}px, 0)`;
      }
      config.onProgressFrame?.(1);
      emitSnapshot();
    } else if (rawProgress < 0) {
      progress = 0;
      if (targetEl) {
        cancelElementAnimation(targetEl);
        const overPx = Math.abs(rawProgress) * span * 0.25;
        const offsetPx = closeDirection * (span + Math.min(48, overPx));
        targetEl.style.transform =
          axis === 'x'
            ? `translate3d(${offsetPx.toFixed(2)}px, 0, 0)`
            : `translate3d(0, ${offsetPx.toFixed(2)}px, 0)`;
      }
      config.onProgressFrame?.(0);
      emitSnapshot();
    } else {
      applyImmediateFrame(rawProgress);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    if (!pointerActive || (pointerId !== null && e.pointerId !== pointerId)) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic release errors
    }

    const wasDragging = state === 'dragging';
    const currentP = progress;
    const vx = velocityPxMs * closeDirection; // positive means toward close
    const dragDistanceClosedRatio = Math.max(0, dragStartProgress - currentP);

    pointerActive = false;
    pointerId = null;
    lockedAxis = false;

    if (!wasDragging) return;

    if (cancelled) {
      settleTo(dragStartProgress >= 0.5, 0);
      return;
    }

    const shouldClose =
      vx > velocityThresholdPxMs ||
      dragDistanceClosedRatio >= distanceThresholdRatio ||
      currentP < 1 - distanceThresholdRatio;

    const targetOpen = !shouldClose;
    settleTo(targetOpen, vx);
    if (!targetOpen) {
      config.onOpenStateChange?.(false);
    }
  };

  const attachElement = (el: HTMLElement | null) => {
    if (targetEl === el) return;
    targetEl = el;
  };

  const destroy = () => {
    settleToken += 1;
    cancelElementAnimation(targetEl);
    if (activeSettleLock) {
      activeSettleLock = false;
      centralScheduler.endInteraction(50);
    }
    targetEl = null;
    pointerActive = false;
  };

  return {
    getSnapshot,
    open,
    close,
    setOpen,
    toggle,
    attachElement,
    getDragHandlers: () => ({
      onPointerDown,
      onPointerMove,
      onPointerUp: (e) => finishPointer(e, false),
      onPointerCancel: (e) => finishPointer(e, true),
    }),
    destroy,
  };
}

/**
 * React hook wrapping `createUnifiedGestureController` for drawers, bottom sheets, and dismissible toasts.
 */
export function useUnifiedGestureSurface(
  isOpen: boolean,
  onOpenChange: (next: boolean) => void,
  options: Omit<UnifiedGestureConfig, 'onOpenStateChange' | 'onStateSnapshot'>
) {
  const [snapshot, setSnapshot] = useState<GestureSurfaceSnapshot>(() => ({
    state: isOpen ? 'open' : 'closed',
    progress: isOpen ? 1 : 0,
    isOpen,
    isDragging: false,
  }));

  const [shouldRender, setShouldRender] = useState(isOpen);
  const controllerRef = useRef<UnifiedGestureController | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  if (!controllerRef.current) {
    controllerRef.current = createUnifiedGestureController({
      ...options,
      onOpenStateChange: (next) => onOpenChangeRef.current(next),
      onStateSnapshot: (snap) => {
        setSnapshot(snap);
        if (snap.state === 'closed') {
          setShouldRender(false);
        } else {
          setShouldRender(true);
        }
      },
    });
  }

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      controllerRef.current?.open();
    } else {
      controllerRef.current?.close();
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      controllerRef.current?.destroy();
    };
  }, []);

  const attachRef = useCallback((el: HTMLElement | null) => {
    controllerRef.current?.attachElement(el);
  }, []);

  return {
    state: snapshot.state,
    progress: snapshot.progress,
    isDragging: snapshot.isDragging,
    shouldRender,
    attachRef,
    controller: controllerRef.current,
    dragHandlers: controllerRef.current.getDragHandlers(),
  };
}

/**
 * ============================================================================
 * CALM LIST CHOREOGRAPHY (FIRST RENDER ONLY: max 12 items, 20ms apart)
 * ============================================================================
 */
export function useFirstRenderStagger(
  itemCount: number,
  enabled = true
): {
  shouldAnimateItem: (index: number) => boolean;
  getItemStaggerStyle: (index: number) => React.CSSProperties | undefined;
  isFirstRenderWindow: boolean;
} {
  const { allowStagger } = useMotionProfile();
  const hasMountedOnceRef = useRef(false);
  const [isFirstRenderWindow, setIsFirstRenderWindow] = useState(() => enabled && itemCount > 0);

  useEffect(() => {
    if (!hasMountedOnceRef.current) {
      hasMountedOnceRef.current = true;
      if (!enabled || !allowStagger) {
        setIsFirstRenderWindow(false);
        return;
      }
      const totalWindowMs =
        Math.min(itemCount, MOTION_TOKENS.limits.maxStaggerItems) *
          MOTION_TOKENS.durations.staggerStep +
        MOTION_TOKENS.durations.tab +
        60;
      const timer = window.setTimeout(() => {
        setIsFirstRenderWindow(false);
      }, totalWindowMs);
      return () => window.clearTimeout(timer);
    }
    return undefined;
    // Intentionally run once on first mount only so re-renders / tab switches NEVER re-stagger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = isFirstRenderWindow && allowStagger && enabled;

  const shouldAnimateItem = useCallback(
    (index: number) => active && index >= 0 && index < MOTION_TOKENS.limits.maxStaggerItems,
    [active]
  );

  const getItemStaggerStyle = useCallback(
    (index: number): React.CSSProperties | undefined => {
      if (!active || index < 0 || index >= MOTION_TOKENS.limits.maxStaggerItems) {
        return undefined;
      }
      return {
        animationDelay: `${index * MOTION_TOKENS.durations.staggerStep}ms`,
      };
    },
    [active]
  );

  return {
    shouldAnimateItem,
    getItemStaggerStyle,
    isFirstRenderWindow: active,
  };
}

/**
 * ============================================================================
 * SYNCHRONOUS CACHED IMAGE DETECTOR (AVOID 1-FRAME FLASH)
 * ============================================================================
 */
const decodedImageCache = new Set<string>();

export function isImageCachedSync(src: string | null | undefined): boolean {
  if (!src) return true;
  if (src.startsWith('data:') || src.startsWith('blob:')) return true;
  if (decodedImageCache.has(src)) return true;
  if (typeof Image !== 'undefined' && typeof document !== 'undefined') {
    try {
      const probe = new Image();
      probe.src = src;
      if (probe.complete && probe.naturalWidth > 0) {
        decodedImageCache.add(src);
        return true;
      }
    } catch {
      // Ignore DOM image probe errors in non-browser tests
    }
  }
  return false;
}

export function markImageCached(src: string | null | undefined): void {
  if (src) {
    decodedImageCache.add(src);
  }
}

export function useCachedImage(src: string | null | undefined) {
  // Synchronously resolve cached state during render to avoid a 1-frame opacity=0 flash
  const cachedSync = isImageCachedSync(src);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() => (cachedSync && src ? src : null));

  const isLoaded = Boolean(src && (cachedSync || loadedSrc === src));

  const handleLoad = useCallback(() => {
    if (src) {
      markImageCached(src);
      setLoadedSrc(src);
    }
  }, [src]);

  return {
    resolvedSrc: src || '',
    isLoaded,
    loading: 'eager' as const,
    decoding: 'async' as const,
    onLoad: handleLoad,
  };
}

/**
 * ============================================================================
 * COMPOSITOR PROGRESS BAR HELPER (scaleX / scaleY ONLY)
 * ============================================================================
 */
export function getProgressScaleStyle(
  percent: number,
  axis: 'x' | 'y' = 'x',
  durationOrExtra: number | React.CSSProperties = MOTION_TOKENS.durations.micro
): React.CSSProperties {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0)) / 100;
  const durationMs =
    typeof durationOrExtra === 'number' ? durationOrExtra : MOTION_TOKENS.durations.micro;
  const extraStyle = typeof durationOrExtra === 'object' ? durationOrExtra : undefined;
  const profile = getMotionProfile();
  const effectiveDuration = profile.reducedMotion
    ? MOTION_TOKENS.durations.reducedFade
    : profile.perfLite
    ? MOTION_TOKENS.durations.perfLite
    : durationMs;
  const easing = profile.reducedMotion
    ? MOTION_TOKENS.easings.linear
    : profile.perfLite
    ? MOTION_TOKENS.easings.lite
    : MOTION_TOKENS.easings.standard;

  return {
    ...extraStyle,
    transform: axis === 'x' ? `scaleX(${clamped})` : `scaleY(${clamped})`,
    transformOrigin: axis === 'x' ? 'left center' : 'center bottom',
    transition: `transform ${effectiveDuration}ms ${easing}`,
  };
}

/**
 * ============================================================================
 * SHARED WAAPI PRESENCE / TAB / POP PRIMITIVES (ZERO FRAMER-MOTION)
 * ============================================================================
 */
export const MotionPop: React.FC<{
  triggerKey: string | number | boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ triggerKey, children, className = '' }) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const firstRenderRef = useRef(true);

  useLayoutEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    if (!triggerKey || !ref.current) return;
    animateCompositor(
      ref.current,
      [
        { transform: 'scale(0.84)', opacity: 0.85 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      {
        duration: MOTION_TOKENS.durations.pop,
        easing: MOTION_TOKENS.easings.floatingOvershoot,
        floating: true,
      }
    );
  }, [triggerKey]);

  return React.createElement(
    'span',
    {
      ref,
      className: `inline-flex items-center justify-center ${className}`,
    },
    children
  );
};

export const MotionTabContent: React.FC<{
  active: boolean;
  direction?: 'left' | 'right' | 'none';
  children: React.ReactNode;
  className?: string;
}> = ({ active, direction = 'none', children, className = '' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const wasActiveRef = useRef(active);

  useLayoutEffect(() => {
    const el = ref.current;
    const prev = wasActiveRef.current;
    wasActiveRef.current = active;
    if (!el || prev === active || !active) return;

    const shift =
      direction === 'left'
        ? -MOTION_TOKENS.distances.innerTabSlidePx
        : direction === 'right'
        ? MOTION_TOKENS.distances.innerTabSlidePx
        : 0;

    animateCompositor(
      el,
      [
        { transform: `translate3d(${shift}px, 0, 0)`, opacity: 0 },
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      ],
      {
        duration: MOTION_TOKENS.durations.innerTab,
        easing: MOTION_TOKENS.easings.standard,
      }
    );
  }, [active, direction]);

  return React.createElement(
    'div',
    {
      ref,
      'aria-hidden': !active ? 'true' : undefined,
      className: `${active ? '' : 'hidden'} ${className}`,
    },
    children
  );
};
