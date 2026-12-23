import { ActiveTab } from '../types';

const prefetched = new Set<string>();

export const tabImporters = {
  medications: () =>
    import('../components/medications/MedicationManager').then(m => ({
      default: m.MedicationManager,
    })),
  habits: () =>
    import('../components/habits/HabitTracker').then(m => ({
      default: m.HabitTracker,
    })),
  goals: () =>
    import('../components/goals/GoalsManager').then(m => ({
      default: m.GoalsManager,
    })),
  bills: () =>
    import('../components/bills/BillsManager').then(m => ({
      default: m.BillsManager,
    })),
  analytics: () =>
    import('../components/analytics/AnalyticsView').then(m => ({
      default: m.AnalyticsView,
    })),
  quotes: () =>
    import('../components/quotes/QuotesManager').then(m => ({
      default: m.QuotesManager,
    })),
  tags: () =>
    import('../components/tags/TagsManager').then(m => ({
      default: m.TagsManager,
    })),
  eisenhower: () =>
    import('../components/tasks/EisenhowerGoogleBoard').then(m => ({
      default: m.EisenhowerGoogleBoard,
    })),
  settings: () =>
    import('../components/settings/SettingsManager').then(m => ({
      default: m.SettingsManager,
    })),
  focus: () =>
    import('../components/focus/FocusPage').then(m => ({
      default: m.FocusPage,
    })),
} as const;

export type PrefetchableKey = keyof typeof tabImporters;

export function prefetchChunk(key: PrefetchableKey): void {
  if (prefetched.has(key)) return;
  prefetched.add(key);
  try {
    void tabImporters[key]().catch(() => {
      prefetched.delete(key);
    });
  } catch {
    prefetched.delete(key);
  }
}

export function prefetchTab(tab: ActiveTab | string): void {
  if (tab in tabImporters) {
    prefetchChunk(tab as PrefetchableKey);
  }
}

/**
 * Quietly warms primary tab bundles once the main thread is idle after startup
 * so the very first tap on Habits, Meds, Bills, Goals, or Eisenhower feels instant.
 */
export function scheduleIdleTabPrefetch(): () => void {
  if (typeof window === 'undefined') return () => {};

  const order: PrefetchableKey[] = [
    'habits',
    'medications',
    'bills',
    'goals',
    'eisenhower',
    'analytics',
    'quotes',
    'tags',
  ];

  let cancelled = false;
  let idleHandle: number | null = null;
  let timerHandle: number | null = null;

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  let idx = 0;
  const step = () => {
    if (cancelled || idx >= order.length) return;
    prefetchChunk(order[idx]);
    idx += 1;
    if (idx >= order.length) return;
    if (typeof win.requestIdleCallback === 'function') {
      idleHandle = win.requestIdleCallback(step, { timeout: 1500 });
    } else {
      timerHandle = window.setTimeout(step, 350);
    }
  };

  timerHandle = window.setTimeout(() => {
    if (cancelled) return;
    if (typeof win.requestIdleCallback === 'function') {
      idleHandle = win.requestIdleCallback(step, { timeout: 1500 });
    } else {
      step();
    }
  }, 500);

  return () => {
    cancelled = true;
    if (timerHandle !== null) window.clearTimeout(timerHandle);
    if (idleHandle !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleHandle);
    }
  };
}
