/**
 * Phase 1: Pure Offline Local Export, Import & 3-Slot Auto-Snapshot Engine
 *
 * - Zero cloud services, zero external libraries, zero network calls.
 * - Android APK: uses window.JivanAndroidBackup (MediaStore.Downloads + legacy
 *   Environment.getExternalStoragePublicDirectory + context.getFilesDir() +
 *   native Android Share Sheet via Intent.ACTION_SEND).
 * - Web / Windows / Linux / Mac / PWA: triggers browser download + optional Web Share,
 *   and persists rotating snapshot-1.json..snapshot-3.json in offline IndexedDB
 *   (with automatic localStorage fallback).
 */

export type SnapshotFilename = 'snapshot-1.json' | 'snapshot-2.json' | 'snapshot-3.json';

export interface LocalSnapshotMeta {
  slot: 1 | 2 | 3;
  filename: SnapshotFilename;
  timestamp: string;
  sizeBytes: number;
}

export interface BackupValidationSummary {
  version: number;
  exportedAt?: string;
  tasksCount: number;
  habitsCount: number;
  billsCount: number;
  medicationsCount: number;
  goalsCount: number;
  sizeBytes: number;
}

export type BackupValidationResult =
  | {
      valid: true;
      data: Record<string, unknown>;
      summary: BackupValidationSummary;
    }
  | {
      valid: false;
      error: string;
    };

export interface LocalExportResult {
  success: boolean;
  filename: string;
  sizeBytes: number;
  platform: 'android' | 'web';
  shared: boolean;
  message: string;
  error?: string;
}

interface AndroidLocalBackupBridge {
  exportBackup: (filename: string, jsonContent: string) => string;
  saveAutoSnapshot: (jsonContent: string) => string;
  listSnapshots: () => string;
  readSnapshot: (filename: string) => string;
}

declare global {
  interface Window {
    JivanAndroidBackup?: AndroidLocalBackupBridge;
  }
}

export const LOCAL_SNAPSHOTS_UPDATED_EVENT = 'jivan_local_snapshots_updated';

const IDB_NAME = 'jivanos_offline_snapshots_db';
const IDB_STORE = 'snapshots';
const LS_FALLBACK_KEY = 'jivanos_local_snapshots_fallback_v1';
const SNAPSHOT_SLOTS: SnapshotFilename[] = [
  'snapshot-1.json',
  'snapshot-2.json',
  'snapshot-3.json',
];

interface StoredSnapshotRecord {
  filename: SnapshotFilename;
  slot: 1 | 2 | 3;
  timestamp: string;
  sizeBytes: number;
  content: string;
}

function getAndroidBridge(): AndroidLocalBackupBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.JivanAndroidBackup;
  if (bridge && typeof bridge.exportBackup === 'function') {
    return bridge;
  }
  return null;
}

export function isAndroidNativeBackupAvailable(): boolean {
  return getAndroidBridge() !== null;
}

export function getUtf8ByteSize(text: string): number {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length * 2;
  }
}

/**
 * Generates exact backup filename: JivanOS-backup-YYYY-MM-DD-HHmm.json
 */
export function buildBackupFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `JivanOS-backup-${yyyy}-${mm}-${dd}-${hh}${min}.json`;
}

export function formatSnapshotSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function formatSnapshotTimestamp(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    const datePart = d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const timePart = d.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${datePart} · ${timePart}`;
  } catch {
    return isoString;
  }
}

/**
 * Validates that a JSON string matches JivanOS's expected backup structure.
 */
export function validateBackupPayload(rawJson: string): BackupValidationResult {
  if (!rawJson || typeof rawJson !== 'string') {
    return { valid: false, error: 'Invalid backup file' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, error: 'Invalid backup file' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'Invalid backup file' };
  }

  const obj = parsed as Record<string, unknown>;

  const arrayKeys = [
    'tasks',
    'habits',
    'routines',
    'goals',
    'medications',
    'doseLogs',
    'bills',
    'scheduleItems',
    'inboxItems',
    'todoLists',
    'listGroups',
    'tags',
    'workflowStages',
    'widgets',
    'favoriteQuoteIds',
    'deletedIds',
  ] as const;

  const objectKeys = [
    'profile',
    'hydration',
    'waterEntries',
    'waterSettings',
    'checkins',
    'checkinSettings',
    'appLock',
    'quoteLibrary',
  ] as const;

  // Reject if any present core collection has the wrong data type
  for (const key of arrayKeys) {
    if (key in obj && obj[key] !== undefined && !Array.isArray(obj[key])) {
      return { valid: false, error: 'Invalid backup file' };
    }
  }
  for (const key of objectKeys) {
    if (
      key in obj &&
      obj[key] !== undefined &&
      (typeof obj[key] !== 'object' || obj[key] === null || Array.isArray(obj[key]))
    ) {
      return { valid: false, error: 'Invalid backup file' };
    }
  }

  // Must contain core JivanOS collections (tasks/habits/bills/medications) to avoid importing unrelated JSON files
  const coreDomainKeys = ['tasks', 'habits', 'bills', 'medications', 'goals', 'profile', 'routines', 'scheduleItems'];
  const presentCoreCount = coreDomainKeys.filter(k => k in obj).length;
  const hasCoreArrays =
    Array.isArray(obj.tasks) ||
    Array.isArray(obj.habits) ||
    Array.isArray(obj.bills) ||
    Array.isArray(obj.medications);

  if (presentCoreCount < 3 || !hasCoreArrays) {
    return { valid: false, error: 'Invalid backup file' };
  }

  return {
    valid: true,
    data: obj,
    summary: {
      version: typeof obj.version === 'number' ? obj.version : 2,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined,
      tasksCount: Array.isArray(obj.tasks) ? obj.tasks.length : 0,
      habitsCount: Array.isArray(obj.habits) ? obj.habits.length : 0,
      billsCount: Array.isArray(obj.bills) ? obj.bills.length : 0,
      medicationsCount: Array.isArray(obj.medications) ? obj.medications.length : 0,
      goalsCount: Array.isArray(obj.goals) ? obj.goals.length : 0,
      sizeBytes: getUtf8ByteSize(rawJson),
    },
  };
}

/**
 * 1. EXPORT BACKUP
 * - Saves as JivanOS-backup-YYYY-MM-DD-HHmm.json
 * - On Android APK: uses MediaStore API (API 29+) / legacy Downloads fallback + Android Share Sheet
 * - On Desktop / Web: triggers standard file download (and offers Web Share when sharing explicitly)
 */
export async function exportLocalBackup(jsonContent: string): Promise<LocalExportResult> {
  const filename = buildBackupFilename(new Date());
  const sizeBytes = getUtf8ByteSize(jsonContent);

  // Native Android APK path (pure Android MediaStore + Share Sheet)
  const androidBridge = getAndroidBridge();
  if (androidBridge) {
    try {
      const rawRes = androidBridge.exportBackup(filename, jsonContent);
      const parsed = JSON.parse(rawRes || '{}');
      if (parsed.success) {
        return {
          success: true,
          filename: parsed.filename || filename,
          sizeBytes: typeof parsed.sizeBytes === 'number' ? parsed.sizeBytes : sizeBytes,
          platform: 'android',
          shared: Boolean(parsed.shared),
          message: 'Backup saved to Downloads',
        };
      }
      return {
        success: false,
        filename,
        sizeBytes,
        platform: 'android',
        shared: false,
        message: 'Failed to save backup',
        error: parsed.error || 'Android export failed',
      };
    } catch (err: unknown) {
      return {
        success: false,
        filename,
        sizeBytes,
        platform: 'android',
        shared: false,
        message: 'Failed to save backup',
        error: err instanceof Error ? err.message : 'Android export failed',
      };
    }
  }

  // Desktop / Web path: trigger browser download cleanly
  try {
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    // Optional native mobile-browser Web Share sheet if supported for files
    let shared = false;
    try {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof File !== 'undefined'
      ) {
        const shareFile = new File([blob], filename, { type: 'application/json' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [shareFile] })) {
          // Only trigger Web Share on touch mobile devices where users expect share sheets
          const isMobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
          if (isMobileUa) {
            await navigator.share({
              title: 'JivanOS Backup',
              text: `JivanOS backup file: ${filename}`,
              files: [shareFile],
            });
            shared = true;
          }
        }
      }
    } catch {
      // User dismissed share sheet or share unavailable; download already succeeded
    }

    return {
      success: true,
      filename,
      sizeBytes,
      platform: 'web',
      shared,
      message: 'Backup saved to Downloads',
    };
  } catch (err: unknown) {
    return {
      success: false,
      filename,
      sizeBytes,
      platform: 'web',
      shared: false,
      message: 'Failed to save backup',
      error: err instanceof Error ? err.message : 'Download failed',
    };
  }
}

// ---------------------------------------------------------------------------
// Offline IndexedDB storage for Web / Desktop 3-slot rotating snapshots
// ---------------------------------------------------------------------------

const IDB_OPEN_TIMEOUT_MS = 3000;

function openSnapshotsDb(timeoutMs?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      fn();
    };

    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timer = setTimeout(() => {
        finish(() => reject(new Error(`IndexedDB open timed out after ${timeoutMs}ms`)));
      }, timeoutMs);
    }

    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(IDB_NAME, 1);
    } catch (err) {
      finish(() => reject(err instanceof Error ? err : new Error('IndexedDB open failed')));
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'filename' });
      }
    };
    req.onsuccess = () => {
      if (settled) {
        try {
          req.result.close();
        } catch {
          // Ignore late close errors after timeout
        }
        return;
      }
      finish(() => resolve(req.result));
    };
    req.onerror = () => finish(() => reject(req.error || new Error('IndexedDB open failed')));
  });
}

async function readAllIdbSnapshots(): Promise<StoredSnapshotRecord[]> {
  try {
    const db = await openSnapshotsDb();
    return await new Promise<StoredSnapshotRecord[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = ((req.result || []) as Array<StoredSnapshotRecord & { kind?: string }>).filter(
          r => r && SNAPSHOT_SLOTS.includes(r.filename) && r.kind !== 'pre-update'
        );
        resolve(rows.sort((a, b) => a.slot - b.slot));
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    // Fallback to localStorage if IndexedDB is blocked (e.g. private browsing)
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? (parsed as StoredSnapshotRecord[]).sort((a, b) => a.slot - b.slot)
        : [];
    } catch {
      return [];
    }
  }
}

async function writeAllIdbSnapshots(records: StoredSnapshotRecord[]): Promise<void> {
  const trimmed = records.slice(0, 3);
  try {
    const db = await openSnapshotsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      for (const slotName of SNAPSHOT_SLOTS) {
        store.delete(slotName);
      }
      for (const rec of trimmed) {
        store.put(rec);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota error on fallback
    }
  }
}

export interface PreUpdateSnapshotRecord {
  filename: string;
  kind: 'pre-update';
  label: string;
  timestamp: string;
  keyCount: number;
  sizeBytes: number;
  content: string;
}

const PRE_UPDATE_PREFIX = 'pre-update-';
const AUTO_DAILY_PREFIX = 'auto-daily-';
const MAX_PRE_UPDATE_SNAPSHOTS = 7;
export const MAX_AUTO_DAILY_SNAPSHOTS = 7;
const DAILY_SNAPSHOT_DATE_KEY = 'jivanos_last_daily_snapshot_date_v1';

function getLocalDayKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const SENSITIVE_SNAPSHOT_KEY_RE =
  /(?:^|_)(?:api_?key|token|passphrase|password|passcode|secret|app_?lock|vault|pin|pin_?hash|pin_?salt|lock_?throttle|failed_?attempts|lockout|pbkdf2|auth|session|joplin_sync_settings|opensource_cloud)(?:$|_)/i;

export function isPreUpdateSnapshotKey(key: string): boolean {
  if (!key || key === LS_FALLBACK_KEY) return false;
  if (key.includes('_recovery_')) return false;
  if (SENSITIVE_SNAPSHOT_KEY_RE.test(key)) return false;
  if (key === 'jivanos_state_v1' || key.startsWith('jivanos_state_v1_')) return true;
  if (key.startsWith('jivanos_theme') || key === 'jivanos_accent_tone') return true;
  if (key.startsWith('jivanos_ai_')) return true;
  if (key.startsWith('jivanos_') && (key.includes('quote') || key.includes('sync') || key.includes('gdrive') || key.includes('dropbox') || key.includes('mega') || key.includes('joplin'))) {
    return true;
  }
  return false;
}

export function collectPreUpdateStorageKeys(): Record<string, string> {
  const keys: Record<string, string> = {};
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return keys;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !isPreUpdateSnapshotKey(k)) continue;
    const val = localStorage.getItem(k);
    if (val !== null) {
      keys[k] = val;
    }
  }
  return keys;
}

export async function savePreUpdateSnapshot(
  label: string,
  options?: { kind?: 'pre-update' | 'auto-daily'; prefix?: string; maxKeep?: number; now?: Date }
): Promise<PreUpdateSnapshotRecord> {
  const keys = collectPreUpdateStorageKeys();
  const keyCount = Object.keys(keys).length;
  const now = options?.now ?? new Date();
  const timestamp = now.toISOString();
  const kind = options?.kind ?? 'pre-update';
  const prefix = options?.prefix ?? (kind === 'auto-daily' ? AUTO_DAILY_PREFIX : PRE_UPDATE_PREFIX);
  const maxKeep = options?.maxKeep ?? (kind === 'auto-daily' ? MAX_AUTO_DAILY_SNAPSHOTS : MAX_PRE_UPDATE_SNAPSHOTS);
  const payload = JSON.stringify({
    label,
    timestamp,
    keyCount,
    keys,
  });
  const record: PreUpdateSnapshotRecord = {
    filename: `${prefix}${now.getTime()}-${Math.random().toString(36).slice(2, 6)}.json`,
    kind: kind as 'pre-update',
    label,
    timestamp,
    keyCount,
    sizeBytes: getUtf8ByteSize(payload),
    content: payload,
  };

  const db = await openSnapshotsDb(IDB_OPEN_TIMEOUT_MS);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    store.put(record);
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const allRows = (getAllReq.result || []) as Array<{ filename?: string; kind?: string; timestamp?: string }>;
      const sameBucket = allRows
        .filter(r => r && String(r.filename || '').startsWith(prefix))
        .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
      for (const stale of sameBucket.slice(maxKeep)) {
        if (stale.filename) {
          store.delete(stale.filename);
        }
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to write pre-update snapshot'));
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Pre-update snapshot transaction aborted'));
    };
  });

  notifySnapshotsUpdated();
  return record;
}

export async function saveDailySafetySnapshotIfNeeded(
  now: Date = new Date()
): Promise<PreUpdateSnapshotRecord | null> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  const keys = collectPreUpdateStorageKeys();
  if (Object.keys(keys).length === 0) return null;
  const dayKey = getLocalDayKey(now);
  try {
    if (localStorage.getItem(DAILY_SNAPSHOT_DATE_KEY) === dayKey) {
      return null;
    }
  } catch {
    return null;
  }
  const record = await savePreUpdateSnapshot(`daily ${dayKey}`, {
    kind: 'auto-daily',
    prefix: AUTO_DAILY_PREFIX,
    maxKeep: MAX_AUTO_DAILY_SNAPSHOTS,
    now,
  });
  try {
    localStorage.setItem(DAILY_SNAPSHOT_DATE_KEY, dayKey);
  } catch {
    // Non-fatal: snapshot itself is already stored
  }
  return record;
}

export async function listAutoSafetySnapshots(): Promise<PreUpdateSnapshotRecord[]> {
  try {
    const db = await openSnapshotsDb(IDB_OPEN_TIMEOUT_MS);
    const rows = await new Promise<PreUpdateSnapshotRecord[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []) as PreUpdateSnapshotRecord[]);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    return rows
      .filter(
        r =>
          r &&
          (String(r.filename || '').startsWith(PRE_UPDATE_PREFIX) ||
            String(r.filename || '').startsWith(AUTO_DAILY_PREFIX))
      )
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
      .slice(0, MAX_AUTO_DAILY_SNAPSHOTS);
  } catch {
    return [];
  }
}

export async function getNewestValidAutoSafetySnapshot(): Promise<PreUpdateSnapshotRecord | null> {
  const list = await listAutoSafetySnapshots();
  for (const snap of list) {
    try {
      const parsed = JSON.parse(snap.content) as { keys?: Record<string, string> };
      if (parsed && parsed.keys && typeof parsed.keys === 'object' && Object.keys(parsed.keys).length > 0) {
        return snap;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export function restorePreUpdateSnapshot(record: PreUpdateSnapshotRecord): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  const parsed = JSON.parse(record.content) as { keys?: Record<string, string> };
  const keys = parsed?.keys;
  if (!keys || typeof keys !== 'object') return;
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === 'string') {
      localStorage.setItem(k, v);
    }
  }
}

export async function getAllSnapshotsSummary(): Promise<{
  totalCount: number;
  preUpdateCount: number;
  newestTimestamp: string | null;
}> {
  try {
    const db = await openSnapshotsDb(IDB_OPEN_TIMEOUT_MS);
    const rows = await new Promise<Array<{ filename?: string; kind?: string; timestamp?: string }>>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []) as Array<{ filename?: string; kind?: string; timestamp?: string }>);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    const preUpdateCount = rows.filter(
      r =>
        r &&
        (r.kind === 'pre-update' ||
          String(r.filename || '').startsWith(PRE_UPDATE_PREFIX) ||
          String(r.filename || '').startsWith(AUTO_DAILY_PREFIX))
    ).length;
    const timestamps = rows
      .map(r => r?.timestamp)
      .filter((t): t is string => typeof t === 'string' && t.length > 0)
      .sort((a, b) => b.localeCompare(a));
    return {
      totalCount: rows.length,
      preUpdateCount,
      newestTimestamp: timestamps[0] || null,
    };
  } catch {
    return { totalCount: 0, preUpdateCount: 0, newestTimestamp: null };
  }
}

function notifySnapshotsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCAL_SNAPSHOTS_UPDATED_EVENT));
  }
}

/**
 * 3. AUTO-SNAPSHOT (silent, rotating 3 slots)
 * Always keeps at most 3 snapshots:
 *   snapshot-1.json (newest) -> snapshot-2.json -> snapshot-3.json (oldest)
 */
export async function saveRotatingAutoSnapshot(jsonContent: string): Promise<LocalSnapshotMeta[]> {
  if (!jsonContent) return listLocalSnapshots();

  // Native Android private storage (context.getFilesDir())
  const androidBridge = getAndroidBridge();
  if (androidBridge) {
    try {
      const rawRes = androidBridge.saveAutoSnapshot(jsonContent);
      const parsed = JSON.parse(rawRes || '{}');
      notifySnapshotsUpdated();
      if (Array.isArray(parsed.snapshots)) {
        return parsed.snapshots as LocalSnapshotMeta[];
      }
    } catch {
      // Fall through to listSnapshots
    }
    return listLocalSnapshots();
  }

  // Web / Desktop offline IndexedDB rotating 3 slots
  const existing = await readAllIdbSnapshots();
  const byName = new Map<SnapshotFilename, StoredSnapshotRecord>();
  for (const item of existing) {
    byName.set(item.filename, item);
  }

  const nextRecords: StoredSnapshotRecord[] = [];

  // Slot 1: newest snapshot
  nextRecords.push({
    slot: 1,
    filename: 'snapshot-1.json',
    timestamp: new Date().toISOString(),
    sizeBytes: getUtf8ByteSize(jsonContent),
    content: jsonContent,
  });

  // Previous snapshot-1 -> snapshot-2
  const prev1 = byName.get('snapshot-1.json');
  if (prev1) {
    nextRecords.push({
      ...prev1,
      slot: 2,
      filename: 'snapshot-2.json',
    });
  }

  // Previous snapshot-2 -> snapshot-3 (previous snapshot-3 is automatically dropped)
  const prev2 = byName.get('snapshot-2.json');
  if (prev2) {
    nextRecords.push({
      ...prev2,
      slot: 3,
      filename: 'snapshot-3.json',
    });
  }

  await writeAllIdbSnapshots(nextRecords);
  notifySnapshotsUpdated();

  return nextRecords.map(({ slot, filename, timestamp, sizeBytes }) => ({
    slot,
    filename,
    timestamp,
    sizeBytes,
  }));
}

/**
 * 4. LIST LAST 3 LOCAL SNAPSHOTS
 */
export async function listLocalSnapshots(): Promise<LocalSnapshotMeta[]> {
  const androidBridge = getAndroidBridge();
  if (androidBridge) {
    try {
      const raw = androidBridge.listSnapshots();
      const parsed = JSON.parse(raw || '[]');
      if (Array.isArray(parsed)) {
        return (parsed as LocalSnapshotMeta[])
          .filter(item => SNAPSHOT_SLOTS.includes(item.filename))
          .sort((a, b) => a.slot - b.slot)
          .slice(0, 3);
      }
    } catch {
      return [];
    }
    return [];
  }

  const records = await readAllIdbSnapshots();
  return records
    .filter(item => SNAPSHOT_SLOTS.includes(item.filename))
    .sort((a, b) => a.slot - b.slot)
    .slice(0, 3)
    .map(({ slot, filename, timestamp, sizeBytes }) => ({
      slot,
      filename,
      timestamp,
      sizeBytes,
    }));
}

/**
 * 4. READ A SPECIFIC SNAPSHOT FOR RESTORE
 */
export async function readLocalSnapshot(filename: SnapshotFilename): Promise<string | null> {
  if (!SNAPSHOT_SLOTS.includes(filename)) return null;

  const androidBridge = getAndroidBridge();
  if (androidBridge) {
    try {
      const content = androidBridge.readSnapshot(filename);
      return content && content.trim().length > 0 ? content : null;
    } catch {
      return null;
    }
  }

  const records = await readAllIdbSnapshots();
  const match = records.find(r => r.filename === filename);
  return match?.content || null;
}
