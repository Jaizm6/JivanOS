import {
  AppLockConfig,
  AppTag,
  Bill,
  DashboardWidgetConfig,
  DoseLog,
  Goal,
  Habit,
  HydrationState,
  InboxItem,
  ListGroup,
  Medication,
  Routine,
  ScheduleItem,
  TaskItem,
  TodoList,
  UserProfile,
} from '../types';
import {
  defaultWidgets,
  initialAppLock,
  initialHydration,
  initialListGroups,
  initialProfile,
  initialTodoLists,
} from './initialData';
import { calculateHabitStreak, formatLocalDate } from './date';

export interface StorageReader {
  getItem(key: string): string | null;
}

export const DEFAULT_APP_TAGS: AppTag[] = [
  { id: 'tag-work', name: 'work', color: '#3b82f6', description: 'Professional & engineering tasks' },
  { id: 'tag-personal', name: 'personal', color: '#10b981', description: 'Personal & lifestyle goals' },
  { id: 'tag-health', name: 'health', color: '#f43f5e', description: 'Wellness, meds & hydration' },
  { id: 'tag-finance', name: 'finance', color: '#f59e0b', description: 'Investments, bills & budgeting' },
  { id: 'tag-learning', name: 'learning', color: '#8b5cf6', description: 'Reading, skills, and education' },
  { id: 'tag-errands', name: 'errands', color: '#06b6d4', description: 'Quick errands & chores' },
  { id: 'tag-deepwork', name: 'deepwork', color: '#6366f1', description: 'Uninterrupted deep focus sprint' },
  { id: 'tag-mindset', name: 'mindset', color: '#e11d48', description: 'Journaling, CBT & reflection' },
];

export const FALLBACK_APP_TAGS: AppTag[] = [
  { id: 'tag-work', name: 'work', color: '#3b82f6' },
  { id: 'tag-personal', name: 'personal', color: '#10b981' },
  { id: 'tag-health', name: 'health', color: '#f43f5e' },
  { id: 'tag-finance', name: 'finance', color: '#f59e0b' },
];

function readArraySlice<T>(storage: StorageReader, key: string): T[] {
  try {
    const saved = storage.getItem(key);
    if (saved === null) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function hydrateProfileFromStorage(storage: StorageReader, prefix: string): UserProfile {
  try {
    const saved = storage.getItem(`${prefix}_profile`);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        return { ...initialProfile, ...parsed };
      }
    }
  } catch {}
  return { ...initialProfile };
}

export function hydrateAppLockFromStorage(storage: StorageReader, prefix: string): AppLockConfig {
  try {
    const saved = storage.getItem(`${prefix}_applock`);
    if (!saved) return { ...initialAppLock };
    const parsed = JSON.parse(saved);
    return parsed && typeof parsed === 'object' ? { ...initialAppLock, ...parsed } : { ...initialAppLock };
  } catch {
    return { ...initialAppLock };
  }
}

export function hydrateWidgetsFromStorage(storage: StorageReader, prefix: string): DashboardWidgetConfig[] {
  try {
    const saved = storage.getItem(`${prefix}_widgets`);
    if (saved) {
      const raw = JSON.parse(saved);
      const parsed: DashboardWidgetConfig[] = Array.isArray(raw) ? raw.filter(Boolean) : [];
      if (parsed.length === 0) return defaultWidgets;
      const existingIds = new Set(parsed.map(w => w.id));
      const missing = defaultWidgets.filter(dw => !existingIds.has(dw.id));
      if (missing.length > 0) {
        return [...missing, ...parsed].map((w, idx) => ({ ...w, order: idx }));
      }
      return parsed;
    }
    return defaultWidgets;
  } catch {
    return defaultWidgets;
  }
}

export function hydrateListGroupsFromStorage(storage: StorageReader, prefix: string): ListGroup[] {
  try {
    const saved = storage.getItem(`${prefix}_list_groups`);
    if (!saved) return initialListGroups;
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : initialListGroups;
  } catch {
    return initialListGroups;
  }
}

export function hydrateTodoListsFromStorage(storage: StorageReader, prefix: string): TodoList[] {
  try {
    const saved = storage.getItem(`${prefix}_todo_lists`);
    if (!saved) return initialTodoLists;
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : initialTodoLists;
  } catch {
    return initialTodoLists;
  }
}

export function hydrateTagsFromStorage(storage: StorageReader, prefix: string): AppTag[] {
  try {
    const saved = storage.getItem(`${prefix}_tags`);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    }
    return DEFAULT_APP_TAGS;
  } catch {
    return FALLBACK_APP_TAGS;
  }
}

export function hydrateHydrationFromStorage(storage: StorageReader, prefix: string): HydrationState {
  try {
    const saved = storage.getItem(`${prefix}_hydration`);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ...initialHydration, todayLogs: [] };
      }
      if (!parsed.targetMl || parsed.targetMl === 2500) {
        parsed.targetMl = 3000;
      }
      const logs = Array.isArray(parsed.todayLogs) ? parsed.todayLogs.filter(Boolean) : [];
      const sum = logs.reduce((acc: number, curr: any) => acc + (curr?.amountMl || 0), 0);
      parsed.todayLogs = sum < 0 ? [] : logs;
      return parsed as HydrationState;
    }
    return { ...initialHydration, todayLogs: [] };
  } catch {
    return { ...initialHydration, todayLogs: [] };
  }
}

export function hydrateMedicationsFromStorage(storage: StorageReader, prefix: string): Medication[] {
  return readArraySlice<Medication>(storage, `${prefix}_meds`);
}

export function hydrateDoseLogsFromStorage(storage: StorageReader, prefix: string): DoseLog[] {
  return readArraySlice<DoseLog>(storage, `${prefix}_doselogs`);
}

export function hydrateInboxItemsFromStorage(storage: StorageReader, prefix: string): InboxItem[] {
  return readArraySlice<InboxItem>(storage, `${prefix}_inbox`);
}

export function hydrateTasksFromStorage(storage: StorageReader, prefix: string): TaskItem[] {
  try {
    const saved = storage.getItem(`${prefix}_tasks`);
    if (saved === null) return [];
    const raw = JSON.parse(saved);
    if (!Array.isArray(raw)) return [];
    const parsed: TaskItem[] = raw.filter(Boolean);
    return parsed.map(t => {
      const subtasks =
        Array.isArray(t.subtasks) && t.subtasks.length > 0
          ? t.subtasks
          : Array.isArray((t as any).checklist) && (t as any).checklist.length > 0
          ? (t as any).checklist
          : [];
      return {
        ...t,
        title: t.title || 'Untitled Task',
        subtasks,
        checklist: subtasks,
      };
    });
  } catch {
    return [];
  }
}

export function hydrateScheduleItemsFromStorage(storage: StorageReader, prefix: string): ScheduleItem[] {
  return readArraySlice<ScheduleItem>(storage, `${prefix}_schedule`);
}

export function hydrateGoalsFromStorage(storage: StorageReader, prefix: string): Goal[] {
  return readArraySlice<Goal>(storage, `${prefix}_goals`);
}

export function hydrateBillsFromStorage(storage: StorageReader, prefix: string): Bill[] {
  try {
    const saved = storage.getItem(`${prefix}_bills`);
    if (saved === null) return [];
    const raw = JSON.parse(saved);
    if (!Array.isArray(raw)) return [];
    const parsed: Bill[] = raw.filter(Boolean);
    if (parsed.length === 0) return [];
    return parsed.map((b: Bill) => ({
      ...b,
      currency: b.currency === '$' || !b.currency ? '₹' : b.currency,
    }));
  } catch {
    return [];
  }
}

export function hydrateHabitsFromStorage(storage: StorageReader, prefix: string): Habit[] {
  try {
    const saved = storage.getItem(`${prefix}_habits`);
    if (saved === null) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    const rawList: Habit[] = parsed.filter(Boolean);
    return rawList.map((h: Habit) => {
      const habitName = typeof h.name === 'string' ? h.name : 'Habit';
      const normalizedTags =
        Array.isArray(h.tags) && h.tags.length > 0
          ? h.tags
          : [h.category ? h.category.charAt(0).toUpperCase() + h.category.slice(1) : 'General'];
      const { currentStreak, bestStreak } = calculateHabitStreak(h.completionHistory || {});
      const baseHabit = {
        ...h,
        name: habitName,
        tags: normalizedTags,
        cardTheme: h.cardTheme || 'clean',
        currentStreak,
        bestStreak: Math.max(h.bestStreak || 0, bestStreak),
      };
      if (
        habitName.includes('Morning Hydration') ||
        habitName.includes('Drink Water - Hydration') ||
        habitName.includes('Drink Water (3000ml)') ||
        habitName.toLowerCase() === 'hydration'
      ) {
        return {
          ...baseHabit,
          name: 'Drink Water',
          habitType: h.habitType || 'counter',
          syncHydration: h.syncHydration ?? true,
          unit: h.unit || 'ml',
          targetCount: h.targetCount || 3000,
          incrementStep: h.incrementStep || 250,
        };
      }
      return baseHabit;
    });
  } catch {
    return [];
  }
}

export function hydrateRoutinesFromStorage(storage: StorageReader, prefix: string): Routine[] {
  const todayKey = formatLocalDate();
  const normalizeRoutines = (list: Routine[]): Routine[] =>
    (Array.isArray(list) ? list.filter(Boolean) : []).map(r => ({
      ...r,
      items: (Array.isArray(r.items) ? r.items.filter(Boolean) : []).map(item => {
        if (item.completionHistory) return item;
        const history: Record<string, boolean> = item.completed ? { [todayKey]: true } : {};
        const { currentStreak, bestStreak } = calculateHabitStreak(history);
        return {
          ...item,
          completionHistory: history,
          currentStreak: item.currentStreak ?? currentStreak,
          bestStreak: item.bestStreak ?? bestStreak,
        };
      }),
    }));
  try {
    const mergedFlag = storage.getItem(`${prefix}_routines_merged_to_habits_v1`);
    if (mergedFlag === 'true') {
      return [];
    }
    const saved = storage.getItem(`${prefix}_routines`);
    if (saved === null) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? normalizeRoutines(parsed) : [];
  } catch {
    return [];
  }
}

export function hydratePinnedSidebarItemIdFromStorage(storage: StorageReader, prefix: string): string {
  try {
    return storage.getItem(`${prefix}_pinned_sidebar_item`) || '';
  } catch {
    return '';
  }
}
