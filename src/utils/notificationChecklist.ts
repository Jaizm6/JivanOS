import type { DoseLog, NotificationDisplayStyle } from '../types';
import {
  type NotificationEntityType,
  type NotificationPayloadV1,
  type NotificationRoutingData,
  parseNotificationPayload,
} from './notificationDeepLink';

export const MAX_VISIBLE_CHECKLIST_ROWS = 5;
export const MAX_CHECKLIST_ITEM_TEXT_LEN = 60;
export const DEFAULT_MAX_NOTIFICATION_ACTIONS = 2;

export const CHECKLIST_ACTION_TICK_NEXT = 'tick_next';
export const CHECKLIST_ACTION_TICK_ITEM = 'tick_item';

const RTL_CHAR_RE = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const FSI = '\u2068';
const PDI = '\u2069';

export interface ChecklistRow {
  id: string;
  text: string;
  completed: boolean;
}

export type ChecklistAutoCompleteRule = 'none' | 'all' | 'any';

export interface ItemChecklist {
  itemType: NotificationEntityType;
  itemId: string;
  occurrenceDate?: string;
  scheduledTime?: string;
  rows: ChecklistRow[];
  autoCompleteRule: ChecklistAutoCompleteRule;
  parentUpdatedAt?: string;
  isRoutineItem?: boolean;
  routineId?: string;
  parentCompleted?: boolean;
}

export interface NotificationActionItem {
  action: string;
  title: string;
}

export interface ChecklistNotificationContent {
  title: string;
  body: string;
  actions?: NotificationActionItem[];
  hasChecklist: boolean;
  completedCount: number;
  totalCount: number;
  hiddenCount: number;
  allDone: boolean;
  progressText: string;
}

export interface ChecklistNotificationSnapshot {
  key: string;
  title: string;
  baseBody: string;
  tag: string;
  category: NotificationEntityType;
  itemId: string;
  occurrenceDate?: string;
  scheduledTime?: string;
  autoCompleteRule: ChecklistAutoCompleteRule;
  parentUpdatedAt?: string;
  isRoutineItem?: boolean;
  routineId?: string;
  rows: ChecklistRow[];
  updatedAt: number;
}

export interface ChecklistOutboxEntry {
  opId: string;
  seq: number;
  createdAt: number;
  action: 'tick_next' | 'tick_item' | 'done' | 'taken';
  payload: NotificationPayloadV1;
  subItemId?: string;
  expectedUpdatedAt?: string;
  tag?: string;
}

export interface ChecklistRoutingData extends NotificationRoutingData {
  doseLogs?: DoseLog[];
}

export function buildChecklistSnapshotKey(
  type: string,
  id: string,
  occurrenceDate?: string
): string {
  return `${type}:${id}:${occurrenceDate || ''}`;
}

export function getLocalDateStr(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Truncates text safely by Unicode code points so emoji surrogate pairs are never split.
 */
export function truncateChecklistText(
  rawText: string,
  maxLen: number = MAX_CHECKLIST_ITEM_TEXT_LEN
): string {
  const collapsed = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const codePoints = Array.from(collapsed);
  if (codePoints.length <= maxLen) return collapsed;
  return `${codePoints.slice(0, Math.max(1, maxLen - 1)).join('').trimEnd()}…`;
}

/**
 * Formats a single checklist row line ("☐ item" or "☑ item") with bidi isolation for RTL text.
 */
export function formatChecklistRow(
  row: ChecklistRow,
  maxLen: number = MAX_CHECKLIST_ITEM_TEXT_LEN
): string {
  const marker = row.completed ? '☑' : '☐';
  const safeText = truncateChecklistText(row.text, maxLen);
  if (RTL_CHAR_RE.test(safeText)) {
    return `${marker} ${FSI}${safeText}${PDI}`;
  }
  return `${marker} ${safeText}`;
}

/**
 * Reads runtime Notification.maxActions safely; falls back to 2 (lowest common denominator).
 */
export function getPlatformMaxActions(fallback: number = DEFAULT_MAX_NOTIFICATION_ACTIONS): number {
  try {
    if (typeof Notification !== 'undefined') {
      const maxActions = (Notification as unknown as { maxActions?: number }).maxActions;
      if (typeof maxActions === 'number' && Number.isFinite(maxActions) && maxActions >= 0) {
        return Math.floor(maxActions);
      }
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

/**
 * Resolves fresh checklist rows for any supported notification payload using existing app data.
 * Returns null if the item has no checklist (so non-checklist notifications stay completely unchanged).
 */
export function resolveItemChecklist(
  rawPayload: unknown,
  data: ChecklistRoutingData,
  now: Date = new Date()
): ItemChecklist | null {
  const payload = parseNotificationPayload(rawPayload);
  if (!payload || !payload.id) return null;

  const { type, id, occurrenceDate, scheduledTime } = payload;
  const dateKey = occurrenceDate || getLocalDateStr(now);

  if (type === 'task') {
    const task = data.tasks.find(t => t.id === id);
    if (!task || task.archived || task.status === 'archived') return null;
    const rawSubtasks =
      Array.isArray(task.subtasks) && task.subtasks.length > 0
        ? task.subtasks
        : Array.isArray(task.checklist)
          ? task.checklist
          : [];
    if (rawSubtasks.length === 0) return null;
    return {
      itemType: 'task',
      itemId: task.id,
      occurrenceDate: occurrenceDate || task.dueDate,
      scheduledTime: scheduledTime || task.dueTime,
      rows: rawSubtasks.map(st => ({
        id: st.id,
        text: st.title,
        completed: Boolean(st.completed),
      })),
      // Existing AppContext.toggleSubtask never auto-completes the parent task.
      autoCompleteRule: 'none',
      parentUpdatedAt: task.updatedAt,
      parentCompleted: Boolean(task.completed || task.status === 'done'),
    };
  }

  if (type === 'habit') {
    const habit = data.habits.find(h => h.id === id);
    if (habit) {
      if (habit.archived) return null;
      const steps = Array.isArray(habit.subSteps) ? habit.subSteps : [];
      if (steps.length === 0) return null;
      return {
        itemType: 'habit',
        itemId: habit.id,
        occurrenceDate: dateKey,
        scheduledTime,
        rows: steps.map(s => ({
          id: s.id,
          text: s.text,
          completed: Boolean(s.completed),
        })),
        autoCompleteRule: habit.doneWhen === 'any' ? 'any' : 'all',
        parentUpdatedAt: habit.updatedAt,
        isRoutineItem: false,
        parentCompleted: Boolean(habit.completionHistory?.[dateKey]),
      };
    }

    for (const routine of data.routines || []) {
      const rItem = (routine.items || []).find(it => it.id === id);
      if (rItem) {
        if (rItem.archived) return null;
        const steps = Array.isArray(rItem.subSteps) ? rItem.subSteps : [];
        if (steps.length === 0) return null;
        return {
          itemType: 'habit',
          itemId: rItem.id,
          occurrenceDate: dateKey,
          scheduledTime: scheduledTime || rItem.reminderTime || rItem.scheduledTime,
          rows: steps.map(s => ({
            id: s.id,
            text: s.text,
            completed: Boolean(s.completed),
          })),
          autoCompleteRule: 'all',
          parentUpdatedAt: rItem.updatedAt,
          isRoutineItem: true,
          routineId: routine.id,
          parentCompleted: Boolean(
            rItem.completionHistory?.[dateKey] ?? (!rItem.completionHistory && rItem.completed)
          ),
        };
      }
    }
    return null;
  }

  if (type === 'goal') {
    const goal = data.goals.find(g => g.id === id);
    if (!goal || goal.archived) return null;
    const milestones = Array.isArray(goal.milestones) ? goal.milestones : [];
    if (milestones.length === 0) return null;
    return {
      itemType: 'goal',
      itemId: goal.id,
      occurrenceDate,
      rows: milestones.map(m => ({
        id: m.id,
        text: m.title,
        completed: Boolean(m.completed),
      })),
      // Existing AppContext.toggleGoalMilestone sets status='completed' when progress === 100.
      autoCompleteRule: 'all',
      parentUpdatedAt: goal.updatedAt,
      parentCompleted: goal.status === 'completed' || goal.progress >= 100,
    };
  }

  if (type === 'medication') {
    const med = data.medications.find(m => m.id === id);
    if (!med || med.archived || !med.active) return null;
    const schedules = Array.isArray(med.schedules) ? med.schedules : [];
    // Single-dose medication has no checklist -> preserve exact existing notification.
    if (schedules.length <= 1) return null;
    const doseLogs = data.doseLogs || [];
    const rows: ChecklistRow[] = schedules.map(sched => {
      const doneForDate = doseLogs.some(
        log =>
          log.medicationId === med.id &&
          log.scheduledTime === sched.time &&
          log.loggedAt.startsWith(dateKey) &&
          (log.status === 'taken' || log.status === 'skipped')
      );
      const label = sched.label ? `${sched.label} (${sched.time})` : sched.time;
      return {
        id: sched.time,
        text: label,
        completed: doneForDate,
      };
    });
    return {
      itemType: 'medication',
      itemId: med.id,
      occurrenceDate: dateKey,
      scheduledTime,
      rows,
      autoCompleteRule: 'all',
      parentUpdatedAt: med.updatedAt,
      parentCompleted: rows.every(r => r.completed),
    };
  }

  // Bills, schedule items, quotes, water, focus, system have no checklist fields.
  return null;
}

/**
 * Returns checklist notification action buttons in strict priority order,
 * capped to the runtime maxActions limit:
 *   1. "Tick next ✓" (only when unchecked items remain)
 *   2. "Done" (uses existing completion action for the category)
 *   3. Snooze (if platform supports >= 3 actions or all items are already checked)
 */
export function resolveChecklistActions(options: {
  maxActions?: number;
  category?: string;
  allDone: boolean;
}): NotificationActionItem[] {
  const maxActions =
    typeof options.maxActions === 'number' && Number.isFinite(options.maxActions)
      ? Math.max(0, Math.floor(options.maxActions))
      : getPlatformMaxActions(DEFAULT_MAX_NOTIFICATION_ACTIONS);
  if (maxActions === 0) return [];

  const cat = (options.category || 'task').toLowerCase();
  const doneAction = cat === 'medication' ? 'taken' : 'done';
  const snoozeAction = cat === 'medication' || cat === 'habit' ? 'snooze_10' : 'snooze_5';
  const snoozeTitle = cat === 'medication' || cat === 'habit' ? 'Snooze 10m' : 'Snooze 5m';

  const candidates: NotificationActionItem[] = [];
  if (!options.allDone) {
    candidates.push({ action: CHECKLIST_ACTION_TICK_NEXT, title: 'Tick next ✓' });
  }
  candidates.push({ action: doneAction, title: 'Done' });
  candidates.push({ action: snoozeAction, title: snoozeTitle });

  return candidates.slice(0, maxActions);
}

/**
 * Builds the Web/PWA notification content for an item.
 * If the item has no checklist, returns the original title, body, and actions verbatim.
 */
export function buildChecklistNotificationContent(options: {
  title: string;
  baseBody: string;
  checklist: ItemChecklist | ChecklistNotificationSnapshot | null | undefined;
  maxActions?: number;
  category?: string;
  defaultActions?: NotificationActionItem[];
}): ChecklistNotificationContent {
  const { title, baseBody, checklist, maxActions, category, defaultActions } = options;
  if (!checklist || !Array.isArray(checklist.rows) || checklist.rows.length === 0) {
    return {
      title,
      body: baseBody,
      actions: defaultActions,
      hasChecklist: false,
      completedCount: 0,
      totalCount: 0,
      hiddenCount: 0,
      allDone: false,
      progressText: '',
    };
  }

  const totalCount = checklist.rows.length;
  const completedCount = checklist.rows.filter(r => r.completed).length;
  const allDone = completedCount === totalCount;
  const progressText = `${completedCount}/${totalCount} done`;

  const visibleRows = checklist.rows.slice(0, MAX_VISIBLE_CHECKLIST_ROWS);
  const hiddenCount = Math.max(0, totalCount - visibleRows.length);

  const lines: string[] = [
    baseBody ? `${baseBody} • ${progressText}` : progressText,
    ...visibleRows.map(row => formatChecklistRow(row)),
  ];
  if (hiddenCount > 0) {
    lines.push(`+${hiddenCount} more`);
  }

  return {
    title,
    body: lines.join('\n'),
    actions: resolveChecklistActions({
      maxActions,
      category: category || ('itemType' in checklist ? checklist.itemType : checklist.category),
      allDone,
    }),
    hasChecklist: true,
    completedCount,
    totalCount,
    hiddenCount,
    allDone,
    progressText,
  };
}

/**
 * Produces options for updating an existing notification in-place:
 * same tag, renotify=false, silent=true, no vibration.
 */
export function buildInPlaceUpdateOptions(
  baseOptions: {
    tag: string;
    icon?: string;
    badge?: string;
    data?: Record<string, unknown>;
    requireInteraction?: boolean;
    notificationStyle?: NotificationDisplayStyle;
  },
  content: ChecklistNotificationContent
): Record<string, unknown> {
  return {
    body: content.body,
    icon: baseOptions.icon || '/pwa-192x192.png',
    badge: baseOptions.badge || '/pwa-192x192.png',
    tag: baseOptions.tag,
    renotify: false,
    silent: true,
    vibrate: undefined,
    requireInteraction: baseOptions.requireInteraction ?? false,
    actions: content.actions,
    data: baseOptions.data,
  };
}

export function findNextUncheckedRow(rows: ChecklistRow[]): { row: ChecklistRow; index: number } | null {
  const index = rows.findIndex(r => !r.completed);
  if (index === -1) return null;
  return { row: rows[index], index };
}

export interface TickResult {
  tickedRowId: string | null;
  changed: boolean;
  nextRows: ChecklistRow[];
  completedCount: number;
  totalCount: number;
  allDoneAfter: boolean;
  shouldAutoCompleteParent: boolean;
  shouldDismissNotification: boolean;
}

/**
 * Pure helper computing the result of ticking the next unchecked row (or a specific row ID).
 * Strictly honors the item's existing autoCompleteRule (never invents a new rule).
 */
export function applyChecklistTick(
  rows: ChecklistRow[],
  autoCompleteRule: ChecklistAutoCompleteRule,
  targetSubItemId?: string
): TickResult {
  const totalCount = rows.length;
  if (totalCount === 0) {
    return {
      tickedRowId: null,
      changed: false,
      nextRows: rows,
      completedCount: 0,
      totalCount: 0,
      allDoneAfter: false,
      shouldAutoCompleteParent: false,
      shouldDismissNotification: false,
    };
  }

  let targetIndex = -1;
  if (targetSubItemId) {
    targetIndex = rows.findIndex(r => r.id === targetSubItemId);
  } else {
    targetIndex = rows.findIndex(r => !r.completed);
  }

  if (targetIndex === -1 || rows[targetIndex].completed) {
    const completedCount = rows.filter(r => r.completed).length;
    const allDoneAfter = completedCount === totalCount;
    return {
      tickedRowId: targetIndex >= 0 ? rows[targetIndex].id : null,
      changed: false,
      nextRows: rows,
      completedCount,
      totalCount,
      allDoneAfter,
      shouldAutoCompleteParent:
        autoCompleteRule === 'any'
          ? completedCount > 0
          : autoCompleteRule === 'all'
            ? allDoneAfter
            : false,
      shouldDismissNotification: allDoneAfter,
    };
  }

  const nextRows = rows.map((row, idx) =>
    idx === targetIndex ? { ...row, completed: true } : row
  );
  const completedCount = nextRows.filter(r => r.completed).length;
  const allDoneAfter = completedCount === totalCount;

  return {
    tickedRowId: rows[targetIndex].id,
    changed: true,
    nextRows,
    completedCount,
    totalCount,
    allDoneAfter,
    shouldAutoCompleteParent:
      autoCompleteRule === 'any'
        ? completedCount > 0
        : autoCompleteRule === 'all'
          ? allDoneAfter
          : false,
    shouldDismissNotification: allDoneAfter,
  };
}

export type StaleSkipReason =
  | 'missing'
  | 'changed'
  | 'missing_subitem'
  | 'already_done';

/**
 * Conflict guard for queued offline/SW checklist actions.
 * Returns skip=true when an item was deleted, modified meanwhile, or the row is already done.
 */
export function checkStaleChecklistAction(
  entry: Pick<ChecklistOutboxEntry, 'action' | 'subItemId' | 'expectedUpdatedAt'>,
  checklist: ItemChecklist | null
): { skip: boolean; reason?: StaleSkipReason } {
  if (!checklist) {
    return { skip: true, reason: 'missing' };
  }
  if (
    entry.expectedUpdatedAt &&
    checklist.parentUpdatedAt &&
    entry.expectedUpdatedAt !== checklist.parentUpdatedAt
  ) {
    return { skip: true, reason: 'changed' };
  }
  if (entry.action === CHECKLIST_ACTION_TICK_ITEM && entry.subItemId) {
    const row = checklist.rows.find(r => r.id === entry.subItemId);
    if (!row) return { skip: true, reason: 'missing_subitem' };
    if (row.completed) return { skip: true, reason: 'already_done' };
    return { skip: false };
  }
  if (entry.action === CHECKLIST_ACTION_TICK_NEXT) {
    if (checklist.rows.every(r => r.completed)) {
      return { skip: true, reason: 'already_done' };
    }
    return { skip: false };
  }
  return { skip: false };
}

export function isChecklistActionName(action?: string): boolean {
  return action === CHECKLIST_ACTION_TICK_NEXT || action === CHECKLIST_ACTION_TICK_ITEM;
}

export function createChecklistOpId(prefix = 'chk'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
