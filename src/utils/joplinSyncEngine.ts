/**
 * Joplin-Style Multi-Drive Synchronization & Auto-Backup Engine
 * Supports:
 * 1. Local / OS Synced Folder (File System Access API + IndexedDB handle persistence — works with Syncthing, iCloud Drive, Drive Desktop, Nextcloud Folder)
 * 3. Google Drive (OAuth 2.0 Token / Drive REST v3 appDataFolder or /JivanOS)
 * 4. Dropbox (OAuth 2.0 PKCE / Dropbox API v2 /jivanos-sync.json)
 * 5. Nextcloud & Generic WebDAV (PROPFIND / GET / PUT / MKCOL with automatic server proxy fallback for CORS)
 * 6. S3-Compatible Object Storage (AWS S3, Cloudflare R2, MinIO, Backblaze B2 — WebCrypto SigV4 + proxy fallback)
 *
 * Includes conflict-safe item-level merge (`updatedAt` + `deletedIds` tombstones)
 * and full Personal Details (`profile`) synchronization (display photo, DOB, name, nickname, bio, metrics, currency).
 */

import { JoplinSyncSettings, SyncDriveConfig, SyncDriveId, UserProfile } from '../types';
import { encryptText, decryptText } from './crypto';
import {
  mergeDatedRecordMap,
  sanitizeCheckinSettings,
  sanitizeCheckins,
  sanitizeWaterEntries,
  sanitizeWaterSettings,
} from './healthPack';
import {
  deriveFavoriteIdsFromQuoteSyncData,
  mergeQuoteSyncData,
} from './quoteSync';
import {
  getInMemoryGDriveToken,
  isRunningInIframe,
  isTauriDesktop,
} from '../lib/googleAuth';
import { getValidDriveAccessToken } from './googleDriveSync';
import {
  getConnectedDropboxAccount,
  getValidDropboxAccessToken,
  isNativeAndroidDropboxAvailable,
} from './dropboxSync';
import { isAndroidNativeBackupAvailable } from './localBackupEngine';

export function isStandaloneNativeBuild(): boolean {
  if (typeof window === 'undefined') return false;
  if (isTauriDesktop()) return true;
  if (isAndroidNativeBackupAvailable()) return true;
  const cap = (window as any).Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export function isS3UnavailableOnThisBuild(): boolean {
  return isStandaloneNativeBuild();
}

const VALID_JOPLIN_PRIMARY_TARGETS: ReadonlySet<SyncDriveId> = new Set<SyncDriveId>([
  'local_folder',
  'gdrive',
  'dropbox',
  'webdav',
  'nextcloud',
  's3',
]);

export function normalizeJoplinPrimaryTarget(raw: unknown): SyncDriveId | 'none' {
  if (typeof raw === 'string' && VALID_JOPLIN_PRIMARY_TARGETS.has(raw as SyncDriveId)) {
    if (raw === 's3' && isS3UnavailableOnThisBuild()) {
      return 'none';
    }
    return raw as SyncDriveId;
  }
  return 'none';
}

export const DEFAULT_JOPLIN_SYNC_SETTINGS: JoplinSyncSettings = {
  primaryTarget: 'none',
  autoSyncIntervalMinutes: 15,
  syncOnChange: true,
  syncOnStartup: true,
  syncPersonalDetails: true,
  e2eeEnabled: false,
  e2eePassphrase: '',
  drives: {
    jivanos_vault: {
      id: 'jivanos_vault',
      enabled: false,
      autoBackupEnabled: false,
      label: 'JivanOS Private Vault',
      vaultId: '',
      vaultPin: '',
      lastStatus: 'idle',
    },
    local_folder: {
      id: 'local_folder',
      enabled: false,
      autoBackupEnabled: false,
      label: 'Local / OS Folder',
      folderName: '',
      lastStatus: 'idle',
    },
    gdrive: {
      id: 'gdrive',
      enabled: false,
      autoBackupEnabled: false,
      label: 'Google Drive',
      clientId: '',
      accessToken: '',
      lastStatus: 'idle',
    },
    dropbox: {
      id: 'dropbox',
      enabled: false,
      autoBackupEnabled: false,
      label: 'Dropbox',
      clientId: '',
      accessToken: '',
      lastStatus: 'idle',
    },
    nextcloud: {
      id: 'nextcloud',
      enabled: false,
      autoBackupEnabled: false,
      label: 'Nextcloud',
      serverUrl: '',
      username: '',
      password: '',
      remotePath: '/JivanOS',
      lastStatus: 'idle',
    },
    webdav: {
      id: 'webdav',
      enabled: false,
      autoBackupEnabled: false,
      label: 'WebDAV / Koofr / NAS',
      serverUrl: '',
      username: '',
      password: '',
      remotePath: '/JivanOS',
      lastStatus: 'idle',
    },
    s3: {
      id: 's3',
      enabled: false,
      autoBackupEnabled: false,
      label: 'S3 / R2 / MinIO / B2',
      s3Endpoint: '',
      s3Bucket: '',
      s3Region: '',
      s3AccessKey: '',
      s3SecretKey: '',
      lastStatus: 'idle',
    },
  },
};

// ============================================================================
// 1. IndexedDB Persistence for FileSystemDirectoryHandle (Local / OS Folder)
// ============================================================================
const IDB_NAME = 'jivanos_fs_handles_db';
const IDB_STORE = 'dir_handles';
const IDB_KEY = 'primary_sync_dir';

function openHandleDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDirectoryHandle(handle: any): Promise<void> {
  const db = await openHandleDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSavedDirectoryHandle(): Promise<any | null> {
  try {
    const db = await openHandleDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function pickLocalSyncDirectory(): Promise<{ success: boolean; folderName?: string; error?: string }> {
  try {
    if (isRunningInIframe()) {
      return {
        success: false,
        error:
          'Local folder access is blocked inside embedded preview frames. Open JivanOS in a full browser tab, or use JivanOS Private Vault / Google Drive.',
      };
    }
    const win = window as any;
    if (typeof win.showDirectoryPicker !== 'function') {
      return {
        success: false,
        error:
          'Direct folder access requires Chromium/Edge/Android Chrome outside embedded frames. Use JivanOS Private Vault or Google Drive here.',
      };
    }
    const dirHandle = await win.showDirectoryPicker({
      id: 'jivanos_sync',
      mode: 'readwrite',
    });
    await saveDirectoryHandle(dirHandle);
    return {
      success: true,
      folderName: dirHandle.name || 'Selected Folder',
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { success: false, error: 'Folder selection cancelled.' };
    }
    return {
      success: false,
      error: err?.message || 'Unable to select directory.',
    };
  }
}

async function verifyDirPermission(dirHandle: any, readWrite = true): Promise<boolean> {
  if (!dirHandle) return false;
  try {
    const opts = { mode: readWrite ? 'readwrite' : 'read' };
    if ((await dirHandle.queryPermission(opts)) === 'granted') return true;
    if ((await dirHandle.requestPermission(opts)) === 'granted') return true;
    return false;
  } catch {
    return true;
  }
}

async function readLocalFolderSyncFile(): Promise<string | null> {
  const dirHandle = await getSavedDirectoryHandle();
  if (!dirHandle) return null;
  const hasPerm = await verifyDirPermission(dirHandle, false);
  if (!hasPerm) return null;
  try {
    const fileHandle = await dirHandle.getFileHandle('jivanos-sync.json', { create: false });
    const file = await fileHandle.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

async function writeLocalFolderSyncFile(content: string, isBackupSnapshot = false): Promise<boolean> {
  const dirHandle = await getSavedDirectoryHandle();
  if (!dirHandle) {
    throw new Error('No local sync folder selected. Click "Choose Sync Folder" first.');
  }
  const hasPerm = await verifyDirPermission(dirHandle, true);
  if (!hasPerm) {
    throw new Error('Permission to write to local sync folder was denied.');
  }

  // Always write primary jivanos-sync.json
  const mainFileHandle = await dirHandle.getFileHandle('jivanos-sync.json', { create: true });
  const writable = await mainFileHandle.createWritable();
  await writable.write(content);
  await writable.close();

  // If backup snapshot requested, also write timestamped file inside /backups subfolder
  if (isBackupSnapshot) {
    try {
      const backupsDir = await dirHandle.getDirectoryHandle('backups', { create: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
      const snapHandle = await backupsDir.getFileHandle(`jivanos-backup-${stamp}.json`, { create: true });
      const snapWritable = await snapHandle.createWritable();
      await snapWritable.write(content);
      await snapWritable.close();
    } catch {
      // Non-fatal if subfolder creation isn't supported
    }
  }
  return true;
}

// ============================================================================
// 2. Joplin-Style Item-Level & Personal Profile Conflict-Free Merge
// ============================================================================

function mergeProfile(
  localProf: UserProfile | undefined,
  remoteProf: UserProfile | undefined,
  syncPersonalDetails = true
): UserProfile | undefined {
  if (!syncPersonalDetails) return localProf;
  if (!remoteProf) return localProf;
  if (!localProf) return remoteProf;

  const isLocalGuestDefault =
    (!localProf.name || localProf.name === 'Guest') &&
    !localProf.nickname &&
    !localProf.avatarPhoto &&
    !localProf.dateOfBirth &&
    !localProf.bio;

  const isRemoteGuestDefault =
    (!remoteProf.name || remoteProf.name === 'Guest') &&
    !remoteProf.nickname &&
    !remoteProf.avatarPhoto &&
    !remoteProf.dateOfBirth &&
    !remoteProf.bio;

  if (isLocalGuestDefault && !isRemoteGuestDefault) {
    return { ...localProf, ...remoteProf };
  }
  if (!isLocalGuestDefault && isRemoteGuestDefault) {
    return localProf;
  }

  const localTime = localProf.updatedAt ? new Date(localProf.updatedAt).getTime() : 0;
  const remoteTime = remoteProf.updatedAt ? new Date(remoteProf.updatedAt).getTime() : 0;

  const primary = remoteTime > localTime ? remoteProf : localProf;
  const secondary = remoteTime > localTime ? localProf : remoteProf;

  return {
    ...secondary,
    ...primary,
    name:
      primary.name && primary.name !== 'Guest'
        ? primary.name
        : secondary.name && secondary.name !== 'Guest'
        ? secondary.name
        : 'Guest',
    nickname: primary.nickname || secondary.nickname || '',
    identifier: primary.identifier || secondary.identifier || '',
    email: primary.email || secondary.email || primary.identifier || secondary.identifier || '',
    avatarPhoto: primary.avatarPhoto || secondary.avatarPhoto || '',
    bio: primary.bio || secondary.bio || '',
    dateOfBirth: primary.dateOfBirth || secondary.dateOfBirth || '',
    heightCm: primary.heightCm ?? secondary.heightCm,
    weightKg: primary.weightKg ?? secondary.weightKg,
    gender:
      primary.gender && primary.gender !== 'unspecified'
        ? primary.gender
        : secondary.gender || 'unspecified',
    preferredCurrency: primary.preferredCurrency || secondary.preferredCurrency || 'INR',
    updatedAt:
      remoteTime > localTime
        ? remoteProf.updatedAt || new Date().toISOString()
        : localProf.updatedAt || new Date().toISOString(),
    lastSyncedAt: new Date().toISOString(),
  };
}

function getItemTimestamp(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  const raw = item.updatedAt || item.completedAt || item.loggedAt || item.paidAt || item.createdAt;
  if (!raw) return 0;
  const parsed = new Date(raw).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function mergeEntityArray(localArr: any[] = [], remoteArr: any[] = [], deletedSet: Set<string>): any[] {
  const map = new Map<string, any>();

  for (const item of localArr) {
    if (!item || !item.id) continue;
    if (deletedSet.has(item.id)) continue;
    map.set(item.id, item);
  }

  for (const rItem of remoteArr) {
    if (!rItem || !rItem.id) continue;
    if (deletedSet.has(rItem.id)) continue;
    const existing = map.get(rItem.id);
    if (!existing) {
      map.set(rItem.id, rItem);
    } else {
      const lTime = getItemTimestamp(existing);
      const rTime = getItemTimestamp(rItem);
      // For habits, also merge completionHistory keys so no checked day is ever lost
      if (existing.completionHistory && rItem.completionHistory) {
        const mergedHistory = {
          ...existing.completionHistory,
          ...rItem.completionHistory,
        };
        const winner = rTime >= lTime ? rItem : existing;
        map.set(rItem.id, {
          ...winner,
          completionHistory: mergedHistory,
          bestStreak: Math.max(existing.bestStreak || 0, rItem.bestStreak || 0),
        });
      } else {
        map.set(rItem.id, rTime > lTime ? rItem : existing);
      }
    }
  }

  return Array.from(map.values());
}

function mergeRoutineArray(localArr: any[] = [], remoteArr: any[] = [], deletedSet: Set<string>): any[] {
  const mergedRoutines = mergeEntityArray(localArr, remoteArr, deletedSet);
  const localById = new Map<string, any>();
  const remoteById = new Map<string, any>();
  for (const r of Array.isArray(localArr) ? localArr : []) {
    if (r && r.id) localById.set(r.id, r);
  }
  for (const r of Array.isArray(remoteArr) ? remoteArr : []) {
    if (r && r.id) remoteById.set(r.id, r);
  }
  return mergedRoutines.map(routine => {
    const lItems = Array.isArray(localById.get(routine.id)?.items) ? localById.get(routine.id).items : [];
    const rItems = Array.isArray(remoteById.get(routine.id)?.items) ? remoteById.get(routine.id).items : [];
    return {
      ...routine,
      items: mergeEntityArray(lItems, rItems, deletedSet),
    };
  });
}

export function mergeSyncPayloads(
  localRaw: string | Record<string, any>,
  remoteRaw: string | Record<string, any>,
  syncPersonalDetails = true
): Record<string, any> {
  const localObj = typeof localRaw === 'string' ? JSON.parse(localRaw) : localRaw;
  const remoteObj = typeof remoteRaw === 'string' ? JSON.parse(remoteRaw) : remoteRaw;

  if (!remoteObj || typeof remoteObj !== 'object') return localObj;
  if (!localObj || typeof localObj !== 'object') return remoteObj;

  const localDeleted: string[] = Array.isArray(localObj.deletedIds) ? localObj.deletedIds : [];
  const remoteDeleted: string[] = Array.isArray(remoteObj.deletedIds) ? remoteObj.deletedIds : [];
  const deletedSet = new Set<string>([...localDeleted, ...remoteDeleted]);

  const localExportedTime = localObj.exportedAt ? new Date(localObj.exportedAt).getTime() : 0;
  const remoteExportedTime = remoteObj.exportedAt ? new Date(remoteObj.exportedAt).getTime() : 0;
  const preferRemoteScalar = remoteExportedTime > localExportedTime;

  const mergedProfile = mergeProfile(localObj.profile, remoteObj.profile, syncPersonalDetails);

  // Merge hydration logs for today if same day
  const mergedHydration = preferRemoteScalar
    ? { ...localObj.hydration, ...remoteObj.hydration }
    : { ...remoteObj.hydration, ...localObj.hydration };
  if (localObj.hydration?.todayLogs && remoteObj.hydration?.todayLogs) {
    mergedHydration.todayLogs = mergeEntityArray(
      localObj.hydration.todayLogs,
      remoteObj.hydration.todayLogs,
      deletedSet
    );
  }

  const hasQuoteLibrary = Boolean(localObj.quoteLibrary || remoteObj.quoteLibrary);
  const mergedQuoteLibrary = hasQuoteLibrary
    ? mergeQuoteSyncData(localObj.quoteLibrary, remoteObj.quoteLibrary)
    : undefined;
  const mergedFavoriteQuoteIds = mergedQuoteLibrary
    ? deriveFavoriteIdsFromQuoteSyncData(mergedQuoteLibrary)
    : Array.from(
        new Set([...(localObj.favoriteQuoteIds || []), ...(remoteObj.favoriteQuoteIds || [])])
      );

  return {
    ...localObj,
    ...remoteObj,
    version: 2,
    profile: mergedProfile,
    tasks: mergeEntityArray(localObj.tasks, remoteObj.tasks, deletedSet),
    medications: mergeEntityArray(localObj.medications, remoteObj.medications, deletedSet),
    doseLogs: mergeEntityArray(localObj.doseLogs, remoteObj.doseLogs, deletedSet),
    habits: mergeEntityArray(localObj.habits, remoteObj.habits, deletedSet),
    routines: mergeRoutineArray(localObj.routines, remoteObj.routines, deletedSet),
    goals: mergeEntityArray(localObj.goals, remoteObj.goals, deletedSet),
    bills: mergeEntityArray(localObj.bills, remoteObj.bills, deletedSet),
    scheduleItems: mergeEntityArray(
      localObj.scheduleItems || localObj.schedule,
      remoteObj.scheduleItems || remoteObj.schedule,
      deletedSet
    ),
    inboxItems: mergeEntityArray(localObj.inboxItems, remoteObj.inboxItems, deletedSet),
    todoLists: mergeEntityArray(localObj.todoLists, remoteObj.todoLists, deletedSet),
    listGroups: mergeEntityArray(localObj.listGroups, remoteObj.listGroups, deletedSet),
    tags: mergeEntityArray(localObj.tags, remoteObj.tags, deletedSet),
    widgets: preferRemoteScalar ? remoteObj.widgets || localObj.widgets : localObj.widgets || remoteObj.widgets,
    hydration: mergedHydration,
    waterEntries: mergeDatedRecordMap(
      sanitizeWaterEntries(localObj.waterEntries),
      sanitizeWaterEntries(remoteObj.waterEntries),
      deletedSet,
      'water:'
    ),
    waterSettings: preferRemoteScalar
      ? sanitizeWaterSettings(remoteObj.waterSettings ?? localObj.waterSettings)
      : sanitizeWaterSettings(localObj.waterSettings ?? remoteObj.waterSettings),
    checkins: mergeDatedRecordMap(
      sanitizeCheckins(localObj.checkins),
      sanitizeCheckins(remoteObj.checkins),
      deletedSet,
      'checkin:'
    ),
    checkinSettings: preferRemoteScalar
      ? sanitizeCheckinSettings(remoteObj.checkinSettings ?? localObj.checkinSettings)
      : sanitizeCheckinSettings(localObj.checkinSettings ?? remoteObj.checkinSettings),
    currency: mergedProfile?.preferredCurrency || (preferRemoteScalar ? remoteObj.currency : localObj.currency) || 'INR',
    theme: preferRemoteScalar ? remoteObj.theme || localObj.theme : localObj.theme || remoteObj.theme,
    themeStyle: preferRemoteScalar ? remoteObj.themeStyle || localObj.themeStyle : localObj.themeStyle || remoteObj.themeStyle,
    accentTone: preferRemoteScalar ? remoteObj.accentTone || localObj.accentTone : localObj.accentTone || remoteObj.accentTone,
    appLogo: preferRemoteScalar ? remoteObj.appLogo || localObj.appLogo : localObj.appLogo || remoteObj.appLogo,
    favoriteQuoteIds: mergedFavoriteQuoteIds,
    ...(mergedQuoteLibrary ? { quoteLibrary: mergedQuoteLibrary } : {}),
    deletedIds: Array.from(deletedSet).slice(-500),
    exportedAt: new Date().toISOString(),
  };
}

// ============================================================================
// 3. Optional E2EE Envelope Wrap / Unwrap
// ============================================================================

export async function encodeSyncEnvelope(
  plainJsonStr: string,
  e2eeEnabled: boolean,
  passphrase?: string
): Promise<string> {
  if (!e2eeEnabled || !passphrase || !passphrase.trim()) {
    return plainJsonStr;
  }
  const encrypted = await encryptText(plainJsonStr, passphrase.trim());
  return JSON.stringify({
    __jivanos_e2ee: true,
    version: 2,
    updatedAt: new Date().toISOString(),
    ...encrypted,
  });
}

export async function decodeSyncEnvelope(
  rawStr: string,
  passphrase?: string
): Promise<string> {
  if (!rawStr) return '';
  try {
    const parsed = JSON.parse(rawStr);
    if (parsed && parsed.encrypted === true && parsed.payload?.cipherText && parsed.payload?.iv && parsed.payload?.salt) {
      if (!passphrase || !passphrase.trim()) {
        throw new Error('Remote sync vault is encrypted. Please enter your E2EE Sync Passphrase in Sync Settings.');
      }
      const decrypted = await decryptText(parsed.payload, passphrase.trim());
      try {
        const inner = JSON.parse(decrypted);
        if (inner && inner.app === 'JivanOS' && inner.data && typeof inner.data === 'object') {
          return JSON.stringify(inner.data);
        }
      } catch {}
      return decrypted;
    }
    if (parsed && parsed.__jivanos_e2ee && parsed.cipherText && parsed.iv && parsed.salt) {
      if (!passphrase || !passphrase.trim()) {
        throw new Error('Remote sync vault is encrypted. Please enter your E2EE Sync Passphrase in Sync Settings.');
      }
      return await decryptText(
        {
          cipherText: parsed.cipherText,
          iv: parsed.iv,
          salt: parsed.salt,
        },
        passphrase.trim()
      );
    }
    if (parsed && parsed.app === 'JivanOS' && parsed.data && typeof parsed.data === 'object') {
      return JSON.stringify(parsed.data);
    }
    return typeof parsed === 'object' ? JSON.stringify(parsed) : rawStr;
  } catch (err: any) {
    if (err?.message?.includes('E2EE') || err?.message?.includes('Decryption failed')) {
      throw err;
    }
    return rawStr;
  }
}

// ============================================================================
// 4. Drive Adapters: WebDAV/Nextcloud, S3/R2/MinIO, Google Drive, Dropbox
// ============================================================================

async function webdavRequest(
  cfg: SyncDriveConfig,
  method: 'PROPFIND' | 'GET' | 'PUT' | 'MKCOL',
  fileName = 'jivanos-sync.json',
  bodyContent?: string
): Promise<{ status: number; text: string }> {
  const base = (cfg.serverUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('WebDAV / Nextcloud Server URL is required.');
  const cleanRemoteDir = (cfg.remotePath || '/JivanOS').trim().replace(/^\/+/, '').replace(/\/+$/, '');
  const targetUrl = fileName
    ? `${base}/${cleanRemoteDir ? cleanRemoteDir + '/' : ''}${fileName}`
    : `${base}/${cleanRemoteDir}`;

  const authHeader = 'Basic ' + btoa(`${cfg.username || ''}:${cfg.password || ''}`);

  // Try direct browser fetch first (works in native APK / CORS-enabled Nextcloud)
  try {
    const headers: Record<string, string> = {
      Authorization: authHeader,
    };
    if (method === 'PROPFIND') headers['Depth'] = '0';
    if (method === 'PUT') headers['Content-Type'] = 'application/json; charset=utf-8';

    const res = await fetch(targetUrl, {
      method,
      headers,
      body: method === 'PUT' ? bodyContent : undefined,
    });
    const text = method === 'GET' ? await res.text() : '';
    return { status: res.status, text };
  } catch (directErr: any) {
    if (isTauriDesktop()) {
      const detail = directErr?.message ? ` (${directErr.message})` : '';
      throw new Error(
        `WebDAV / Nextcloud request failed on desktop. Your server must allow cross-origin requests (CORS) for this app${detail}.`
      );
    }
    // Fallback to server proxy when running in browser with strict CORS
    const proxyRes = await fetch('/api/backup/webdav-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUrl,
        method,
        username: cfg.username || '',
        password: cfg.password || '',
        content: bodyContent,
      }),
    });
    const data = await proxyRes.json();
    if (!data.success && data.error) {
      throw new Error(data.error);
    }
    return { status: data.status || 200, text: data.body || '' };
  }
}

async function s3Request(
  cfg: SyncDriveConfig,
  method: 'GET' | 'PUT',
  objectKey = 'jivanos-sync.json',
  bodyContent?: string
): Promise<{ status: number; text: string }> {
  if (isS3UnavailableOnThisBuild()) {
    throw new Error('Available on the web-hosted build only');
  }
  if (!cfg.s3Endpoint || !cfg.s3Bucket || !cfg.s3AccessKey || !cfg.s3SecretKey) {
    throw new Error('S3 Endpoint, Bucket, Access Key, and Secret Key are required.');
  }
  const res = await fetch('/api/backup/s3-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: cfg.s3Endpoint.trim(),
      bucket: cfg.s3Bucket.trim(),
      region: (cfg.s3Region || 'auto').trim(),
      accessKey: cfg.s3AccessKey.trim(),
      secretKey: cfg.s3SecretKey.trim(),
      objectKey,
      method,
      content: bodyContent,
    }),
  });
  const data = await res.json();
  if (!data.success && data.error) {
    throw new Error(data.error);
  }
  return { status: data.status || 200, text: data.body || '' };
}

async function resolveGoogleDriveTokenAsync(cfg: SyncDriveConfig): Promise<string> {
  const direct = (cfg.accessToken || '').trim();
  if (direct) return direct;
  const refreshed = await getValidDriveAccessToken();
  return (refreshed || getInMemoryGDriveToken() || '').trim();
}

async function googleDriveFindSyncFile(token: string, fileName = 'jivanos-sync.enc'): Promise<string | null> {
  const q = encodeURIComponent(`name = '${fileName}' and trashed = false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=appDataFolder&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${token.trim()}` },
    }
  );
  if (!res.ok) {
    throw new Error(`Google Drive HTTP ${res.status}: Please reconnect Google Drive.`);
  }
  const data = await res.json();
  if (Array.isArray(data.files) && data.files.length > 0) {
    return data.files[0].id;
  }
  return null;
}

async function googleDrivePull(cfg: SyncDriveConfig): Promise<string | null> {
  const token = await resolveGoogleDriveTokenAsync(cfg);
  if (!token) throw new Error('Google Drive is not connected for this session. Click Sign in with Google first.');
  let fileId = await googleDriveFindSyncFile(token, 'jivanos-sync.enc');
  if (!fileId) {
    fileId = await googleDriveFindSyncFile(token, 'backup.json');
  }
  if (!fileId) {
    fileId = await googleDriveFindSyncFile(token, 'jivanos-sync.json');
  }
  if (!fileId) return null;
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return await res.text();
}

async function googleDrivePush(cfg: SyncDriveConfig, content: string, fileName = 'jivanos-sync.enc'): Promise<boolean> {
  const token = await resolveGoogleDriveTokenAsync(cfg);
  if (!token) throw new Error('Google Drive is not connected for this session. Click Sign in with Google first.');
  const existingId = fileName === 'jivanos-sync.enc' ? await googleDriveFindSyncFile(token, fileName) : null;

  if (existingId) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: content,
      }
    );
    if (!res.ok) throw new Error(`Google Drive update failed (HTTP ${res.status}).`);
    return true;
  } else {
    const metadata = { name: fileName, parents: ['appDataFolder'], mimeType: 'application/json' };
    const boundary = 'jivanos_gdrive_boundary_' + Date.now();
    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${content}\r\n` +
      `--${boundary}--`;

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );
    if (!res.ok) throw new Error(`Google Drive upload failed (HTTP ${res.status}).`);
    return true;
  }
}

async function dropboxPull(_cfg: SyncDriveConfig): Promise<string | null> {
  const token = await getValidDropboxAccessToken();
  const res = await fetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Dropbox-API-Arg': JSON.stringify({ path: '/backup.json' }),
    },
  });
  if (res.status === 409) return null; // path/not_found
  if (!res.ok) {
    throw new Error(`Dropbox sync failed (HTTP ${res.status}). Please reconnect Dropbox.`);
  }
  return await res.text();
}

async function dropboxPush(_cfg: SyncDriveConfig, content: string, fileName = 'backup.json'): Promise<boolean> {
  const token = await getValidDropboxAccessToken();
  const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({
        path: `/${fileName}`,
        mode: 'overwrite',
        autorename: false,
        mute: true,
      }),
    },
    body: content,
  });
  if (!res.ok) {
    throw new Error(`Dropbox upload failed (HTTP ${res.status}). Please reconnect Dropbox.`);
  }
  return true;
}

// ============================================================================
// 5. Unified Pull / Push / Sync Execution Across Any Drive
// ============================================================================

async function jivanosVaultPull(cfg: SyncDriveConfig): Promise<string | null> {
  const vaultId = (cfg.vaultId || '').trim();
  if (!vaultId || vaultId.length < 4) {
    throw new Error('Enter a Private Vault Key (at least 4 characters) to sync.');
  }
  const headers: Record<string, string> = {};
  if (cfg.vaultPin?.trim()) headers['x-vault-pin'] = cfg.vaultPin.trim();

  const res = await fetch(`/api/sync/vault/${encodeURIComponent(vaultId)}`, { headers });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Private Vault HTTP ${res.status}`);
  }
  return data.payload || null;
}

async function jivanosVaultPush(cfg: SyncDriveConfig, content: string): Promise<boolean> {
  const vaultId = (cfg.vaultId || '').trim();
  if (!vaultId || vaultId.length < 4) {
    throw new Error('Enter a Private Vault Key (at least 4 characters) to sync.');
  }
  const res = await fetch(`/api/sync/vault/${encodeURIComponent(vaultId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      payload: content,
      pin: cfg.vaultPin?.trim() || undefined,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Private Vault upload failed (HTTP ${res.status})`);
  }
  return true;
}

export async function fetchServerOAuthDefaults(): Promise<{
  gdriveClientId: string;
  dropboxClientId: string;
}> {
  try {
    const res = await fetch('/api/sync/oauth-config');
    if (res.ok) {
      const data = await res.json();
      return {
        gdriveClientId: data.gdriveClientId || '',
        dropboxClientId: data.dropboxClientId || '',
      };
    }
  } catch {}
  return {
    gdriveClientId: '',
    dropboxClientId: '',
  };
}

export async function pullFromDrive(
  driveId: SyncDriveId,
  cfg: SyncDriveConfig
): Promise<string | null> {
  switch (driveId) {
    case 'jivanos_vault':
      return await jivanosVaultPull(cfg);
    case 'local_folder':
      return await readLocalFolderSyncFile();
    case 'nextcloud':
    case 'webdav': {
      const res = await webdavRequest(cfg, 'GET', 'jivanos-sync.json');
      if (res.status === 200 && res.text && res.text.trim().length > 2) {
        return res.text;
      }
      return null;
    }
    case 's3': {
      const res = await s3Request(cfg, 'GET', 'jivanos-sync.json');
      if (res.status === 200 && res.text && res.text.trim().length > 2) {
        return res.text;
      }
      return null;
    }
    case 'gdrive':
      return await googleDrivePull(cfg);
    case 'dropbox':
      return await dropboxPull(cfg);
    default:
      return null;
  }
}

export async function pushToDrive(
  driveId: SyncDriveId,
  cfg: SyncDriveConfig,
  encodedContent: string,
  options?: { isBackupSnapshot?: boolean; email?: string }
): Promise<boolean> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
  const snapshotName = options?.isBackupSnapshot ? `jivanos-backup-${stamp}.json` : 'jivanos-sync.json';

  switch (driveId) {
    case 'jivanos_vault':
      return await jivanosVaultPush(cfg, encodedContent);
    case 'local_folder':
      return await writeLocalFolderSyncFile(encodedContent, options?.isBackupSnapshot);
    case 'nextcloud':
    case 'webdav': {
      try {
        await webdavRequest(cfg, 'MKCOL', '');
      } catch {}
      await webdavRequest(cfg, 'PUT', 'jivanos-sync.json', encodedContent);
      if (options?.isBackupSnapshot) {
        try {
          await webdavRequest(cfg, 'PUT', snapshotName, encodedContent);
        } catch {}
      }
      return true;
    }
    case 's3': {
      await s3Request(cfg, 'PUT', 'jivanos-sync.json', encodedContent);
      if (options?.isBackupSnapshot) {
        try {
          await s3Request(cfg, 'PUT', `backups/${snapshotName}`, encodedContent);
        } catch {}
      }
      return true;
    }
    case 'gdrive': {
      await googleDrivePush(cfg, encodedContent, 'jivanos-sync.enc');
      if (options?.isBackupSnapshot) {
        try {
          await googleDrivePush(cfg, encodedContent, snapshotName);
        } catch {}
      }
      return true;
    }
    case 'dropbox': {
      await dropboxPush(cfg, encodedContent, 'backup.json');
      if (options?.isBackupSnapshot) {
        try {
          await dropboxPush(cfg, encodedContent, `backups/${snapshotName}`);
        } catch {}
      }
      return true;
    }
    default:
      return false;
  }
}

/**
 * OAuth Popup Helper for Google Drive and Dropbox
 * Opens the provider's OAuth 2.0 URL directly in a popup and receives the access token via postMessage from /auth/oauth-callback
 */
export function launchDriveOAuthPopup(
  driveId: 'gdrive',
  clientId: string
): Promise<{ accessToken: string }> {
  return new Promise((resolve, reject) => {
    const cleanClientId = (clientId || '').trim();
    if (!cleanClientId) {
      reject(new Error(`OAuth Client ID is required for ${driveId}.`));
      return;
    }

    const redirectUri = `${window.location.origin}/auth/oauth-callback`;
    const state = `${driveId}_${Math.random().toString(36).slice(2, 10)}`;
    const params = new URLSearchParams({
      client_id: cleanClientId,
      redirect_uri: redirectUri,
      response_type: 'token',
      scope: 'https://www.googleapis.com/auth/drive.appdata',
      include_granted_scopes: 'true',
      prompt: 'select_account',
      state,
    });
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

    const popup = window.open(authUrl, `jivanos_oauth_${driveId}`, 'width=560,height=680');
    if (!popup) {
      reject(new Error('Popup was blocked by the browser. Please allow popups for this site and try again.'));
      return;
    }

    const timeout = setTimeout(() => {
      window.removeEventListener('message', handleMsg);
      reject(new Error('OAuth connection timed out.'));
    }, 120000);

    function handleMsg(event: MessageEvent) {
      if (event.data?.type === 'JIVANOS_DRIVE_OAUTH_TOKEN' && event.data?.accessToken) {
        clearTimeout(timeout);
        window.removeEventListener('message', handleMsg);
        resolve({ accessToken: event.data.accessToken });
      } else if (event.data?.type === 'JIVANOS_DRIVE_OAUTH_ERROR') {
        clearTimeout(timeout);
        window.removeEventListener('message', handleMsg);
        reject(new Error(event.data.error || 'OAuth authorization failed.'));
      }
    }

    window.addEventListener('message', handleMsg);
  });
}

/**
 * Joplin-style "Check Synchronisation Configuration" diagnostic tester.
 * Verifies connectivity, credentials, and permissions cleanly before running sync.
 */
export async function testDriveConnection(
  driveId: SyncDriveId,
  cfg: SyncDriveConfig
): Promise<{ success: boolean; message: string }> {
  try {
    switch (driveId) {
      case 'jivanos_vault': {
        const vaultId = (cfg.vaultId || '').trim();
        if (!vaultId || vaultId.length < 4) {
          return { success: false, message: 'Enter a Vault Pairing Key (minimum 4 characters).' };
        }
        const headers: Record<string, string> = {};
        if (cfg.vaultPin?.trim()) headers['x-vault-pin'] = cfg.vaultPin.trim();
        const res = await fetch(`/api/sync/vault/${encodeURIComponent(vaultId)}?ping=1`, { headers });
        const data = await res.json();
        if (!res.ok || !data.success) {
          return { success: false, message: data.error || `Vault check failed (HTTP ${res.status}).` };
        }
        return {
          success: true,
          message: data.exists
            ? `Success! Vault "${data.vaultId}" reachable (revision #${data.version}, last updated ${new Date(data.updatedAt).toLocaleString()}).`
            : `Success! Vault Key "${data.vaultId}" is ready for your first sync push.`,
        };
      }
      case 'local_folder': {
        const handle = await getSavedDirectoryHandle();
        if (!handle) {
          return { success: false, message: 'No local sync folder selected yet. Click "Choose Local Sync Folder".' };
        }
        const granted = await verifyDirPermission(handle, true);
        if (!granted) {
          return { success: false, message: 'Read/Write permission to the selected folder was denied.' };
        }
        return {
          success: true,
          message: `Success! Folder "${handle.name || cfg.folderName || 'Sync Folder'}" has read & write access.`,
        };
      }
      case 'gdrive': {
        const token = await resolveGoogleDriveTokenAsync(cfg);
        if (!token) {
          return { success: false, message: 'Google Drive is not connected for this session. Click Sign in with Google first.' };
        }
        const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          return { success: false, message: `Google Drive authorization expired (HTTP ${res.status}). Sign in with Google again to reconnect.` };
        }
        const data = await res.json();
        return {
          success: true,
          message: `Connected to Google Drive (${data.user?.emailAddress || data.user?.displayName || 'Authorized'}).`,
        };
      }
      case 'dropbox': {
        const account = getConnectedDropboxAccount();
        if (isNativeAndroidDropboxAvailable() && account?.connected) {
          return {
            success: true,
            message: `Connected as ${account.email || account.name}.`,
          };
        }
        try {
          const token = await getValidDropboxAccessToken();
          const res = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) {
            return { success: false, message: `Dropbox session expired (HTTP ${res.status}). Click Connect Dropbox to sign in again.` };
          }
          const data = await res.json();
          return {
            success: true,
            message: `Connected as ${data.email || data.name?.display_name || 'Dropbox'}.`,
          };
        } catch {
          return { success: false, message: 'Dropbox is not connected yet. Click Connect Dropbox to sign in.' };
        }
      }
      case 'nextcloud':
      case 'webdav': {
        if (!cfg.serverUrl?.trim()) {
          return { success: false, message: 'Enter your WebDAV / Nextcloud server URL.' };
        }
        const res = await webdavRequest(cfg, 'PROPFIND', '');
        if (res.status === 401 || res.status === 403) {
          return { success: false, message: `Authentication failed (HTTP ${res.status}). Verify username & app password.` };
        }
        if (res.status >= 200 && res.status < 400) {
          return { success: true, message: `Success! WebDAV endpoint responded cleanly (HTTP ${res.status}).` };
        }
        return { success: true, message: `Endpoint reachable (HTTP ${res.status}). Will auto-create folder on first sync.` };
      }
      case 's3': {
        if (isS3UnavailableOnThisBuild()) {
          return { success: false, message: 'Available on the web-hosted build only' };
        }
        if (!cfg.s3Endpoint?.trim() || !cfg.s3Bucket?.trim() || !cfg.s3AccessKey?.trim() || !cfg.s3SecretKey?.trim()) {
          return { success: false, message: 'S3 Endpoint, Bucket, Access Key ID, and Secret Access Key are required.' };
        }
        const res = await s3Request(cfg, 'GET', 'jivanos-sync.json');
        if (res.status === 403) {
          return { success: false, message: 'S3 rejected credentials (HTTP 403 Signature/Access Denied).' };
        }
        return {
          success: true,
          message:
            res.status === 200
              ? `Success! Connected to bucket "${cfg.s3Bucket}" and found existing sync file.`
              : `Success! Bucket "${cfg.s3Bucket}" reachable (HTTP ${res.status}). Ready to sync.`,
        };
      }
      default:
        return { success: false, message: 'Unsupported sync target.' };
    }
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Configuration check failed.',
    };
  }
}

export interface ExecuteDriveSyncParams {
  joplinSyncSettings: JoplinSyncSettings;
  specificDriveId?: SyncDriveId;
  options?: { isBackupSnapshot?: boolean };
  email?: string;
  compilePayload: () => string;
  importBackupJSON: (json: string) => void;
  setIsApplyingRemoteSync: (applying: boolean) => void;
  updateDriveConfig: (driveId: SyncDriveId, cfg: Partial<SyncDriveConfig>) => void;
  setSyncStatus: (status: 'synced' | 'syncing' | 'offline' | 'error') => void;
  setLastSyncTime: (iso: string) => void;
  persistLastSyncTime: (iso: string) => void;
}

async function isDriveConfigPresent(
  driveId: SyncDriveId,
  cfg: SyncDriveConfig
): Promise<boolean> {
  switch (driveId) {
    case 'webdav':
    case 'nextcloud':
      return Boolean(cfg.serverUrl?.trim());
    case 's3':
      return Boolean(
        cfg.s3Endpoint?.trim() &&
          cfg.s3Bucket?.trim() &&
          cfg.s3AccessKey?.trim() &&
          cfg.s3SecretKey?.trim()
      );
    case 'jivanos_vault':
      return Boolean(cfg.vaultId && cfg.vaultId.trim().length >= 4);
    case 'local_folder':
      return Boolean(cfg.folderName?.trim()) || Boolean(await getSavedDirectoryHandle());
    case 'gdrive':
      return Boolean(
        (cfg.accessToken || '').trim() ||
          getInMemoryGDriveToken() ||
          (await getValidDriveAccessToken())
      );
    case 'dropbox':
      return Boolean(
        (cfg.accessToken || '').trim() || getConnectedDropboxAccount()?.connected
      );
    default:
      return false;
  }
}

function formatConfiguredDriveError(
  driveId: SyncDriveId,
  label: string,
  rawReason: string
): string {
  const cleanReason = (rawReason || 'Sync encountered an error.').trim();
  const lower = cleanReason.toLowerCase();
  const namesProvider =
    lower.includes(label.toLowerCase()) ||
    lower.includes(driveId.toLowerCase()) ||
    (driveId === 'webdav' && lower.includes('webdav')) ||
    (driveId === 'nextcloud' && (lower.includes('nextcloud') || lower.includes('webdav'))) ||
    (driveId === 's3' && lower.includes('s3')) ||
    (driveId === 'gdrive' && lower.includes('google drive')) ||
    (driveId === 'jivanos_vault' && lower.includes('vault')) ||
    (driveId === 'local_folder' && lower.includes('local'));
  return namesProvider ? cleanReason : `Upload to ${label} failed: ${cleanReason}`;
}

/**
 * Core Joplin-style bi-directional sync & multi-drive auto-backup executor used by AppContext.syncDriveNow.
 */
export async function executeDriveSync(
  params: ExecuteDriveSyncParams
): Promise<{ success: boolean; message: string }> {
  const {
    joplinSyncSettings,
    specificDriveId,
    options,
    email,
    compilePayload,
    importBackupJSON,
    setIsApplyingRemoteSync,
    updateDriveConfig,
    setSyncStatus,
    setLastSyncTime,
    persistLastSyncTime,
  } = params;

  const targetDriveId: SyncDriveId | 'none' =
    specificDriveId ||
    (joplinSyncSettings.primaryTarget !== 'none'
      ? joplinSyncSettings.primaryTarget
      : 'none');

  const allDriveIds = Object.keys(joplinSyncSettings.drives) as SyncDriveId[];
  const mirrorCandidateIds = allDriveIds.filter(
    (dId) => dId !== targetDriveId && Boolean(joplinSyncSettings.drives[dId]?.autoBackupEnabled)
  );

  if (targetDriveId === 'none' && mirrorCandidateIds.length === 0) {
    return {
      success: false,
      message: 'No sync target configured',
    };
  }

  if (targetDriveId !== 'none') {
    const driveCfg = joplinSyncSettings.drives[targetDriveId];
    if (!driveCfg) {
      return {
        success: false,
        message: 'No sync target configured',
      };
    }
    if (targetDriveId === 's3' && isS3UnavailableOnThisBuild()) {
      setSyncStatus('error');
      return {
        success: false,
        message: 'Available on the web-hosted build only',
      };
    }
    if (!driveCfg.enabled && !(await isDriveConfigPresent(targetDriveId, driveCfg))) {
      return {
        success: false,
        message: 'No sync target configured',
      };
    }
  }

  const nowIso = new Date().toISOString();
  setSyncStatus('syncing');

  try {
    let currentPlainJson = compilePayload();
    let primaryWritten = false;

    // Step 1: If we have a primary or specified drive, pull & merge first
    if (targetDriveId !== 'none') {
      const driveCfg = joplinSyncSettings.drives[targetDriveId];
      const targetLabel = driveCfg.label || targetDriveId;
      updateDriveConfig(targetDriveId, { lastStatus: 'syncing', lastError: undefined });

      try {
        const rawRemote = await pullFromDrive(targetDriveId, driveCfg);
        if (rawRemote && rawRemote.trim().length > 2) {
          const decodedRemote = await decodeSyncEnvelope(rawRemote, joplinSyncSettings.e2eePassphrase);
          const mergedObj = mergeSyncPayloads(
            currentPlainJson,
            decodedRemote,
            joplinSyncSettings.syncPersonalDetails
          );
          currentPlainJson = JSON.stringify(mergedObj);
          setIsApplyingRemoteSync(true);
          importBackupJSON(currentPlainJson);
          setTimeout(() => {
            setIsApplyingRemoteSync(false);
          }, 1200);
        }
      } catch (pullErr: any) {
        // If first-time push or 404, continue to push
        if (pullErr?.message?.includes('E2EE') || pullErr?.message?.includes('Decryption')) {
          throw pullErr;
        }
      }

      // Step 2: Encode (optional E2EE) and push merged state to target drive
      const encodedPayload = await encodeSyncEnvelope(
        currentPlainJson,
        joplinSyncSettings.e2eeEnabled,
        joplinSyncSettings.e2eePassphrase
      );

      const pushed = await pushToDrive(targetDriveId, driveCfg, encodedPayload, {
        isBackupSnapshot: options?.isBackupSnapshot,
        email,
      });

      if (!pushed) {
        throw new Error(`Upload to ${targetLabel} failed: upload was not confirmed.`);
      }

      primaryWritten = true;
      updateDriveConfig(targetDriveId, {
        enabled: true,
        lastStatus: 'synced',
        lastSyncedAt: nowIso,
        lastBackupAt: options?.isBackupSnapshot ? nowIso : driveCfg.lastBackupAt,
        lastError: undefined,
      });
    }

    // Step 3: Mirror to all other drives marked with `autoBackupEnabled: true`
    const mirroredDrives: string[] = [];
    const mirrorErrors: string[] = [];
    if (mirrorCandidateIds.length > 0) {
      const encodedForBackups = await encodeSyncEnvelope(
        currentPlainJson,
        joplinSyncSettings.e2eeEnabled,
        joplinSyncSettings.e2eePassphrase
      );

      for (const dId of mirrorCandidateIds) {
        const dCfg = joplinSyncSettings.drives[dId];
        const dLabel = dCfg?.label || dId;
        try {
          const mirrored = await pushToDrive(dId, dCfg, encodedForBackups, {
            isBackupSnapshot: true,
            email,
          });
          if (mirrored) {
            updateDriveConfig(dId, {
              lastBackupAt: nowIso,
              lastStatus: 'synced',
              lastError: undefined,
            });
            mirroredDrives.push(dLabel);
          } else {
            const msg = `Upload to ${dLabel} failed: upload was not confirmed.`;
            mirrorErrors.push(msg);
            updateDriveConfig(dId, {
              lastStatus: 'error',
              lastError: msg,
            });
          }
        } catch (mirrorErr: any) {
          const msg = formatConfiguredDriveError(
            dId,
            dLabel,
            mirrorErr?.message || 'Auto-backup failed'
          );
          mirrorErrors.push(msg);
          updateDriveConfig(dId, {
            lastStatus: 'error',
            lastError: msg,
          });
        }
      }
    }

    if (!primaryWritten && mirroredDrives.length === 0) {
      setSyncStatus('error');
      return {
        success: false,
        message:
          mirrorErrors[0] || 'Upload to backup target failed: no backup drive completed.',
      };
    }

    persistLastSyncTime(nowIso);
    setLastSyncTime(nowIso);
    setSyncStatus('synced');

    if (primaryWritten && targetDriveId !== 'none') {
      const primaryLabel = joplinSyncSettings.drives[targetDriveId]?.label || targetDriveId;
      const mirrorSuffix =
        mirroredDrives.length > 0 ? ` + mirrored to ${mirroredDrives.join(', ')}` : '';
      return {
        success: true,
        message: `Synced with ${primaryLabel}${mirrorSuffix}. Personal profile & modules up to date.`,
      };
    }

    return {
      success: true,
      message: `Mirrored backup to ${mirroredDrives.join(', ')}.`,
    };
  } catch (err: any) {
    const rawMsg = err?.message || 'Sync encountered an error.';
    let errorMessage = rawMsg;
    if (targetDriveId !== 'none') {
      const targetLabel = joplinSyncSettings.drives[targetDriveId]?.label || targetDriveId;
      errorMessage = formatConfiguredDriveError(targetDriveId, targetLabel, rawMsg);
      updateDriveConfig(targetDriveId, {
        lastStatus: 'error',
        lastError: errorMessage,
      });
    }
    setSyncStatus('error');
    return {
      success: false,
      message: errorMessage,
    };
  }
}
