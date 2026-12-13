import {
  collectPreUpdateStorageKeys,
  PreUpdateSnapshotRecord,
  restorePreUpdateSnapshot,
  savePreUpdateSnapshot,
} from './localBackupEngine';

export const CURRENT_APP_BUILD_VERSION = '3.1.0';
export const INSTALLED_VERSION_STORAGE_KEY = 'jivanos_installed_app_version';
export const SCHEMA_VERSION_STORAGE_KEY = 'jivanos_schema_version';
export const CURRENT_SCHEMA_VERSION = 1;

export interface DataMigration {
  fromVersion: number;
  toVersion: number;
  name: string;
  run: () => void;
}

// Ordered list of schema migrations (baseline v1; currently empty).
export const DATA_MIGRATIONS: DataMigration[] = [];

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

/**
 * Runs once at startup BEFORE AppContext reads localStorage:
 * 1. Takes a pre-update IndexedDB snapshot if the stored app version differs
 *    from CURRENT_APP_BUILD_VERSION, on first launch with existing data, or
 *    before any pending schema migrations.
 * 2. Executes pending migrations in order; restores snapshot on any failure.
 * 3. Only updates jivanos_installed_app_version and jivanos_schema_version
 *    after snapshot and migrations succeed.
 */
export async function runStartupDataSafety(): Promise<StartupDataSafetyResult> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {
      ok: true,
      didUpgradeVersion: false,
      snapshotTaken: false,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    };
  }

  let storedAppVersion: string | null = null;
  let storedSchemaRaw: string | null = null;
  try {
    storedAppVersion = localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY);
    storedSchemaRaw = localStorage.getItem(SCHEMA_VERSION_STORAGE_KEY);
  } catch (err) {
    console.error('[DataSafety] Unable to read version keys:', err);
    return {
      ok: false,
      didUpgradeVersion: false,
      snapshotTaken: false,
      schemaVersion: 1,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const currentSchema = getStoredSchemaVersion();
  const appVersionDiffers = storedAppVersion !== CURRENT_APP_BUILD_VERSION;
  const hasData = hasExistingStateData();
  const pendingMigrations = DATA_MIGRATIONS
    .filter(m => m.fromVersion >= currentSchema && m.toVersion <= CURRENT_SCHEMA_VERSION)
    .sort((a, b) => a.fromVersion - b.fromVersion);

  const needsSnapshot =
    (appVersionDiffers && (storedAppVersion !== null || hasData)) ||
    pendingMigrations.length > 0;

  let snapshot: PreUpdateSnapshotRecord | null = null;

  if (needsSnapshot) {
    const fromLabel = storedAppVersion || 'initial';
    const label = `pre-update v${fromLabel} -> v${CURRENT_APP_BUILD_VERSION}`;
    try {
      snapshot = await savePreUpdateSnapshot(label);
    } catch (err) {
      console.error('[DataSafety] Pre-update snapshot failed; skipping migrations and version bump:', err);
      return {
        ok: false,
        didUpgradeVersion: false,
        snapshotTaken: false,
        schemaVersion: currentSchema,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  let appliedSchema = currentSchema;
  if (pendingMigrations.length > 0) {
    for (const migration of pendingMigrations) {
      try {
        migration.run();
        appliedSchema = migration.toVersion;
      } catch (err) {
        console.error(`[DataSafety] Migration "${migration.name}" failed; restoring pre-update snapshot:`, err);
        if (snapshot) {
          try {
            restorePreUpdateSnapshot(snapshot);
          } catch (restoreErr) {
            console.error('[DataSafety] Snapshot restore failed:', restoreErr);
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

  try {
    if (storedSchemaRaw === null || appliedSchema !== currentSchema) {
      localStorage.setItem(SCHEMA_VERSION_STORAGE_KEY, String(appliedSchema));
    }
    if (appVersionDiffers) {
      localStorage.setItem(INSTALLED_VERSION_STORAGE_KEY, CURRENT_APP_BUILD_VERSION);
    }
  } catch (err) {
    console.error('[DataSafety] Failed to persist version markers:', err);
  }

  return {
    ok: true,
    didUpgradeVersion: appVersionDiffers,
    snapshotTaken: Boolean(snapshot),
    schemaVersion: appliedSchema,
  };
}
