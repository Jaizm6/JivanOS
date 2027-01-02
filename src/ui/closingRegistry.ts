import { startTransition } from 'react';
import { centralScheduler } from '../utils/centralScheduler';

interface ActiveCloseEntry {
  id: string;
  path: string;
  durationMs: number;
  startedAt: number;
  endsAt: number;
}

interface QueuedWorkItem {
  key?: string;
  path: string;
  fn: () => void;
}

const POST_CLOSE_CHUNK_BUDGET_MS = 4;
const DEFAULT_FLUSH_FACTOR = 0.7;

const activeCloses = new Map<string, ActiveCloseEntry>();
const queuedWork: QueuedWorkItem[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lockHeld = false;
let flushing = false;
let postCloseListener: ((path: string, workMs: number) => void) | null = null;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function setClosingRegistryTelemetrySink(
  sink: ((path: string, workMs: number) => void) | null
): void {
  postCloseListener = sink;
}

function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === 'function') {
    return sched.yield();
  }
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function releaseLockIfIdle(): void {
  if (lockHeld && activeCloses.size === 0 && !flushing) {
    lockHeld = false;
    centralScheduler.endInteraction(50);
  }
}

function scheduleFlushAtSeventyPercent(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queuedWork.length === 0 || activeCloses.size === 0) return;
  const now = nowMs();
  let maxDelayMs = 0;
  for (const entry of activeCloses.values()) {
    const targetAt = entry.startedAt + Math.round(entry.durationMs * DEFAULT_FLUSH_FACTOR);
    const rem = Math.max(0, targetAt - now);
    if (rem > maxDelayMs) maxDelayMs = rem;
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushClosingQueue();
  }, maxDelayMs);
}

/**
 * Flush all queued list-level post-close updates ONCE inside `startTransition`,
 * chunked to <= 4ms per slice so closing frames remain uninterrupted.
 */
export function flushClosingQueue(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queuedWork.length === 0) {
    releaseLockIfIdle();
    return;
  }
  const batch = queuedWork.splice(0, queuedWork.length);
  const firstPath = batch[0]?.path || 'post-close';
  flushing = true;

  const runChunk = (startIdx: number, accMs: number) => {
    let idx = startIdx;
    let totalMs = accMs;
    const chunkStart = nowMs();
    startTransition(() => {
      while (idx < batch.length) {
        try {
          batch[idx].fn();
        } catch {
          // Never let one queued update break remaining list updates
        }
        idx += 1;
        if (idx < batch.length && nowMs() - chunkStart >= POST_CLOSE_CHUNK_BUDGET_MS) {
          break;
        }
      }
    });
    totalMs += Math.max(0, nowMs() - chunkStart);

    if (idx < batch.length) {
      void yieldToMain().then(() => runChunk(idx, totalMs));
      return;
    }

    flushing = false;
    postCloseListener?.(firstPath, totalMs);
    releaseLockIfIdle();
  };

  runChunk(0, 0);
}

/**
 * Mark an expandable card, section, row, or popover as currently closing.
 * Holds scheduler background work while closing frames run.
 */
export function registerClosing(id: string, durationMs: number, path = 'card:section'): void {
  const safeDur = Math.max(0, durationMs);
  const now = nowMs();
  activeCloses.set(id, {
    id,
    path,
    durationMs: safeDur,
    startedAt: now,
    endsAt: now + safeDur,
  });
  if (!lockHeld) {
    lockHeld = true;
    centralScheduler.beginInteraction(safeDur + 50);
  }
  if (queuedWork.length > 0) {
    scheduleFlushAtSeventyPercent();
  }
}

/**
 * Mark a closing transition as finished/cancelled. Flushes any remaining
 * queued list work once the registry empties.
 */
export function finishClosing(id: string): void {
  const existed = activeCloses.delete(id);
  if (!existed && activeCloses.size > 0) return;
  if (activeCloses.size === 0) {
    flushClosingQueue();
  } else if (queuedWork.length > 0) {
    scheduleFlushAtSeventyPercent();
  }
}

export function isAnyClosing(): boolean {
  return activeCloses.size > 0;
}

export function isClosingId(id: string): boolean {
  return activeCloses.has(id);
}

export function getActiveClosingCount(): number {
  return activeCloses.size;
}

/**
 * Queue list-level layout work (re-sort, re-filter, badge counts, virtualization
 * re-measure, persistence flush, or card-internal dropdown commits) while any
 * section is closing. Flushes ONCE at transition end or 70% of close duration.
 */
export function queuePostCloseWork(
  fn: () => void,
  opts: { key?: string; path?: string; immediateIfIdle?: boolean } = {}
): void {
  const path = opts.path || 'post-close';
  if (activeCloses.size === 0 && opts.immediateIfIdle !== false) {
    startTransition(() => {
      fn();
    });
    return;
  }

  if (opts.key) {
    const existingIdx = queuedWork.findIndex((item) => item.key === opts.key);
    if (existingIdx !== -1) {
      queuedWork[existingIdx] = { key: opts.key, path, fn };
    } else {
      queuedWork.push({ key: opts.key, path, fn });
    }
  } else {
    queuedWork.push({ path, fn });
  }

  if (activeCloses.size > 0) {
    scheduleFlushAtSeventyPercent();
  }
}

interface OpenPopoverEntry {
  id: string;
  getAnchorEl: () => HTMLElement | null;
  closeFn: () => void;
}

const openPopovers = new Map<string, OpenPopoverEntry>();

export function registerOpenPopover(
  id: string,
  getAnchorEl: () => HTMLElement | null,
  closeFn: () => void
): void {
  openPopovers.set(id, { id, getAnchorEl, closeFn });
}

export function unregisterOpenPopover(id: string): void {
  openPopovers.delete(id);
}

/**
 * Notify any open AnchoredPopover whose trigger sits inside `container` to start
 * its exit animation BEFORE its ancestor card marks itself `inert` and collapses.
 */
export function requestClosePopoversWithin(container: Element | null | undefined): number {
  if (!container || openPopovers.size === 0) return 0;
  let closed = 0;
  const entries = Array.from(openPopovers.values());
  for (const entry of entries) {
    const anchor = entry.getAnchorEl();
    if (anchor && (container === anchor || container.contains(anchor))) {
      try {
        entry.closeFn();
        closed += 1;
      } catch {
        // Never block card collapse if popover cleanup fails
      }
    }
  }
  return closed;
}

export function resetClosingRegistryForTest(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  activeCloses.clear();
  openPopovers.clear();
  queuedWork.length = 0;
  flushing = false;
  if (lockHeld) {
    lockHeld = false;
    centralScheduler.endInteraction(0);
  }
}

export const closingRegistry = {
  register: registerClosing,
  finish: finishClosing,
  isAnyClosing,
  isClosing: isClosingId,
  getActiveCount: getActiveClosingCount,
  queue: queuePostCloseWork,
  flush: flushClosingQueue,
  registerOpenPopover,
  unregisterOpenPopover,
  requestClosePopoversWithin,
  resetForTest: resetClosingRegistryForTest,
};
