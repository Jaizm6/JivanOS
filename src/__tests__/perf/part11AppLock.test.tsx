import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  constantTimeEqual,
  hashPin,
  PIN_PBKDF2_ITERATIONS,
  verifyPinHash,
} from '../../utils/crypto';
import {
  APP_LOCK_HONEST_LABEL,
  APP_LOCK_STORAGE_KEY,
  APP_LOCK_THROTTLE_STORAGE_KEY,
  computeLockoutDurationMs,
  getRemainingLockoutMs,
  isRealBiometricSupported,
  MAX_LOCKOUT_MS,
  mergeThrottleIntoAppLock,
  persistAppLockConfig,
  sanitizeAppLockForBackup,
  shouldLockAfterBackground,
  verifyAndMigratePin,
} from '../../utils/appLockSecurity';
import { isPreUpdateSnapshotKey } from '../../utils/localBackupEngine';
import { AppLockScreen } from '../../components/security/AppLockScreen';
import type { AppLockConfig } from '../../types';

let mockState: Record<string, any>;
const mockActions = {
  unlockApp: vi.fn(async (pin?: string) => {
    const res = await verifyAndMigratePin(mockState.appLock, pin ?? '', {
      storage: localStorage,
    });
    mockState.appLock = res.nextConfig;
    persistAppLockConfig(res.nextConfig, localStorage);
    return res.ok;
  }),
};

vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext'
  );
  return {
    ...actual,
    useApp: () => ({ ...mockState, ...mockActions }),
    useAppSelector: (selector: (s: Record<string, any>) => unknown) => selector(mockState),
    useAppActions: () => mockActions,
  };
});

describe('Part 11 — Salted PBKDF2 PIN Hashing & Migration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('hashes PIN with random per-call salt and >=100k PBKDF2 iterations and verifies constant-time', async () => {
    expect(PIN_PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(100_000);

    const h1 = await hashPin('4829');
    const h2 = await hashPin('4829');
    expect(h1.pinSalt).not.toBe(h2.pinSalt);
    expect(h1.pinHash).not.toBe(h2.pinHash);
    expect(h1.pinHash).not.toContain('4829');
    expect(h1.pinIterations).toBeGreaterThanOrEqual(100_000);

    expect(await verifyPinHash('4829', h1)).toBe(true);
    expect(await verifyPinHash('4828', h1)).toBe(false);
    expect(await verifyPinHash('4829', { ...h1, pinSalt: h2.pinSalt })).toBe(false);

    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc', 'abc123')).toBe(false);
  });

  it('migrates legacy plaintext PIN to PBKDF2 hash on first successful unlock and removes plaintext', async () => {
    const legacyCfg: AppLockConfig = {
      isEnabled: true,
      lockType: 'both',
      passcode: '7391',
      biometricAvailable: true,
      biometricEnabled: true,
      autoLockDelayMinutes: 5,
      isLocked: true,
    };

    const wrong = await verifyAndMigratePin(legacyCfg, '0000', { storage: localStorage });
    expect(wrong.ok).toBe(false);
    expect(wrong.migrated).toBe(false);

    const right = await verifyAndMigratePin(legacyCfg, '7391', { storage: localStorage });
    expect(right.ok).toBe(true);
    expect(right.migrated).toBe(true);
    expect(right.nextConfig.isLocked).toBe(false);
    expect(right.nextConfig.pinHash).toBeTruthy();
    expect(right.nextConfig.pinSalt).toBeTruthy();
    expect(right.nextConfig.pinIterations).toBeGreaterThanOrEqual(100_000);
    expect('passcode' in right.nextConfig).toBe(false);
    expect(right.nextConfig.biometricEnabled).toBe(false);
    expect(right.nextConfig.lockType).toBe('passcode');

    persistAppLockConfig(right.nextConfig, localStorage);
    const rawSaved = localStorage.getItem(APP_LOCK_STORAGE_KEY) || '';
    expect(rawSaved).not.toContain('7391');
    expect(rawSaved).not.toContain('"passcode":');

    // Subsequent unlock uses stored hash cleanly
    const second = await verifyAndMigratePin(
      { ...right.nextConfig, isLocked: true },
      '7391',
      { storage: localStorage }
    );
    expect(second.ok).toBe(true);
    expect(second.migrated).toBe(false);
  });
});

describe('Part 11 — Persisted Exponential Throttle', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('throttles after 5 wrong tries for 30s and doubles up to 15 minutes across reloads', async () => {
    const hashed = await hashPin('1357');
    let cfg: AppLockConfig = {
      isEnabled: true,
      lockType: 'passcode',
      pinHash: hashed.pinHash,
      pinSalt: hashed.pinSalt,
      pinIterations: hashed.pinIterations,
      biometricAvailable: false,
      biometricEnabled: false,
      autoLockDelayMinutes: 5,
      isLocked: true,
    };

    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      const res = await verifyAndMigratePin(cfg, '9999', { now: t0, storage: localStorage });
      expect(res.ok).toBe(false);
      cfg = res.nextConfig;
    }

    expect(getRemainingLockoutMs(cfg, t0, localStorage)).toBe(30_000);

    // Even the correct PIN is rejected while locked out
    const blocked = await verifyAndMigratePin(cfg, '1357', {
      now: t0 + 5_000,
      storage: localStorage,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.throttled).toBe(true);

    // Simulate page reload merging persisted throttle back in
    const reloaded = mergeThrottleIntoAppLock({ ...cfg, lockedUntil: 0, lockoutStage: 0 }, localStorage);
    expect(getRemainingLockoutMs(reloaded, t0 + 10_000, localStorage)).toBe(20_000);
    expect(localStorage.getItem(APP_LOCK_THROTTLE_STORAGE_KEY)).toBeTruthy();

    // After 30s lockout expires, 5 more wrong tries double lockout to 60s
    const t1 = t0 + 31_000;
    for (let i = 0; i < 5; i++) {
      const res = await verifyAndMigratePin(cfg, '8888', { now: t1, storage: localStorage });
      cfg = res.nextConfig;
    }
    expect(getRemainingLockoutMs(cfg, t1, localStorage)).toBe(60_000);

    // Verify exponential cap at 15 min
    expect(computeLockoutDurationMs(1)).toBe(30_000);
    expect(computeLockoutDurationMs(2)).toBe(60_000);
    expect(computeLockoutDurationMs(6)).toBe(MAX_LOCKOUT_MS);
    expect(computeLockoutDurationMs(10)).toBe(MAX_LOCKOUT_MS);
  });
});

describe('Part 11 — Snapshot Exclusion & Backup Sanitization', () => {
  it('excludes app lock, PIN, hash, salt, and throttle keys from pre-update snapshots', () => {
    const excluded = [
      'jivanos_state_v1_applock',
      'jivanos_state_v1_applock_throttle',
      'jivanos_state_v1_app_lock',
      'jivanos_state_v1_pin_hash',
      'jivanos_state_v1_pin_salt',
      'jivanos_state_v1_passcode',
      'jivanos_state_v1_lock_throttle',
      'jivanos_state_v1_lockout',
    ];
    for (const key of excluded) {
      expect(isPreUpdateSnapshotKey(key), `${key} must be excluded from snapshots`).toBe(false);
    }
    // Non-sensitive user data keys remain included
    expect(isPreUpdateSnapshotKey('jivanos_state_v1_tasks')).toBe(true);
    expect(isPreUpdateSnapshotKey('jivanos_state_v1_habits')).toBe(true);
  });

  it('strips PIN, hash, salt, throttle counters, and masterPassword from backup payload', () => {
    const sanitized = sanitizeAppLockForBackup({
      isEnabled: true,
      lockType: 'passcode',
      passcode: '1234',
      pinHash: 'HASH',
      pinSalt: 'SALT',
      pinIterations: 120_000,
      failedAttempts: 3,
      lockoutStage: 2,
      lockedUntil: 999_999,
      masterPassword: 'secret',
      biometricAvailable: false,
      biometricEnabled: false,
      autoLockDelayMinutes: 1,
      isLocked: true,
    });

    expect(sanitized).toBeDefined();
    expect(sanitized?.isEnabled).toBe(false);
    expect(sanitized?.isLocked).toBe(false);
    expect(sanitized?.autoLockDelayMinutes).toBe(1);
    expect('passcode' in (sanitized || {})).toBe(false);
    expect('pinHash' in (sanitized || {})).toBe(false);
    expect('pinSalt' in (sanitized || {})).toBe(false);
    expect('masterPassword' in (sanitized || {})).toBe(false);
    expect('lockedUntil' in (sanitized || {})).toBe(false);
  });
});

describe('Part 11 — Background / Resume Auto-Lock Logic', () => {
  it('locks after configured delay or immediately on resume when enabled with a PIN', () => {
    const baseCfg: AppLockConfig = {
      isEnabled: true,
      lockType: 'passcode',
      pinHash: 'h',
      pinSalt: 's',
      biometricAvailable: false,
      biometricEnabled: false,
      autoLockDelayMinutes: 5,
      requireOnResume: false,
      isLocked: false,
    };

    const start = 1_700_000_000_000;
    expect(shouldLockAfterBackground(baseCfg, start, start + 4 * 60_000)).toBe(false);
    expect(shouldLockAfterBackground(baseCfg, start, start + 5 * 60_000)).toBe(true);

    expect(shouldLockAfterBackground({ ...baseCfg, autoLockDelayMinutes: 0 }, start, start)).toBe(true);
    expect(shouldLockAfterBackground({ ...baseCfg, requireOnResume: true }, start, start + 10)).toBe(true);
    expect(shouldLockAfterBackground({ ...baseCfg, isEnabled: false }, start, start + 60 * 60_000)).toBe(false);
    expect(
      shouldLockAfterBackground({ ...baseCfg, pinHash: undefined, pinSalt: undefined, passcode: '' }, start, start + 60 * 60_000)
    ).toBe(false);
  });
});

describe('Part 11 — AppLockScreen UI & Source Audit', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
  });

  it('hides biometric option when unsupported, shows honest labels and Forgot PIN disclosure', async () => {
    expect(isRealBiometricSupported()).toBe(false);

    const hashed = await hashPin('2468');
    mockState = {
      appLock: {
        isEnabled: true,
        lockType: 'biometric', // legacy user with biometric enabled falls back to PIN
        pinHash: hashed.pinHash,
        pinSalt: hashed.pinSalt,
        pinIterations: hashed.pinIterations,
        biometricAvailable: false,
        biometricEnabled: true,
        autoLockDelayMinutes: 5,
        isLocked: true,
      },
    };

    await act(async () => {
      root.render(<AppLockScreen />);
    });

    const text = container.textContent || '';
    expect(text).toContain('Enter your PIN to unlock');
    expect(text).toContain(APP_LOCK_HONEST_LABEL);
    expect(text).toContain('does not encrypt local data');
    expect(text).not.toContain('AES-256 Client-Side Protected');
    expect(text).not.toContain('Fingerprint');
    expect(text).not.toContain('Face ID');

    // Forgot PIN opens honest disclosure with no bypass
    const forgotBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Forgot PIN?')
    ) as HTMLButtonElement;
    expect(forgotBtn).toBeTruthy();

    await act(async () => {
      forgotBtn.click();
    });
    expect(container.querySelector('[data-forgot-pin-info="true"]')?.textContent).toContain(
      'clear app data'
    );
  });

  it('contains no biometric timer bypass or misleading AES-256 lock claims in source', () => {
    const lockScreenSrc = readFileSync(
      resolve(process.cwd(), 'src/components/security/AppLockScreen.tsx'),
      'utf8'
    );
    expect(lockScreenSrc).not.toMatch(/setTimeout/);
    expect(lockScreenSrc).not.toMatch(/PublicKeyCredential/);
    expect(lockScreenSrc).not.toMatch(/AES-256 Client-Side Protected/);
    expect(lockScreenSrc).not.toMatch(/unlockApp\([^)]*passcode/);

    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toMatch(/import\s+\{\s*AppLockScreen\s*\}\s+from\s+'\.\/components\/security\/AppLockScreen'/);
    expect(appSrc).not.toMatch(/lazyWithRetry.*AppLockScreen/);
  });
});
