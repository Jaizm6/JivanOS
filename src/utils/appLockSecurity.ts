import { AppLockConfig } from '../types';
import {
  constantTimeEqual,
  hashPin,
  PIN_PBKDF2_ITERATIONS,
  verifyPinHash,
} from './crypto';

export const APP_LOCK_STORAGE_KEY = 'jivanos_state_v1_applock';
export const APP_LOCK_THROTTLE_STORAGE_KEY = 'jivanos_state_v1_applock_throttle';

export const MAX_ATTEMPTS_BEFORE_LOCKOUT = 5;
export const BASE_LOCKOUT_MS = 30_000;
export const MAX_LOCKOUT_MS = 15 * 60_000;

export const APP_LOCK_HONEST_LABEL = 'PIN protected (stored hashed on this device)';
export const APP_LOCK_HONEST_NOTE =
  'This lock hides the app screen. It does not encrypt local data stored on this device.';

export interface AppLockThrottleState {
  failedAttempts: number;
  lockoutStage: number;
  lockedUntil: number;
}

export interface PinVerificationResult {
  ok: boolean;
  throttled: boolean;
  remainingMs: number;
  migrated: boolean;
  nextConfig: AppLockConfig;
}

function getSafeStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

/**
 * Returns true only when a real native biometric verification plugin is present.
 * WebAuthn platform-authenticator availability alone is never sufficient to unlock.
 */
export function isRealBiometricSupported(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const plugins = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } })
      ?.Capacitor?.Plugins;
    if (!plugins) return false;
    return Boolean(plugins.NativeBiometric || plugins.BiometricAuth);
  } catch {
    return false;
  }
}

export function hasConfiguredPin(cfg?: Partial<AppLockConfig> | null): boolean {
  if (!cfg) return false;
  const hasHash = Boolean(cfg.pinHash && cfg.pinSalt);
  const hasLegacy = Boolean(typeof cfg.passcode === 'string' && cfg.passcode.length > 0);
  return hasHash || hasLegacy;
}

export function computeLockoutDurationMs(lockoutStage: number): number {
  const safeStage = Math.max(1, Math.floor(lockoutStage) || 1);
  return Math.min(MAX_LOCKOUT_MS, BASE_LOCKOUT_MS * Math.pow(2, safeStage - 1));
}

export function loadThrottleState(storage?: Storage | null): AppLockThrottleState {
  const target = getSafeStorage(storage);
  if (!target) {
    return { failedAttempts: 0, lockoutStage: 0, lockedUntil: 0 };
  }
  try {
    const raw = target.getItem(APP_LOCK_THROTTLE_STORAGE_KEY);
    if (!raw) return { failedAttempts: 0, lockoutStage: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<AppLockThrottleState>;
    return {
      failedAttempts: Number.isFinite(parsed.failedAttempts)
        ? Math.max(0, Math.floor(Number(parsed.failedAttempts)))
        : 0,
      lockoutStage: Number.isFinite(parsed.lockoutStage)
        ? Math.max(0, Math.floor(Number(parsed.lockoutStage)))
        : 0,
      lockedUntil: Number.isFinite(parsed.lockedUntil)
        ? Math.max(0, Math.floor(Number(parsed.lockedUntil)))
        : 0,
    };
  } catch {
    return { failedAttempts: 0, lockoutStage: 0, lockedUntil: 0 };
  }
}

export function saveThrottleState(
  state: AppLockThrottleState,
  storage?: Storage | null
): void {
  const target = getSafeStorage(storage);
  if (!target) return;
  try {
    target.setItem(APP_LOCK_THROTTLE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearThrottleState(storage?: Storage | null): void {
  const target = getSafeStorage(storage);
  if (!target) return;
  try {
    target.removeItem(APP_LOCK_THROTTLE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function mergeThrottleIntoAppLock(
  cfg: AppLockConfig,
  storage?: Storage | null
): AppLockConfig {
  const stored = loadThrottleState(storage);
  const failedAttempts = Math.max(cfg.failedAttempts || 0, stored.failedAttempts);
  const lockoutStage = Math.max(cfg.lockoutStage || 0, stored.lockoutStage);
  const lockedUntil = Math.max(cfg.lockedUntil || 0, stored.lockedUntil);
  return {
    ...cfg,
    failedAttempts,
    lockoutStage,
    lockedUntil,
  };
}

export function getRemainingLockoutMs(
  cfg?: Partial<AppLockConfig> | null,
  now: number = Date.now(),
  storage?: Storage | null
): number {
  const stored = loadThrottleState(storage);
  const until = Math.max(cfg?.lockedUntil || 0, stored.lockedUntil || 0);
  return Math.max(0, until - now);
}

export function recordFailedAttempt(
  cfg: AppLockConfig,
  now: number = Date.now(),
  storage?: Storage | null
): AppLockConfig {
  const merged = mergeThrottleIntoAppLock(cfg, storage);
  const currentAttempts = (merged.failedAttempts || 0) + 1;
  let lockoutStage = merged.lockoutStage || 0;
  let lockedUntil = 0;
  let failedAttempts = currentAttempts;

  if (currentAttempts >= MAX_ATTEMPTS_BEFORE_LOCKOUT) {
    lockoutStage += 1;
    lockedUntil = now + computeLockoutDurationMs(lockoutStage);
    failedAttempts = 0;
  }

  saveThrottleState({ failedAttempts, lockoutStage, lockedUntil }, storage);
  return {
    ...cfg,
    failedAttempts,
    lockoutStage,
    lockedUntil,
  };
}

export function clearFailedAttempts(
  cfg: AppLockConfig,
  storage?: Storage | null
): AppLockConfig {
  clearThrottleState(storage);
  return {
    ...cfg,
    failedAttempts: 0,
    lockoutStage: 0,
    lockedUntil: 0,
  };
}

export function stripPlaintextPin(cfg: AppLockConfig): AppLockConfig {
  const next: AppLockConfig = { ...cfg };
  if (next.pinHash && next.pinSalt) {
    delete next.passcode;
  }
  return next;
}

export function persistAppLockConfig(
  cfg: AppLockConfig,
  storage?: Storage | null,
  key: string = APP_LOCK_STORAGE_KEY
): void {
  const target = getSafeStorage(storage);
  if (!target) return;
  try {
    target.setItem(key, JSON.stringify(stripPlaintextPin(cfg)));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatLockoutRemaining(remainingMs: number): string {
  const totalSec = Math.max(1, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

/**
 * Verifies a candidate PIN against either the stored salted PBKDF2 hash or
 * a legacy plaintext PIN (migrating to PBKDF2 hash and removing plaintext on success).
 * Always enforces persisted exponential backoff throttling and constant-time equality.
 */
export async function verifyAndMigratePin(
  cfg: AppLockConfig,
  candidatePin: string,
  options?: { now?: number; storage?: Storage | null }
): Promise<PinVerificationResult> {
  const now = options?.now ?? Date.now();
  const storage = options?.storage;

  const remainingMs = getRemainingLockoutMs(cfg, now, storage);
  if (remainingMs > 0) {
    return {
      ok: false,
      throttled: true,
      remainingMs,
      migrated: false,
      nextConfig: mergeThrottleIntoAppLock(cfg, storage),
    };
  }

  if (typeof candidatePin !== 'string' || candidatePin.length === 0) {
    const nextConfig = recordFailedAttempt(cfg, now, storage);
    return {
      ok: false,
      throttled: false,
      remainingMs: getRemainingLockoutMs(nextConfig, now, storage),
      migrated: false,
      nextConfig,
    };
  }

  // Preferred path: salted PBKDF2 hash
  if (cfg.pinHash && cfg.pinSalt) {
    const ok = await verifyPinHash(candidatePin, {
      pinHash: cfg.pinHash,
      pinSalt: cfg.pinSalt,
      pinIterations: cfg.pinIterations || PIN_PBKDF2_ITERATIONS,
    });
    if (ok) {
      const hadLegacy = typeof cfg.passcode === 'string' && cfg.passcode.length > 0;
      const cleared = stripPlaintextPin(clearFailedAttempts(cfg, storage));
      const nextConfig: AppLockConfig = {
        ...cleared,
        isLocked: false,
        lastBackgroundAt: undefined,
      };
      return { ok: true, throttled: false, remainingMs: 0, migrated: hadLegacy, nextConfig };
    }
    const nextConfig = recordFailedAttempt(cfg, now, storage);
    return {
      ok: false,
      throttled: false,
      remainingMs: getRemainingLockoutMs(nextConfig, now, storage),
      migrated: false,
      nextConfig,
    };
  }

  // Legacy migration path: plaintext PIN -> salted PBKDF2 hash on first successful unlock
  if (typeof cfg.passcode === 'string' && cfg.passcode.length > 0) {
    const ok = constantTimeEqual(candidatePin, cfg.passcode);
    if (ok) {
      const hashed = await hashPin(candidatePin);
      const cleared = clearFailedAttempts(cfg, storage);
      const nextConfig: AppLockConfig = {
        ...cleared,
        pinHash: hashed.pinHash,
        pinSalt: hashed.pinSalt,
        pinIterations: hashed.pinIterations,
        lockType: isRealBiometricSupported() ? cleared.lockType : 'passcode',
        biometricAvailable: isRealBiometricSupported() ? cleared.biometricAvailable : false,
        biometricEnabled: isRealBiometricSupported() ? cleared.biometricEnabled : false,
        isLocked: false,
        lastBackgroundAt: undefined,
      };
      delete nextConfig.passcode;
      return { ok: true, throttled: false, remainingMs: 0, migrated: true, nextConfig };
    }
    const nextConfig = recordFailedAttempt(cfg, now, storage);
    return {
      ok: false,
      throttled: false,
      remainingMs: getRemainingLockoutMs(nextConfig, now, storage),
      migrated: false,
      nextConfig,
    };
  }

  // Fail closed when no PIN is configured
  const nextConfig = recordFailedAttempt(cfg, now, storage);
  return {
    ok: false,
    throttled: false,
    remainingMs: getRemainingLockoutMs(nextConfig, now, storage),
    migrated: false,
    nextConfig,
  };
}

/**
 * Determines whether the app should lock when returning from background.
 */
export function shouldLockAfterBackground(
  cfg: Partial<AppLockConfig> | undefined,
  backgroundedAt: number | null,
  now: number = Date.now()
): boolean {
  if (!cfg?.isEnabled || !hasConfiguredPin(cfg)) return false;
  if (backgroundedAt === null || !Number.isFinite(backgroundedAt)) return false;
  if (cfg.requireOnResume) return true;
  const delayMin = Number.isFinite(cfg.autoLockDelayMinutes)
    ? Math.max(0, Number(cfg.autoLockDelayMinutes))
    : 5;
  return now - backgroundedAt >= delayMin * 60_000;
}

/**
 * Strips PIN, hash, salt, throttle counters, and lock state before backup/sync export
 * so snapshots/backups never leak credentials or lock out a restored device.
 */
export function sanitizeAppLockForBackup(
  cfg?: Partial<AppLockConfig> | null
): Partial<AppLockConfig> | undefined {
  if (!cfg || typeof cfg !== 'object') return undefined;
  return {
    isEnabled: false,
    lockType: 'passcode',
    biometricAvailable: false,
    biometricEnabled: false,
    requireOnResume: Boolean(cfg.requireOnResume),
    autoLockDelayMinutes: Number.isFinite(cfg.autoLockDelayMinutes)
      ? Math.max(0, Number(cfg.autoLockDelayMinutes))
      : 5,
    isLocked: false,
  };
}
