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

class CentralScheduler {
  private tasks = new Map<string, ScheduledTask>();
  private bound = false;
  private isPaused = false;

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
          try {
            task.fn();
          } catch {
            // Individual task errors must not stop other scheduled jobs
          }
        }
        task.handle = setInterval(() => {
          try {
            task.fn();
          } catch {
            // Keep scheduler resilient
          }
        }, task.intervalMs);
      }
    }
  }

  /**
   * Register a recurring task. Returns an unsubscribe function.
   * When the page is hidden, no underlying timer handle is allocated.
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
        try {
          task.fn();
        } catch {
          // Keep scheduler resilient
        }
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
    if (this.bound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.bound = false;
    }
    this.isPaused = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }
}

export const centralScheduler = new CentralScheduler();
