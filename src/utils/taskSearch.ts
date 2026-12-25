import { TaskItem } from '../types';

const taskHaystackCache = new WeakMap<TaskItem, {
  base: string;
  tags: string;
}>();

function getCachedHaystack(task: TaskItem): { base: string; tags: string } {
  const existing = taskHaystackCache.get(task);
  if (existing) return existing;

  const parts: string[] = [task.title || ''];
  if (task.project) parts.push(task.project);
  if (task.source?.title) parts.push(task.source.title);
  if (task.subtasks && task.subtasks.length > 0) {
    for (let i = 0; i < task.subtasks.length; i++) {
      const subTitle = task.subtasks[i]?.title;
      if (subTitle) parts.push(subTitle);
    }
  }
  const tagText = task.tags && task.tags.length > 0
    ? task.tags.join('\n').toLowerCase()
    : '';
  const entry = {
    base: parts.join('\n').toLowerCase(),
    tags: tagText,
  };
  taskHaystackCache.set(task, entry);
  return entry;
}

/**
 * Zero-mutation, WeakMap-cached case-insensitive search matcher for TaskItem.
 * Caches lowercased title, project, tags, and subtask titles per TaskItem reference
 * so repeated filter/search passes over thousands of items avoid re-allocating strings.
 */
export function matchesTaskSearch(task: TaskItem, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const cleanTag = q.startsWith('#') ? q.slice(1) : q;
  const { base, tags } = getCachedHaystack(task);
  if (base.includes(q)) return true;
  if (tags && tags.includes(cleanTag)) return true;
  return false;
}
