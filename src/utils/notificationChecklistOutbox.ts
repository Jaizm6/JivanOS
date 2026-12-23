import type {
  ChecklistNotificationSnapshot,
  ChecklistOutboxEntry,
} from './notificationChecklist';
import { createChecklistOpId } from './notificationChecklist';
import type { NotificationPayloadV1 } from './notificationDeepLink';

export const CHECKLIST_IDB_NAME = 'jivanos_notif_checklist_v1';
export const CHECKLIST_OUTBOX_STORE = 'outbox';
export const CHECKLIST_SNAPSHOTS_STORE = 'snapshots';
export const CHECKLIST_META_STORE = 'meta';

const APPLIED_OPS_META_KEY = 'applied_ops';
const SEQ_META_KEY = 'seq';
const MAX_APPLIED_OP_IDS = 500;

let flushInFlight: Promise<number> | null = null;

function openChecklistDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(CHECKLIST_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CHECKLIST_OUTBOX_STORE)) {
          db.createObjectStore(CHECKLIST_OUTBOX_STORE);
        }
        if (!db.objectStoreNames.contains(CHECKLIST_SNAPSHOTS_STORE)) {
          db.createObjectStore(CHECKLIST_SNAPSHOTS_STORE);
        }
        if (!db.objectStoreNames.contains(CHECKLIST_META_STORE)) {
          db.createObjectStore(CHECKLIST_META_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | undefined> {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function idbGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function idbPut(db: IDBDatabase, storeName: string, key: string, value: unknown): Promise<boolean> {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbDelete(db: IDBDatabase, storeName: string, key: string): Promise<boolean> {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function closeDb(db: IDBDatabase | null): void {
  try {
    db?.close();
  } catch {
    // Non-fatal
  }
}

export interface EnqueueChecklistActionInput {
  opId?: string;
  action: ChecklistOutboxEntry['action'];
  payload: NotificationPayloadV1;
  subItemId?: string;
  expectedUpdatedAt?: string;
  tag?: string;
  createdAt?: number;
}

/**
 * Appends a checklist notification action to the durable IndexedDB outbox with monotonic ordering.
 */
export async function enqueueChecklistOutboxAction(
  input: EnqueueChecklistActionInput
): Promise<ChecklistOutboxEntry | null> {
  const db = await openChecklistDb();
  if (!db) return null;
  try {
    const opId = input.opId || createChecklistOpId();
    const existing = await idbGet<ChecklistOutboxEntry>(db, CHECKLIST_OUTBOX_STORE, opId);
    if (existing) return existing;

    const currentSeq = (await idbGet<number>(db, CHECKLIST_META_STORE, SEQ_META_KEY)) || 0;
    const nextSeq = currentSeq + 1;
    await idbPut(db, CHECKLIST_META_STORE, SEQ_META_KEY, nextSeq);

    const entry: ChecklistOutboxEntry = {
      opId,
      seq: nextSeq,
      createdAt: typeof input.createdAt === 'number' ? input.createdAt : Date.now(),
      action: input.action,
      payload: input.payload,
      ...(input.subItemId ? { subItemId: input.subItemId } : {}),
      ...(input.expectedUpdatedAt ? { expectedUpdatedAt: input.expectedUpdatedAt } : {}),
      ...(input.tag ? { tag: input.tag } : {}),
    };
    const ok = await idbPut(db, CHECKLIST_OUTBOX_STORE, opId, entry);
    return ok ? entry : null;
  } finally {
    closeDb(db);
  }
}

export async function listChecklistOutboxActions(): Promise<ChecklistOutboxEntry[]> {
  const db = await openChecklistDb();
  if (!db) return [];
  try {
    const items = await idbGetAll<ChecklistOutboxEntry>(db, CHECKLIST_OUTBOX_STORE);
    return items
      .filter(it => it && typeof it.opId === 'string' && it.payload)
      .sort((a, b) => {
        if (a.seq !== b.seq) return a.seq - b.seq;
        return a.createdAt - b.createdAt;
      });
  } finally {
    closeDb(db);
  }
}

export async function removeChecklistOutboxAction(opId: string): Promise<void> {
  if (!opId) return;
  const db = await openChecklistDb();
  if (!db) return;
  try {
    await idbDelete(db, CHECKLIST_OUTBOX_STORE, opId);
  } finally {
    closeDb(db);
  }
}

export async function getAppliedChecklistOpIds(): Promise<string[]> {
  const db = await openChecklistDb();
  if (!db) return [];
  try {
    const list = await idbGet<string[]>(db, CHECKLIST_META_STORE, APPLIED_OPS_META_KEY);
    return Array.isArray(list) ? list : [];
  } finally {
    closeDb(db);
  }
}

export async function hasAppliedChecklistOp(opId?: string): Promise<boolean> {
  if (!opId) return false;
  const list = await getAppliedChecklistOpIds();
  return list.includes(opId);
}

export async function markChecklistOpApplied(opId?: string): Promise<void> {
  if (!opId) return;
  const db = await openChecklistDb();
  if (!db) return;
  try {
    const list = (await idbGet<string[]>(db, CHECKLIST_META_STORE, APPLIED_OPS_META_KEY)) || [];
    if (list.includes(opId)) return;
    const next = [...list, opId].slice(-MAX_APPLIED_OP_IDS);
    await idbPut(db, CHECKLIST_META_STORE, APPLIED_OPS_META_KEY, next);
  } finally {
    closeDb(db);
  }
}

export async function saveChecklistSnapshot(snapshot: ChecklistNotificationSnapshot): Promise<void> {
  if (!snapshot?.key) return;
  const db = await openChecklistDb();
  if (!db) return;
  try {
    await idbPut(db, CHECKLIST_SNAPSHOTS_STORE, snapshot.key, snapshot);
  } finally {
    closeDb(db);
  }
}

export async function getChecklistSnapshot(
  key: string
): Promise<ChecklistNotificationSnapshot | null> {
  if (!key) return null;
  const db = await openChecklistDb();
  if (!db) return null;
  try {
    const snap = await idbGet<ChecklistNotificationSnapshot>(db, CHECKLIST_SNAPSHOTS_STORE, key);
    return snap || null;
  } finally {
    closeDb(db);
  }
}

export async function deleteChecklistSnapshot(key: string): Promise<void> {
  if (!key) return;
  const db = await openChecklistDb();
  if (!db) return;
  try {
    await idbDelete(db, CHECKLIST_SNAPSHOTS_STORE, key);
  } finally {
    closeDb(db);
  }
}

/**
 * Flushes all queued checklist actions strictly in (seq, createdAt) order.
 * Guarantees idempotency via persisted appliedOpIds and single-flight execution.
 */
export function flushChecklistOutbox(
  handler: (entry: ChecklistOutboxEntry) => Promise<void> | void
): Promise<number> {
  if (flushInFlight) return flushInFlight;
  flushInFlight = (async () => {
    let processed = 0;
    try {
      const entries = await listChecklistOutboxActions();
      if (entries.length === 0) return 0;
      const appliedSet = new Set(await getAppliedChecklistOpIds());

      for (const entry of entries) {
        if (appliedSet.has(entry.opId)) {
          await removeChecklistOutboxAction(entry.opId);
          continue;
        }
        try {
          await handler(entry);
          processed += 1;
        } catch {
          // Skip failing stale/corrupt entry safely without blocking remaining queue
        }
        appliedSet.add(entry.opId);
        await markChecklistOpApplied(entry.opId);
        await removeChecklistOutboxAction(entry.opId);
      }
      return processed;
    } finally {
      flushInFlight = null;
    }
  })();
  return flushInFlight;
}
