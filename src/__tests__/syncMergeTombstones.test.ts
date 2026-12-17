import { describe, expect, it } from 'vitest';
import { mergeSyncPayloads } from '../utils/joplinSyncEngine';
import { mergeDriveData } from '../utils/googleDriveSync';

describe('mergeSyncPayloads & mergeDriveData tombstones', () => {
  it('merges routines and nested routine.items with exact-ID tombstones without prefix collisions (routine_morning vs routine_morning_2, e_1 vs e_10/e_1_custom)', () => {
    const localData = {
      version: 2,
      routines: [
        {
          id: 'routine_morning',
          name: 'Morning',
          timeOfDay: 'morning',
          items: [
            { id: 'e_10', title: 'Item Ten', scheduledTime: '07:10', completed: false, updatedAt: '2026-05-10T08:00:00.000Z' },
            { id: 'e_1_custom', title: 'Custom One', scheduledTime: '07:15', completed: false, updatedAt: '2026-05-10T08:00:00.000Z' },
          ],
        },
        {
          id: 'routine_morning_2',
          name: 'Morning 2',
          timeOfDay: 'morning',
          items: [
            { id: 'e_20', title: 'Item Twenty', scheduledTime: '08:00', completed: false, updatedAt: '2026-05-10T08:00:00.000Z' },
          ],
        },
      ],
      deletedIds: ['e_1'],
      exportedAt: '2026-05-10T08:00:00.000Z',
    };

    const remoteData = {
      version: 2,
      routines: [
        {
          id: 'routine_morning',
          name: 'Morning',
          timeOfDay: 'morning',
          items: [
            { id: 'e_1', title: 'Deleted Item One', scheduledTime: '07:00', completed: false, updatedAt: '2026-05-10T07:00:00.000Z' },
            { id: 'e_10', title: 'Item Ten', scheduledTime: '07:10', completed: true, updatedAt: '2026-05-10T09:00:00.000Z' },
          ],
        },
        {
          id: 'routine_morning_2',
          name: 'Morning 2',
          timeOfDay: 'morning',
          items: [
            { id: 'e_21', title: 'Item Twenty One', scheduledTime: '08:30', completed: false, updatedAt: '2026-05-10T09:00:00.000Z' },
          ],
        },
      ],
      deletedIds: [],
      exportedAt: '2026-05-10T09:00:00.000Z',
    };

    for (const merged of [
      mergeSyncPayloads(localData, remoteData, true),
      mergeDriveData(localData, remoteData),
    ]) {
      expect(merged.routines.map((r: any) => r.id)).toEqual(['routine_morning', 'routine_morning_2']);
      const morning = merged.routines.find((r: any) => r.id === 'routine_morning');
      expect(morning.items.map((i: any) => i.id)).toEqual(['e_10', 'e_1_custom']);
      // Exact e_1 removed, newer remote e_10 (completed: true) wins, e_1_custom preserved
      expect(morning.items.find((i: any) => i.id === 'e_10').completed).toBe(true);
      const morning2 = merged.routines.find((r: any) => r.id === 'routine_morning_2');
      expect(morning2.items.map((i: any) => i.id)).toEqual(['e_20', 'e_21']);
    }

    // Now test deleting routine_morning specifically while leaving routine_morning_2 intact
    const deleteRoutineLocal = {
      version: 2,
      routines: [localData.routines[1]],
      deletedIds: ['routine_morning'],
    };

    for (const merged of [
      mergeSyncPayloads(deleteRoutineLocal, remoteData, true),
      mergeDriveData(deleteRoutineLocal, remoteData),
    ]) {
      expect(merged.routines.map((r: any) => r.id)).toEqual(['routine_morning_2']);
    }
  });

  it('preserves undone sample items when local deletedIds is stripped during Undo, whereas unstripped deletedIds re-deletes them', () => {
    const undoneTask = {
      id: 'sample_task_1',
      title: 'Sample Task',
      completed: false,
      updatedAt: '2026-05-10T08:00:00.000Z',
    };

    // Case A: Undo hold prevented push, then Undo restored item AND stripped its ID from deletedIds
    const localAfterProperUndo = {
      version: 2,
      tasks: [undoneTask],
      deletedIds: [],
    };
    const remoteBeforeDelete = {
      version: 2,
      tasks: [undoneTask],
      deletedIds: [],
    };

    expect(mergeSyncPayloads(localAfterProperUndo, remoteBeforeDelete, true).tasks.map((t: any) => t.id)).toEqual([
      'sample_task_1',
    ]);
    expect(mergeDriveData(localAfterProperUndo, remoteBeforeDelete).tasks.map((t: any) => t.id)).toEqual([
      'sample_task_1',
    ]);

    // Case B: If deletedIds had NOT been stripped (or if remote already recorded tombstone), merge removes it again
    const localWithoutStrip = {
      version: 2,
      tasks: [undoneTask],
      deletedIds: ['sample_task_1'],
    };
    expect(mergeSyncPayloads(localWithoutStrip, remoteBeforeDelete, true).tasks).toEqual([]);
    expect(mergeDriveData(localWithoutStrip, remoteBeforeDelete).tasks).toEqual([]);
  });
});
