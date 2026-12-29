/**
 * Write-behind persistence helpers with per-collection revision stamps (HOTFIX N+22).
 *
 * - Keeps existing storage keys (`jivanos_state_v1_*`) and JSON formats untouched.
 * - Stores an additive monotonic revision stamp per key (`jivanos_rev_v1_<key>`).
 * - Quiet debounce window: 350 ms after the last edit, with a 2,000 ms maximum wait.
 * - Cross-tab safety: listens for `storage` events; if another tab/window wrote a
 *   newer revision, never blindly overwrites it — notifies the owner to reload/merge.
 */

export const WRITE_BEHIND_DEBOUNCE_MS = 350;
export const WRITE_BEHIND_MAX_WAIT_MS = 2000;
export const REVISION_KEY_PREFIX = 'jivanos_rev_v1_';

export function getRevisionKey(dataKey: string): string {
  return `${REVISION_KEY_PREFIX}${dataKey}`;
}

export function readStoredRevision(dataKey: string): number {
  if (typeof localStorage === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(getRevisionKey(dataKey));
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeStoredRevision(dataKey: string, nextRev: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getRevisionKey(dataKey), String(nextRev));
  } catch {
    // Non-fatal: data write itself is tracked separately for errors/quota
  }
}

export interface RevisionCheckResult {
  conflict: boolean;
  remoteRevision: number;
  localRevision: number;
}

export function checkRemoteRevisionConflict(
  dataKey: string,
  knownLocalRevision: number
): RevisionCheckResult {
  const remoteRevision = readStoredRevision(dataKey);
  return {
    conflict: remoteRevision > knownLocalRevision,
    remoteRevision,
    localRevision: knownLocalRevision,
  };
}

export function isRevisionKey(key: string | null): boolean {
  return Boolean(key && key.startsWith(REVISION_KEY_PREFIX));
}

export function extractDataKeyFromRevisionKey(revKey: string): string | null {
  if (!revKey.startsWith(REVISION_KEY_PREFIX)) return null;
  return revKey.slice(REVISION_KEY_PREFIX.length) || null;
}

export interface MergeByIdResult<T extends { id?: string; updatedAt?: string }> {
  merged: T[];
  remoteWins: number;
  localKept: number;
}

/**
 * Non-destructive array merge used when another tab/window wrote a newer revision:
 * keeps items from both sides and picks the newer `updatedAt` when the same id exists.
 */
export function mergeCollectionById<T extends { id?: string; updatedAt?: string }>(
  localItems: T[],
  remoteItems: T[]
): MergeByIdResult<T> {
  const byId = new Map<string, T>();
  const noId: T[] = [];
  let remoteWins = 0;
  let localKept = 0;

  for (const item of remoteItems) {
    if (item && typeof item.id === 'string' && item.id) {
      byId.set(item.id, item);
    } else if (item) {
      noId.push(item);
    }
  }

  for (const item of localItems) {
    if (!item) continue;
    if (typeof item.id !== 'string' || !item.id) {
      noId.push(item);
      continue;
    }
    const remote = byId.get(item.id);
    if (!remote) {
      byId.set(item.id, item);
      localKept += 1;
      continue;
    }
    const localTs = item.updatedAt ? Date.parse(item.updatedAt) : 0;
    const remoteTs = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
    if (Number.isFinite(localTs) && Number.isFinite(remoteTs) && localTs >= remoteTs) {
      byId.set(item.id, item);
      localKept += 1;
    } else {
      remoteWins += 1;
    }
  }

  return {
    merged: [...byId.values(), ...noId],
    remoteWins,
    localKept,
  };
}
