import { ScheduleItem, TaskItem } from '../types';

/**
 * Pure reorder helper for tasks matching TaskManager's descending order sort
 * (largest order number renders first). Preserves all hidden/filtered tasks.
 */
export function reorderTasksDescending(
  allTasks: TaskItem[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
  visibleOrderIds?: string[]
): TaskItem[] {
  if (!draggedId || !targetId || draggedId === targetId) return allTasks;
  const draggedTask = allTasks.find(t => t.id === draggedId);
  if (!draggedTask) return allTasks;

  // Determine the visual order to splice within so filtered/sorted lists stay intuitive
  const baseIds: string[] = [];
  const seen = new Set<string>();

  if (visibleOrderIds && visibleOrderIds.length > 0) {
    for (let i = 0; i < visibleOrderIds.length; i++) {
      const id = visibleOrderIds[i];
      if (!seen.has(id) && allTasks.some(t => t.id === id)) {
        baseIds.push(id);
        seen.add(id);
      }
    }
  }
  for (let i = 0; i < allTasks.length; i++) {
    const id = allTasks[i].id;
    if (!seen.has(id)) {
      baseIds.push(id);
      seen.add(id);
    }
  }

  const fromIdx = baseIds.indexOf(draggedId);
  if (fromIdx === -1) return allTasks;
  baseIds.splice(fromIdx, 1);

  let toIdx = baseIds.indexOf(targetId);
  if (toIdx === -1) {
    baseIds.push(draggedId);
  } else {
    if (position === 'after') toIdx += 1;
    baseIds.splice(toIdx, 0, draggedId);
  }

  const byId = new Map<string, TaskItem>();
  for (let i = 0; i < allTasks.length; i++) {
    byId.set(allTasks[i].id, allTasks[i]);
  }

  const total = baseIds.length;
  const result: TaskItem[] = [];
  for (let i = 0; i < total; i++) {
    const item = byId.get(baseIds[i]);
    if (!item) continue;
    const descOrder = total - i;
    const next: TaskItem = { ...item, order: descOrder };
    if (typeof item.weight === 'number' && item.weight > 0) {
      next.weight = descOrder;
    }
    if (typeof item.rank === 'number' && item.rank > 0) {
      next.rank = descOrder;
    }
    result.push(next);
  }
  return result;
}

/**
 * Pure reorder helper for standalone schedule events using descending order numbers
 * so manually reordered events stay in place alongside tasks.
 */
export function reorderScheduleItemsDescending(
  allItems: ScheduleItem[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
  visibleOrderIds?: string[]
): ScheduleItem[] {
  if (!draggedId || !targetId || draggedId === targetId) return allItems;
  if (!allItems.some(s => s.id === draggedId)) return allItems;

  const baseIds: string[] = [];
  const seen = new Set<string>();

  if (visibleOrderIds && visibleOrderIds.length > 0) {
    for (let i = 0; i < visibleOrderIds.length; i++) {
      const id = visibleOrderIds[i];
      if (!seen.has(id) && allItems.some(s => s.id === id)) {
        baseIds.push(id);
        seen.add(id);
      }
    }
  }
  for (let i = 0; i < allItems.length; i++) {
    const id = allItems[i].id;
    if (!seen.has(id)) {
      baseIds.push(id);
      seen.add(id);
    }
  }

  const fromIdx = baseIds.indexOf(draggedId);
  if (fromIdx === -1) return allItems;
  baseIds.splice(fromIdx, 1);

  let toIdx = baseIds.indexOf(targetId);
  if (toIdx === -1) {
    baseIds.push(draggedId);
  } else {
    if (position === 'after') toIdx += 1;
    baseIds.splice(toIdx, 0, draggedId);
  }

  const byId = new Map<string, ScheduleItem>();
  for (let i = 0; i < allItems.length; i++) {
    byId.set(allItems[i].id, allItems[i]);
  }

  const total = baseIds.length;
  const result: ScheduleItem[] = [];
  for (let i = 0; i < total; i++) {
    const item = byId.get(baseIds[i]);
    if (!item) continue;
    result.push({ ...item, order: total - i });
  }
  return result;
}

/**
 * Computes strictly descending order numbers for a visible mixed list of tasks
 * and standalone schedule events, returning null if draggedId/targetId are not
 * both in visibleIds. Hidden items stay completely untouched.
 */
export function computeMixedVisibleOrderMap(
  visibleIds: string[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after'
): Map<string, number> | null {
  if (!draggedId || !targetId || draggedId === targetId) return null;
  if (!visibleIds.includes(draggedId) || !visibleIds.includes(targetId)) return null;

  const nextIds = visibleIds.slice();
  const fromIdx = nextIds.indexOf(draggedId);
  if (fromIdx === -1) return null;
  nextIds.splice(fromIdx, 1);

  let toIdx = nextIds.indexOf(targetId);
  if (toIdx === -1) return null;
  if (position === 'after') toIdx += 1;
  nextIds.splice(toIdx, 0, draggedId);

  const orderMap = new Map<string, number>();
  const total = nextIds.length;
  for (let i = 0; i < total; i++) {
    orderMap.set(nextIds[i], total - i);
  }
  return orderMap;
}

