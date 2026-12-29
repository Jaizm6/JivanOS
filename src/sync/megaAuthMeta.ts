import type { AutoSyncIntervalMinutes } from '../utils/googleDriveSync';
import { MEGA_SYNC_STATE_EVENT } from './syncEvents';

export const MEGA_AUTH_STORAGE_KEY = 'jivanos_mega_auth';
export const MEGA_SESSION_STORAGE_KEY = 'jivanos_mega_session';

export interface StoredMegaAuth {
  email: string;
  nodeHandle: string | null;
  lastSyncedAt: string | null;
  lastFileSizeBytes: number | null;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: AutoSyncIntervalMinutes;
  lastError: string | null;
}

export interface StoredMegaSession {
  sid: string;
  key: string;
  name: string;
  user: string;
  email: string;
}

export function emitMegaStateUpdate(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MEGA_SYNC_STATE_EVENT));
  }
}

export function getStoredMegaAuth(): StoredMegaAuth | null {
  try {
    const raw = localStorage.getItem(MEGA_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.email) return null;
    return {
      email: String(parsed.email),
      nodeHandle: typeof parsed.nodeHandle === 'string' ? parsed.nodeHandle : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      lastFileSizeBytes:
        typeof parsed.lastFileSizeBytes === 'number' ? parsed.lastFileSizeBytes : null,
      autoSyncEnabled: Boolean(parsed.autoSyncEnabled),
      autoSyncIntervalMinutes:
        parsed.autoSyncIntervalMinutes === 15 ||
        parsed.autoSyncIntervalMinutes === 30 ||
        parsed.autoSyncIntervalMinutes === 60
          ? parsed.autoSyncIntervalMinutes
          : 0,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return null;
  }
}

export function saveStoredMegaAuth(auth: StoredMegaAuth | null): void {
  try {
    if (!auth) {
      localStorage.removeItem(MEGA_AUTH_STORAGE_KEY);
    } else {
      // Strictly non-secret metadata only — never write password, sid, or key to localStorage
      localStorage.setItem(
        MEGA_AUTH_STORAGE_KEY,
        JSON.stringify({
          email: auth.email,
          nodeHandle: auth.nodeHandle,
          lastSyncedAt: auth.lastSyncedAt,
          lastFileSizeBytes: auth.lastFileSizeBytes,
          autoSyncEnabled: auth.autoSyncEnabled,
          autoSyncIntervalMinutes: auth.autoSyncIntervalMinutes,
          lastError: auth.lastError,
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
  emitMegaStateUpdate();
}

export function patchStoredMegaAuth(patch: Partial<StoredMegaAuth>): StoredMegaAuth | null {
  const existing = getStoredMegaAuth();
  if (!existing) return null;
  const next = { ...existing, ...patch };
  saveStoredMegaAuth(next);
  return next;
}

export function getStoredMegaSession(): StoredMegaSession | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(MEGA_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.sid || !parsed.key) return null;
    return {
      sid: String(parsed.sid),
      key: String(parsed.key),
      name: String(parsed.name || ''),
      user: String(parsed.user || ''),
      email: String(parsed.email || ''),
    };
  } catch {
    return null;
  }
}

export function saveStoredMegaSession(session: StoredMegaSession | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (!session) {
      sessionStorage.removeItem(MEGA_SESSION_STORAGE_KEY);
    } else {
      // Explicitly omit password — only store session-scoped sid + session key
      sessionStorage.setItem(
        MEGA_SESSION_STORAGE_KEY,
        JSON.stringify({
          sid: session.sid,
          key: session.key,
          name: session.name,
          user: session.user,
          email: session.email,
        })
      );
    }
  } catch {
    // Ignore sessionStorage errors
  }
  emitMegaStateUpdate();
}

export function hasActiveMegaSession(): boolean {
  const session = getStoredMegaSession();
  return Boolean(session?.sid && session?.key);
}
