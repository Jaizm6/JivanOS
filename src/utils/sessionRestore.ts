/**
 * Tiny session record for immediate shell restoration (HOTFIX N+22)
 * plus idle-sliced chunked parsing helper for staged startup.
 */

export const SESSION_STORAGE_KEY = 'jivanos_session_v1';

export interface SessionSnapshot {
  lastTab?: string;
  scrollByTab?: Record<string, number>;
  updatedAt?: number;
}

export function loadSessionSnapshot(): SessionSnapshot {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SessionSnapshot) : {};
  } catch {
    return {};
  }
}

export function saveSessionSnapshot(patch: Partial<SessionSnapshot>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const prev = loadSessionSnapshot();
    const next: SessionSnapshot = {
      ...prev,
      ...patch,
      scrollByTab: {
        ...(prev.scrollByTab || {}),
        ...(patch.scrollByTab || {}),
      },
      updatedAt: Date.now(),
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Session restore is best-effort and must never break navigation
  }
}

export function scheduleIdleTask(fn: () => void, timeoutMs: number = 120): () => void {
  if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
    const id = (window as any).requestIdleCallback(fn, { timeout: timeoutMs });
    return () => {
      try {
        (window as any).cancelIdleCallback?.(id);
      } catch {
        // ignore cancel error
      }
    };
  }
  const timer = setTimeout(fn, 0);
  return () => clearTimeout(timer);
}

/**
 * Parses persisted collection keys one chunk per idle slice so no single
 * synchronous startup task monopolizes the main thread.
 */
export function parseCollectionsInChunks(
  keys: readonly string[],
  onChunk: (key: string, parsed: unknown) => void
): Promise<{ maxBlockMs: number; keysParsed: number }> {
  const perfNow = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

  return new Promise((resolve) => {
    let idx = 0;
    let maxBlockMs = 0;
    let keysParsed = 0;

    const step = () => {
      if (idx >= keys.length) {
        resolve({ maxBlockMs, keysParsed });
        return;
      }
      const key = keys[idx++];
      const t0 = perfNow();
      try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
        if (raw !== null) {
          onChunk(key, JSON.parse(raw));
          keysParsed += 1;
        }
      } catch {
        // Leave corrupt entries untouched (handled by startup integrity check)
      }
      const elapsed = perfNow() - t0;
      if (elapsed > maxBlockMs) maxBlockMs = elapsed;
      scheduleIdleTask(step, 50);
    };

    scheduleIdleTask(step, 50);
  });
}
