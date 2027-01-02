import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { shouldDisableMotion } from './uiMode';
import { MOTION_TOKENS, resolveMotionDuration, resolveMotionEasing } from '../utils/motion';
import { appendSafetyLog } from '../utils/appSafety';
import { centralScheduler } from '../utils/centralScheduler';
import {
  closingRegistry,
  finishClosing,
  flushClosingQueue,
  getActiveClosingCount,
  isAnyClosing,
  isClosingId,
  queuePostCloseWork,
  registerClosing,
  registerOpenPopover,
  requestClosePopoversWithin,
  resetClosingRegistryForTest,
  setClosingRegistryTelemetrySink,
  unregisterOpenPopover,
} from './closingRegistry';

export interface Transition {
  type?: 'spring' | 'tween';
  stiffness?: number;
  damping?: number;
  duration?: number;
  ease?: readonly number[] | string;
}

/**
 * Unified Fluid Spring-Style Motion Tokens (HOTFIX N+30 / N+31 / N+32)
 * - transform / opacity / clip-path only (plus SVG stroke-dashoffset tick draw).
 * - Exits play matching enter keyframes in reverse with symmetric ease-in-out
 *   (visible span >= 0.55, zero overshoot). Enters have visible span >= 0.40.
 * - Reduced motion (including OS prefers-reduced-motion) uses 220ms opacity-only fade.
 * - Only Animations: Off (or document.hidden) is instant.
 */
export const MOTION_KIT_TOKENS = {
  pressIn: 120,
  press: 120,
  pressRelease: 240,
  fast: 240,
  base: 340,
  slow: 420,
  sheet: 460,
  minEnterMs: 200,
  minExitMs: 200,
  maxMs: 480,
  reducedFade: 220,
  minReducedMs: 220,
  maxConcurrent: 24,
  groupThreshold: 12,
  maxFlipRows: 30,
  animationWindowPadMs: 50,
  sheetEnter: 460,
  sheetExit: 440,
  popoverEnter: 280,
  popoverExit: 240,
  popoverEasing: 'cubic-bezier(0.4, 0, 0.2, 1)',
  dialogEnter: 320,
  dialogExit: 300,
  toastEnter: 240,
  toastExit: 240,
  tabEnter: 340,
  tabExit: 340,
  tabOverlapExitFactor: 1.0,
  checkDraw: 200,
  pop: 280,
  rowEnter: 300,
  rowExit: 300,
  rowSlide: 300,
  rowStaggerMs: 24,
  maxStaggerRows: 8,
  maxStaggerTotalMs: 190,
  tabIndicator: 340,
  cardExpand: 380,
  cardCollapse: 380,
  cardMinMs: 300,
  cardEasing: 'cubic-bezier(0.4, 0, 0.2, 1)',
  fallbackEnter: 'cubic-bezier(0.33, 1, 0.68, 1)',
  fallbackExit: 'cubic-bezier(0.32, 0, 0.68, 1)',
  ease: {
    out: 'cubic-bezier(0.33, 1, 0.68, 1)',
    in: 'cubic-bezier(0.32, 0, 0.68, 1)',
    sheet: 'cubic-bezier(0.33, 1, 0.68, 1)',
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

export const SPRING_CONFIGS: Record<SpringPresetKey, { dampingRatio: number; durationMs: number; omega: number }> = {
  popover: { dampingRatio: 0.82, durationMs: 280, omega: 5.2 },
  card: { dampingRatio: 0.9, durationMs: 380, omega: 5.2 },
  tab: { dampingRatio: 0.95, durationMs: 340, omega: 5.2 },
  sheet: { dampingRatio: 0.95, durationMs: 460, omega: 5.2 },
  pressRelease: { dampingRatio: 0.7, durationMs: 240, omega: 4.5 },
  pop: { dampingRatio: 0.6, durationMs: 280, omega: 4.2 },
};

const SPRING_SAMPLE_COUNT = 48;
const MAX_OVERSHOOT = 0.04;
const ADAPTIVE_STARTUP_IGNORE_COUNT = 3;

/**
 * Generates normalized damped-spring step response samples [0..1] (length 48).
 * Caps any overshoot to <= 4% of travel, tapers gently back to 1.0, and guarantees final sample === 1.
 */
export function sampleSpringResponse(dampingRatio: number, count = SPRING_SAMPLE_COUNT, omegaOverride?: number): number[] {
  const z = Math.max(0.3, Math.min(0.999, dampingRatio));
  const sq = Math.sqrt(1 - z * z);
  const wn = omegaOverride ?? (z >= 0.8 ? 5.2 : z >= 0.65 ? 4.5 : 4.2);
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
    const t = idx / (count - 1);
    const tail = t > 0.85 ? (1 - t) / 0.15 : 1;
    const clamped = v > 1 ? 1 + (v - 1) * scale * tail : v;
    return Number(Math.max(0, Math.min(1 + MAX_OVERSHOOT, clamped)).toFixed(3));
  });
}

function sampleCubicBezier(x1: number, y1: number, x2: number, y2: number, count = SPRING_SAMPLE_COUNT): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    if (t <= 0) { out.push(0); continue; }
    if (t >= 1) { out.push(1); continue; }
    let lo = 0;
    let hi = 1;
    for (let iter = 0; iter < 32; iter += 1) {
      const u = (lo + hi) * 0.5;
      const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
      if (x < t) lo = u;
      else hi = u;
    }
    const u = (lo + hi) * 0.5;
    const y = 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
    out.push(Number(y.toFixed(4)));
  }
  return out;
}

/**
 * Visible span metric (HOTFIX N+32 H1):
 * Fraction of total duration spent travelling between 10% and 90% of progress.
 * Higher = more even, clearly visible motion (exits >= 0.55, enters >= 0.40).
 */
export function computeVisibleSpan(samples: readonly number[]): number {
  const n = samples.length;
  if (n < 2) return 0;
  let t10 = 0;
  let t90 = 1;
  let found10 = false;
  for (let i = 1; i < n; i += 1) {
    const prev = samples[i - 1];
    const curr = samples[i];
    if (!found10 && curr >= 0.1) {
      const frac = curr > prev ? (0.1 - prev) / (curr - prev) : 0;
      t10 = (i - 1 + Math.max(0, Math.min(1, frac))) / (n - 1);
      found10 = true;
    }
    if (curr >= 0.9) {
      const frac = curr > prev ? (0.9 - prev) / (curr - prev) : 0;
      t90 = (i - 1 + Math.max(0, Math.min(1, frac))) / (n - 1);
      break;
    }
  }
  return Number(Math.max(0, t90 - t10).toFixed(3));
}

export function getEasingVisibleSpan(easing: string): number {
  const trimmed = easing.trim();
  if (trimmed === 'linear') return 0.8;
  if (trimmed === 'ease-in-out') return computeVisibleSpan(sampleCubicBezier(0.42, 0, 0.58, 1));
  if (trimmed === 'ease-out') return computeVisibleSpan(sampleCubicBezier(0, 0, 0.58, 1));
  if (trimmed === 'ease-in') return computeVisibleSpan(sampleCubicBezier(0.42, 0, 1, 1));
  if (trimmed === 'ease') return computeVisibleSpan(sampleCubicBezier(0.25, 0.1, 0.25, 1));
  if (trimmed.startsWith('linear(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(7, -1);
    const pts = inner
      .split(',')
      .map((s) => Number.parseFloat(s.trim()))
      .filter((n) => Number.isFinite(n));
    return computeVisibleSpan(pts);
  }
  const m = trimmed.match(/^cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)$/);
  if (m) {
    return computeVisibleSpan(
      sampleCubicBezier(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]))
    );
  }
  return 0.5;
}

function evalCubicBezierAt(t: number, x1: number, y1: number, x2: number, y2: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 32; iter += 1) {
    const u = (lo + hi) * 0.5;
    const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
    if (x < t) lo = u;
    else hi = u;
  }
  const u = (lo + hi) * 0.5;
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
}

export function computeKeyframeOpacityVisibleSpan(frames: Keyframe[], easing: string): number {
  const pts = frames
    .map((kf, idx) => ({
      offset: typeof kf.offset === 'number' ? kf.offset : frames.length > 1 ? idx / (frames.length - 1) : 0,
      opacity: typeof kf.opacity === 'number' ? kf.opacity : Number.parseFloat(String(kf.opacity ?? 1)),
    }))
    .filter((p) => Number.isFinite(p.opacity));
  if (pts.length < 2) return getEasingVisibleSpan(easing);
  const startOp = pts[0].opacity;
  const endOp = pts[pts.length - 1].opacity;
  const delta = endOp - startOp;
  if (Math.abs(delta) < 1e-4) return getEasingVisibleSpan(easing);

  const bez = easing.trim().match(/^cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)$/);
  const evalSeg = (u: number): number =>
    bez ? evalCubicBezierAt(u, Number(bez[1]), Number(bez[2]), Number(bez[3]), Number(bez[4])) : u;

  const samples: number[] = [];
  const steps = 48;
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    let segIdx = 0;
    while (segIdx < pts.length - 2 && t > pts[segIdx + 1].offset) {
      segIdx += 1;
    }
    const a = pts[segIdx];
    const b = pts[segIdx + 1];
    const segSpan = Math.max(1e-6, b.offset - a.offset);
    const localT = Math.max(0, Math.min(1, (t - a.offset) / segSpan));
    const easedLocal = evalSeg(localT);
    const op = a.opacity + (b.opacity - a.opacity) * easedLocal;
    samples.push(Math.max(0, Math.min(1, (op - startOp) / delta)));
  }
  return computeVisibleSpan(samples);
}

function samplesToLinear(samples: number[]): string {
  return `linear(${samples.join(', ')})`;
}

// Computed once at module load
export const SPRING_LINEAR_STRINGS: Record<SpringPresetKey, string> = {
  popover: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.popover.dampingRatio, SPRING_SAMPLE_COUNT, SPRING_CONFIGS.popover.omega)),
  card: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.card.dampingRatio, SPRING_SAMPLE_COUNT, SPRING_CONFIGS.card.omega)),
  tab: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.tab.dampingRatio, SPRING_SAMPLE_COUNT, SPRING_CONFIGS.tab.omega)),
  sheet: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.sheet.dampingRatio, SPRING_SAMPLE_COUNT, SPRING_CONFIGS.sheet.omega)),
  pressRelease: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.pressRelease.dampingRatio, SPRING_SAMPLE_COUNT, SPRING_CONFIGS.pressRelease.omega)),
  pop: samplesToLinear(sampleSpringResponse(SPRING_CONFIGS.pop.dampingRatio, SPRING_SAMPLE_COUNT, SPRING_CONFIGS.pop.omega)),
};

export const SPRING_VISIBLE_SPANS: Record<SpringPresetKey, number> = {
  popover: getEasingVisibleSpan(SPRING_LINEAR_STRINGS.popover),
  card: getEasingVisibleSpan(SPRING_LINEAR_STRINGS.card),
  tab: getEasingVisibleSpan(SPRING_LINEAR_STRINGS.tab),
  sheet: getEasingVisibleSpan(SPRING_LINEAR_STRINGS.sheet),
  pressRelease: getEasingVisibleSpan(SPRING_LINEAR_STRINGS.pressRelease),
  pop: getEasingVisibleSpan(SPRING_LINEAR_STRINGS.pop),
};

export const EXIT_VISIBLE_SPAN = getEasingVisibleSpan(MOTION_KIT_TOKENS.fallbackExit);
export const FALLBACK_ENTER_VISIBLE_SPAN = getEasingVisibleSpan(MOTION_KIT_TOKENS.fallbackEnter);

export interface MotionPresetTableRow {
  preset: MotionPreset | 'pop' | 'card' | 'toast' | 'dialog';
  enterMs: number;
  exitMs: number;
  exitRatio: number;
  enterEasingLabel: string;
  exitEasingLabel: string;
  enterVisibleSpan: number;
  exitVisibleSpan: number;
}

export function getMotionPresetTable(): MotionPresetTableRow[] {
  const exitLabel = 'ease-in-out(0.32,0,0.68,1)';
  const enterRow = (
    preset: MotionPresetTableRow['preset'],
    springKey: SpringPresetKey,
    enterMs: number,
    exitMs: number
  ): MotionPresetTableRow => ({
    preset,
    enterMs,
    exitMs,
    exitRatio: Number((exitMs / enterMs).toFixed(3)),
    enterEasingLabel: `spring(${springKey})`,
    exitEasingLabel: exitLabel,
    enterVisibleSpan: SPRING_VISIBLE_SPANS[springKey],
    exitVisibleSpan: EXIT_VISIBLE_SPAN,
  });
  return [
    enterRow('fadeRise', 'card', MOTION_KIT_TOKENS.rowEnter, MOTION_KIT_TOKENS.rowExit),
    enterRow('fadeScale', 'popover', MOTION_KIT_TOKENS.popoverEnter, MOTION_KIT_TOKENS.popoverExit),
    enterRow('sheetUp', 'sheet', MOTION_KIT_TOKENS.sheetEnter, MOTION_KIT_TOKENS.sheetExit),
    enterRow('slideTab', 'tab', MOTION_KIT_TOKENS.tabEnter, MOTION_KIT_TOKENS.tabExit),
    enterRow('collapseRow', 'card', MOTION_KIT_TOKENS.rowEnter, MOTION_KIT_TOKENS.rowExit),
    enterRow('card', 'card', MOTION_KIT_TOKENS.cardExpand, MOTION_KIT_TOKENS.cardCollapse),
    enterRow('dialog', 'popover', MOTION_KIT_TOKENS.dialogEnter, MOTION_KIT_TOKENS.dialogExit),
    enterRow('toast', 'popover', MOTION_KIT_TOKENS.toastEnter, MOTION_KIT_TOKENS.toastExit),
    enterRow('pop', 'pop', MOTION_KIT_TOKENS.pop, MOTION_KIT_TOKENS.pop),
  ];
}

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

export function formatEasingLabel(easing: string): string {
  const trimmed = easing.trim();
  if (trimmed === MOTION_KIT_TOKENS.fallbackExit) return 'ease-in-out(0.32,0,0.68,1)';
  if (trimmed === MOTION_KIT_TOKENS.fallbackEnter) return 'ease-out-cubic';
  if (trimmed.startsWith('linear(')) {
    for (const key of Object.keys(SPRING_LINEAR_STRINGS) as SpringPresetKey[]) {
      if (SPRING_LINEAR_STRINGS[key] === trimmed) return `spring(${key})`;
    }
    return 'linear()';
  }
  return trimmed.slice(0, 28);
}

/* ============================================================================
 * ZERO-COST DIAGNOSTICS SINK (Part B — strictly memory-only, OFF on restart)
 * ============================================================================ */
export interface MotionDiagEvent {
  id: number;
  path: string;
  type: 'open' | 'close';
  el: HTMLElement | null;
  anim: Animation | null;
  configuredDurationMs: number;
  actualDurationMs: number;
  direction: string;
  easingLabel: string;
  visibleSpan: number;
  playState: string;
  tCommit: number;
  tAnimStart: number;
  startHeightPx?: number;
}

export interface MotionDiagnosticsSink {
  onAnimStart: (event: MotionDiagEvent) => void;
  onAnimFinish: (id: number, el: HTMLElement | null, tFinish: number, removed: boolean) => void;
  onPostCloseWork?: (path: string, workMs: number) => void;
}

let diagnosticsSink: MotionDiagnosticsSink | null = null;
let slowMo3xEnabled = false;
let diagSeq = 0;

export function setMotionDiagnosticsSink(sink: MotionDiagnosticsSink | null): void {
  diagnosticsSink = sink;
  setClosingRegistryTelemetrySink(sink?.onPostCloseWork ?? null);
}

export function isMotionDiagnosticsArmed(): boolean {
  return diagnosticsSink !== null;
}

export function setSlowMo3xEnabled(enabled: boolean): void {
  slowMo3xEnabled = Boolean(enabled);
}

export function isSlowMo3xEnabled(): boolean {
  return slowMo3xEnabled;
}

export function notifyPostCloseWork(path: string, workMs: number): void {
  diagnosticsSink?.onPostCloseWork?.(path, workMs);
}

export function notifyDiagnosticAnimStart(
  path: string,
  type: 'open' | 'close',
  el: HTMLElement | null,
  anim: Animation | null,
  configuredDurationMs: number,
  actualDurationMs: number,
  easing: string,
  direction = 'normal',
  visibleSpanOverride?: number,
  startHeightPx?: number
): number {
  if (!diagnosticsSink) return 0;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const id = ++diagSeq;
  diagnosticsSink.onAnimStart({
    id,
    path,
    type,
    el,
    anim,
    configuredDurationMs,
    actualDurationMs,
    direction,
    easingLabel: formatEasingLabel(easing),
    visibleSpan:
      typeof visibleSpanOverride === 'number' && Number.isFinite(visibleSpanOverride)
        ? visibleSpanOverride
        : getEasingVisibleSpan(easing),
    playState: anim?.playState ?? 'idle',
    tCommit: now,
    tAnimStart: now,
    startHeightPx,
  });
  return id;
}

export function notifyDiagnosticAnimFinish(id: number, el: HTMLElement | null, removed = false): void {
  if (!diagnosticsSink || !id) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  diagnosticsSink.onAnimFinish(id, el, now, removed);
}

const ALLOWED_KEYFRAME_PROPS = new Set(['transform', 'opacity', 'clipPath', 'offset', 'easing']);

const modeListeners = new Set<() => void>();
let sessionAdaptiveReduced = false;
let adaptiveReason: string | null = null;
let adaptiveSlowCount = 0;
let adaptiveStartupIgnored = 0;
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
  diagId: number;
  settleCancel: () => void;
  onFinishSwap?: (nextIsExit: boolean, nextRemove: boolean) => void;
}

const activeAnims = new Map<HTMLElement, ActiveEntry>();
const exitStartedAt = new WeakMap<Element, number>();

export function markExitStarted(el: Element | null | undefined): void {
  if (!el) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  exitStartedAt.set(el, now);
}

export function wasExitStartedFor(el: Element | null | undefined): boolean {
  if (!el) return false;
  if (exitStartedAt.has(el)) return true;
  // Also allow removals inside a leaving container that already started its exit
  let cur: Element | null = el.parentElement;
  let depth = 0;
  while (cur && depth < 4) {
    if (exitStartedAt.has(cur)) return true;
    cur = cur.parentElement;
    depth += 1;
  }
  return false;
}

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
  if (slowMo3xEnabled) {
    // Diagnostic Slow-mo x3 multiplies EVERY motion duration by 3, ignoring ceiling & speed setting
    return Math.round(baseMs * 3);
  }
  const speed = speedOverride ?? getAnimationSpeedPref();
  const raw = Math.round(baseMs * ANIMATION_SPEED_MULTIPLIERS[speed]);
  if (kind === 'pressIn') return Math.max(80, Math.min(180, raw));
  if (kind === 'exit') return Math.max(MOTION_KIT_TOKENS.minExitMs, Math.min(MOTION_KIT_TOKENS.maxMs, raw));
  return Math.max(MOTION_KIT_TOKENS.minEnterMs, Math.min(MOTION_KIT_TOKENS.maxMs, raw));
}

/**
 * Scale card expand/collapse durations (HOTFIX N+33 A1):
 * - Normal: 380ms
 * - Quick (0.8x): floored to >= 300ms (never too fast for multi-section cards)
 * - Relaxed (1.25x): capped at 480ms
 * - Slow-mo x3: multiplies cleanly (no 480ms cap)
 */
export function scaleCardDuration(
  baseMs: number = MOTION_KIT_TOKENS.cardCollapse,
  speedOverride?: AnimationSpeed
): number {
  if (slowMo3xEnabled) {
    return Math.round(baseMs * 3);
  }
  const speed = speedOverride ?? getAnimationSpeedPref();
  const raw = Math.round(baseMs * ANIMATION_SPEED_MULTIPLIERS[speed]);
  return Math.max(MOTION_KIT_TOKENS.cardMinMs, Math.min(MOTION_KIT_TOKENS.maxMs, raw));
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
      adaptiveReason = null;
      adaptiveSlowCount = 0;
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

export interface AdaptiveGuardState {
  mode: 'Normal' | 'Reduced';
  reason: string | null;
  slowSampleCount: number;
  ignoredStartupCount: number;
  windowP95: number[];
}

export function getAdaptiveGuardState(): AdaptiveGuardState {
  return {
    mode: sessionAdaptiveReduced ? 'Reduced' : 'Normal',
    reason: adaptiveReason,
    slowSampleCount: adaptiveSlowCount,
    ignoredStartupCount: adaptiveStartupIgnored,
    windowP95: [...adaptiveWindow],
  };
}

/**
 * Adaptive guard (N+30 / N+32 H4): switches to Reduced ONLY after 5 consecutive animated
 * interactions with frame time p95 > 50ms. Ignores:
 * - the first 3 interactions after startup
 * - any interaction while document.hidden is true
 * - any interaction while diagnostics recording is armed
 */
export function recordInteractionFrameSamples(samples: number[]): boolean {
  if (samples.length === 0 || sessionAdaptiveReduced) return sessionAdaptiveReduced;
  if (typeof document !== 'undefined' && document.hidden) return sessionAdaptiveReduced;
  if (diagnosticsSink !== null) return sessionAdaptiveReduced;

  if (adaptiveStartupIgnored < ADAPTIVE_STARTUP_IGNORE_COUNT) {
    adaptiveStartupIgnored += 1;
    return sessionAdaptiveReduced;
  }

  const interactionP95 = p95(samples);
  if (interactionP95 > 50) adaptiveSlowCount += 1;
  adaptiveWindow.push(interactionP95);
  if (adaptiveWindow.length > 5) adaptiveWindow.shift();
  if (adaptiveWindow.length === 5 && adaptiveWindow.every((v) => v > 50)) {
    sessionAdaptiveReduced = true;
    adaptiveReason = `5 consecutive p95 > 50ms (${adaptiveWindow.map((n) => n.toFixed(0)).join(',')})`;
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
  adaptiveReason = null;
  adaptiveSlowCount = 0;
  adaptiveStartupIgnored = 0;
  adaptiveToastShown = false;
  adaptiveWindow = [];
  currentFrames = [];
  lastRafTs = 0;
  slowMo3xEnabled = false;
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

function cleanupEntry(el: HTMLElement, anim?: Animation, removed = false): void {
  const rec = activeAnims.get(el);
  if (!rec) return;
  if (anim && rec.anim !== anim) return;
  activeAnims.delete(el);
  el.style.willChange = rec.prevWillChange;
  notifyDiagnosticAnimFinish(rec.diagId, el, removed);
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
  framesOverride?: Keyframe[];
  visibleSpanOverride?: number;
  /** Stable diagnostic path name (e.g. "popover:goal", "sheet:task-edit") */
  path?: string;
  onDone?: () => void;
}

/**
 * HOTFIX N+32 H1: Exits ALWAYS play the exact matching enter keyframes in reverse
 * with a symmetric ease-in-out curve (visible span >= 0.55, zero overshoot).
 */
function buildPresetFrames(
  preset: MotionPreset,
  phase: 'enter' | 'exit',
  opts: MotionKitOptions
): { frames: Keyframe[]; duration: number; easing: string } {
  const scale = opts.fromScale ?? (preset === 'fadeScale' ? 0.92 : 0.96);
  const shiftEnter = opts.direction === 'left' ? '-6%' : '6%';
  let enterFrames: Keyframe[];
  let enterDuration: number;
  let exitDuration: number;
  let springKey: SpringPresetKey;

  switch (preset) {
    case 'fadeRise':
      enterFrames = [
        { opacity: 0, transform: 'translate3d(0, 12px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ];
      enterDuration = MOTION_KIT_TOKENS.rowEnter;
      exitDuration = MOTION_KIT_TOKENS.rowExit;
      springKey = 'card';
      break;
    case 'fadeScale':
      enterFrames = [
        { opacity: 0, transform: `scale(${scale})` },
        { opacity: 1, transform: 'scale(1)' },
      ];
      enterDuration = MOTION_KIT_TOKENS.popoverEnter;
      exitDuration = MOTION_KIT_TOKENS.popoverExit;
      springKey = 'popover';
      break;
    case 'sheetUp':
      enterFrames = [
        { transform: 'translate3d(0, 100%, 0)' },
        { transform: 'translate3d(0, 0, 0)' },
      ];
      enterDuration = MOTION_KIT_TOKENS.sheetEnter;
      exitDuration = MOTION_KIT_TOKENS.sheetExit;
      springKey = 'sheet';
      break;
    case 'slideTab':
      enterFrames = [
        { opacity: 0, transform: `translate3d(${shiftEnter}, 0, 0)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ];
      enterDuration = MOTION_KIT_TOKENS.tabEnter;
      exitDuration = MOTION_KIT_TOKENS.tabExit;
      springKey = 'tab';
      break;
    case 'collapseRow':
    default:
      enterFrames = [
        { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
        { opacity: 1, clipPath: 'inset(0 0 0% 0)' },
      ];
      enterDuration = MOTION_KIT_TOKENS.rowEnter;
      exitDuration = MOTION_KIT_TOKENS.rowExit;
      springKey = 'card';
      break;
  }

  return {
    frames: phase === 'enter' ? enterFrames : [...enterFrames].reverse(),
    duration: phase === 'enter' ? enterDuration : exitDuration,
    easing: phase === 'enter' ? getSpringEasing(springKey) : getExitEasing(),
  };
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

  const diagPath = opts.path || `preset:${preset}`;

  // Mark exit start immediately for the dev/test EXIT-MISSING safety net
  if (isExit) {
    markExitStarted(el);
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
        let reverseSettled = false;
        const settleReverse = (shouldRemove: boolean) => {
          if (reverseSettled) return;
          reverseSettled = true;
          cleanupEntry(el, existing.anim, shouldRemove);
          if (shouldRemove) el.remove();
          prevOnDone?.();
        };
        existing.settleCancel = () => settleReverse(false);
        existing.anim.onfinish = () => settleReverse(existing.removeOnFinish);
        existing.anim.oncancel = () => settleReverse(false);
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
    cleanupEntry(el, existing.anim, false);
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

  // HOTFIX N+32 H3: Reduced motion uses a 220ms opacity-only fade with symmetric ease-in-out
  // (never instant, never ease-out). Slow-mo x3 multiplies it to 660ms when enabled.
  const scaledDuration = scaleMotionDuration(durationMs, isExit ? 'exit' : 'enter');
  const duration =
    mode === 'reduced'
      ? slowMo3xEnabled
        ? Math.round(MOTION_KIT_TOKENS.reducedFade * 3)
        : MOTION_KIT_TOKENS.reducedFade
      : scaledDuration;
  const safeEasing = mode === 'reduced' ? getExitEasing() : opts.easing ?? easing;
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
    const diagId = notifyDiagnosticAnimStart(
      diagPath,
      isExit ? 'close' : 'open',
      el,
      anim,
      durationMs,
      duration,
      safeEasing,
      isExit ? 'reverse' : 'normal',
      opts.visibleSpanOverride
    );
    let settled = false;
    let shouldRemove = Boolean(isExit && opts.remove);
    const finish = (removeNode: boolean) => {
      if (settled) return;
      settled = true;
      cleanupEntry(el, anim, removeNode);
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
      diagId,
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

/**
 * HOTFIX N+32 H6: Defer heavy post-close list updates until the exit animation is
 * >= 60% finished, then execute in scheduler-yielded chunks <= 4ms each while holding
 * the centralScheduler interaction lock until +50ms after the exit ends.
 */
const POST_CLOSE_CHUNK_BUDGET_MS = 4;

function yieldToMainThread(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === 'function') {
    return sched.yield();
  }
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function deferAfterExit(
  exitDurationMs: number,
  tasks: Array<() => void>,
  path = 'post-close'
): Promise<number> {
  const effectiveExitMs =
    getEffectiveAnimationMode() === 'off' ? 0 : Math.max(0, exitDurationMs);
  const pad = MOTION_KIT_TOKENS.animationWindowPadMs;
  const lockMs = effectiveExitMs + pad;

  if (tasks.length === 0) return Promise.resolve(0);

  if (effectiveExitMs === 0) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    startTransition(() => {
      for (const task of tasks) {
        task();
      }
    });
    const elapsed = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    notifyPostCloseWork(path, elapsed);
    return Promise.resolve(elapsed);
  }

  centralScheduler.beginInteraction(lockMs);
  const startDelayMs = Math.round(effectiveExitMs * 0.6);

  return new Promise<number>((resolve) => {
    setTimeout(() => {
      void (async () => {
        let totalMainMs = 0;
        let idx = 0;
        while (idx < tasks.length) {
          const chunkStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
          startTransition(() => {
            while (idx < tasks.length) {
              tasks[idx]();
              idx += 1;
              const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
              if (now - chunkStart >= POST_CLOSE_CHUNK_BUDGET_MS) break;
            }
          });
          totalMainMs += Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - chunkStart);
          if (idx < tasks.length) {
            await yieldToMainThread();
          }
        }
        notifyPostCloseWork(path, totalMainMs);
        const remainingToLockEnd = Math.max(0, effectiveExitMs - startDelayMs) + pad;
        centralScheduler.endInteraction(remainingToLockEnd);
        resolve(totalMainMs);
      })();
    }, startDelayMs);
  });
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
  return runKitAnimation(
    el,
    preset,
    opts.framesOverride ?? spec.frames,
    opts.duration ?? spec.duration,
    opts.easing ?? spec.easing,
    opts,
    false
  );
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
      opts.framesOverride ?? spec.frames,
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

export type PresenceState = 'entering' | 'present' | 'exiting';

export interface UsePresenceOptions extends MotionKitOptions {
  onExitComplete?: () => void;
}

export interface UsePresenceResult<T extends HTMLElement = HTMLDivElement> {
  mounted: boolean;
  state: PresenceState;
  ref: React.RefObject<T | null>;
}

/**
 * Shared Presence Hold hook (HOTFIX N+31):
 * - Keeps `mounted === true` while the exit animation plays in the DOM.
 * - Starts enter/exit synchronously in `useLayoutEffect` with `fill: "both"`.
 * - Marks exiting nodes `inert`, `aria-hidden="true"`, and `pointer-events: none`.
 * - Re-entering mid-exit reverses smoothly from live progress on the SAME element.
 * - Unmounts strictly on finish OR cancel; never delays state/data commits.
 */
export function usePresence<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  preset: MotionPreset = 'fadeRise',
  opts: UsePresenceOptions = {}
): UsePresenceResult<T> {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<PresenceState>(open ? 'entering' : 'exiting');
  const elRef = useRef<T | null>(null);
  const prevOpenRef = useRef(open);
  const tokenRef = useRef(0);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useLayoutEffect(() => {
    const el = elRef.current;
    const mode = getEffectiveAnimationMode();

    if (open) {
      tokenRef.current += 1;
      if (!mounted) {
        prevOpenRef.current = true;
        setState('entering');
        setMounted(true);
        return;
      }
      if (!el) return;
      el.removeAttribute('inert');
      el.removeAttribute('aria-hidden');
      el.style.pointerEvents = '';
      if (mode === 'off') {
        setState('present');
        prevOpenRef.current = true;
        return;
      }
      const token = tokenRef.current;
      setState('entering');
      const curOpts = optsRef.current;
      enter(el, preset, {
        ...curOpts,
        onDone: () => {
          curOpts.onDone?.();
          if (tokenRef.current === token) {
            setState('present');
          }
        },
      });
      prevOpenRef.current = true;
      return;
    }

    if (!mounted) {
      prevOpenRef.current = false;
      return;
    }

    if (!el || mode === 'off') {
      prevOpenRef.current = false;
      setMounted(false);
      optsRef.current.onExitComplete?.();
      return;
    }

    if (!prevOpenRef.current) return;
    prevOpenRef.current = false;
    const token = ++tokenRef.current;
    el.setAttribute('inert', '');
    el.setAttribute('aria-hidden', 'true');
    el.style.pointerEvents = 'none';
    setState('exiting');
    markExitStarted(el);
    const curOpts = optsRef.current;
    void exit(el, preset, {
      duration: curOpts.duration,
      easing: curOpts.easing,
      direction: curOpts.direction,
      origin: curOpts.origin,
      fromScale: curOpts.fromScale,
      delay: curOpts.delay,
      path: curOpts.path,
    }).then(() => {
      if (tokenRef.current === token) {
        setMounted(false);
        optsRef.current.onExitComplete?.();
      }
    });
  }, [open, mounted, preset]);

  useEffect(() => {
    const node = elRef.current;
    return () => {
      if (node && !prevOpenRef.current) {
        cancelAll(node);
      }
    };
  }, []);

  return { mounted, state, ref: elRef };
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

export {
  resolveMotionDuration,
  resolveMotionEasing,
  MOTION_TOKENS,
  closingRegistry,
  registerClosing,
  finishClosing,
  isAnyClosing,
  isClosingId,
  getActiveClosingCount,
  queuePostCloseWork,
  flushClosingQueue,
  registerOpenPopover,
  unregisterOpenPopover,
  requestClosePopoversWithin,
  resetClosingRegistryForTest,
};
