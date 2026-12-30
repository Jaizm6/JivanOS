/**
 * Central idle-pausing scheduler (HOTFIX N+22).
 *
 * Routes recurring app timers through one registry that automatically clears
 * all underlying browser timers when `document.visibilityState === 'hidden'`
 * and resumes them when the document becomes visible again.
 *
 * Notifications, alarms, and reminder scheduling are intentionally untouched.
 */

type ScheduledTask = {
  id: string;
  intervalMs: number;
  fn: () => void;
  runOnResume: boolean;
  handle: ReturnType<typeof setInterval> | null;
};

type GlobalInteractionState = typeof globalThis & {
  __jivanosInteractionUntil?: number;
};

export const INTERACTION_COOLDOWN_MS = 200;

class CentralScheduler {
  private tasks = new Map<string, ScheduledTask>();
  private deferredCallbacks = new Set<() => void>();
  private bound = false;
  private isPaused = false;
  private interactionActiveCount = 0;
  private interactionUntil = 0;
  private cooldownHandle: ReturnType<typeof setTimeout> | null = null;

  private ensureBound(): void {
    if (this.bound || typeof document === 'undefined') return;
    this.bound = true;
    this.isPaused = document.visibilityState === 'hidden';
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      this.pauseAll();
    } else {
      this.resumeAll();
    }
  };

  private setGlobalInteractionUntil(ts: number): void {
    this.interactionUntil = ts;
    (globalThis as GlobalInteractionState).__jivanosInteractionUntil = ts;
  }

  private flushDeferred(): void {
    if (this.deferredCallbacks.size === 0) return;
    const queued = Array.from(this.deferredCallbacks);
    this.deferredCallbacks.clear();
    for (const cb of queued) {
      try {
        cb();
      } catch {
        // Individual deferred errors must not block remaining flushes
      }
    }
  }

  /**
   * Mark an interaction (e.g. dropdown open/close) in progress.
   * Recurring scheduler ticks, index rebuilds, and persistence flushes pause
   * until `endInteraction` plus `cooldownMs` (default 200 ms).
   */
  beginInteraction(cooldownMs: number = INTERACTION_COOLDOWN_MS): void {
    this.interactionActiveCount += 1;
    if (this.cooldownHandle !== null) {
      clearTimeout(this.cooldownHandle);
      this.cooldownHandle = null;
    }
    this.setGlobalInteractionUntil(Date.now() + Math.max(cooldownMs, INTERACTION_COOLDOWN_MS) + 1000);
  }

  /**
   * End an interaction and schedule deferred callbacks to flush right after cooldown.
   */
  endInteraction(cooldownMs: number = INTERACTION_COOLDOWN_MS): void {
    this.interactionActiveCount = Math.max(0, this.interactionActiveCount - 1);
    if (this.interactionActiveCount > 0) return;
    if (this.cooldownHandle !== null) {
      clearTimeout(this.cooldownHandle);
    }
    this.setGlobalInteractionUntil(Date.now() + cooldownMs);
    this.cooldownHandle = setTimeout(() => {
      this.cooldownHandle = null;
      this.setGlobalInteractionUntil(0);
      this.flushDeferred();
    }, cooldownMs);
  }

  isInteractionInProgress(): boolean {
    return this.interactionActiveCount > 0 || Date.now() < this.interactionUntil;
  }

  /** Runs `fn` immediately when idle, or defers it until after the active interaction cooldown. */
  deferDuringInteraction(fn: () => void): void {
    if (!this.isInteractionInProgress()) {
      fn();
      return;
    }
    this.deferredCallbacks.add(fn);
  }

  pauseAll(): void {
    this.isPaused = true;
    for (const task of this.tasks.values()) {
      if (task.handle !== null) {
        clearInterval(task.handle);
        task.handle = null;
      }
    }
  }

  resumeAll(): void {
    this.isPaused = false;
    for (const task of this.tasks.values()) {
      if (task.handle === null) {
        if (task.runOnResume) {
          this.deferDuringInteraction(() => {
            try {
              task.fn();
            } catch {
              // Individual task errors must not stop other scheduled jobs
            }
          });
        }
        task.handle = setInterval(() => {
          this.deferDuringInteraction(() => {
            try {
              task.fn();
            } catch {
              // Keep scheduler resilient
            }
          });
        }, task.intervalMs);
      }
    }
  }

  /**
   * Register a recurring task. Returns an unsubscribe function.
   * When the page is hidden, no underlying timer handle is allocated.
   * During active interactions, firing is deferred until right after the cooldown.
   */
  scheduleInterval(
    id: string,
    fn: () => void,
    intervalMs: number,
    options?: { runOnResume?: boolean }
  ): () => void {
    this.ensureBound();
    this.cancel(id);

    const task: ScheduledTask = {
      id,
      intervalMs,
      fn,
      runOnResume: Boolean(options?.runOnResume),
      handle: null,
    };

    if (!this.isPaused && typeof setInterval === 'function') {
      task.handle = setInterval(() => {
        this.deferDuringInteraction(() => {
          try {
            task.fn();
          } catch {
            // Keep scheduler resilient
          }
        });
      }, intervalMs);
    }

    this.tasks.set(id, task);
    return () => this.cancel(id);
  }

  cancel(id: string): void {
    const existing = this.tasks.get(id);
    if (!existing) return;
    if (existing.handle !== null) {
      clearInterval(existing.handle);
      existing.handle = null;
    }
    this.tasks.delete(id);
  }

  /** Number of currently active underlying browser timer handles (must be 0 when hidden). */
  getActiveTimerCount(): number {
    let count = 0;
    for (const task of this.tasks.values()) {
      if (task.handle !== null) count += 1;
    }
    return count;
  }

  getRegisteredCount(): number {
    return this.tasks.size;
  }

  /** Reset scheduler state (tests only). */
  resetForTest(): void {
    this.pauseAll();
    this.tasks.clear();
    this.deferredCallbacks.clear();
    this.interactionActiveCount = 0;
    if (this.cooldownHandle !== null) {
      clearTimeout(this.cooldownHandle);
      this.cooldownHandle = null;
    }
    this.setGlobalInteractionUntil(0);
    if (this.bound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.bound = false;
    }
    this.isPaused = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }
}

export const centralScheduler = new CentralScheduler();
