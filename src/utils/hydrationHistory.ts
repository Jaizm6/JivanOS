export const HYDRATION_HISTORY_STORAGE_KEY = 'jivanos_state_v1_hydration_history';

export type HydrationHistoryMap = Record<string, number>;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_HISTORY_DAYS = 730;

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function sanitizeHistory(raw: unknown): HydrationHistoryMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: HydrationHistoryMap = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  for (const [key, value] of entries) {
    if (!DATE_KEY_RE.test(key)) continue;
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num) || num < 0) continue;
    clean[key] = Math.round(num);
  }
  return clean;
}

function pruneOldEntries(history: HydrationHistoryMap): HydrationHistoryMap {
  const keys = Object.keys(history);
  if (keys.length <= MAX_HISTORY_DAYS) return history;
  keys.sort();
  const keep = keys.slice(keys.length - MAX_HISTORY_DAYS);
  const pruned: HydrationHistoryMap = {};
  for (const k of keep) {
    pruned[k] = history[k];
  }
  return pruned;
}

export function loadHydrationHistory(storage?: Pick<Storage, 'getItem'> | null): HydrationHistoryMap {
  const target = storage ?? getSafeStorage();
  if (!target) return {};
  try {
    const raw = target.getItem(HYDRATION_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeHistory(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveHydrationHistory(
  history: HydrationHistoryMap,
  storage?: Pick<Storage, 'setItem'> | null
): HydrationHistoryMap {
  const sanitized = pruneOldEntries(sanitizeHistory(history));
  const target = storage ?? getSafeStorage();
  if (!target) return sanitized;
  try {
    target.setItem(HYDRATION_HISTORY_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or storage errors
  }
  return sanitized;
}

/**
 * Records the real daily water total (ml) for a specific YYYY-MM-DD date.
 * Never invents entries for past days; skips writing 0 if the date has no prior record
 * so untouched days stay unrecorded rather than appearing as logged zeros.
 */
export function recordHydrationDailyTotal(
  dateStr: string,
  totalMl: number,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): HydrationHistoryMap {
  const current = loadHydrationHistory(storage);
  if (!DATE_KEY_RE.test(dateStr)) return current;
  const normalized = Number.isFinite(totalMl) ? Math.max(0, Math.round(totalMl)) : 0;
  if (normalized === 0 && !(dateStr in current)) {
    return current;
  }
  if (current[dateStr] === normalized) {
    return current;
  }
  const next: HydrationHistoryMap = {
    ...current,
    [dateStr]: normalized,
  };
  return saveHydrationHistory(next, storage);
}
