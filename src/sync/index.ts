/**
 * JivanOS Cross-Platform Sync Registry
 *
 * Single entry point for accessing cloud SyncProvider instances in UI display order:
 * 1. Google Drive (AppDataFolder — free, encrypted)
 * 2. Dropbox (App Folder — free)
 * 3. MEGA (Zero-Knowledge E2EE Cloud — free)
 */

export * from './SyncProvider';
export * from './desktop/DesktopSyncTransport';
export { GoogleDriveSyncProvider, googleDriveSyncProvider } from './providers/GoogleDriveProvider';
export {
  DropboxSyncProvider,
  DropboxSyncProviderAdapter,
  dropboxSyncProvider,
} from './providers/DropboxProvider';
export { MEGASyncProvider, megaSyncProvider } from './providers/MEGASyncProvider';

import type { SyncProvider, SyncProviderId } from './SyncProvider';
import { googleDriveSyncProvider } from './providers/GoogleDriveProvider';
import { dropboxSyncProvider } from './providers/DropboxProvider';
import { megaSyncProvider } from './providers/MEGASyncProvider';

export const SyncProviderRegistry: Record<SyncProviderId, SyncProvider> = {
  gdrive: googleDriveSyncProvider,
  dropbox: dropboxSyncProvider,
  mega: megaSyncProvider,
};

export const SYNC_PROVIDER_ORDER: SyncProviderId[] = [
  'gdrive',
  'dropbox',
  'mega',
];

export function getSyncProvider(id: SyncProviderId): SyncProvider {
  return SyncProviderRegistry[id];
}

export function getAllSyncProviders(): SyncProvider[] {
  return SYNC_PROVIDER_ORDER.map((id) => SyncProviderRegistry[id]);
}
