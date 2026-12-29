/**
 * Dev-only performance metrics collector (HOTFIX N+22).
 * All recording and subscriptions become instant no-ops in production builds.
 */

export interface DevPerfSnapshot {
  lastSearchMs: number;
  lastSaveMs: number;
  lastSaveBytes: number;
  renderCount: number;
}

type Listener = (snap: DevPerfSnapshot) => void;

const state: DevPerfSnapshot = {
  lastSearchMs: 0,
  lastSaveMs: 0,
  lastSaveBytes: 0,
  renderCount: 0,
};

const listeners = new Set<Listener>();

function emit(): void {
  if (!import.meta.env.DEV) return;
  const snap = { ...state };
  for (const fn of listeners) {
    fn(snap);
  }
}

export function recordDevSearchMs(ms: number): void {
  if (!import.meta.env.DEV) return;
  state.lastSearchMs = Number(ms.toFixed(2));
  emit();
}

export function recordDevSaveMetric(ms: number, bytes: number): void {
  if (!import.meta.env.DEV) return;
  state.lastSaveMs = Number(ms.toFixed(2));
  state.lastSaveBytes = bytes;
  emit();
}

export function recordDevRender(): void {
  if (!import.meta.env.DEV) return;
  state.renderCount += 1;
}

export function getDevPerfSnapshot(): DevPerfSnapshot {
  return { ...state };
}

export function subscribeDevPerf(listener: Listener): () => void {
  if (!import.meta.env.DEV) return () => {};
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}
