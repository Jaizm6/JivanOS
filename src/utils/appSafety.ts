/**
 * JivanOS Stability & Data Safety Core (HOTFIX N+25)
 *
 * Reuses existing storage keys and formats without altering user data:
 * - Local sanitized app log (no task titles, note text, or personal data)
 * - Startup crash counter & safe mode (3 consecutive startup crashes)
 * - Startup integrity check with raw <key>_recovery_<timestamp> copies & write-blocking
 * - Storage health (quota-exceeded/write failures, 80% warning, quiet persist request)
 * - Safe Service Worker update prompt bus (never auto-reloads under the user)
 */

export const SAFETY_LOG_STORAGE_KEY = 'jivanos_safety_log_v1';
export const STARTUP_CRASH_COUNT_KEY = 'jivanos_startup_crash_count_v1';
export const SAFE_MODE_STORAGE_KEY = 'jivanos_safe_mode_v1';
export const DAILY_SNAPSHOT_DATE_KEY = 'jivanos_last_daily_snapshot_date_v1';
export const SAFE_MODE_THRESHOLD = 3;
export const STORAGE_QUOTA_WARN_RATIO = 0.8;
const MAX_SAFETY_LOG_ENTRIES = 50;

export interface SafetyLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  code: string;
  message: string;
}

export interface CorruptKeyEntry {
  key: string;
  reason: string;
  recoveryKey: string;
}

export interface StartupIntegrityReport {
  hasCorruption: boolean;
  corruptEntries: CorruptKeyEntry[];
  schemaValid: boolean;
  schemaError?: string;
}

export interface StorageHealthState {
  failedKeys: string[];
  quotaExceeded: boolean;
  lastError: string | null;
  quotaUsageBytes: number | null;
  quotaLimitBytes: number | null;
  quotaRatio: number | null;
  isNearQuota: boolean;
}

export const STATE_ARRAY_KEYS = [
  'jivanos_state_v1_tasks',
  'jivanos_state_v1_schedule',
  'jivanos_state_v1_habits',
  'jivanos_state_v1_routines',
  'jivanos_state_v1_goals',
  'jivanos_state_v1_bills',
  'jivanos_state_v1_meds',
  'jivanos_state_v1_doselogs',
  'jivanos_state_v1_inbox',
  'jivanos_state_v1_tags',
  'jivanos_state_v1_list_groups',
  'jivanos_state_v1_todo_lists',
  'jivanos_state_v1_widgets',
] as const;

export const STATE_OBJECT_KEYS = [
  'jivanos_state_v1_profile',
  'jivanos_state_v1_applock',
  'jivanos_state_v1_hydration',
  'jivanos_state_v1_water_entries',
  'jivanos_state_v1_water_settings',
  'jivanos_state_v1_checkins',
  'jivanos_state_v1_checkin_settings',
] as const;

function sanitizeLogMessage(raw: unknown): string {
  const s = raw instanceof Error ? `${raw.name}: ${raw.message}` : String(raw ?? '');
  // Cap length and strip newlines so logs stay compact and never dump large user payloads
  return s.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 180);
}

export function appendSafetyLog(
  level: SafetyLogEntry['level'],
  code: string,
  message?: unknown
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(SAFETY_LOG_STORAGE_KEY);
    const list: SafetyLogEntry[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    safeList.push({
      ts: new Date().toISOString(),
      level,
      code: String(code).slice(0, 64),
      message: message !== undefined ? sanitizeLogMessage(message) : '',
    });
    const trimmed = safeList.slice(-MAX_SAFETY_LOG_ENTRIES);
    localStorage.setItem(SAFETY_LOG_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Logging must never crash the app or recurse on quota failure
  }
}

export function getSafetyLog(): SafetyLogEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAFETY_LOG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearSafetyLog(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SAFETY_LOG_STORAGE_KEY);
  } catch {
    // ignore
  }
}

let crashListenersBound = false;
export function bindGlobalCrashLogging(): void {
  if (crashListenersBound || typeof window === 'undefined') return;
  crashListenersBound = true;
  window.addEventListener('error', (event) => {
    const code = event?.error?.name || 'window_error';
    appendSafetyLog('error', code, event?.message || event?.error || 'Uncaught window error');
  });
  window.addEventListener('unhandledrejection', (event) => {
    appendSafetyLog('error', 'unhandled_rejection', event?.reason || 'Unhandled promise rejection');
  });
}

// ── Startup crash counter & safe mode ────────────────────────────────────────

export function isSafeModeActive(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(SAFE_MODE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function getSafeModeReason(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(SAFE_MODE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function recordStartupAttempt(): { safeMode: boolean; crashCount: number } {
  if (typeof localStorage === 'undefined') return { safeMode: false, crashCount: 0 };
  try {
    if (localStorage.getItem(SAFE_MODE_STORAGE_KEY)) {
      const count = parseInt(localStorage.getItem(STARTUP_CRASH_COUNT_KEY) || '0', 10) || SAFE_MODE_THRESHOLD;
      return { safeMode: true, crashCount: count };
    }
    const prev = parseInt(localStorage.getItem(STARTUP_CRASH_COUNT_KEY) || '0', 10) || 0;
    const next = prev + 1;
    localStorage.setItem(STARTUP_CRASH_COUNT_KEY, String(next));
    if (next >= SAFE_MODE_THRESHOLD) {
      const reason = `Started in safe mode after ${next} consecutive startup crashes. Sync and background tasks are paused.`;
      localStorage.setItem(SAFE_MODE_STORAGE_KEY, reason);
      appendSafetyLog('warn', 'safe_mode_entered', `count=${next}`);
      return { safeMode: true, crashCount: next };
    }
    return { safeMode: false, crashCount: next };
  } catch (err) {
    appendSafetyLog('warn', 'startup_counter_error', err);
    return { safeMode: false, crashCount: 0 };
  }
}

export function markStartupHealthy(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STARTUP_CRASH_COUNT_KEY, '0');
  } catch (err) {
    appendSafetyLog('warn', 'startup_healthy_write_failed', err);
  }
}

export function exitSafeMode(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SAFE_MODE_STORAGE_KEY);
    localStorage.setItem(STARTUP_CRASH_COUNT_KEY, '0');
    appendSafetyLog('info', 'safe_mode_exited', 'user_confirmed');
  } catch (err) {
    appendSafetyLog('warn', 'safe_mode_exit_failed', err);
  }
}

// ── Startup integrity check & write-blocking ─────────────────────────────────

const blockedCorruptKeys = new Set<string>();
let currentIntegrityReport: StartupIntegrityReport = {
  hasCorruption: false,
  corruptEntries: [],
  schemaValid: true,
};

export function isKeyWriteBlocked(key: string): boolean {
  return blockedCorruptKeys.has(key);
}

export function getStartupIntegrityReport(): StartupIntegrityReport {
  return currentIntegrityReport;
}

export function resetSafetyStateForTest(): void {
  blockedCorruptKeys.clear();
  currentIntegrityReport = {
    hasCorruption: false,
    corruptEntries: [],
    schemaValid: true,
  };
  storageHealth = {
    failedKeys: [],
    quotaExceeded: false,
    lastError: null,
    quotaUsageBytes: null,
    quotaLimitBytes: null,
    quotaRatio: null,
    isNearQuota: false,
  };
  failedWriteKeysSet.clear();
  persistentStorageRequested = false;
  pendingSwRegistration = null;
}

function copyToRecoveryKey(key: string, rawValue: string, timestamp: number): string {
  const recoveryKey = `${key}_recovery_${timestamp}`;
  try {
    localStorage.setItem(recoveryKey, rawValue);
  } catch (err) {
    appendSafetyLog('error', 'recovery_copy_failed', `key=${key} ${sanitizeLogMessage(err)}`);
  }
  return recoveryKey;
}

/**
 * Validates all persisted JivanOS state keys and schema version BEFORE AppContext writes anything.
 * Corrupt keys are NEVER overwritten: raw values are copied to `<key>_recovery_<timestamp>` and
 * the key is blocked from auto-writes until the user explicitly chooses Restore, Export, or Start fresh.
 */
export function runStartupIntegrityCheck(nowMs: number = Date.now()): StartupIntegrityReport {
  blockedCorruptKeys.clear();
  const corruptEntries: CorruptKeyEntry[] = [];
  let schemaValid = true;
  let schemaError: string | undefined;

  if (typeof localStorage === 'undefined') {
    currentIntegrityReport = { hasCorruption: false, corruptEntries: [], schemaValid: true };
    return currentIntegrityReport;
  }

  try {
    const schemaRaw = localStorage.getItem('jivanos_schema_version');
    if (schemaRaw !== null) {
      const parsedVer = Number(schemaRaw);
      if (!Number.isInteger(parsedVer) || parsedVer < 1) {
        schemaValid = false;
        schemaError = `Invalid schema version: ${String(schemaRaw).slice(0, 24)}`;
        copyToRecoveryKey('jivanos_schema_version', schemaRaw, nowMs);
        appendSafetyLog('error', 'schema_version_corrupt', schemaError);
      }
    }
  } catch (err) {
    schemaValid = false;
    schemaError = sanitizeLogMessage(err);
    appendSafetyLog('error', 'schema_version_read_error', err);
  }

  for (const key of STATE_ARRAY_KEYS) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch (err) {
      appendSafetyLog('error', 'integrity_read_error', `key=${key} ${sanitizeLogMessage(err)}`);
      continue;
    }
    if (raw === null) continue;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        const recoveryKey = copyToRecoveryKey(key, raw, nowMs);
        blockedCorruptKeys.add(key);
        corruptEntries.push({ key, reason: 'Expected JSON array', recoveryKey });
        appendSafetyLog('error', 'integrity_invalid_shape', `key=${key}`);
      }
    } catch {
      const recoveryKey = copyToRecoveryKey(key, raw, nowMs);
      blockedCorruptKeys.add(key);
      corruptEntries.push({ key, reason: 'Invalid JSON syntax', recoveryKey });
      appendSafetyLog('error', 'integrity_parse_error', `key=${key}`);
    }
  }

  for (const key of STATE_OBJECT_KEYS) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch (err) {
      appendSafetyLog('error', 'integrity_read_error', `key=${key} ${sanitizeLogMessage(err)}`);
      continue;
    }
    if (raw === null) continue;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const recoveryKey = copyToRecoveryKey(key, raw, nowMs);
        blockedCorruptKeys.add(key);
        corruptEntries.push({ key, reason: 'Expected JSON object', recoveryKey });
        appendSafetyLog('error', 'integrity_invalid_shape', `key=${key}`);
      }
    } catch {
      const recoveryKey = copyToRecoveryKey(key, raw, nowMs);
      blockedCorruptKeys.add(key);
      corruptEntries.push({ key, reason: 'Invalid JSON syntax', recoveryKey });
      appendSafetyLog('error', 'integrity_parse_error', `key=${key}`);
    }
  }

  currentIntegrityReport = {
    hasCorruption: corruptEntries.length > 0 || !schemaValid,
    corruptEntries,
    schemaValid,
    schemaError,
  };
  return currentIntegrityReport;
}

export function startFreshPreservingRecoveryCopies(): void {
  if (typeof localStorage === 'undefined') return;
  for (const entry of currentIntegrityReport.corruptEntries) {
    try {
      // Only remove the broken active key; keep <key>_recovery_<timestamp> intact!
      localStorage.removeItem(entry.key);
    } catch (err) {
      appendSafetyLog('error', 'start_fresh_remove_failed', err);
    }
  }
  blockedCorruptKeys.clear();
  currentIntegrityReport = {
    hasCorruption: false,
    corruptEntries: [],
    schemaValid: true,
  };
  appendSafetyLog('info', 'integrity_start_fresh', 'recovery_copies_preserved');
}

export function clearIntegrityBannerAfterRestore(): void {
  blockedCorruptKeys.clear();
  currentIntegrityReport = {
    hasCorruption: false,
    corruptEntries: [],
    schemaValid: true,
  };
  appendSafetyLog('info', 'integrity_restored_from_backup', 'ok');
}

export function buildRecoverableExportJson(): string {
  const data: Record<string, string> = {};
  const recoveryCopies: Record<string, string> = {};
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('jivanos_')) continue;
      if (/api_?key|token|passphrase|password|secret/i.test(k)) continue;
      const val = localStorage.getItem(k);
      if (val === null) continue;
      if (k.includes('_recovery_')) {
        recoveryCopies[k] = val;
      } else {
        data[k] = val;
      }
    }
  }
  return JSON.stringify(
    {
      format: 'jivanos-recovery-export-v1',
      exportedAt: new Date().toISOString(),
      corruptKeys: currentIntegrityReport.corruptEntries,
      data,
      recoveryCopies,
    },
    null,
    2
  );
}

export function downloadRecoverableData(now: Date = new Date()): boolean {
  try {
    const json = buildRecoverableExportJson();
    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
      return false;
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const filename = `JivanOS-recovery-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore revoke error
      }
    }, 1000);
    return true;
  } catch (err) {
    appendSafetyLog('error', 'recovery_export_failed', err);
    return false;
  }
}

// ── Storage health & quota monitoring ────────────────────────────────────────

const failedWriteKeysSet = new Set<string>();
const healthListeners = new Set<(state: StorageHealthState) => void>();
let storageHealth: StorageHealthState = {
  failedKeys: [],
  quotaExceeded: false,
  lastError: null,
  quotaUsageBytes: null,
  quotaLimitBytes: null,
  quotaRatio: null,
  isNearQuota: false,
};

function emitStorageHealth(): void {
  const snapshot: StorageHealthState = {
    ...storageHealth,
    failedKeys: Array.from(failedWriteKeysSet),
  };
  for (const listener of healthListeners) {
    try {
      listener(snapshot);
    } catch {
      // listener errors must not break persistence
    }
  }
}

export function subscribeStorageHealth(listener: (state: StorageHealthState) => void): () => void {
  healthListeners.add(listener);
  listener({ ...storageHealth, failedKeys: Array.from(failedWriteKeysSet) });
  return () => {
    healthListeners.delete(listener);
  };
}

export function getStorageHealthState(): StorageHealthState {
  return { ...storageHealth, failedKeys: Array.from(failedWriteKeysSet) };
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota|storage\s*full/i.test(String(e.message || ''))
  );
}

export function reportStorageWriteFailure(key: string, err: unknown): void {
  const quota = isQuotaExceededError(err);
  failedWriteKeysSet.add(key);
  storageHealth = {
    ...storageHealth,
    failedKeys: Array.from(failedWriteKeysSet),
    quotaExceeded: storageHealth.quotaExceeded || quota,
    lastError: quota
      ? 'Device storage is full. Your latest edits are kept in memory — export a backup or free space, then retry.'
      : 'Could not save changes to device storage. Your edits are kept in memory — please retry.',
  };
  appendSafetyLog('error', quota ? 'storage_quota_exceeded' : 'storage_write_failed', `key=${key}`);
  emitStorageHealth();
}

export function clearStorageWriteFailure(key: string): void {
  if (!failedWriteKeysSet.has(key)) return;
  failedWriteKeysSet.delete(key);
  if (failedWriteKeysSet.size === 0) {
    storageHealth = {
      ...storageHealth,
      failedKeys: [],
      quotaExceeded: false,
      lastError: null,
    };
  } else {
    storageHealth = {
      ...storageHealth,
      failedKeys: Array.from(failedWriteKeysSet),
    };
  }
  emitStorageHealth();
}

export async function checkStorageQuota(): Promise<StorageHealthState> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== 'function'
  ) {
    return getStorageHealthState();
  }
  try {
    const est = await navigator.storage.estimate();
    const usage = typeof est?.usage === 'number' ? est.usage : null;
    const quota = typeof est?.quota === 'number' && est.quota > 0 ? est.quota : null;
    const ratio = usage !== null && quota !== null ? usage / quota : null;
    const isNearQuota = ratio !== null && ratio >= STORAGE_QUOTA_WARN_RATIO;
    storageHealth = {
      ...storageHealth,
      quotaUsageBytes: usage,
      quotaLimitBytes: quota,
      quotaRatio: ratio,
      isNearQuota,
    };
    if (isNearQuota) {
      appendSafetyLog('warn', 'storage_near_quota', `ratio=${(ratio! * 100).toFixed(1)}%`);
    }
    emitStorageHealth();
  } catch (err) {
    appendSafetyLog('warn', 'storage_estimate_failed', err);
  }
  return getStorageHealthState();
}

let persistentStorageRequested = false;
export async function requestPersistentStorageOnce(): Promise<boolean> {
  if (persistentStorageRequested) return false;
  persistentStorageRequested = true;
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.persist !== 'function'
  ) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch (err) {
    appendSafetyLog('info', 'storage_persist_unavailable', err);
    return false;
  }
}

// ── Safe Service Worker update prompt bus ────────────────────────────────────

type SwUpdateListener = (waiting: ServiceWorkerRegistration | null) => void;
let pendingSwRegistration: ServiceWorkerRegistration | null = null;
const swUpdateListeners = new Set<SwUpdateListener>();

export function setPendingSwUpdate(registration: ServiceWorkerRegistration | null): void {
  pendingSwRegistration = registration;
  for (const listener of swUpdateListeners) {
    try {
      listener(registration);
    } catch {
      // ignore listener errors
    }
  }
}

export function getPendingSwUpdate(): ServiceWorkerRegistration | null {
  return pendingSwRegistration;
}

export function subscribeSwUpdate(listener: SwUpdateListener): () => void {
  swUpdateListeners.add(listener);
  listener(pendingSwRegistration);
  return () => {
    swUpdateListeners.delete(listener);
  };
}

export function applyPendingSwUpdate(flushBeforeReload?: () => void): boolean {
  const waiting = pendingSwRegistration?.waiting;
  if (!waiting) return false;
  try {
    if (flushBeforeReload) {
      flushBeforeReload();
    }
  } catch (err) {
    appendSafetyLog('error', 'sw_update_flush_failed', err);
  }
  try {
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  } catch (err) {
    appendSafetyLog('error', 'sw_skip_waiting_failed', err);
    return false;
  }
}

export async function checkForAppUpdate(): Promise<'update-available' | 'up-to-date' | 'unsupported' | 'error'> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return 'unsupported';
    await reg.update();
    if (reg.waiting) {
      setPendingSwUpdate(reg);
      return 'update-available';
    }
    return 'up-to-date';
  } catch (err) {
    appendSafetyLog('warn', 'sw_update_check_failed', err);
    return 'error';
  }
}
