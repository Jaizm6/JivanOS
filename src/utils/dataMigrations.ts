import {
  collectPreUpdateStorageKeys,
  PreUpdateSnapshotRecord,
  restorePreUpdateSnapshot,
  saveDailySafetySnapshotIfNeeded,
  savePreUpdateSnapshot,
} from './localBackupEngine';
import { appendSafetyLog, getStartupIntegrityReport } from './appSafety';

import { APP_VERSION } from './appVersion';

declare const __JIVANOS_BUILD_ID__: string | undefined;

export const APP_BASE_BUILD_VERSION = APP_VERSION;
export const APP_BUILD_ID: string =
  typeof __JIVANOS_BUILD_ID__ === 'string' && __JIVANOS_BUILD_ID__.trim().length > 0
    ? __JIVANOS_BUILD_ID__.trim()
    : 'dev';
export const CURRENT_APP_BUILD_VERSION = `${APP_BASE_BUILD_VERSION}+${APP_BUILD_ID}`;
export const INSTALLED_VERSION_STORAGE_KEY = 'jivanos_installed_app_version';
export const SCHEMA_VERSION_STORAGE_KEY = 'jivanos_schema_version';
export const CURRENT_SCHEMA_VERSION = 1;

const LEGACY_SYNC_SETTINGS_V2_KEY = 'jivanos_unified_sync_settings_v2';
const SYNC_SETTINGS_V1_KEY = 'jivanos_unified_sync_settings_v1';

export interface DataMigration {
  fromVersion: number;
  toVersion: number;
  name: string;
  run: () => void;
}

// Ordered list of schema migrations (baseline v1; currently empty).
export const DATA_MIGRATIONS: DataMigration[] = [];

export interface StartupDataSafetyOptions {
  signal?: AbortSignal;
  buildVersion?: string;
  migrations?: DataMigration[];
  targetSchemaVersion?: number;
}

export interface StartupDataSafetyResult {
  ok: boolean;
  didUpgradeVersion: boolean;
  snapshotTaken: boolean;
  schemaVersion: number;
  error?: string;
}

export function getStoredSchemaVersion(): number {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return CURRENT_SCHEMA_VERSION;
  }
  try {
    const raw = localStorage.getItem(SCHEMA_VERSION_STORAGE_KEY);
    if (!raw) return 1;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  } catch {
    return 1;
  }
}

function hasExistingStateData(): boolean {
  return Object.keys(collectPreUpdateStorageKeys()).length > 0;
}

function copyLegacySyncSettingsIfMissing(): void {
  try {
    const v2Val = localStorage.getItem(LEGACY_SYNC_SETTINGS_V2_KEY);
    if (v2Val !== null && localStorage.getItem(SYNC_SETTINGS_V1_KEY) === null) {
      localStorage.setItem(SYNC_SETTINGS_V1_KEY, v2Val);
    }
  } catch {
    // Copy-only; never delete or overwrite any key
  }
}

/**
 * Runs once at startup BEFORE AppContext reads localStorage:
 * 1. Takes a pre-update IndexedDB snapshot if the stored app version differs
 *    from CURRENT_APP_BUILD_VERSION ("<version>+<build id>"), on first launch
 *    with existing data, or before any pending schema migrations.
 * 2. Executes pending migrations in order; restores snapshot on any failure.
 * 3. Runs copy-only sync-settings repair (v2 -> v1 if v1 missing) only after
 *    the pre-update snapshot succeeded.
 * 4. Only updates jivanos_installed_app_version and jivanos_schema_version
 *    after snapshot and migrations succeed (and not aborted).
 */
export async function runStartupDataSafety(
  options?: StartupDataSafetyOptions
): Promise<StartupDataSafetyResult> {
  const signal = options?.signal;
  const targetBuildVersion = options?.buildVersion ?? CURRENT_APP_BUILD_VERSION;
  const migrations = options?.migrations ?? DATA_MIGRATIONS;
  const targetSchemaVersion = options?.targetSchemaVersion ?? CURRENT_SCHEMA_VERSION;

  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {
      ok: true,
      didUpgradeVersion: false,
      snapshotTaken: false,
      schemaVersion: targetSchemaVersion,
    };
  }

  let storedAppVersion: string | null = null;
  let storedSchemaRaw: string | null = null;
  try {
    storedAppVersion = localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY);
    storedSchemaRaw = localStorage.getItem(SCHEMA_VERSION_STORAGE_KEY);
  } catch (err) {
    return {
      ok: false,
      didUpgradeVersion: false,
      snapshotTaken: false,
      schemaVersion: 1,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const currentSchema = getStoredSchemaVersion();
  const appVersionDiffers = storedAppVersion !== targetBuildVersion;
  const hasData = hasExistingStateData();
  const pendingMigrations = migrations
    .filter(m => m.fromVersion >= currentSchema && m.toVersion <= targetSchemaVersion)
    .sort((a, b) => a.fromVersion - b.fromVersion);

  const needsSnapshot =
    (appVersionDiffers && (storedAppVersion !== null || hasData)) ||
    pendingMigrations.length > 0;

  const hasCorruption = getStartupIntegrityReport().hasCorruption;
  if (hasCorruption) {
    appendSafetyLog('warn', 'startup_migration_skipped_corrupt', 'Waiting for user recovery choice');
    return {
      ok: true,
      didUpgradeVersion: false,
      snapshotTaken: false,
      schemaVersion: currentSchema,
    };
  }

  let snapshot: PreUpdateSnapshotRecord | null = null;

  if (needsSnapshot) {
    const fromLabel = storedAppVersion || 'initial';
    const label = `pre-update v${fromLabel} -> v${targetBuildVersion}`;
    try {
      snapshot = await savePreUpdateSnapshot(label);
    } catch (err) {
      appendSafetyLog('error', 'pre_update_snapshot_failed', err);
      return {
        ok: false,
        didUpgradeVersion: false,
        snapshotTaken: false,
        schemaVersion: currentSchema,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  } else if (hasData) {
    try {
      snapshot = await saveDailySafetySnapshotIfNeeded();
    } catch (err) {
      appendSafetyLog('warn', 'daily_snapshot_failed', err);
    }
  }

  if (signal?.aborted) {
    return {
      ok: false,
      didUpgradeVersion: false,
      snapshotTaken: Boolean(snapshot),
      schemaVersion: currentSchema,
      error: 'Startup data safety aborted',
    };
  }

  let appliedSchema = currentSchema;
  if (pendingMigrations.length > 0) {
    for (const migration of pendingMigrations) {
      if (signal?.aborted) {
        if (snapshot) {
          try {
            restorePreUpdateSnapshot(snapshot);
          } catch {
            // Best-effort restore
          }
        }
        return {
          ok: false,
          didUpgradeVersion: false,
          snapshotTaken: Boolean(snapshot),
          schemaVersion: currentSchema,
          error: 'Startup data safety aborted',
        };
      }
      try {
        migration.run();
        appliedSchema = migration.toVersion;
      } catch (err) {
        if (snapshot) {
          try {
            restorePreUpdateSnapshot(snapshot);
          } catch {
            // Best-effort restore
          }
        }
        return {
          ok: false,
          didUpgradeVersion: false,
          snapshotTaken: Boolean(snapshot),
          schemaVersion: currentSchema,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  if (signal?.aborted) {
    return {
      ok: false,
      didUpgradeVersion: false,
      snapshotTaken: Boolean(snapshot),
      schemaVersion: currentSchema,
      error: 'Startup data safety aborted',
    };
  }

  if (snapshot) {
    copyLegacySyncSettingsIfMissing();
  }

  try {
    if (storedSchemaRaw === null || appliedSchema !== currentSchema) {
      localStorage.setItem(SCHEMA_VERSION_STORAGE_KEY, String(appliedSchema));
    }
    if (appVersionDiffers) {
      localStorage.setItem(INSTALLED_VERSION_STORAGE_KEY, targetBuildVersion);
    }
  } catch (err) {
    return {
      ok: false,
      didUpgradeVersion: false,
      snapshotTaken: Boolean(snapshot),
      schemaVersion: currentSchema,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  return {
    ok: true,
    didUpgradeVersion: appVersionDiffers,
    snapshotTaken: Boolean(snapshot),
    schemaVersion: appliedSchema,
  };
}
