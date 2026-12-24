import {
  getAppliedChecklistOpIds,
  listChecklistOutboxActions,
  markChecklistOpApplied,
  removeChecklistOutboxAction,
} from './notificationChecklistOutbox';
import {
  NOTIFICATION_OPEN_EVENT,
  buildNotificationPayload,
  type NotificationEntityType,
} from './notificationDeepLink';

export const NATIVE_CHECKLIST_ACTION_EVENT = 'jivanos_native_checklist_action';

export type NativeChecklistAction = 'toggle_row' | 'done' | 'snooze' | 'add_amount' | 'open_more';
export type NativeChecklistEntityType = 'task' | 'habit' | 'medication' | 'goal';

export interface NativeChecklistRow {
  id: string;
  label: string;
  checked: boolean;
}

export interface NativeChecklistOutboxEntry {
  id: string;
  createdAt: number;
  action: NativeChecklistAction;
  type: NativeChecklistEntityType;
  itemId: string;
  occurrenceDate: string;
  rowId: string;
  targetChecked: boolean | null;
  parentUpdatedAt: number;
  snoozeMinutes: number;
}

export interface NativeChecklistNotificationPayload {
  id: number;
  tag: string;
  title: string;
  body: string;
  category: string;
  entityId: string;
  occurrenceDate?: string;
  scheduledTime?: string;
  notificationStyle?: string;
  isAlarm?: boolean;
  autoCompleteRule?: 'none' | 'any' | 'all';
  parentUpdatedAt?: number;
  hasAddAmount?: boolean;
  snoozeMinutes?: number;
  checklistRows: NativeChecklistRow[];
}

export interface NativeSystemChecklistPlugin {
  drainOutbox?: () => Promise<{ entries: unknown[] }>;
  markOutboxApplied?: (options: { ids: string[] }) => Promise<{ markedCount: number }>;
  updateChecklistNotification?: (
    options: NativeChecklistNotificationPayload
  ) => Promise<{ updated: boolean }>;
  dismissChecklistNotification?: (options: {
    id: number;
    tag?: string;
    category?: string;
    entityId?: string;
    occurrenceDate?: string;
  }) => Promise<{ dismissed: boolean }>;
  checkNotificationPermission?: () => Promise<{ enabled: boolean }>;
  requestNotificationPermission?: () => Promise<{ granted: boolean; state?: string }>;
}

export interface NotificationChecklistBridge {
  readonly platform: 'native' | 'web';
  drainOutbox: () => Promise<NativeChecklistOutboxEntry[]>;
  markApplied: (ids: string[]) => Promise<void>;
  updateChecklistNotification: (payload: NativeChecklistNotificationPayload) => Promise<boolean>;
  dismissChecklistNotification: (params: {
    id: number;
    tag?: string;
    category?: string;
    entityId?: string;
    occurrenceDate?: string;
  }) => Promise<boolean>;
  requestNotificationPermission: () => Promise<{ granted: boolean; state: 'granted' | 'denied' | 'unsupported' }>;
}

const VALID_TYPES = new Set<NativeChecklistEntityType>(['task', 'habit', 'medication', 'goal']);
const VALID_ACTIONS = new Set<NativeChecklistAction>([
  'toggle_row',
  'done',
  'snooze',
  'add_amount',
  'open_more',
]);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_.:@-]{1,128}$/;

function normalizeNativeType(raw: unknown): NativeChecklistEntityType | null {
  if (typeof raw !== 'string') return null;
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'med' || lowered === 'meds' || lowered === 'medication') return 'medication';
  if (lowered === 'routine' || lowered === 'habit') return 'habit';
  if (lowered === 'goal') return 'goal';
  if (lowered === 'task') return 'task';
  return VALID_TYPES.has(lowered as NativeChecklistEntityType)
    ? (lowered as NativeChecklistEntityType)
    : null;
}

/**
 * Validates raw native outbox entries and intent payloads against strict allowlists.
 * Returns null for malformed, incomplete, or unknown-type/action entries.
 */
export function validateNativeOutboxEntry(raw: unknown): NativeChecklistOutboxEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id || id.length > 128) return null;

  const type = normalizeNativeType(obj.type ?? obj.category);
  if (!type) return null;

  const rawAction = typeof obj.action === 'string' ? obj.action.trim().toLowerCase() : '';
  if (!VALID_ACTIONS.has(rawAction as NativeChecklistAction)) return null;
  const action = rawAction as NativeChecklistAction;

  const itemId = typeof obj.itemId === 'string'
    ? obj.itemId.trim()
    : typeof obj.entityId === 'string'
      ? obj.entityId.trim()
      : '';
  if (!itemId || !SAFE_ID_REGEX.test(itemId)) return null;

  const occurrenceDate = typeof obj.occurrenceDate === 'string' ? obj.occurrenceDate.trim() : '';
  if (occurrenceDate && !DATE_REGEX.test(occurrenceDate)) return null;

  const rowId = typeof obj.rowId === 'string' ? obj.rowId.trim() : '';
  if (action === 'toggle_row' && (!rowId || !SAFE_ID_REGEX.test(rowId))) return null;

  const createdAtRaw = typeof obj.createdAt === 'number' ? obj.createdAt : Number(obj.createdAt);
  if (!Number.isFinite(createdAtRaw) || createdAtRaw < 0) return null;

  const parentUpdatedAtRaw =
    typeof obj.parentUpdatedAt === 'number' ? obj.parentUpdatedAt : Number(obj.parentUpdatedAt || 0);
  const snoozeRaw =
    typeof obj.snoozeMinutes === 'number' ? obj.snoozeMinutes : Number(obj.snoozeMinutes || 10);
  const snoozeMinutes = Number.isFinite(snoozeRaw)
    ? Math.max(1, Math.min(1440, Math.round(snoozeRaw)))
    : 10;

  const targetChecked =
    typeof obj.targetChecked === 'boolean' ? obj.targetChecked : null;

  return {
    id,
    createdAt: createdAtRaw,
    action,
    type,
    itemId,
    occurrenceDate,
    rowId,
    targetChecked,
    parentUpdatedAt: Number.isFinite(parentUpdatedAtRaw) ? parentUpdatedAtRaw : 0,
    snoozeMinutes,
  };
}

/**
 * Drains, validates, deduplicates, filters already-applied UUIDs, and sorts entries
 * in monotonic (createdAt, id) order.
 */
export async function drainNativeOutboxSorted(
  bridge: Pick<NotificationChecklistBridge, 'drainOutbox'>,
  appliedIds: ReadonlySet<string>
): Promise<NativeChecklistOutboxEntry[]> {
  const rawEntries = await bridge.drainOutbox();
  const seen = new Set<string>();
  const valid: NativeChecklistOutboxEntry[] = [];

  for (const raw of rawEntries) {
    const entry = validateNativeOutboxEntry(raw);
    if (!entry) continue;
    if (appliedIds.has(entry.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    valid.push(entry);
  }

  valid.sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });
  return valid;
}

export function getCapacitorChecklistPlugin(): NativeSystemChecklistPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: Record<string, unknown> }).Capacitor;
  if (!cap) return null;
  const isNative =
    typeof cap.isNativePlatform === 'function'
      ? (cap.isNativePlatform as () => boolean)()
      : Boolean(cap.isNative);
  if (!isNative) return null;
  const plugins = cap.Plugins as Record<string, unknown> | undefined;
  const plugin = plugins?.JivanSystemNotifications as NativeSystemChecklistPlugin | undefined;
  return plugin || null;
}

export function dispatchNativeChecklistOpenAction(params: {
  action: 'open_more' | 'add_amount';
  type: NativeChecklistEntityType;
  itemId: string;
  occurrenceDate?: string;
  scheduledTime?: string;
}): void {
  if (typeof window === 'undefined') return;
  const payload = buildNotificationPayload({
    type: params.type as NotificationEntityType,
    id: params.itemId,
    occurrenceDate: params.occurrenceDate || undefined,
    scheduledTime: params.scheduledTime || undefined,
    action: params.action,
  });
  window.dispatchEvent(
    new CustomEvent(NOTIFICATION_OPEN_EVENT, {
      detail: {
        action: params.action,
        payload,
        entityId: payload.id,
        taskId: payload.type === 'task' ? payload.id : undefined,
        category: payload.type,
        occurrenceDate: payload.occurrenceDate,
        scheduledTime: payload.scheduledTime,
      },
    })
  );
}

export function getNotificationChecklistBridge(
  pluginOverride?: NativeSystemChecklistPlugin | null
): NotificationChecklistBridge {
  const nativePlugin = pluginOverride !== undefined ? pluginOverride : getCapacitorChecklistPlugin();

  if (nativePlugin && typeof nativePlugin.drainOutbox === 'function') {
    return {
      platform: 'native',
      async drainOutbox() {
        try {
          const res = await nativePlugin.drainOutbox?.();
          const list = Array.isArray(res?.entries) ? res.entries : [];
          return list
            .map(item => validateNativeOutboxEntry(item))
            .filter((item): item is NativeChecklistOutboxEntry => item !== null)
            .sort((a, b) => (a.createdAt !== b.createdAt ? a.createdAt - b.createdAt : a.id.localeCompare(b.id)));
        } catch {
          return [];
        }
      },
      async markApplied(ids: string[]) {
        const clean = ids.filter(id => typeof id === 'string' && id.trim().length > 0);
        if (clean.length === 0) return;
        try {
          await nativePlugin.markOutboxApplied?.({ ids: clean });
        } catch {
          // Non-fatal
        }
        // Mirror applied UUIDs into web IDB metadata as well for cross-bridge dedupe
        for (const id of clean) {
          try {
            await markChecklistOpApplied(id);
          } catch {
            // Non-fatal
          }
        }
      },
      async updateChecklistNotification(payload: NativeChecklistNotificationPayload) {
        if (!nativePlugin.updateChecklistNotification) return false;
        try {
          const res = await nativePlugin.updateChecklistNotification(payload);
          return Boolean(res?.updated);
        } catch {
          return false;
        }
      },
      async dismissChecklistNotification(params) {
        if (!nativePlugin.dismissChecklistNotification) return false;
        try {
          const res = await nativePlugin.dismissChecklistNotification(params);
          return Boolean(res?.dismissed);
        } catch {
          return false;
        }
      },
      async requestNotificationPermission() {
        try {
          if (nativePlugin.requestNotificationPermission) {
            const res = await nativePlugin.requestNotificationPermission();
            return {
              granted: Boolean(res?.granted),
              state: res?.granted ? 'granted' : 'denied',
            };
          }
          if (nativePlugin.checkNotificationPermission) {
            const res = await nativePlugin.checkNotificationPermission();
            return {
              granted: Boolean(res?.enabled),
              state: res?.enabled ? 'granted' : 'denied',
            };
          }
        } catch {
          // Fall through
        }
        return { granted: false, state: 'denied' };
      },
    };
  }

  // Web/PWA fallback bridge (preserves N+14 behavior unchanged)
  return {
    platform: 'web',
    async drainOutbox() {
      const entries = await listChecklistOutboxActions();
      const mapped: NativeChecklistOutboxEntry[] = [];
      for (const e of entries) {
        const type = normalizeNativeType(e.payload.type);
        if (!type) continue;
        const action: NativeChecklistAction =
          e.action === 'done' || e.action === 'taken' ? 'done' : 'toggle_row';
        mapped.push({
          id: e.opId,
          createdAt: e.createdAt,
          action,
          type,
          itemId: e.payload.id,
          occurrenceDate: e.payload.occurrenceDate || '',
          rowId: e.subItemId || '',
          targetChecked: action === 'done' ? true : null,
          parentUpdatedAt: e.expectedUpdatedAt ? Date.parse(e.expectedUpdatedAt) || 0 : 0,
          snoozeMinutes: 10,
        });
      }
      return mapped;
    },
    async markApplied(ids: string[]) {
      for (const id of ids) {
        await markChecklistOpApplied(id);
        await removeChecklistOutboxAction(id);
      }
    },
    async updateChecklistNotification() {
      return false;
    },
    async dismissChecklistNotification() {
      return false;
    },
    async requestNotificationPermission() {
      if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
        return { granted: false, state: 'unsupported' };
      }
      try {
        const result = await Notification.requestPermission();
        return {
          granted: result === 'granted',
          state: result === 'granted' ? 'granted' : 'denied',
        };
      } catch {
        return { granted: false, state: 'denied' };
      }
    },
  };
}

/**
 * Helper to request POST_NOTIFICATIONS (Android 13+) or Web Notification permission
 * with an optional caller-supplied explanation callback.
 */
export async function requestNotificationPermissionWithExplanation(
  bridge: Pick<NotificationChecklistBridge, 'requestNotificationPermission'>,
  onExplain?: () => void | boolean | Promise<void | boolean>
): Promise<{ granted: boolean; state: 'granted' | 'denied' | 'unsupported' }> {
  if (onExplain) {
    const proceed = await onExplain();
    if (proceed === false) {
      return { granted: false, state: 'denied' };
    }
  }
  return bridge.requestNotificationPermission();
}

export async function getCombinedAppliedOpIds(): Promise<Set<string>> {
  const existing = await getAppliedChecklistOpIds();
  return new Set(existing);
}
