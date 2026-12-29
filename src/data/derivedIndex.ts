/**
 * Precomputed, incrementally maintained derived index layer (HOTFIX N+22).
 *
 * - Memory-only: never persisted to localStorage or backups.
 * - Folded search strings (lowercase + NFD accent-stripped) covering title,
 *   notes, project, tags, subtask titles, and external source title.
 * - Maps by date key, status, tag, goal, Eisenhower quadrant, and task-vs-event.
 * - O(1) badge counters for tabs and filters so badge reads never scan arrays.
 * - Single-item add/update/delete mutates ONLY that item's index entries.
 */

import type { ScheduleItem, TaskItem } from '../types';

export const MAX_RENDERED_SEARCH_ROWS = 200;

export function foldSearchText(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export interface IndexedTaskEntry {
  id: string;
  item: TaskItem;
  foldedBase: string;
  foldedTags: string;
  dateKey: string;
  statusBucket: 'active' | 'done' | 'archived';
  quadrantKey: string;
  goalId: string;
  tags: string[];
  isStarred: boolean;
  isEvent: boolean;
}

export interface TaskBadgeCounts {
  total: number;
  active: number;
  done: number;
  archived: number;
  starred: number;
  events: number;
  tasks: number;
  byDate: Map<string, number>;
  byQuadrant: Map<string, number>;
  byTag: Map<string, number>;
  byGoal: Map<string, number>;
}

function computeTaskFoldedFields(task: TaskItem): { foldedBase: string; foldedTags: string } {
  const parts: string[] = [task.title || ''];
  if (task.notes) parts.push(task.notes);
  if (task.project) parts.push(task.project);
  if (task.source?.title) parts.push(task.source.title);
  if (task.subtasks && task.subtasks.length > 0) {
    for (let i = 0; i < task.subtasks.length; i += 1) {
      const subTitle = task.subtasks[i]?.title;
      if (subTitle) parts.push(subTitle);
    }
  }
  const tags = task.tags && task.tags.length > 0 ? task.tags : [];
  return {
    foldedBase: foldSearchText(parts.join('\n')),
    foldedTags: tags.length > 0 ? foldSearchText(tags.join('\n')) : '',
  };
}

function getStatusBucket(task: TaskItem): 'active' | 'done' | 'archived' {
  if (task.archived) return 'archived';
  if (task.completed || task.status === 'done') return 'done';
  return 'active';
}

function getTaskDateKey(task: TaskItem): string {
  return typeof task.dueDate === 'string' ? task.dueDate : '';
}

function getTaskQuadrantKey(task: TaskItem): string {
  return task.quadrant || 'neither';
}

function isTaskEvent(task: TaskItem): boolean {
  return Boolean(task.dueTime && (task as { endTime?: string }).endTime);
}

function addToSetMap(map: Map<string, Set<string>>, key: string, id: string): void {
  if (!key) return;
  let bucket = map.get(key);
  if (!bucket) {
    bucket = new Set<string>();
    map.set(key, bucket);
  }
  bucket.add(id);
}

function removeFromSetMap(map: Map<string, Set<string>>, key: string, id: string): void {
  if (!key) return;
  const bucket = map.get(key);
  if (!bucket) return;
  bucket.delete(id);
  if (bucket.size === 0) {
    map.delete(key);
  }
}

function incCountMap(map: Map<string, number>, key: string, delta: number): void {
  if (!key) return;
  const next = (map.get(key) || 0) + delta;
  if (next <= 0) map.delete(key);
  else map.set(key, next);
}

export class DerivedTaskIndex {
  private entries = new Map<string, IndexedTaskEntry>();
  private byDate = new Map<string, Set<string>>();
  private byStatus = new Map<'active' | 'done' | 'archived', Set<string>>([
    ['active', new Set()],
    ['done', new Set()],
    ['archived', new Set()],
  ]);
  private byTag = new Map<string, Set<string>>();
  private byGoal = new Map<string, Set<string>>();
  private byQuadrant = new Map<string, Set<string>>();
  private byKind = new Map<'task' | 'event', Set<string>>([
    ['task', new Set()],
    ['event', new Set()],
  ]);

  private counts: TaskBadgeCounts = {
    total: 0,
    active: 0,
    done: 0,
    archived: 0,
    starred: 0,
    events: 0,
    tasks: 0,
    byDate: new Map(),
    byQuadrant: new Map(),
    byTag: new Map(),
    byGoal: new Map(),
  };

  private version = 0;

  /** Build the entire index once from an initial array snapshot. */
  build(tasks: readonly TaskItem[]): void {
    this.entries.clear();
    this.byDate.clear();
    this.byStatus.get('active')!.clear();
    this.byStatus.get('done')!.clear();
    this.byStatus.get('archived')!.clear();
    this.byTag.clear();
    this.byGoal.clear();
    this.byQuadrant.clear();
    this.byKind.get('task')!.clear();
    this.byKind.get('event')!.clear();
    this.counts = {
      total: 0,
      active: 0,
      done: 0,
      archived: 0,
      starred: 0,
      events: 0,
      tasks: 0,
      byDate: new Map(),
      byQuadrant: new Map(),
      byTag: new Map(),
      byGoal: new Map(),
    };

    for (let i = 0; i < tasks.length; i += 1) {
      this.upsert(tasks[i]);
    }
    this.version += 1;
  }

  /** Incrementally insert or update a single task by id (O(tags) work, never rebuilds). */
  upsert(task: TaskItem): void {
    const prev = this.entries.get(task.id);
    if (prev && prev.item === task) {
      return;
    }
    if (prev) {
      this.unlinkEntry(prev);
    }

    const { foldedBase, foldedTags } = computeTaskFoldedFields(task);
    const dateKey = getTaskDateKey(task);
    const statusBucket = getStatusBucket(task);
    const quadrantKey = getTaskQuadrantKey(task);
    const goalId = task.goalId || '';
    const tags = task.tags && task.tags.length > 0 ? [...task.tags] : [];
    const isStarred = Boolean(task.isStarred);
    const isEvent = isTaskEvent(task);

    const entry: IndexedTaskEntry = {
      id: task.id,
      item: task,
      foldedBase,
      foldedTags,
      dateKey,
      statusBucket,
      quadrantKey,
      goalId,
      tags,
      isStarred,
      isEvent,
    };

    this.entries.set(task.id, entry);
    this.linkEntry(entry);
    this.version += 1;
  }

  /** Incrementally remove a single task by id. */
  remove(id: string): boolean {
    const prev = this.entries.get(id);
    if (!prev) return false;
    this.unlinkEntry(prev);
    this.entries.delete(id);
    this.version += 1;
    return true;
  }

  /** Reconcile against a new React array reference incrementally (only changed refs update). */
  syncFromArray(nextTasks: readonly TaskItem[]): void {
    if (this.entries.size === 0 && nextTasks.length > 0) {
      this.build(nextTasks);
      return;
    }
    const seen = new Set<string>();
    for (let i = 0; i < nextTasks.length; i += 1) {
      const task = nextTasks[i];
      seen.add(task.id);
      const existing = this.entries.get(task.id);
      if (!existing || existing.item !== task) {
        this.upsert(task);
      }
    }
    if (seen.size !== this.entries.size) {
      for (const id of Array.from(this.entries.keys())) {
        if (!seen.has(id)) {
          this.remove(id);
        }
      }
    }
  }

  private linkEntry(e: IndexedTaskEntry): void {
    this.counts.total += 1;
    this.counts[e.statusBucket] += 1;
    if (e.isStarred && e.statusBucket === 'active') this.counts.starred += 1;
    if (e.isEvent) {
      this.counts.events += 1;
      this.byKind.get('event')!.add(e.id);
    } else {
      this.counts.tasks += 1;
      this.byKind.get('task')!.add(e.id);
    }
    this.byStatus.get(e.statusBucket)!.add(e.id);
    if (e.dateKey) {
      addToSetMap(this.byDate, e.dateKey, e.id);
      if (e.statusBucket === 'active') incCountMap(this.counts.byDate, e.dateKey, 1);
    }
    addToSetMap(this.byQuadrant, e.quadrantKey, e.id);
    if (e.statusBucket === 'active') incCountMap(this.counts.byQuadrant, e.quadrantKey, 1);
    if (e.goalId) {
      addToSetMap(this.byGoal, e.goalId, e.id);
      if (e.statusBucket === 'active') incCountMap(this.counts.byGoal, e.goalId, 1);
    }
    for (let i = 0; i < e.tags.length; i += 1) {
      const tag = e.tags[i];
      addToSetMap(this.byTag, tag, e.id);
      if (e.statusBucket === 'active') incCountMap(this.counts.byTag, tag, 1);
    }
  }

  private unlinkEntry(e: IndexedTaskEntry): void {
    this.counts.total -= 1;
    this.counts[e.statusBucket] -= 1;
    if (e.isStarred && e.statusBucket === 'active') this.counts.starred -= 1;
    if (e.isEvent) {
      this.counts.events -= 1;
      this.byKind.get('event')!.delete(e.id);
    } else {
      this.counts.tasks -= 1;
      this.byKind.get('task')!.delete(e.id);
    }
    this.byStatus.get(e.statusBucket)!.delete(e.id);
    if (e.dateKey) {
      removeFromSetMap(this.byDate, e.dateKey, e.id);
      if (e.statusBucket === 'active') incCountMap(this.counts.byDate, e.dateKey, -1);
    }
    removeFromSetMap(this.byQuadrant, e.quadrantKey, e.id);
    if (e.statusBucket === 'active') incCountMap(this.counts.byQuadrant, e.quadrantKey, -1);
    if (e.goalId) {
      removeFromSetMap(this.byGoal, e.goalId, e.id);
      if (e.statusBucket === 'active') incCountMap(this.counts.byGoal, e.goalId, -1);
    }
    for (let i = 0; i < e.tags.length; i += 1) {
      const tag = e.tags[i];
      removeFromSetMap(this.byTag, tag, e.id);
      if (e.statusBucket === 'active') incCountMap(this.counts.byTag, tag, -1);
    }
  }

  getVersion(): number {
    return this.version;
  }

  getEntry(id: string): IndexedTaskEntry | undefined {
    return this.entries.get(id);
  }

  getCounts(): TaskBadgeCounts {
    return this.counts;
  }

  getByDate(dateKey: string): TaskItem[] {
    const ids = this.byDate.get(dateKey);
    if (!ids) return [];
    const out: TaskItem[] = [];
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) out.push(e.item);
    }
    return out;
  }

  getByStatus(status: 'active' | 'done' | 'archived'): TaskItem[] {
    const ids = this.byStatus.get(status);
    if (!ids) return [];
    const out: TaskItem[] = [];
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) out.push(e.item);
    }
    return out;
  }

  getByTag(tag: string): TaskItem[] {
    const ids = this.byTag.get(tag);
    if (!ids) return [];
    const out: TaskItem[] = [];
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) out.push(e.item);
    }
    return out;
  }

  getByGoal(goalId: string): TaskItem[] {
    const ids = this.byGoal.get(goalId);
    if (!ids) return [];
    const out: TaskItem[] = [];
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) out.push(e.item);
    }
    return out;
  }

  getByQuadrant(quadrant: string): TaskItem[] {
    const ids = this.byQuadrant.get(quadrant);
    if (!ids) return [];
    const out: TaskItem[] = [];
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) out.push(e.item);
    }
    return out;
  }

  /**
   * Single-pass search over pre-folded search strings, preserving original order.
   * Always returns true total count alongside optionally capped rows for rendering.
   */
  search(rawQuery: string, limit: number = Infinity): { total: number; items: TaskItem[] } {
    const q = foldSearchText(rawQuery.trim());
    if (!q) {
      const all: TaskItem[] = [];
      for (const e of this.entries.values()) {
        if (all.length < limit) all.push(e.item);
      }
      return { total: this.entries.size, items: all };
    }
    const cleanTag = q.startsWith('#') ? q.slice(1) : q;
    let total = 0;
    const items: TaskItem[] = [];
    for (const e of this.entries.values()) {
      if (e.foldedBase.includes(q) || (e.foldedTags && e.foldedTags.includes(cleanTag))) {
        total += 1;
        if (items.length < limit) {
          items.push(e.item);
        }
      }
    }
    return { total, items };
  }
}

export class DerivedScheduleIndex {
  private entries = new Map<string, { item: ScheduleItem; folded: string; dateKey: string }>();
  private byDate = new Map<string, Set<string>>();

  build(items: readonly ScheduleItem[]): void {
    this.entries.clear();
    this.byDate.clear();
    for (let i = 0; i < items.length; i += 1) {
      this.upsert(items[i]);
    }
  }

  upsert(item: ScheduleItem): void {
    const prev = this.entries.get(item.id);
    if (prev && prev.item === item) return;
    if (prev && prev.dateKey) {
      removeFromSetMap(this.byDate, prev.dateKey, item.id);
    }
    const dateKey = item.date || '';
    const folded = foldSearchText(
      [item.title || '', item.notes || '', item.source?.title || ''].join('\n')
    );
    this.entries.set(item.id, { item, folded, dateKey });
    if (dateKey) addToSetMap(this.byDate, dateKey, item.id);
  }

  remove(id: string): void {
    const prev = this.entries.get(id);
    if (!prev) return;
    if (prev.dateKey) removeFromSetMap(this.byDate, prev.dateKey, id);
    this.entries.delete(id);
  }

  getByDate(dateKey: string): ScheduleItem[] {
    const ids = this.byDate.get(dateKey);
    if (!ids) return [];
    const out: ScheduleItem[] = [];
    for (const id of ids) {
      const e = this.entries.get(id);
      if (e) out.push(e.item);
    }
    return out;
  }

  getCount(): number {
    return this.entries.size;
  }
}

/** Shared module-level indexes for incremental updates across views */
export const sharedTaskIndex = new DerivedTaskIndex();
export const sharedScheduleIndex = new DerivedScheduleIndex();
