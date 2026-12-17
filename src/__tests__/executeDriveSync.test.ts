import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_JOPLIN_SYNC_SETTINGS,
  executeDriveSync,
  saveDirectoryHandle,
} from '../utils/joplinSyncEngine';
import { JoplinSyncSettings, SyncDriveId } from '../types';
import { installMockIndexedDb, MockIndexedDbControls } from './mockIndexedDb';

vi.mock('../utils/dropboxSync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/dropboxSync')>();
  return {
    ...actual,
    getValidDropboxAccessToken: vi.fn(async () => 'mock-dropbox-token'),
    getConnectedDropboxAccount: vi.fn(() => ({
      id: 'dbx-1',
      name: 'Test User',
      email: 'user@example.com',
      connected: true,
    })),
    isNativeAndroidDropboxAvailable: vi.fn(() => false),
  };
});

import * as dropboxSyncMod from '../utils/dropboxSync';

function makeSettings(overrides?: Partial<JoplinSyncSettings>): JoplinSyncSettings {
  const base: JoplinSyncSettings = JSON.parse(JSON.stringify(DEFAULT_JOPLIN_SYNC_SETTINGS));
  return { ...base, ...overrides };
}

function makeConfiguredDrive(driveId: SyncDriveId): JoplinSyncSettings {
  const settings = makeSettings({ primaryTarget: driveId });
  const cfg = settings.drives[driveId];
  cfg.enabled = true;
  switch (driveId) {
    case 'gdrive':
      cfg.accessToken = 'mock-gdrive-token';
      break;
    case 'dropbox':
      cfg.accessToken = 'mock-dropbox-token';
      break;
    case 'webdav':
    case 'nextcloud':
      cfg.serverUrl = 'https://cloud.example.com/remote.php/dav/files/user';
      cfg.username = 'alice';
      cfg.password = 'secret';
      break;
    case 's3':
      cfg.s3Endpoint = 'https://s3.example.com';
      cfg.s3Bucket = 'jivanos-bucket';
      cfg.s3AccessKey = 'AKIAEXAMPLE';
      cfg.s3SecretKey = 'SECRETEXAMPLE';
      break;
    case 'jivanos_vault':
      cfg.vaultId = 'vault-1234';
      break;
    case 'local_folder':
      cfg.folderName = 'JivanSync';
      break;
  }
  return settings;
}

describe('executeDriveSync across all providers', () => {
  let idb: MockIndexedDbControls;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    idb = installMockIndexedDb();
    vi.mocked(dropboxSyncMod.getValidDropboxAccessToken).mockResolvedValue('mock-dropbox-token');
    vi.mocked(dropboxSyncMod.getConnectedDropboxAccount).mockReturnValue({
      id: 'dbx-1',
      name: 'Test',
      email: 't@example.com',
      connected: true,
    } as any);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete (window as any).Capacitor;
    delete (window as any).__TAURI_INTERNALS__;
    delete (window as any).__TAURI__;
    idb.uninstall();
    vi.clearAllMocks();
  });

  const ALL_PROVIDERS: SyncDriveId[] = [
    'local_folder',
    'gdrive',
    'dropbox',
    'webdav',
    'nextcloud',
    's3',
    'jivanos_vault',
  ];

  it.each(ALL_PROVIDERS)('succeeds cleanly for %s and sets lastSyncTime and status="synced"', async (driveId) => {
    if (driveId === 'local_folder') {
      const mockDirHandle = {
        name: 'JivanSync',
        queryPermission: vi.fn(async () => 'granted'),
        requestPermission: vi.fn(async () => 'granted'),
        getFileHandle: vi.fn(async () => ({
          getFile: vi.fn(async () => ({ text: async () => '' })),
          createWritable: vi.fn(async () => ({
            write: vi.fn(async () => {}),
            close: vi.fn(async () => {}),
          })),
        })),
      };
      await saveDirectoryHandle(mockDirHandle);
    }

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('googleapis.com/drive/v3/files')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.includes('googleapis.com/upload/drive/v3/files')) {
        return new Response(JSON.stringify({ id: 'file-1' }), { status: 200 });
      }
      if (url.includes('dropboxapi.com/2/files/download')) {
        return new Response('not found', { status: 409 });
      }
      if (url.includes('dropboxapi.com/2/files/upload')) {
        return new Response(JSON.stringify({ id: 'dbx-file-1' }), { status: 200 });
      }
      if (url.includes('/api/backup/s3-proxy')) {
        const body = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({ success: true, status: body.method === 'GET' ? 404 : 200, body: '' }),
          { status: 200 }
        );
      }
      if (url.includes('/api/sync/vault/')) {
        return new Response(JSON.stringify({ success: true, payload: null }), { status: 200 });
      }
      // WebDAV / Nextcloud
      return new Response('', { status: 200 });
    }) as any;

    const settings = makeConfiguredDrive(driveId);
    const setSyncStatus = vi.fn();
    const setLastSyncTime = vi.fn();
    const persistLastSyncTime = vi.fn();

    const result = await executeDriveSync({
      joplinSyncSettings: settings,
      compilePayload: () => JSON.stringify({ version: 2, tasks: [], deletedIds: [] }),
      importBackupJSON: vi.fn(),
      setIsApplyingRemoteSync: vi.fn(),
      updateDriveConfig: vi.fn(),
      setSyncStatus,
      setLastSyncTime,
      persistLastSyncTime,
    });

    expect(result.success).toBe(true);
    expect(setSyncStatus).toHaveBeenCalledWith('synced');
    expect(setLastSyncTime).toHaveBeenCalledTimes(1);
    expect(persistLastSyncTime).toHaveBeenCalledTimes(1);
  });

  it.each(ALL_PROVIDERS)('returns {success:false} naming the failure (never "No sync target configured") on transport failure for %s', async (driveId) => {
    if (driveId === 'local_folder') {
      const failingDirHandle = {
        name: 'BrokenFolder',
        queryPermission: vi.fn(async () => 'granted'),
        requestPermission: vi.fn(async () => 'granted'),
        getFileHandle: vi.fn(async (_name: string, opts?: { create?: boolean }) => {
          if (opts?.create) {
            throw new Error('Disk write permission lost');
          }
          throw new Error('Not found');
        }),
      };
      await saveDirectoryHandle(failingDirHandle);
    }

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('googleapis.com/drive/v3/files')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.includes('googleapis.com/upload/drive/v3/files')) {
        return new Response('Upstream error', { status: 503 });
      }
      if (url.includes('dropboxapi.com/2/files/download')) {
        return new Response('not found', { status: 409 });
      }
      if (url.includes('dropboxapi.com/2/files/upload')) {
        return new Response('Bad gateway', { status: 502 });
      }
      if (url.includes('/api/backup/s3-proxy')) {
        return new Response(
          JSON.stringify({ success: false, error: 'S3 network timeout' }),
          { status: 502 }
        );
      }
      if (url.includes('/api/sync/vault/')) {
        if (init?.method === 'POST') {
          return new Response(JSON.stringify({ success: false, error: 'Vault storage offline' }), { status: 503 });
        }
        return new Response(JSON.stringify({ success: true, payload: null }), { status: 200 });
      }
      if (url.includes('/api/backup/webdav-proxy')) {
        return new Response(JSON.stringify({ success: false, error: 'WebDAV server unreachable' }), { status: 502 });
      }
      throw new Error('Network failure');
    }) as any;

    const settings = makeConfiguredDrive(driveId);
    const setSyncStatus = vi.fn();

    const result = await executeDriveSync({
      joplinSyncSettings: settings,
      compilePayload: () => JSON.stringify({ version: 2, tasks: [], deletedIds: [] }),
      importBackupJSON: vi.fn(),
      setIsApplyingRemoteSync: vi.fn(),
      updateDriveConfig: vi.fn(),
      setSyncStatus,
      setLastSyncTime: vi.fn(),
      persistLastSyncTime: vi.fn(),
    });

    expect(result.success).toBe(false);
    expect(result.message).not.toBe('No sync target configured');
    expect(result.message.trim().length).toBeGreaterThan(0);
    expect(setSyncStatus).toHaveBeenCalledWith('error');
  });

  it.each(ALL_PROVIDERS)('returns {success:false, "No sync target configured"} when unconfigured for %s', async (driveId) => {
    vi.mocked(dropboxSyncMod.getConnectedDropboxAccount).mockReturnValue(null);
    const settings = makeSettings({ primaryTarget: driveId });
    settings.drives[driveId].enabled = false;

    const result = await executeDriveSync({
      joplinSyncSettings: settings,
      compilePayload: () => JSON.stringify({ version: 2, tasks: [], deletedIds: [] }),
      importBackupJSON: vi.fn(),
      setIsApplyingRemoteSync: vi.fn(),
      updateDriveConfig: vi.fn(),
      setSyncStatus: vi.fn(),
      setLastSyncTime: vi.fn(),
      persistLastSyncTime: vi.fn(),
    });

    expect(result).toEqual({
      success: false,
      message: 'No sync target configured',
    });
  });

  it('blocks s3 on standalone native builds with "Available on the web-hosted build only"', async () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    const settings = makeConfiguredDrive('s3');
    const setSyncStatus = vi.fn();

    const result = await executeDriveSync({
      joplinSyncSettings: settings,
      compilePayload: () => JSON.stringify({ version: 2, tasks: [], deletedIds: [] }),
      importBackupJSON: vi.fn(),
      setIsApplyingRemoteSync: vi.fn(),
      updateDriveConfig: vi.fn(),
      setSyncStatus,
      setLastSyncTime: vi.fn(),
      persistLastSyncTime: vi.fn(),
    });

    expect(result).toEqual({
      success: false,
      message: 'Available on the web-hosted build only',
    });
    expect(setSyncStatus).toHaveBeenCalledWith('error');
  });
});
