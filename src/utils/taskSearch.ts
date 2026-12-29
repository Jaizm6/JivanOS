import { TaskItem } from '../types';
import { foldSearchText } from '../data/derivedIndex';

const taskHaystackCache = new WeakMap<TaskItem, {
  base: string;
  tags: string;
}>();

function getCachedHaystack(task: TaskItem): { base: string; tags: string } {
  const existing = taskHaystackCache.get(task);
  if (existing) return existing;

  const parts: string[] = [task.title || ''];
  if (task.notes) parts.push(task.notes);
  if (task.project) parts.push(task.project);
  if (task.source?.title) parts.push(task.source.title);
  if (task.subtasks && task.subtasks.length > 0) {
    for (let i = 0; i < task.subtasks.length; i++) {
      const subTitle = task.subtasks[i]?.title;
      if (subTitle) parts.push(subTitle);
    }
  }
  const tagText = task.tags && task.tags.length > 0
    ? foldSearchText(task.tags.join('\n'))
    : '';
  const entry = {
    base: foldSearchText(parts.join('\n')),
    tags: tagText,
  };
  taskHaystackCache.set(task, entry);
  return entry;
}

let lastRawQuery = '';
let lastFoldedQuery = '';
let lastCleanTagQuery = '';

function getFoldedQuery(rawQuery: string): { q: string; cleanTag: string } {
  if (rawQuery === lastRawQuery) {
    return { q: lastFoldedQuery, cleanTag: lastCleanTagQuery };
  }
  const trimmed = rawQuery.trim();
  const q = foldSearchText(trimmed);
  const cleanTag = q.startsWith('#') ? q.slice(1) : q;
  lastRawQuery = rawQuery;
  lastFoldedQuery = q;
  lastCleanTagQuery = cleanTag;
  return { q, cleanTag };
}

/**
 * Zero-mutation, WeakMap-cached case-insensitive & accent-stripped search matcher for TaskItem.
 * Caches NFD-folded title, notes, project, source title, tags, and subtask titles per TaskItem reference
 * and folds the query ONCE per unique query string (not once per task).
 */
export function matchesTaskSearch(task: TaskItem, rawQuery: string): boolean {
  const { q, cleanTag } = getFoldedQuery(rawQuery);
  if (!q) return true;
  const { base, tags } = getCachedHaystack(task);
  if (base.includes(q)) return true;
  if (tags && tags.includes(cleanTag)) return true;
  return false;
}
