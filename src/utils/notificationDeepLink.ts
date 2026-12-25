import type {
  Bill,
  Goal,
  Habit,
  Medication,
  Routine,
  ScheduleItem,
  TaskItem,
} from '../types';
import type { QuoteItem } from '../data/quotes';

export type NotificationEntityType =
  | 'task'
  | 'schedule'
  | 'habit'
  | 'medication'
  | 'bill'
  | 'goal'
  | 'focus'
  | 'water'
  | 'quote'
  | 'source'
  | 'system';

export interface NotificationPayloadV1 {
  v: 1;
  type: NotificationEntityType;
  id: string;
  occurrenceDate?: string; // YYYY-MM-DD for recurring items / dated occurrences
  action?: string;
  subtaskId?: string;
  scheduledTime?: string; // HH:mm for medication doses, task/habit/schedule alerts
}

export type NotificationTargetTab =
  | 'tasks'
  | 'habits'
  | 'medications'
  | 'bills'
  | 'goals'
  | 'focus'
  | 'planner'
  | 'quotes';

export type NotificationResolutionStatus =
  | 'found'
  | 'completed'
  | 'archived'
  | 'missing'
  | 'list';

export interface NotificationRoutingData {
  tasks: TaskItem[];
  scheduleItems: ScheduleItem[];
  habits: Habit[];
  routines?: Routine[];
  medications: Medication[];
  bills: Bill[];
  goals: Goal[];
  quotes?: QuoteItem[];
}

export interface NotificationRouteTarget {
  tab: NotificationTargetTab;
  itemType: NotificationEntityType;
  itemId: string;
  occurrenceDate?: string;
  subtaskId?: string;
  scheduledTime?: string;
  action?: string;
  status: NotificationResolutionStatus;
  openView?: 'active' | 'completed' | 'archived';
  highlight: boolean;
  toastMessage?: string;
  isRoutineItem?: boolean;
  routineId?: string;
}

export interface DeepLinkEventDetail {
  type: NotificationEntityType;
  id: string;
  occurrenceDate?: string;
  subtaskId?: string;
  scheduledTime?: string;
  openView?: 'active' | 'completed' | 'archived';
  status: NotificationResolutionStatus;
  highlight: boolean;
  isRoutineItem?: boolean;
  routineId?: string;
  token: number;
}

export const DEEP_LINK_EVENT = 'jivanos-deep-link';
export const NOTIFICATION_OPEN_EVENT = 'jivanos_notification_open';
export const NOTIFICATION_ACTION_EVENT = 'jivanos_notification_action';

const VALID_ENTITY_TYPES = new Set<NotificationEntityType>([
  'task',
  'schedule',
  'habit',
  'medication',
  'bill',
  'goal',
  'focus',
  'water',
  'quote',
  'source',
  'system',
]);

export const SOURCE_KEY_NOT_FOUND_TOAST =
  "That linked item isn't in JivanOS (it may have been deleted or never added)";
export const MAX_SOURCE_KEY_LENGTH = 320;
const SOURCE_KEY_RE = /^[a-zA-Z0-9._:@/-]+$/;

export function isValidSourceIdempotencyKey(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return (
    trimmed.length >= 1 &&
    trimmed.length <= MAX_SOURCE_KEY_LENGTH &&
    SOURCE_KEY_RE.test(trimmed)
  );
}

const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_RE = /^\d{1,2}:\d{2}$/;

function devLog(message: string, detail?: unknown): void {
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
      // Dev-only diagnostic for malformed notification payloads
      console.warn(`[notificationDeepLink] ${message}`, detail);
    }
  } catch {
    // Non-fatal
  }
}

export function normalizeNotificationType(rawType?: unknown): NotificationEntityType | null {
  if (typeof rawType !== 'string') return null;
  const lower = rawType.trim().toLowerCase();
  if (!lower) return null;
  if (lower === 'bills' || lower === 'finance' || lower === 'bill') return 'bill';
  if (lower === 'calendar' || lower === 'event' || lower === 'timeline' || lower === 'schedule') return 'schedule';
  if (lower === 'med' || lower === 'meds' || lower === 'medication') return 'medication';
  if (lower === 'tasks' || lower === 'task' || lower === 'subtask') return 'task';
  if (lower === 'habits' || lower === 'habit' || lower === 'routine') return 'habit';
  if (lower === 'goals' || lower === 'goal') return 'goal';
  if (lower === 'focus' || lower === 'pomodoro' || lower === 'timer') return 'focus';
  if (lower === 'water' || lower === 'hydration') return 'water';
  if (lower === 'quotes' || lower === 'quote') return 'quote';
  if (lower === 'system' || lower === 'alarm' || lower === 'sync' || lower === 'general' || lower === 'default') return 'system';
  return VALID_ENTITY_TYPES.has(lower as NotificationEntityType)
    ? (lower as NotificationEntityType)
    : null;
}

function sanitizeOccurrenceDate(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (DATE_YMD_RE.test(trimmed)) return trimmed;
  const isoPrefix = trimmed.slice(0, 10);
  if (DATE_YMD_RE.test(isoPrefix)) return isoPrefix;
  return undefined;
}

function sanitizeTime(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (TIME_HM_RE.test(trimmed)) {
    const [h, m] = trimmed.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }
  return undefined;
}

function sanitizeId(raw?: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw).trim();
}

export interface BuildPayloadInput {
  type: string;
  id?: string | number | null;
  occurrenceDate?: string | null;
  action?: string | null;
  subtaskId?: string | null;
  scheduledTime?: string | null;
}

/**
 * Single source of truth for building structured, versioned notification payloads.
 */
export function buildNotificationPayload(input: BuildPayloadInput): NotificationPayloadV1 {
  const normalizedType = normalizeNotificationType(input.type) ?? 'system';
  const id = sanitizeId(input.id);
  const occurrenceDate = sanitizeOccurrenceDate(input.occurrenceDate);
  const action = typeof input.action === 'string' && input.action.trim() ? input.action.trim() : undefined;
  const subtaskId = sanitizeId(input.subtaskId) || undefined;
  const scheduledTime = sanitizeTime(input.scheduledTime);

  const payload: NotificationPayloadV1 = {
    v: 1,
    type: normalizedType,
    id,
  };
  if (occurrenceDate) payload.occurrenceDate = occurrenceDate;
  if (action) payload.action = action;
  if (subtaskId) payload.subtaskId = subtaskId;
  if (scheduledTime) payload.scheduledTime = scheduledTime;
  return payload;
}

/**
 * Safely parses v1 payloads, legacy flat notification data objects, or JSON strings.
 * Returns null for malformed/invalid payloads (never throws).
 */
export function parseNotificationPayload(raw: unknown): NotificationPayloadV1 | null {
  if (raw == null) return null;

  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('{')) {
      try {
        obj = JSON.parse(trimmed);
      } catch {
        devLog('Failed to parse JSON notification payload', trimmed);
        return null;
      }
    } else if (trimmed.includes(':')) {
      // Support compact deep-link token `type:id`
      const colonIdx = trimmed.indexOf(':');
      const rawType = trimmed.slice(0, colonIdx);
      const rawId = trimmed.slice(colonIdx + 1);
      const type = normalizeNotificationType(rawType);
      if (!type) {
        devLog('Unknown compact notification type', rawType);
        return null;
      }
      if (type === 'source' && !isValidSourceIdempotencyKey(rawId)) {
        devLog('Invalid source idempotencyKey in compact payload', rawId);
        return null;
      }
      return buildNotificationPayload({ type, id: rawId });
    } else {
      devLog('Malformed string notification payload', trimmed);
      return null;
    }
  }

  if (typeof obj !== 'object' || Array.isArray(obj)) {
    devLog('Notification payload is not an object', obj);
    return null;
  }

  const record = obj as Record<string, unknown>;

  // Nested v1 payload takes precedence (e.g. SW notification.data.payload or Capacitor extra.payload)
  if (record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)) {
    const parsedNested = parseNotificationPayload(record.payload);
    if (parsedNested) {
      // Merge outer action/scheduledTime/occurrenceDate if absent on nested payload
      const mergedAction =
        parsedNested.action || (typeof record.action === 'string' && record.action.trim() ? record.action.trim() : undefined);
      const mergedDate =
        parsedNested.occurrenceDate || sanitizeOccurrenceDate(record.occurrenceDate ?? record.date);
      const mergedTime =
        parsedNested.scheduledTime || sanitizeTime(record.scheduledTime ?? record.time);
      const mergedSubtask =
        parsedNested.subtaskId || sanitizeId(record.subtaskId ?? record.subtask) || undefined;
      return buildNotificationPayload({
        ...parsedNested,
        action: mergedAction,
        occurrenceDate: mergedDate,
        scheduledTime: mergedTime,
        subtaskId: mergedSubtask,
      });
    }
  }

  // Direct v1 payload
  if (record.v === 1) {
    const type = normalizeNotificationType(record.type);
    if (!type) {
      devLog('Unknown v1 notification type', record.type);
      return null;
    }
    if (record.id !== undefined && record.id !== null && typeof record.id !== 'string' && typeof record.id !== 'number') {
      devLog('Malformed v1 notification id', record.id);
      return null;
    }
    if (type === 'source' && !isValidSourceIdempotencyKey(sanitizeId(record.id as string | number | undefined))) {
      devLog('Invalid source idempotencyKey in v1 payload', record.id);
      return null;
    }
    return buildNotificationPayload({
      type,
      id: record.id as string | number | undefined,
      occurrenceDate: (record.occurrenceDate ?? record.date) as string | undefined,
      action: record.action as string | undefined,
      subtaskId: (record.subtaskId ?? record.subtask) as string | undefined,
      scheduledTime: (record.scheduledTime ?? record.time) as string | undefined,
    });
  }

  // Unknown future/malformed payload version
  if (record.v !== undefined && record.v !== 1) {
    devLog('Unsupported notification payload version', record.v);
    return null;
  }

  // Legacy flat payload fallback (notifications already sent without `v: 1`)
  const rawType = record.type ?? record.source ?? record.category;
  const legacyType = normalizeNotificationType(rawType);
  const rawId =
    record.id ??
    record.entityId ??
    record.taskId ??
    record.habitId ??
    record.medicationId ??
    record.billId ??
    record.goalId ??
    record.scheduleId ??
    record.quoteId;

  if (!legacyType) {
    // If only taskId is present, infer task
    if (typeof record.taskId === 'string' && record.taskId.trim()) {
      return buildNotificationPayload({
        type: 'task',
        id: record.taskId,
        occurrenceDate: (record.occurrenceDate ?? record.date) as string | undefined,
        action: record.action as string | undefined,
        subtaskId: (record.subtaskId ?? record.subtask) as string | undefined,
        scheduledTime: (record.scheduledTime ?? record.time) as string | undefined,
      });
    }
    devLog('Unable to infer notification type from legacy payload', record);
    return null;
  }

  return buildNotificationPayload({
    type: legacyType,
    id: rawId as string | number | undefined,
    occurrenceDate: (record.occurrenceDate ?? record.date) as string | undefined,
    action: (record.action ?? record.notifAction) as string | undefined,
    subtaskId: (record.subtaskId ?? record.subtask) as string | undefined,
    scheduledTime: (record.scheduledTime ?? record.time) as string | undefined,
  });
}

/**
 * Builds a clean, addressable web/PWA deep-link URL such as:
 * `/?open=task:ID&date=YYYY-MM-DD&subtask=SUB&time=HH:mm`
 */
export function buildDeepLinkUrl(
  payload: NotificationPayloadV1,
  options?: { includeAction?: boolean }
): string {
  const safeId = payload.id || '';
  if (payload.type === 'source') {
    const extras = new URLSearchParams();
    if (payload.occurrenceDate) extras.set('date', payload.occurrenceDate);
    if (payload.subtaskId) extras.set('subtask', payload.subtaskId);
    if (payload.scheduledTime) extras.set('time', payload.scheduledTime);
    if (options?.includeAction && payload.action && payload.action !== 'open' && payload.action !== 'tap') {
      extras.set('notifAction', payload.action);
    }
    const extraStr = extras.toString();
    return `/?open=source:${encodeURIComponent(safeId)}${extraStr ? `&${extraStr}` : ''}`;
  }
  const params = new URLSearchParams();
  params.set('open', `${payload.type}:${safeId}`);
  if (payload.occurrenceDate) params.set('date', payload.occurrenceDate);
  if (payload.subtaskId) params.set('subtask', payload.subtaskId);
  if (payload.scheduledTime) params.set('time', payload.scheduledTime);
  if (options?.includeAction && payload.action && payload.action !== 'open' && payload.action !== 'tap') {
    params.set('notifAction', payload.action);
  }
  return `/?${params.toString()}`;
}

/**
 * Parses either the new `/?open=type:ID&date=...` format or the legacy `/?notifAction=...` format.
 */
export function parseDeepLinkUrl(searchOrHref: string): NotificationPayloadV1 | null {
  if (!searchOrHref || typeof searchOrHref !== 'string') return null;

  let search = searchOrHref;
  try {
    if (searchOrHref.includes('://') || searchOrHref.startsWith('/')) {
      const url = new URL(searchOrHref, 'https://jivanos.local');
      search = url.search;
    }
  } catch {
    return null;
  }

  if (!search || search === '?') return null;
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);

  const openParam = params.get('open');
  const dateParam = params.get('date') ?? params.get('occurrenceDate');
  const subtaskParam = params.get('subtask') ?? params.get('subtaskId');
  const timeParam = params.get('time') ?? params.get('scheduledTime');
  const actionParam = params.get('notifAction') ?? params.get('action');

  if (openParam) {
    const colonIdx = openParam.indexOf(':');
    const rawType = colonIdx >= 0 ? openParam.slice(0, colonIdx) : openParam;
    const rawId = colonIdx >= 0 ? openParam.slice(colonIdx + 1) : '';
    const type = normalizeNotificationType(rawType);
    if (!type) {
      devLog('Invalid open deep-link type', openParam);
      return null;
    }
    if (type === 'source' && !isValidSourceIdempotencyKey(rawId)) {
      devLog('Invalid source idempotencyKey in open deep-link URL', rawId);
      return null;
    }
    return buildNotificationPayload({
      type,
      id: rawId,
      occurrenceDate: dateParam,
      subtaskId: subtaskParam,
      scheduledTime: timeParam,
      action: actionParam,
    });
  }

  // Legacy URL format: ?notifAction=...&taskId=...&entityId=...&category=...&scheduledTime=...
  const legacyCategory = params.get('category') ?? params.get('source');
  const legacyEntityId = params.get('entityId') ?? params.get('taskId') ?? '';
  if (actionParam || legacyCategory || legacyEntityId) {
    const type =
      normalizeNotificationType(legacyCategory) ??
      (params.get('taskId') ? 'task' : null);
    if (!type) {
      devLog('Invalid legacy deep-link query params', search);
      return null;
    }
    return buildNotificationPayload({
      type,
      id: legacyEntityId,
      occurrenceDate: dateParam,
      subtaskId: subtaskParam,
      scheduledTime: timeParam,
      action: actionParam,
    });
  }

  return null;
}

const DEFAULT_TAB_FOR_TYPE: Record<NotificationEntityType, NotificationTargetTab> = {
  task: 'tasks',
  schedule: 'planner',
  habit: 'habits',
  medication: 'medications',
  bill: 'bills',
  goal: 'goals',
  focus: 'focus',
  water: 'habits',
  quote: 'quotes',
  source: 'tasks',
  system: 'tasks',
};

/**
 * Single router mapping any notification payload to tab + exact item + fallback state.
 * Used by SW click/message handlers, cold-start launch, native listeners, NotificationDrawer, and ActiveAlarmBanner.
 */
export function resolveNotificationTarget(
  rawPayload: unknown,
  data: NotificationRoutingData
): NotificationRouteTarget | null {
  const payload = parseNotificationPayload(rawPayload);
  if (!payload) return null;

  const { type, id, occurrenceDate, subtaskId, scheduledTime, action } = payload;
  const tab = DEFAULT_TAB_FOR_TYPE[type];

  if (type === 'focus') {
    return {
      tab: 'focus',
      itemType: 'focus',
      itemId: id || 'active',
      occurrenceDate,
      action,
      status: 'found',
      highlight: true,
    };
  }

  if (type === 'water') {
    return {
      tab: 'habits',
      itemType: 'water',
      itemId: id || 'hydration',
      occurrenceDate,
      action,
      status: 'list',
      highlight: false,
    };
  }

  if (type === 'system') {
    return {
      tab: 'tasks',
      itemType: 'system',
      itemId: id,
      occurrenceDate,
      action,
      status: 'list',
      highlight: false,
    };
  }

  if (type === 'source') {
    if (!isValidSourceIdempotencyKey(id)) {
      devLog('Invalid source idempotencyKey in resolveNotificationTarget', id);
      return null;
    }
    const matchedTask = data.tasks.find(t => t.idempotencyKey === id);
    if (matchedTask) {
      return resolveNotificationTarget(
        {
          ...payload,
          type: 'task',
          id: matchedTask.id,
        },
        data
      );
    }
    const matchedSchedule = data.scheduleItems.find(s => s.idempotencyKey === id);
    if (matchedSchedule) {
      return resolveNotificationTarget(
        {
          ...payload,
          type: 'schedule',
          id: matchedSchedule.id,
        },
        data
      );
    }
    return {
      tab: 'tasks',
      itemType: 'source',
      itemId: id,
      occurrenceDate,
      action,
      status: 'missing',
      highlight: false,
      toastMessage: SOURCE_KEY_NOT_FOUND_TOAST,
    };
  }

  if (type === 'quote') {
    if (!id) {
      return {
        tab: 'quotes',
        itemType: 'quote',
        itemId: '',
        occurrenceDate,
        action,
        status: 'list',
        highlight: false,
      };
    }
    const quotes = data.quotes || [];
    const found = quotes.find(q => q.id === id);
    if (!found && quotes.length > 0) {
      return {
        tab: 'quotes',
        itemType: 'quote',
        itemId: id,
        occurrenceDate,
        action,
        status: 'missing',
        highlight: false,
        toastMessage: 'That item is no longer available',
      };
    }
    return {
      tab: 'quotes',
      itemType: 'quote',
      itemId: id,
      occurrenceDate,
      action,
      status: 'found',
      highlight: true,
    };
  }

  // Missing ID on an entity type -> open closest list safely without toast
  if (!id) {
    return {
      tab,
      itemType: type,
      itemId: '',
      occurrenceDate,
      scheduledTime,
      action,
      status: 'list',
      highlight: false,
    };
  }

  if (type === 'task') {
    // Direct lookup or subtask parent lookup
    let task = data.tasks.find(t => t.id === id);
    let resolvedSubtaskId = subtaskId;
    if (!task) {
      const parent = data.tasks.find(t => (t.subtasks || []).some(st => st.id === id));
      if (parent) {
        task = parent;
        resolvedSubtaskId = resolvedSubtaskId || id;
      }
    }
    if (!task) {
      return {
        tab: 'tasks',
        itemType: 'task',
        itemId: id,
        occurrenceDate,
        subtaskId: resolvedSubtaskId,
        scheduledTime,
        action,
        status: 'missing',
        highlight: false,
        toastMessage: 'That item is no longer available',
      };
    }
    if (task.archived || task.status === 'archived') {
      return {
        tab: 'tasks',
        itemType: 'task',
        itemId: task.id,
        occurrenceDate,
        subtaskId: resolvedSubtaskId,
        scheduledTime,
        action,
        status: 'archived',
        openView: 'archived',
        highlight: true,
        toastMessage: 'That item is archived',
      };
    }
    if (task.completed || task.status === 'completed' || task.status === 'done') {
      return {
        tab: 'tasks',
        itemType: 'task',
        itemId: task.id,
        occurrenceDate,
        subtaskId: resolvedSubtaskId,
        scheduledTime,
        action,
        status: 'completed',
        openView: 'completed',
        highlight: true,
        toastMessage: 'That item is already completed',
      };
    }
    return {
      tab: 'tasks',
      itemType: 'task',
      itemId: task.id,
      occurrenceDate,
      subtaskId: resolvedSubtaskId,
      scheduledTime,
      action,
      status: 'found',
      openView: 'active',
      highlight: true,
    };
  }

  if (type === 'schedule') {
    const item = data.scheduleItems.find(s => s.id === id);
    if (!item) {
      return {
        tab: 'planner',
        itemType: 'schedule',
        itemId: id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'missing',
        highlight: false,
        toastMessage: 'That item is no longer available',
      };
    }
    const targetDate = occurrenceDate || item.date;
    if (item.completed) {
      return {
        tab: 'planner',
        itemType: 'schedule',
        itemId: item.id,
        occurrenceDate: targetDate,
        scheduledTime: scheduledTime || item.startTime,
        action,
        status: 'completed',
        openView: 'completed',
        highlight: true,
        toastMessage: 'That item is already completed',
      };
    }
    return {
      tab: 'planner',
      itemType: 'schedule',
      itemId: item.id,
      occurrenceDate: targetDate,
      scheduledTime: scheduledTime || item.startTime,
      action,
      status: 'found',
      openView: 'active',
      highlight: true,
    };
  }

  if (type === 'habit') {
    const habit = data.habits.find(h => h.id === id);
    if (habit) {
      if (habit.archived) {
        return {
          tab: 'habits',
          itemType: 'habit',
          itemId: habit.id,
          occurrenceDate,
          scheduledTime,
          action,
          status: 'archived',
          openView: 'archived',
          highlight: true,
          toastMessage: 'That item is archived',
        };
      }
      return {
        tab: 'habits',
        itemType: 'habit',
        itemId: habit.id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'found',
        openView: 'active',
        highlight: true,
      };
    }

    // Check routine items (notifications with category 'habit' can target routine items)
    for (const routine of data.routines || []) {
      const rItem = (routine.items || []).find(it => it.id === id);
      if (rItem) {
        if (rItem.archived) {
          return {
            tab: 'habits',
            itemType: 'habit',
            itemId: rItem.id,
            occurrenceDate,
            scheduledTime,
            action,
            status: 'archived',
            openView: 'archived',
            highlight: true,
            isRoutineItem: true,
            routineId: routine.id,
            toastMessage: 'That item is archived',
          };
        }
        return {
          tab: 'habits',
          itemType: 'habit',
          itemId: rItem.id,
          occurrenceDate,
          scheduledTime,
          action,
          status: 'found',
          openView: 'active',
          highlight: true,
          isRoutineItem: true,
          routineId: routine.id,
        };
      }
    }

    return {
      tab: 'habits',
      itemType: 'habit',
      itemId: id,
      occurrenceDate,
      scheduledTime,
      action,
      status: 'missing',
      highlight: false,
      toastMessage: 'That item is no longer available',
    };
  }

  if (type === 'medication') {
    const med = data.medications.find(m => m.id === id);
    if (!med) {
      return {
        tab: 'medications',
        itemType: 'medication',
        itemId: id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'missing',
        highlight: false,
        toastMessage: 'That item is no longer available',
      };
    }
    if (med.archived) {
      return {
        tab: 'medications',
        itemType: 'medication',
        itemId: med.id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'archived',
        openView: 'archived',
        highlight: true,
        toastMessage: 'That item is archived',
      };
    }
    return {
      tab: 'medications',
      itemType: 'medication',
      itemId: med.id,
      occurrenceDate,
      scheduledTime,
      action,
      status: 'found',
      openView: 'active',
      highlight: true,
    };
  }

  if (type === 'bill') {
    const bill = data.bills.find(b => b.id === id);
    if (!bill) {
      return {
        tab: 'bills',
        itemType: 'bill',
        itemId: id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'missing',
        highlight: false,
        toastMessage: 'That item is no longer available',
      };
    }
    const targetDate = occurrenceDate || sanitizeOccurrenceDate(bill.dueDate);
    if (bill.archived) {
      return {
        tab: 'bills',
        itemType: 'bill',
        itemId: bill.id,
        occurrenceDate: targetDate,
        scheduledTime,
        action,
        status: 'archived',
        openView: 'archived',
        highlight: true,
        toastMessage: 'That item is archived',
      };
    }
    if (bill.status === 'paid' || bill.isPaid) {
      return {
        tab: 'bills',
        itemType: 'bill',
        itemId: bill.id,
        occurrenceDate: targetDate,
        scheduledTime,
        action,
        status: 'completed',
        openView: 'completed',
        highlight: true,
        toastMessage: 'That item is already completed',
      };
    }
    return {
      tab: 'bills',
      itemType: 'bill',
      itemId: bill.id,
      occurrenceDate: targetDate,
      scheduledTime,
      action,
      status: 'found',
      openView: 'active',
      highlight: true,
    };
  }

  if (type === 'goal') {
    const goal = data.goals.find(g => g.id === id);
    if (!goal) {
      return {
        tab: 'goals',
        itemType: 'goal',
        itemId: id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'missing',
        highlight: false,
        toastMessage: 'That item is no longer available',
      };
    }
    if (goal.archived) {
      return {
        tab: 'goals',
        itemType: 'goal',
        itemId: goal.id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'archived',
        openView: 'archived',
        highlight: true,
        toastMessage: 'That item is archived',
      };
    }
    if (goal.status === 'completed' || goal.progress >= 100) {
      return {
        tab: 'goals',
        itemType: 'goal',
        itemId: goal.id,
        occurrenceDate,
        scheduledTime,
        action,
        status: 'completed',
        openView: 'completed',
        highlight: true,
        toastMessage: 'That item is already completed',
      };
    }
    return {
      tab: 'goals',
      itemType: 'goal',
      itemId: goal.id,
      occurrenceDate,
      scheduledTime,
      action,
      status: 'found',
      openView: 'active',
      highlight: true,
    };
  }

  return {
    tab,
    itemType: type,
    itemId: id,
    occurrenceDate,
    scheduledTime,
    action,
    status: 'list',
    highlight: false,
  };
}

// ---------------------------------------------------------------------------
// Tap deduplication (prevents double navigation on repeated SW/native/URL events)
// ---------------------------------------------------------------------------
const RECENT_TAP_WINDOW_MS = 1200;
const recentHandledTaps = new Map<string, number>();

export function buildNotificationTapKey(payload: NotificationPayloadV1): string {
  return [
    payload.type,
    payload.id || '',
    payload.occurrenceDate || '',
    payload.subtaskId || '',
    payload.scheduledTime || '',
    payload.action || 'open',
  ].join('|');
}

export function shouldHandleNotificationTap(
  key: string,
  nowMs: number = Date.now(),
  windowMs: number = RECENT_TAP_WINDOW_MS
): boolean {
  if (!key) return false;
  const last = recentHandledTaps.get(key);
  if (last !== undefined && nowMs >= last && nowMs - last < windowMs) {
    return false;
  }
  recentHandledTaps.set(key, nowMs);
  // Keep map bounded
  if (recentHandledTaps.size > 100) {
    for (const [k, ts] of recentHandledTaps) {
      if (nowMs - ts >= windowMs || nowMs < ts) {
        recentHandledTaps.delete(k);
      }
    }
  }
  return true;
}

export function resetNotificationTapDedupe(): void {
  recentHandledTaps.clear();
}

// ---------------------------------------------------------------------------
// Lightweight unsaved-changes guard (for foreground deep-link navigation)
// ---------------------------------------------------------------------------
const dirtyForms = new Set<string>();

export function registerDirtyForm(formId: string, isDirty: boolean): void {
  if (!formId) return;
  if (isDirty) dirtyForms.add(formId);
  else dirtyForms.delete(formId);
}

export function hasDirtyForms(): boolean {
  return dirtyForms.size > 0;
}

export function clearDirtyForms(): void {
  dirtyForms.clear();
}

// ---------------------------------------------------------------------------
// Pending deep-link queue (for cold-start / tab mount timing)
// ---------------------------------------------------------------------------
let pendingDeepLink: DeepLinkEventDetail | null = null;
let deepLinkTokenSeq = 1;

export function createDeepLinkDetail(target: NotificationRouteTarget): DeepLinkEventDetail {
  return {
    type: target.itemType,
    id: target.itemId,
    occurrenceDate: target.occurrenceDate,
    subtaskId: target.subtaskId,
    scheduledTime: target.scheduledTime,
    openView: target.openView,
    status: target.status,
    highlight: target.highlight,
    isRoutineItem: target.isRoutineItem,
    routineId: target.routineId,
    token: deepLinkTokenSeq++,
  };
}

export function publishDeepLinkDetail(detail: DeepLinkEventDetail): void {
  pendingDeepLink = detail;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<DeepLinkEventDetail>(DEEP_LINK_EVENT, { detail }));
  }
}

export function consumePendingDeepLink(type: NotificationEntityType): DeepLinkEventDetail | null {
  if (!pendingDeepLink || pendingDeepLink.type !== type) return null;
  const detail = pendingDeepLink;
  pendingDeepLink = null;
  return detail;
}

export function clearPendingDeepLink(): void {
  pendingDeepLink = null;
}

export function isReducedMotionPreferred(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

/**
 * Scrolls an element into view and applies a ~1.5s highlight pulse (respects prefers-reduced-motion).
 */
export function scrollAndHighlightElement(el: HTMLElement | null | undefined, durationMs = 1500): void {
  if (!el) return;
  const reduced = isReducedMotionPreferred();
  try {
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    }
  } catch {
    // Fallback for test environments
  }
  el.classList.remove('jivanos-deeplink-highlight');
  // Force reflow so repeated highlights restart cleanly
  void el.offsetWidth;
  el.classList.add('jivanos-deeplink-highlight');
  el.setAttribute('data-deeplink-highlight', 'true');
  window.setTimeout(() => {
    el.classList.remove('jivanos-deeplink-highlight');
    el.removeAttribute('data-deeplink-highlight');
  }, durationMs);
}

/**
 * Extracts occurrenceDate from a recurring reminder ID like `med_id_2026-05-10_08:00` or `task_due_id_2026-05-10_14:00`.
 */
export function extractDateFromReminderId(reminderId?: string): string | undefined {
  if (!reminderId) return undefined;
  const m = reminderId.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}
