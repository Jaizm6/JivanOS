import type {
  EisenhowerQuadrant,
  ExternalSourceV1,
  Priority,
  ReminderType,
  ScheduleCategory,
  ScheduleItem,
  Subtask,
  TaskItem,
} from '../types';
import { JIVANLEKH_ORIGIN } from '../config/appOrigins';

export {
  EXTERNAL_CREATE_SETTLED_EVENT,
  extractExternalCreateSearch,
  getExternalCreateDedupeKey,
  stripExternalCreateParams,
} from './externalCreateUrl';

export const EXTERNAL_INTAKE_VERSION = 1 as const;
export const MAX_EXTERNAL_CREATE_URL_LENGTH = 4096;
export const MAX_CHECKLIST_ITEMS = 50;
export const MAX_TITLE_LENGTH = 200;
export const MAX_NOTES_LENGTH = 5000;
export const MAX_SOURCE_TITLE_LENGTH = 160;
export const MAX_APP_LENGTH = 48;
export const MAX_KIND_LENGTH = 32;
export const MAX_REF_ID_LENGTH = 128;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 320;
export const MAX_URL_LENGTH = 1024;
export const MAX_CHECKLIST_ITEM_LENGTH = 300;

/**
 * Single allow-list config constant for permitted `returnUrl` origins/schemes
 * in URL handoff (`/?create=<base64url>&returnUrl=<url>`).
 */
export const EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST: readonly string[] = [
  JIVANLEKH_ORIGIN,
  'https://jivanlekh.app',
  'https://www.jivanlekh.app',
  'https://jivanlekh.web.app',
  'https://jivanlekh.firebaseapp.com',
  'http://localhost:3001',
  'http://localhost:5173',
  'http://localhost:5174',
  'jivanlekh://',
];

export type ExternalIntakeErrorCode =
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_PAYLOAD'
  | 'MISSING_TITLE'
  | 'INVALID_SOURCE'
  | 'INVALID_URL'
  | 'INVALID_RETURN_URL'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'INVALID_DUE'
  | 'INVALID_CHECKLIST'
  | 'UNSAFE_CONTENT'
  | 'URL_TOO_LONG'
  | 'MALFORMED_ENCODING'
  | 'NOT_FOUND';

export interface ExternalIntakeError {
  code: ExternalIntakeErrorCode;
  message: string;
  field?: string;
}

export interface ExternalIntakeDue {
  date?: string; // "YYYY-MM-DD"
  time?: string; // "HH:mm"
  start?: string; // "HH:mm" (event start when paired with end)
  end?: string; // "HH:mm" (event end when paired with start)
  isAllDay?: boolean;
}

export interface ExternalIntakeReminders {
  type?: ReminderType;
  timing?: 'on_time' | '5m' | '10m' | '15m' | '30m' | '1h' | '1d';
}

export interface ExternalIntakePayloadV1 {
  v: 1;
  idempotencyKey: string;
  title: string;
  notes?: string;
  due?: ExternalIntakeDue;
  priority?: Priority | 'P1' | 'P2' | 'P3' | 'P4';
  quadrant?: EisenhowerQuadrant;
  reminders?: ExternalIntakeReminders;
  checklist?: string[];
  source: ExternalSourceV1;
}

export type ExternalIntakeValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ExternalIntakeError };

export type ExternalIntakeCreateResult =
  | {
      ok: true;
      taskId: string;
      entityType: 'task' | 'event';
      action: 'created' | 'updated';
      source: ExternalSourceV1;
    }
  | { ok: false; error: ExternalIntakeError };

export type ExternalIntakeUnlinkResult =
  | { ok: true; unlinked: boolean; taskId?: string; entityType?: 'task' | 'event' }
  | { ok: false; error: ExternalIntakeError };

export interface ExternalIntakeContext {
  tasks: TaskItem[];
  scheduleItems: ScheduleItem[];
  addTask: (task: Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'>) => TaskItem;
  updateTask: (task: TaskItem) => void;
  addScheduleItem: (item: Omit<ScheduleItem, 'id' | 'createdAt'>) => ScheduleItem | void;
  updateScheduleItem: (item: ScheduleItem) => void;
  now?: () => Date;
}

const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SAFE_ID_RE = /^[a-zA-Z0-9._:@/-]+$/;
const CUSTOM_SCHEME_RE = /^[a-z][a-z0-9+.-]{1,24}:\/\//i;
const FORBIDDEN_SCHEME_RE = /^(?:javascript|vbscript|data|file|blob|about):/i;
const HTML_OR_SCRIPT_RE = /<\s*\/?\s*[a-z][^>]*>|<\s*script\b|javascript:|vbscript:|data\s*:\s*text\/html|on[a-z]+\s*=/i;
const CONTROL_CHAR_SINGLE_LINE_RE = /[\x00-\x1f\x7f]/;
const CONTROL_CHAR_MULTILINE_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

const VALID_QUADRANTS = new Set<EisenhowerQuadrant>([
  'urgent_important',
  'not_urgent_important',
  'urgent_not_important',
  'not_urgent_not_important',
  'neither',
]);

const VALID_REMINDER_TYPES = new Set<ReminderType>([
  'none',
  'notification',
  'alarm',
]);

const VALID_REMINDER_TIMINGS = new Set([
  'on_time',
  '5m',
  '10m',
  '15m',
  '30m',
  '1h',
  '1d',
]);

const KNOWN_APP_NAMES: Record<string, string> = {
  jivanlekh: 'JivanLekh',
  jivanos: 'JivanOS',
  obsidian: 'Obsidian',
  notion: 'Notion',
};

function fail(
  code: ExternalIntakeErrorCode,
  message: string,
  field?: string
): { ok: false; error: ExternalIntakeError } {
  return { ok: false, error: { code, message, ...(field ? { field } : {}) } };
}

function hasUnsafeText(value: string, allowMultiline: boolean): boolean {
  if (HTML_OR_SCRIPT_RE.test(value)) return true;
  return allowMultiline
    ? CONTROL_CHAR_MULTILINE_RE.test(value)
    : CONTROL_CHAR_SINGLE_LINE_RE.test(value);
}

function isValidCalendarDate(ymd: string): boolean {
  if (!DATE_YMD_RE.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatExternalAppName(app: string): string {
  const clean = (app || '').trim();
  const lower = clean.toLowerCase();
  if (KNOWN_APP_NAMES[lower]) return KNOWN_APP_NAMES[lower];
  if (!clean) return 'external app';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function formatSourceChipLabel(
  source: Pick<ExternalSourceV1, 'kind' | 'title'>,
  compact = false
): string {
  const kind = (source.kind || 'note').trim().toLowerCase();
  const title = (source.title || '').trim();
  if (compact) return title || kind;
  return `From ${kind}: ${title}`;
}

export function buildIdempotencyKey(
  source: Pick<ExternalSourceV1, 'app' | 'refId' | 'subRefId'>
): string {
  const app = source.app.trim().toLowerCase();
  const refId = source.refId.trim();
  const subRefId = source.subRefId?.trim();
  return subRefId ? `${app}:${refId}:${subRefId}` : `${app}:${refId}`;
}

/**
 * Validates that an external link back to the originating app uses either
 * http(s) or a strict custom deep-link scheme (blocking javascript/data/vbscript/file/blob).
 */
export function isSafeExternalUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return false;
  if (CONTROL_CHAR_SINGLE_LINE_RE.test(trimmed)) return false;
  if (FORBIDDEN_SCHEME_RE.test(trimmed)) return false;
  if (HTML_OR_SCRIPT_RE.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return Boolean(parsed.hostname);
    }
    return CUSTOM_SCHEME_RE.test(trimmed);
  } catch {
    return false;
  }
}

/**
 * Validates optional `returnUrl` strictly against the single origin/scheme allow-list.
 */
export function isAllowedReturnUrl(
  raw: unknown,
  allowList: readonly string[] = EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST
): raw is string {
  if (!isSafeExternalUrl(raw)) return false;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return allowList.some(entry => {
        if (!entry || (!entry.startsWith('https://') && !entry.startsWith('http://'))) {
          return false;
        }
        try {
          const allowed = new URL(entry);
          return (
            parsed.protocol === allowed.protocol &&
            parsed.hostname === allowed.hostname &&
            parsed.port === allowed.port &&
            parsed.origin === allowed.origin
          );
        } catch {
          return false;
        }
      });
    }
    const schemePrefix = `${parsed.protocol}//`.toLowerCase();
    return allowList.some(entry => entry.toLowerCase() === schemePrefix);
  } catch {
    return false;
  }
}

export function validateExternalSource(
  raw: unknown
): ExternalIntakeValidationResult<ExternalSourceV1> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('INVALID_SOURCE', 'Source must be an object.', 'source');
  }
  const src = raw as Record<string, unknown>;
  if (src.v !== EXTERNAL_INTAKE_VERSION) {
    return fail('UNSUPPORTED_VERSION', 'Source version must be 1.', 'source.v');
  }

  if (typeof src.app !== 'string' || !src.app.trim() || src.app.trim().length > MAX_APP_LENGTH) {
    return fail('INVALID_SOURCE', 'source.app must be a non-empty string (<= 48 chars).', 'source.app');
  }
  const app = src.app.trim().toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(app)) {
    return fail('INVALID_SOURCE', 'source.app contains invalid characters.', 'source.app');
  }

  if (typeof src.kind !== 'string' || !src.kind.trim() || src.kind.trim().length > MAX_KIND_LENGTH) {
    return fail('INVALID_SOURCE', 'source.kind must be a non-empty string (<= 32 chars).', 'source.kind');
  }
  const kind = src.kind.trim().toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(kind)) {
    return fail('INVALID_SOURCE', 'source.kind contains invalid characters.', 'source.kind');
  }

  if (
    typeof src.refId !== 'string' ||
    !src.refId.trim() ||
    src.refId.trim().length > MAX_REF_ID_LENGTH ||
    !SAFE_ID_RE.test(src.refId.trim())
  ) {
    return fail('INVALID_SOURCE', 'source.refId must be a valid identifier (<= 128 chars).', 'source.refId');
  }
  const refId = src.refId.trim();

  let subRefId: string | undefined;
  if (src.subRefId !== undefined && src.subRefId !== null && src.subRefId !== '') {
    if (
      typeof src.subRefId !== 'string' ||
      src.subRefId.trim().length > MAX_REF_ID_LENGTH ||
      !SAFE_ID_RE.test(src.subRefId.trim())
    ) {
      return fail(
        'INVALID_SOURCE',
        'source.subRefId must be a valid identifier (<= 128 chars).',
        'source.subRefId'
      );
    }
    subRefId = src.subRefId.trim();
  }

  if (typeof src.title !== 'string' || !src.title.trim()) {
    return fail('INVALID_SOURCE', 'source.title is required.', 'source.title');
  }
  const title = src.title.trim();
  if (title.length > MAX_SOURCE_TITLE_LENGTH) {
    return fail('INVALID_SOURCE', `source.title must be <= ${MAX_SOURCE_TITLE_LENGTH} chars.`, 'source.title');
  }
  if (hasUnsafeText(title, false)) {
    return fail('UNSAFE_CONTENT', 'source.title contains disallowed HTML or scripts.', 'source.title');
  }

  if (!isSafeExternalUrl(src.url)) {
    return fail('INVALID_URL', 'source.url must be a valid http(s) or app deep-link URL.', 'source.url');
  }

  const normalized: ExternalSourceV1 = {
    v: 1,
    app,
    kind,
    refId,
    ...(subRefId ? { subRefId } : {}),
    title,
    url: src.url.trim(),
  };

  return { ok: true, value: normalized };
}

function normalizePriorityAndQuadrant(
  rawPriority?: ExternalIntakePayloadV1['priority'],
  rawQuadrant?: EisenhowerQuadrant
): { priority: Priority; quadrant: EisenhowerQuadrant } {
  let priority: Priority | undefined;
  if (rawPriority) {
    const p = rawPriority.toString().toUpperCase();
    if (p === 'HIGH' || p === 'P1') priority = 'high';
    else if (p === 'MEDIUM' || p === 'P2') priority = 'medium';
    else if (p === 'LOW' || p === 'P3' || p === 'P4') priority = 'low';
  }

  let quadrant: EisenhowerQuadrant | undefined = rawQuadrant;
  if (!priority && quadrant) {
    priority =
      quadrant === 'urgent_important'
        ? 'high'
        : quadrant === 'not_urgent_important'
        ? 'medium'
        : 'low';
  }
  if (!quadrant && priority) {
    quadrant =
      priority === 'high'
        ? 'urgent_important'
        : priority === 'medium'
        ? 'not_urgent_important'
        : 'not_urgent_not_important';
  }

  return {
    priority: priority || 'medium',
    quadrant: quadrant || 'not_urgent_important',
  };
}

/**
 * Mirrors JivanOS's exact task vs event rule from TaskForm.tsx:
 *   isTimelineBlock = Boolean(startTime && endTime)
 */
export function resolveTaskOrEventFromDue(
  due: ExternalIntakeDue | undefined,
  todayStr: string
):
  | { entityType: 'event'; date: string; startTime: string; endTime: string; isAllDay: boolean }
  | { entityType: 'task'; dueDate: string; dueTime?: string; isAllDay: boolean } {
  const date = due?.date || todayStr;
  if (due?.start && due?.end) {
    return {
      entityType: 'event',
      date,
      startTime: due.start,
      endTime: due.end,
      isAllDay: Boolean(due.isAllDay),
    };
  }
  const dueTime = due?.time || due?.start || undefined;
  return {
    entityType: 'task',
    dueDate: date,
    dueTime,
    isAllDay: due?.isAllDay ?? !dueTime,
  };
}

export function validateExternalIntakePayload(
  raw: unknown
): ExternalIntakeValidationResult<ExternalIntakePayloadV1> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('INVALID_PAYLOAD', 'Payload must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;

  if (obj.v !== EXTERNAL_INTAKE_VERSION) {
    return fail('UNSUPPORTED_VERSION', 'Payload version must be 1.', 'v');
  }

  const sourceResult = validateExternalSource(obj.source);
  if ('error' in sourceResult) return { ok: false, error: sourceResult.error };
  const source = sourceResult.value;

  if (
    typeof obj.idempotencyKey !== 'string' ||
    !obj.idempotencyKey.trim() ||
    obj.idempotencyKey.trim().length > MAX_IDEMPOTENCY_KEY_LENGTH ||
    !SAFE_ID_RE.test(obj.idempotencyKey.trim())
  ) {
    return fail(
      'INVALID_IDEMPOTENCY_KEY',
      'idempotencyKey must be a non-empty identifier (<= 320 chars).',
      'idempotencyKey'
    );
  }
  const idempotencyKey = obj.idempotencyKey.trim();

  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    return fail('MISSING_TITLE', 'title is required.', 'title');
  }
  const title = obj.title.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    return fail('INVALID_PAYLOAD', `title must be <= ${MAX_TITLE_LENGTH} chars.`, 'title');
  }
  if (hasUnsafeText(title, false)) {
    return fail('UNSAFE_CONTENT', 'title contains disallowed HTML or scripts.', 'title');
  }

  let notes: string | undefined;
  if (obj.notes !== undefined && obj.notes !== null) {
    if (typeof obj.notes !== 'string') {
      return fail('INVALID_PAYLOAD', 'notes must be a string.', 'notes');
    }
    if (obj.notes.length > MAX_NOTES_LENGTH) {
      return fail('INVALID_PAYLOAD', `notes must be <= ${MAX_NOTES_LENGTH} chars.`, 'notes');
    }
    if (hasUnsafeText(obj.notes, true)) {
      return fail('UNSAFE_CONTENT', 'notes contains disallowed HTML or scripts.', 'notes');
    }
    const trimmedNotes = obj.notes.trim();
    if (trimmedNotes) notes = trimmedNotes;
  }

  let due: ExternalIntakeDue | undefined;
  if (obj.due !== undefined && obj.due !== null) {
    if (typeof obj.due !== 'object' || Array.isArray(obj.due)) {
      return fail('INVALID_DUE', 'due must be an object.', 'due');
    }
    const d = obj.due as Record<string, unknown>;
    const normalizedDue: ExternalIntakeDue = {};

    if (d.date !== undefined && d.date !== null && d.date !== '') {
      if (typeof d.date !== 'string' || !isValidCalendarDate(d.date.trim())) {
        return fail('INVALID_DUE', 'due.date must be a valid YYYY-MM-DD date.', 'due.date');
      }
      normalizedDue.date = d.date.trim();
    }
    if (d.time !== undefined && d.time !== null && d.time !== '') {
      if (typeof d.time !== 'string' || !TIME_HM_RE.test(d.time.trim())) {
        return fail('INVALID_DUE', 'due.time must be valid HH:mm (24h).', 'due.time');
      }
      normalizedDue.time = d.time.trim();
    }
    if (d.start !== undefined && d.start !== null && d.start !== '') {
      if (typeof d.start !== 'string' || !TIME_HM_RE.test(d.start.trim())) {
        return fail('INVALID_DUE', 'due.start must be valid HH:mm (24h).', 'due.start');
      }
      normalizedDue.start = d.start.trim();
    }
    if (d.end !== undefined && d.end !== null && d.end !== '') {
      if (typeof d.end !== 'string' || !TIME_HM_RE.test(d.end.trim())) {
        return fail('INVALID_DUE', 'due.end must be valid HH:mm (24h).', 'due.end');
      }
      normalizedDue.end = d.end.trim();
    }
    if ((normalizedDue.start && !normalizedDue.end) || (!normalizedDue.start && normalizedDue.end)) {
      // Allow single start time cleanly as task dueTime only if caller did not supply an invalid end
      if (normalizedDue.end && !normalizedDue.start) {
        return fail('INVALID_DUE', 'due.end requires due.start.', 'due.start');
      }
    }
    if (normalizedDue.start && normalizedDue.end && normalizedDue.end <= normalizedDue.start) {
      return fail('INVALID_DUE', 'due.end must be after due.start.', 'due.end');
    }
    if (d.isAllDay !== undefined) {
      if (typeof d.isAllDay !== 'boolean') {
        return fail('INVALID_DUE', 'due.isAllDay must be a boolean.', 'due.isAllDay');
      }
      normalizedDue.isAllDay = d.isAllDay;
    }
    due = normalizedDue;
  }

  let priority: ExternalIntakePayloadV1['priority'];
  if (obj.priority !== undefined && obj.priority !== null && obj.priority !== '') {
    if (typeof obj.priority !== 'string') {
      return fail('INVALID_PAYLOAD', 'priority must be a string.', 'priority');
    }
    const upper = obj.priority.trim().toUpperCase();
    const lower = obj.priority.trim().toLowerCase();
    if (['P1', 'P2', 'P3', 'P4'].includes(upper)) {
      priority = upper as 'P1' | 'P2' | 'P3' | 'P4';
    } else if (['high', 'medium', 'low'].includes(lower)) {
      priority = lower as Priority;
    } else {
      return fail('INVALID_PAYLOAD', 'priority must be high|medium|low|P1|P2|P3|P4.', 'priority');
    }
  }

  let quadrant: EisenhowerQuadrant | undefined;
  if (obj.quadrant !== undefined && obj.quadrant !== null && obj.quadrant !== '') {
    if (typeof obj.quadrant !== 'string' || !VALID_QUADRANTS.has(obj.quadrant as EisenhowerQuadrant)) {
      return fail('INVALID_PAYLOAD', 'quadrant is not a valid Eisenhower quadrant.', 'quadrant');
    }
    quadrant = obj.quadrant as EisenhowerQuadrant;
  }

  let reminders: ExternalIntakeReminders | undefined;
  if (obj.reminders !== undefined && obj.reminders !== null) {
    if (typeof obj.reminders !== 'object' || Array.isArray(obj.reminders)) {
      return fail('INVALID_PAYLOAD', 'reminders must be an object.', 'reminders');
    }
    const rem = obj.reminders as Record<string, unknown>;
    const normalizedRem: ExternalIntakeReminders = {};
    if (rem.type !== undefined) {
      if (typeof rem.type !== 'string' || !VALID_REMINDER_TYPES.has(rem.type as ReminderType)) {
        return fail('INVALID_PAYLOAD', 'reminders.type must be none|notification|alarm.', 'reminders.type');
      }
      normalizedRem.type = rem.type as ReminderType;
    }
    if (rem.timing !== undefined) {
      if (typeof rem.timing !== 'string' || !VALID_REMINDER_TIMINGS.has(rem.timing)) {
        return fail(
          'INVALID_PAYLOAD',
          'reminders.timing must be on_time|5m|10m|15m|30m|1h|1d.',
          'reminders.timing'
        );
      }
      normalizedRem.timing = rem.timing as ExternalIntakeReminders['timing'];
    }
    reminders = normalizedRem;
  }

  let checklist: string[] | undefined;
  if (obj.checklist !== undefined && obj.checklist !== null) {
    if (!Array.isArray(obj.checklist)) {
      return fail('INVALID_CHECKLIST', 'checklist must be an array of strings.', 'checklist');
    }
    if (obj.checklist.length > MAX_CHECKLIST_ITEMS) {
      return fail(
        'INVALID_CHECKLIST',
        `checklist supports at most ${MAX_CHECKLIST_ITEMS} items.`,
        'checklist'
      );
    }
    const cleanItems: string[] = [];
    for (let i = 0; i < obj.checklist.length; i++) {
      const item = obj.checklist[i];
      if (typeof item !== 'string') {
        return fail('INVALID_CHECKLIST', `checklist[${i}] must be a string.`, `checklist.${i}`);
      }
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (trimmed.length > MAX_CHECKLIST_ITEM_LENGTH) {
        return fail(
          'INVALID_CHECKLIST',
          `checklist[${i}] must be <= ${MAX_CHECKLIST_ITEM_LENGTH} chars.`,
          `checklist.${i}`
        );
      }
      if (hasUnsafeText(trimmed, false)) {
        return fail(
          'UNSAFE_CONTENT',
          `checklist[${i}] contains disallowed HTML or scripts.`,
          `checklist.${i}`
        );
      }
      cleanItems.push(trimmed);
    }
    if (cleanItems.length > 0) checklist = cleanItems;
  }

  return {
    ok: true,
    value: {
      v: 1,
      idempotencyKey,
      title,
      ...(notes ? { notes } : {}),
      ...(due ? { due } : {}),
      ...(priority ? { priority } : {}),
      ...(quadrant ? { quadrant } : {}),
      ...(reminders ? { reminders } : {}),
      ...(checklist ? { checklist } : {}),
      source,
    },
  };
}

function checklistToSubtasks(items: string[] | undefined, existing: Subtask[] = []): Subtask[] {
  if (!items || items.length === 0) return existing;
  const doneByTitle = new Map<string, boolean>();
  for (const sub of existing) {
    doneByTitle.set(sub.title.trim().toLowerCase(), Boolean(sub.completed));
  }
  return items.map((title, idx) => ({
    id: existing[idx]?.id || `ext_sub_${idx}_${Date.now().toString(36)}`,
    title,
    completed: doneByTitle.get(title.trim().toLowerCase()) ?? false,
  }));
}

function findByIdempotencyKey(
  idempotencyKey: string,
  tasks: TaskItem[],
  scheduleItems: ScheduleItem[]
): { entityType: 'task'; item: TaskItem } | { entityType: 'event'; item: ScheduleItem } | null {
  const task = tasks.find((t) => t.idempotencyKey === idempotencyKey);
  if (task) return { entityType: 'task', item: task };
  const sched = scheduleItems.find((s) => s.idempotencyKey === idempotencyKey);
  if (sched) return { entityType: 'event', item: sched };
  return null;
}

function buildScheduleNotes(notes?: string, checklist?: string[]): string | undefined {
  const parts: string[] = [];
  if (notes) parts.push(notes);
  if (checklist && checklist.length > 0) {
    parts.push(checklist.map((item) => `☐ ${item}`).join('\n'));
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}

/**
 * Single intake entry point for creating (or idempotently updating) a task or event
 * from an external app. Always delegates creation to existing `addTask` / `addScheduleItem`
 * so notifications, reminders, recurrence, and N+13 deep links work unchanged.
 */
export function createTaskFromExternal(
  rawPayload: unknown,
  ctx: ExternalIntakeContext
): ExternalIntakeCreateResult {
  const validated = validateExternalIntakePayload(rawPayload);
  if ('error' in validated) return { ok: false, error: validated.error };

  const payload = validated.value;
  const nowDate = ctx.now ? ctx.now() : new Date();
  const todayStr = formatLocalDate(nowDate);
  const resolved = resolveTaskOrEventFromDue(payload.due, todayStr);
  const { priority, quadrant } = normalizePriorityAndQuadrant(payload.priority, payload.quadrant);

  const existing = findByIdempotencyKey(payload.idempotencyKey, ctx.tasks, ctx.scheduleItems);
  if (existing) {
    if (existing.entityType === 'task') {
      const updatedTask: TaskItem = {
        ...existing.item,
        title: payload.title,
        ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
        priority: payload.priority || payload.quadrant ? priority : existing.item.priority,
        quadrant: payload.priority || payload.quadrant ? quadrant : existing.item.quadrant,
        dueDate:
          resolved.entityType === 'task'
            ? payload.due?.date || existing.item.dueDate
            : resolved.date,
        dueTime:
          resolved.entityType === 'task'
            ? payload.due?.time || payload.due?.start || existing.item.dueTime
            : resolved.startTime,
        isAllDay:
          payload.due !== undefined ? resolved.isAllDay : existing.item.isAllDay,
        subtasks: payload.checklist
          ? checklistToSubtasks(payload.checklist, existing.item.subtasks)
          : existing.item.subtasks,
        reminderType: payload.reminders?.type ?? existing.item.reminderType,
        reminderTiming: payload.reminders?.timing ?? existing.item.reminderTiming,
        source: payload.source,
        idempotencyKey: payload.idempotencyKey,
        updatedAt: nowDate.toISOString(),
      };
      ctx.updateTask(updatedTask);
      return {
        ok: true,
        taskId: updatedTask.id,
        entityType: 'task',
        action: 'updated',
        source: payload.source,
      };
    }

    const updatedEvent: ScheduleItem = {
      ...existing.item,
      title: payload.title,
      ...(payload.notes !== undefined || payload.checklist
        ? { notes: buildScheduleNotes(payload.notes ?? existing.item.notes, payload.checklist) }
        : {}),
      priority: payload.priority || payload.quadrant ? priority : existing.item.priority,
      date: payload.due?.date || existing.item.date,
      startTime:
        resolved.entityType === 'event' ? resolved.startTime : existing.item.startTime,
      endTime:
        resolved.entityType === 'event' ? resolved.endTime : existing.item.endTime,
      isAllDay: payload.due !== undefined ? resolved.isAllDay : existing.item.isAllDay,
      reminderType: payload.reminders?.type ?? existing.item.reminderType,
      reminderTiming: payload.reminders?.timing ?? existing.item.reminderTiming,
      source: payload.source,
      idempotencyKey: payload.idempotencyKey,
      updatedAt: nowDate.toISOString(),
    };
    ctx.updateScheduleItem(updatedEvent);
    return {
      ok: true,
      taskId: updatedEvent.id,
      entityType: 'event',
      action: 'updated',
      source: payload.source,
    };
  }

  if (resolved.entityType === 'event') {
    const newEventInput: Omit<ScheduleItem, 'id' | 'createdAt'> = {
      title: payload.title,
      date: resolved.date,
      startTime: resolved.startTime,
      endTime: resolved.endTime,
      category: 'personal' as ScheduleCategory,
      priority,
      completed: false,
      notes: buildScheduleNotes(payload.notes, payload.checklist),
      isAllDay: resolved.isAllDay,
      reminderType: payload.reminders?.type,
      reminderTiming: payload.reminders?.timing,
      source: payload.source,
      idempotencyKey: payload.idempotencyKey,
    };
    const createdEvent = ctx.addScheduleItem(newEventInput);
    const createdId =
      createdEvent && typeof createdEvent === 'object' && 'id' in createdEvent
        ? createdEvent.id
        : `sched_${payload.idempotencyKey}`;
    return {
      ok: true,
      taskId: createdId,
      entityType: 'event',
      action: 'created',
      source: payload.source,
    };
  }

  const subtasks = checklistToSubtasks(payload.checklist);
  const createdTask = ctx.addTask({
    title: payload.title,
    notes: payload.notes,
    priority,
    status: 'todo',
    quadrant,
    dueDate: resolved.dueDate,
    dueTime: resolved.dueTime,
    isAllDay: resolved.isAllDay,
    completed: false,
    subtasks,
    ...(subtasks.length > 0 ? { checklist: subtasks } : {}),
    estimatedPomodoros: 1,
    recurring: 'none',
    reminderType: payload.reminders?.type,
    reminderTiming: payload.reminders?.timing,
    source: payload.source,
    idempotencyKey: payload.idempotencyKey,
  });

  return {
    ok: true,
    taskId: createdTask.id,
    entityType: 'task',
    action: 'created',
    source: payload.source,
  };
}

/**
 * Updates an already-linked task or event matched by idempotencyKey.
 */
export function updateFromExternal(
  rawPayload: unknown,
  ctx: ExternalIntakeContext
): ExternalIntakeCreateResult {
  const validated = validateExternalIntakePayload(rawPayload);
  if ('error' in validated) return { ok: false, error: validated.error };
  const existing = findByIdempotencyKey(
    validated.value.idempotencyKey,
    ctx.tasks,
    ctx.scheduleItems
  );
  if (!existing) {
    return fail(
      'NOT_FOUND',
      `No linked task or event found for idempotencyKey "${validated.value.idempotencyKey}".`,
      'idempotencyKey'
    );
  }
  return createTaskFromExternal(validated.value, ctx);
}

/**
 * Detaches the external source link from a task or event without deleting the item.
 */
export function unlink(
  idempotencyKey: string,
  ctx: Pick<ExternalIntakeContext, 'tasks' | 'scheduleItems' | 'updateTask' | 'updateScheduleItem' | 'now'>
): ExternalIntakeUnlinkResult {
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    return fail('INVALID_IDEMPOTENCY_KEY', 'idempotencyKey is required.', 'idempotencyKey');
  }
  const existing = findByIdempotencyKey(idempotencyKey.trim(), ctx.tasks, ctx.scheduleItems);
  if (!existing) {
    return { ok: true, unlinked: false };
  }
  const nowIso = (ctx.now ? ctx.now() : new Date()).toISOString();
  if (existing.entityType === 'task') {
    const { source: _s, idempotencyKey: _k, ...rest } = existing.item;
    ctx.updateTask({ ...rest, updatedAt: nowIso });
    return { ok: true, unlinked: true, taskId: existing.item.id, entityType: 'task' };
  }
  const { source: _s, idempotencyKey: _k, ...rest } = existing.item;
  ctx.updateScheduleItem({ ...rest, updatedAt: nowIso });
  return { ok: true, unlinked: true, taskId: existing.item.id, entityType: 'event' };
}

/**
 * Clones a task for duplication while preserving its external source link
 * and clearing idempotencyKey so the duplicate doesn't collide on future updates.
 */
export function duplicateTaskKeepingSource(
  task: TaskItem
): Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'> {
  const {
    id: _id,
    createdAt: _createdAt,
    completedPomodoros: _completedPomodoros,
    idempotencyKey: _key,
    completedAt: _completedAt,
    lastCompletedDate: _lastCompletedDate,
    updatedAt: _updatedAt,
    ...rest
  } = task;
  return {
    ...rest,
    completed: false,
    status: 'todo',
    subtasks: (task.subtasks || []).map((s) => ({ ...s, completed: false })),
    ...(task.source ? { source: { ...task.source } } : {}),
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(b64url)) {
    throw new Error('Invalid base64url characters.');
  }
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeExternalCreatePayload(payload: ExternalIntakePayloadV1): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export interface ParsedExternalCreateUrl {
  payload: ExternalIntakePayloadV1;
  returnUrl?: string;
}

/**
 * Parses and strictly validates `/?create=<base64url JSON>&returnUrl=<url>`.
 * Returns `null` when no `create` parameter is present in the URL.
 */
export function parseExternalCreateUrl(
  search: string,
  options?: {
    maxLength?: number;
    returnUrlAllowList?: readonly string[];
  }
): ExternalIntakeValidationResult<ParsedExternalCreateUrl> | null {
  if (!search || !search.includes('create=')) return null;
  const maxLength = options?.maxLength ?? MAX_EXTERNAL_CREATE_URL_LENGTH;
  const allowList = options?.returnUrlAllowList ?? EXTERNAL_SOURCE_RETURN_URL_ALLOWLIST;

  if (search.length > maxLength) {
    return fail(
      'URL_TOO_LONG',
      `External create URL exceeds maximum allowed length (${maxLength} chars).`
    );
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  } catch {
    return fail('MALFORMED_ENCODING', 'Could not parse query parameters.');
  }

  const rawCreate = params.get('create');
  if (rawCreate === null) return null;
  if (!rawCreate.trim()) {
    return fail('MALFORMED_ENCODING', 'create parameter is empty.', 'create');
  }

  let decodedJson: string;
  try {
    const bytes = base64UrlToBytes(rawCreate.trim());
    decodedJson = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return fail('MALFORMED_ENCODING', 'create parameter is not valid base64url UTF-8 JSON.', 'create');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodedJson);
  } catch {
    return fail('MALFORMED_ENCODING', 'Decoded create payload is not valid JSON.', 'create');
  }

  const validated = validateExternalIntakePayload(parsed);
  if ('error' in validated) return { ok: false, error: validated.error };

  let returnUrl: string | undefined;
  const rawReturnUrl = params.get('returnUrl');
  if (rawReturnUrl !== null && rawReturnUrl.trim() !== '') {
    if (!isAllowedReturnUrl(rawReturnUrl, allowList)) {
      return fail(
        'INVALID_RETURN_URL',
        'returnUrl origin is not in the allowed integrations list.',
        'returnUrl'
      );
    }
    returnUrl = rawReturnUrl.trim();
  }

  return {
    ok: true,
    value: {
      payload: validated.value,
      ...(returnUrl ? { returnUrl } : {}),
    },
  };
}

/**
 * Safely opens an external source URL (without `window.open`) using an anchor click
 * or an injected opener callback. Fails gracefully and never throws.
 */
export function openExternalSourceUrl(
  source: Pick<ExternalSourceV1, 'app' | 'url'>,
  options?: {
    opener?: (url: string) => void;
  }
): { ok: true } | { ok: false; message: string } {
  const appLabel = formatExternalAppName(source?.app || 'external app');
  const rawUrl = typeof source?.url === 'string' ? source.url.trim() : '';
  if (!rawUrl || !isSafeExternalUrl(rawUrl)) {
    return { ok: false, message: `Can't open ${appLabel}` };
  }
  const isHttp = /^https?:\/\//i.test(rawUrl);
  if (
    isHttp &&
    !options?.opener &&
    typeof navigator !== 'undefined' &&
    navigator.onLine === false
  ) {
    return { ok: false, message: `Offline — can't open ${appLabel}` };
  }
  try {
    if (options?.opener) {
      options.opener(rawUrl);
      return { ok: true };
    }
    if (typeof document === 'undefined') {
      return { ok: false, message: `Can't open ${appLabel}` };
    }
    const anchor = document.createElement('a');
    anchor.href = rawUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return { ok: true };
  } catch {
    return { ok: false, message: `Can't open ${appLabel}` };
  }
}
