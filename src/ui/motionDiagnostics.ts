import {
  type MotionDiagEvent,
  getAdaptiveGuardState,
  getAnimationModePref,
  getAnimationSpeedPref,
  isSlowMo3xEnabled,
  setMotionDiagnosticsSink,
  setSlowMo3xEnabled,
  supportsLinearEasing,
} from './motion';
import { APP_VERSION } from '../utils/appVersion';
import { getExpandMode } from '../hooks/useOnePieceExpand';
import {
  MAX_DIAG_RECORDS,
  MAX_REPORT_LINES,
  type DiagnosticSuspect,
  type MotionDiagEnv,
  type OpacitySample,
  evaluateMotionSuspects,
  formatMotionDiagnosticsReportFromData,
} from './motionDiagnosticsReport';

export {
  MAX_DIAG_RECORDS,
  MAX_REPORT_LINES,
  type DiagnosticSuspect,
  type MotionDiagEnv,
  type OpacitySample,
  evaluateMotionSuspects,
  formatMotionDiagnosticsReportFromData,
};

declare const __JIVANOS_BUILD_DATE__: string | undefined;

export interface MotionDiagRecord {
  id: number;
  path: string;
  type: 'open' | 'close';
  tCommitMs: number;
  tAnimStartMs: number;
  tFirstFrameMs: number | null;
  tFinishMs: number | null;
  tRemovedMs: number | 'kept' | null;
  configuredDurationMs: number;
  actualDurationMs: number;
  direction: string;
  easingLabel: string;
  visibleSpan: number;
  playState: string;
  sample16ms: OpacitySample | null;
  sample100ms: OpacitySample | null;
  sampleHalfMs: OpacitySample | null;
  startHeightPx?: number;
  bodyHeight16ms: number | null;
  bodyHeight100ms: number | null;
  nextRowDelta16ms: number | null;
  maxFrameMs: number;
  framesOver16: number;
  framesOver33: number;
  framesOver50: number;
  postCloseWorkMs: number;
  tapEventMs: number | null;
  loafMaxMs: number;
  loafFile: string | null;
  loafFn: string | null;
  loafForcedLayoutMs: number;
  // Internal tracking (never printed)
  _t0: number;
  _el: HTMLElement | null;
  _anim: Animation | null;
  _timers: ReturnType<typeof setTimeout>[];
  _frameStartIdx: number;
  _first100MaxMs: number;
}

const MAX_FRAME_LOG = 240;

let armed = false;
let records: MotionDiagRecord[] = [];
const byId = new Map<number, MotionDiagRecord>();
let rafId: number | null = null;
let lastRafTs = 0;
let frameDurations: number[] = [];
let loafObserver: PerformanceObserver | null = null;
let eventObserver: PerformanceObserver | null = null;
let loafSupported = false;
let lastTapDurationMs: number | null = null;
let recentLoaf: { ms: number; file: string | null; fn: string | null; forced: number; ts: number } | null = null;
const changeListeners = new Set<() => void>();

function notifyChange(): void {
  changeListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Never break sibling subscribers
    }
  });
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function extractFilename(url: string): string | null {
  if (!url) return null;
  const parts = url.split(/[\\/]/);
  return parts[parts.length - 1]?.split('?')[0]?.slice(0, 32) || null;
}

function sampleDomOpacity(el: HTMLElement | null): OpacitySample {
  if (!el || typeof document === 'undefined') return { inDom: false, opacity: null };
  const inDom = Boolean(el.isConnected);
  if (!inDom) return { inDom: false, opacity: null };
  try {
    const raw = window.getComputedStyle(el).opacity;
    const val = Number.parseFloat(raw);
    return { inDom: true, opacity: Number.isFinite(val) ? Number(val.toFixed(2)) : null };
  } catch {
    return { inDom: true, opacity: null };
  }
}

function startRafSampler(): void {
  if (rafId !== null || typeof requestAnimationFrame !== 'function') return;
  lastRafTs = 0;
  const tick = (ts: number) => {
    if (!armed) {
      rafId = null;
      return;
    }
    if (lastRafTs > 0) {
      const dt = ts - lastRafTs;
      if (dt > 0 && dt < 2000) {
        frameDurations.push(dt);
        if (frameDurations.length > MAX_FRAME_LOG) frameDurations.shift();
        // Update active records
        for (const rec of records) {
          if (rec.tFinishMs !== null) continue;
          const elapsed = ts - rec._t0;
          if (rec.tFirstFrameMs === null && elapsed >= 0) {
            rec.tFirstFrameMs = Number(elapsed.toFixed(1));
          }
          if (dt > rec.maxFrameMs) rec.maxFrameMs = Number(dt.toFixed(1));
          if (dt > 16.7) rec.framesOver16 += 1;
          if (dt > 33) rec.framesOver33 += 1;
          if (dt > 50) rec.framesOver50 += 1;
          if (elapsed <= 100 && dt > rec._first100MaxMs) {
            rec._first100MaxMs = dt;
          }
        }
      }
    }
    lastRafTs = ts;
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function stopRafSampler(): void {
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
  }
  rafId = null;
  lastRafTs = 0;
}

function startObservers(): void {
  if (typeof PerformanceObserver === 'undefined') {
    loafSupported = false;
    return;
  }
  const supported = PerformanceObserver.supportedEntryTypes;
  loafSupported = Array.isArray(supported) && supported.includes('long-animation-frame');

  if (loafSupported) {
    try {
      loafObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<
          PerformanceEntry & { scripts?: Array<Record<string, unknown>> }
        >) {
          const top = entry.scripts?.[0] ?? {};
          const file = extractFilename(String(top.sourceURL ?? ''));
          const fn = String(top.sourceFunctionName ?? top.invoker ?? '').slice(0, 28) || null;
          const forced = Number(top.forcedStyleAndLayoutDuration ?? 0);
          recentLoaf = { ms: entry.duration, file, fn, forced, ts: nowMs() };
          for (const rec of records) {
            if (rec.tFinishMs !== null && nowMs() - rec._t0 > rec.actualDurationMs + 120) continue;
            if (entry.duration > rec.loafMaxMs) {
              rec.loafMaxMs = Number(entry.duration.toFixed(1));
              rec.loafFile = file;
              rec.loafFn = fn;
              rec.loafForcedLayoutMs = Number(forced.toFixed(1));
            }
          }
        }
      });
      loafObserver.observe({ type: 'long-animation-frame', buffered: false } as PerformanceObserverInit);
    } catch {
      loafSupported = false;
      loafObserver = null;
    }
  }

  if (Array.isArray(supported) && supported.includes('event')) {
    try {
      eventObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'pointerdown' || entry.name === 'click' || entry.name === 'pointerup') {
            lastTapDurationMs = Number(entry.duration.toFixed(1));
          }
        }
      });
      eventObserver.observe({ type: 'event', buffered: false } as PerformanceObserverInit);
    } catch {
      eventObserver = null;
    }
  }
}

function stopObservers(): void {
  try {
    loafObserver?.disconnect();
  } catch {
    // Ignore observer disconnect errors
  }
  loafObserver = null;
  try {
    eventObserver?.disconnect();
  } catch {
    // Ignore observer disconnect errors
  }
  eventObserver = null;
}

function clearPendingTimers(rec: MotionDiagRecord): void {
  for (const id of rec._timers) {
    clearTimeout(id);
  }
  rec._timers = [];
}

function handleAnimStart(event: MotionDiagEvent): void {
  if (!armed) return;
  const t0 = event.tCommit || nowMs();
  let actualDuration = event.actualDurationMs;
  let direction = event.direction;
  let playState = event.playState;

  if (typeof document !== 'undefined' && typeof document.getAnimations === 'function' && event.anim) {
    try {
      const live = document.getAnimations().find((a) => a === event.anim);
      if (live) {
        const timing = live.effect?.getComputedTiming?.();
        if (typeof timing?.duration === 'number' && timing.duration > 0) {
          actualDuration = timing.duration;
        }
        if (timing?.direction) direction = timing.direction;
        playState = live.playState;
      }
    } catch {
      // Ignore getAnimations errors
    }
  }

  const startHeightPx =
    typeof event.startHeightPx === 'number' && event.startHeightPx > 0
      ? Number(event.startHeightPx.toFixed(1))
      : undefined;
  const collapseRoot = event.el?.closest?.('[data-smooth-collapse="true"]') as HTMLElement | null;
  const cardEl = collapseRoot?.parentElement instanceof HTMLElement ? collapseRoot.parentElement : null;
  const nextRowEl = cardEl?.nextElementSibling instanceof HTMLElement ? cardEl.nextElementSibling : null;
  const initialNextTop =
    event.type === 'close' && nextRowEl && typeof nextRowEl.getBoundingClientRect === 'function'
      ? nextRowEl.getBoundingClientRect().top
      : null;

  const rec: MotionDiagRecord = {
    id: event.id,
    path: event.path.slice(0, 28),
    type: event.type,
    tCommitMs: 0,
    tAnimStartMs: Number(Math.max(0, event.tAnimStart - t0).toFixed(1)),
    tFirstFrameMs: null,
    tFinishMs: null,
    tRemovedMs: null,
    configuredDurationMs: Math.round(event.configuredDurationMs),
    actualDurationMs: Math.round(actualDuration),
    direction,
    easingLabel: event.easingLabel,
    visibleSpan: event.visibleSpan,
    playState,
    sample16ms: null,
    sample100ms: null,
    sampleHalfMs: null,
    startHeightPx,
    bodyHeight16ms: null,
    bodyHeight100ms: null,
    nextRowDelta16ms: null,
    maxFrameMs: 0,
    framesOver16: 0,
    framesOver33: 0,
    framesOver50: 0,
    postCloseWorkMs: 0,
    tapEventMs: lastTapDurationMs,
    loafMaxMs: recentLoaf && t0 - recentLoaf.ts < 80 ? Number(recentLoaf.ms.toFixed(1)) : 0,
    loafFile: recentLoaf && t0 - recentLoaf.ts < 80 ? recentLoaf.file : null,
    loafFn: recentLoaf && t0 - recentLoaf.ts < 80 ? recentLoaf.fn : null,
    loafForcedLayoutMs: recentLoaf && t0 - recentLoaf.ts < 80 ? Number(recentLoaf.forced.toFixed(1)) : 0,
    _t0: t0,
    _el: event.el,
    _anim: event.anim,
    _timers: [],
    _frameStartIdx: frameDurations.length,
    _first100MaxMs: 0,
  };

  records.push(rec);
  byId.set(rec.id, rec);
  if (records.length > MAX_DIAG_RECORDS) {
    const dropped = records.shift();
    if (dropped) {
      clearPendingTimers(dropped);
      byId.delete(dropped.id);
    }
  }

  // Schedule lightweight DOM/opacity + close body-height checks ONLY while armed
  if (typeof setTimeout === 'function' && rec._el) {
    const halfMs = Math.max(16, Math.round(rec.actualDurationMs * 0.5));
    const sampleHeightRatio = (): number | null => {
      if (!rec._el || !rec._el.isConnected || !startHeightPx || startHeightPx <= 0) return null;
      try {
        const h = rec._el.getBoundingClientRect().height;
        if (!Number.isFinite(h)) return null;
        return Number(Math.max(0, Math.min(2, h / startHeightPx)).toFixed(2));
      } catch {
        return null;
      }
    };
    const schedule = (delayMs: number, assign: (snap: OpacitySample) => void) => {
      const tid = setTimeout(() => {
        if (!armed) return;
        assign(sampleDomOpacity(rec._el));
      }, delayMs);
      rec._timers.push(tid);
    };
    schedule(16, (s) => {
      rec.sample16ms = s;
      if (rec.type === 'close') {
        rec.bodyHeight16ms = sampleHeightRatio();
        if (initialNextTop !== null && nextRowEl && nextRowEl.isConnected) {
          try {
            rec.nextRowDelta16ms = Number((initialNextTop - nextRowEl.getBoundingClientRect().top).toFixed(1));
          } catch {
            rec.nextRowDelta16ms = null;
          }
        }
      }
    });
    schedule(100, (s) => {
      rec.sample100ms = s;
      if (rec.type === 'close') {
        rec.bodyHeight100ms = sampleHeightRatio();
      }
    });
    schedule(halfMs, (s) => { rec.sampleHalfMs = s; });
  }

  notifyChange();
}

function handleAnimFinish(id: number, el: HTMLElement | null, tFinish: number, removed: boolean): void {
  if (!armed) return;
  const rec = byId.get(id);
  if (!rec) return;
  const elapsed = Number(Math.max(0, tFinish - rec._t0).toFixed(1));
  rec.tFinishMs = elapsed;
  rec.playState = 'finished';
  const nodeGone = removed || (el !== null && !el.isConnected);
  rec.tRemovedMs = nodeGone ? elapsed : 'kept';
  rec._el = null;
  rec._anim = null;
  notifyChange();
}

function handlePostCloseWork(path: string, workMs: number): void {
  if (!armed) return;
  const rounded = Number(Math.max(0, workMs).toFixed(1));
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const rec = records[i];
    if (rec.type === 'close' && (rec.path === path || i === records.length - 1)) {
      rec.postCloseWorkMs = rounded;
      notifyChange();
      return;
    }
  }
}

export function armMotionDiagnostics(enable: boolean): boolean {
  const next = Boolean(enable);
  if (next === armed) return armed;
  armed = next;
  if (armed) {
    startObservers();
    startRafSampler();
    setMotionDiagnosticsSink({
      onAnimStart: handleAnimStart,
      onAnimFinish: handleAnimFinish,
      onPostCloseWork: handlePostCloseWork,
    });
  } else {
    setMotionDiagnosticsSink(null);
    stopRafSampler();
    stopObservers();
    for (const rec of records) {
      clearPendingTimers(rec);
    }
  }
  notifyChange();
  return armed;
}

export function isDiagnosticsRecorderArmed(): boolean {
  return armed;
}

export function setDiagnosticSlowMo3x(enable: boolean): boolean {
  setSlowMo3xEnabled(enable);
  notifyChange();
  return isSlowMo3xEnabled();
}

export function clearMotionDiagnostics(): void {
  for (const rec of records) {
    clearPendingTimers(rec);
  }
  records = [];
  byId.clear();
  frameDurations = [];
  lastTapDurationMs = null;
  recentLoaf = null;
  notifyChange();
}

export function getMotionDiagnosticRecords(): MotionDiagRecord[] {
  return [...records];
}

export function subscribeMotionDiagnostics(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function collectMotionDiagEnv(): MotionDiagEnv {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
  const chromeMatch = ua.match(/(?:Chrome|CriOS|Edg)\/([\d.]+)/);
  const wvMatch = ua.match(/; wv\)/);
  const userAgentShort = chromeMatch
    ? `${wvMatch ? 'WebView' : 'Chrome'}/${chromeMatch[1]}`
    : ua.slice(0, 36);
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as {
    hardwareConcurrency?: number;
    deviceMemory?: number;
  };
  let prefersReduced = false;
  try {
    prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    prefersReduced = false;
  }
  const guard = getAdaptiveGuardState();
  const popoverApi =
    typeof HTMLElement !== 'undefined' &&
    typeof HTMLElement.prototype.showPopover === 'function';
  const cssAnchor =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('anchor-name', '--a') &&
    CSS.supports('position-area', 'block-end');
  const waapi =
    typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.animate === 'function';
  const buildDate =
    typeof __JIVANOS_BUILD_DATE__ !== 'undefined' && __JIVANOS_BUILD_DATE__
      ? __JIVANOS_BUILD_DATE__.slice(0, 10)
      : 'dev';

  return {
    appVersion: APP_VERSION,
    buildDate,
    userAgentShort,
    dpr: typeof window !== 'undefined' ? Number((window.devicePixelRatio || 1).toFixed(2)) : 1,
    cores: nav.hardwareConcurrency ?? 'n/a',
    memoryGb: nav.deviceMemory ?? 'n/a',
    prefersReduced,
    animSetting: getAnimationModePref(),
    speedSetting: getAnimationSpeedPref(),
    slowMo3x: isSlowMo3xEnabled(),
    guardMode: guard.mode,
    guardReason: guard.reason,
    guardSlowCount: guard.slowSampleCount,
    expandMode: getExpandMode(),
    popoverApi,
    cssAnchor,
    linearEasing: supportsLinearEasing(),
    waapi,
    visibilityState: typeof document !== 'undefined' ? document.visibilityState : 'unknown',
    loafSupported:
      loafSupported ||
      (typeof PerformanceObserver !== 'undefined' &&
        Array.isArray(PerformanceObserver.supportedEntryTypes) &&
        PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')),
  };
}

/**
 * Formats the compact <= 45-line monospace report using live environment/records.
 * Strictly zero user text — only path names, numbers, environment caps, and flags.
 */
export function formatMotionDiagnosticsReport(
  env: MotionDiagEnv = collectMotionDiagEnv(),
  items: ReadonlyArray<MotionDiagRecord> = records
): string {
  return formatMotionDiagnosticsReportFromData(env, items);
}
