import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_TAGS,
  FALLBACK_APP_TAGS,
  StorageReader,
  hydrateAppLockFromStorage,
  hydrateBillsFromStorage,
  hydrateDoseLogsFromStorage,
  hydrateGoalsFromStorage,
  hydrateHabitsFromStorage,
  hydrateHydrationFromStorage,
  hydrateInboxItemsFromStorage,
  hydrateListGroupsFromStorage,
  hydrateMedicationsFromStorage,
  hydrateProfileFromStorage,
  hydrateRoutinesFromStorage,
  hydrateScheduleItemsFromStorage,
  hydrateTagsFromStorage,
  hydrateTasksFromStorage,
  hydrateTodoListsFromStorage,
  hydrateWidgetsFromStorage,
} from '../utils/appHydration';
import {
  defaultWidgets,
  initialAppLock,
  initialHydration,
  initialListGroups,
  initialProfile,
  initialTodoLists,
} from '../utils/initialData';

const PREFIX = 'jivanos_state_v1';

function makeStorage(entries: Record<string, string> = {}): StorageReader {
  const map = new Map<string, string>(Object.entries(entries));
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
  };
}

describe('appHydration', () => {
  it('fresh install (absent keys) returns empty entity arrays and baseline non-sample defaults without seeding sample items', () => {
    const storage = makeStorage();

    expect(hydrateTasksFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateHabitsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateRoutinesFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateMedicationsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateDoseLogsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateGoalsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateBillsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateInboxItemsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateScheduleItemsFromStorage(storage, PREFIX)).toEqual([]);

    expect(hydrateHydrationFromStorage(storage, PREFIX)).toEqual({
      ...initialHydration,
      todayLogs: [],
    });
    expect(hydrateProfileFromStorage(storage, PREFIX)).toEqual(initialProfile);
    expect(hydrateAppLockFromStorage(storage, PREFIX)).toEqual(initialAppLock);
    expect(hydrateWidgetsFromStorage(storage, PREFIX)).toEqual(defaultWidgets);
    expect(hydrateListGroupsFromStorage(storage, PREFIX)).toEqual(initialListGroups);
    expect(hydrateTodoListsFromStorage(storage, PREFIX)).toEqual(initialTodoLists);
    expect(hydrateTagsFromStorage(storage, PREFIX)).toEqual(DEFAULT_APP_TAGS);
  });

  it('keeps all-deleted ([]) slices strictly empty and never re-seeds bills or other collections', () => {
    const storage = makeStorage({
      [`${PREFIX}_tasks`]: '[]',
      [`${PREFIX}_habits`]: '[]',
      [`${PREFIX}_routines`]: '[]',
      [`${PREFIX}_meds`]: '[]',
      [`${PREFIX}_doselogs`]: '[]',
      [`${PREFIX}_goals`]: '[]',
      [`${PREFIX}_bills`]: '[]',
      [`${PREFIX}_inbox`]: '[]',
      [`${PREFIX}_schedule`]: '[]',
    });

    expect(hydrateTasksFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateHabitsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateRoutinesFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateMedicationsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateDoseLogsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateGoalsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateBillsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateInboxItemsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateScheduleItemsFromStorage(storage, PREFIX)).toEqual([]);
  });

  it('handles corrupt JSON and non-array/wrong-type values safely (including Array.isArray hydration guard)', () => {
    const storage = makeStorage({
      [`${PREFIX}_tasks`]: '{broken json',
      [`${PREFIX}_habits`]: '{"not":"an array"}',
      [`${PREFIX}_routines`]: '"just-a-string"',
      [`${PREFIX}_bills`]: '{"object":true}',
      [`${PREFIX}_hydration`]: '[1,2,3]', // array instead of object must fall back cleanly
      [`${PREFIX}_tags`]: '{corrupt',
      [`${PREFIX}_widgets`]: '[]',
    });

    expect(hydrateTasksFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateHabitsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateRoutinesFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateBillsFromStorage(storage, PREFIX)).toEqual([]);
    expect(hydrateHydrationFromStorage(storage, PREFIX)).toEqual({
      ...initialHydration,
      todayLogs: [],
    });
    expect(hydrateTagsFromStorage(storage, PREFIX)).toEqual(FALLBACK_APP_TAGS);
    expect(hydrateWidgetsFromStorage(storage, PREFIX)).toEqual(defaultWidgets);
  });

  it('normalizes legacy shapes: strips nulls, repairs task titles/checklists, migrates water habit, backfills routine history', () => {
    const storage = makeStorage({
      [`${PREFIX}_tasks`]: JSON.stringify([
        null,
        {
          id: 't1',
          checklist: [{ id: 's1', title: 'Sub', completed: false }],
          completed: false,
          priority: 'high',
          quadrant: 'do',
          tags: [],
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ]),
      [`${PREFIX}_habits`]: JSON.stringify([
        null,
        {
          id: 'h-water',
          name: 'Morning Hydration',
          category: 'health',
          completionHistory: {},
          createdAt: '2026-01-01T00:00:00.000Z',
          color: '#06b6d4',
        },
      ]),
      [`${PREFIX}_routines`]: JSON.stringify([
        {
          id: 'r1',
          name: 'Morning',
          timeOfDay: 'morning',
          items: [null, { id: 'ri1', title: 'Stretch', completed: true }],
        },
      ]),
      [`${PREFIX}_hydration`]: JSON.stringify({
        targetMl: 2500,
        todayLogs: [null, { id: 'hl1', amountMl: 500, timestamp: '09:00' }],
      }),
    });

    const tasks = hydrateTasksFromStorage(storage, PREFIX);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].title).toBe('Untitled Task');
    expect(tasks[0].subtasks).toHaveLength(1);
    expect((tasks[0] as any).checklist).toHaveLength(1);

    const habits = hydrateHabitsFromStorage(storage, PREFIX);
    expect(habits).toHaveLength(1);
    expect(habits[0].name).toBe('Drink Water');
    expect(habits[0].syncHydration).toBe(true);
    expect(habits[0].targetCount).toBe(3000);
    expect(habits[0].tags).toEqual(['Health']);

    const routines = hydrateRoutinesFromStorage(storage, PREFIX);
    expect(routines).toHaveLength(1);
    expect(routines[0].items).toHaveLength(1);
    expect(routines[0].items[0].completionHistory).toBeTruthy();

    const hydration = hydrateHydrationFromStorage(storage, PREFIX);
    expect(hydration.targetMl).toBe(3000);
    expect(hydration.todayLogs).toHaveLength(1);
  });

  it('normalizes "$" or empty bill currency to "₹" while preserving user currencies like EUR and USD bill amounts', () => {
    const storage = makeStorage({
      [`${PREFIX}_bills`]: JSON.stringify([
        null,
        { id: 'b-usd', title: 'Cloud Hosting', amount: 120, currency: '$', dueDate: '2026-06-01', category: 'utilities' },
        { id: 'b-empty', title: 'Internet', amount: 999, currency: '', dueDate: '2026-06-02', category: 'utilities' },
        { id: 'b-eur', title: 'Domain', amount: 15, currency: '€', dueDate: '2026-06-03', category: 'other' },
      ]),
    });

    const bills = hydrateBillsFromStorage(storage, PREFIX);
    expect(bills).toHaveLength(3);
    expect(bills.find(b => b.id === 'b-usd')?.currency).toBe('₹');
    expect(bills.find(b => b.id === 'b-usd')?.amount).toBe(120);
    expect(bills.find(b => b.id === 'b-empty')?.currency).toBe('₹');
    expect(bills.find(b => b.id === 'b-eur')?.currency).toBe('€');
  });
});
