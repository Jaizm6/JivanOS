import React, { useEffect, useMemo, useState } from 'react';
import { MOTION_KIT_TOKENS, usePresence } from '../../ui/motion';
import { AlertTriangle, Check, RotateCcw, ShieldCheck, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  PreUpdateSnapshotRecord,
  restorePreUpdateSnapshot,
  savePreUpdateSnapshot,
} from '../../utils/localBackupEngine';
import {
  DetectedSampleItem,
  SampleCategoryKey,
  SampleDataScanResult,
} from '../../utils/sampleDataDetector';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import { setAutoSyncPushHold } from '../../sync/UnifiedSyncBackupCoordinator';
import {
  SAMPLE_REMOVAL_SYNC_HOLD_REASON,
  SAMPLE_REMOVAL_UNDO_BLOCKED_REASON,
  SampleRemovalUndoState,
  isSamplePostRemovalEdited,
  setPostRemovalFingerprintIfUnset,
  computeSampleAffectedSlicesFingerprint,
} from './sampleRemovalUndoStore';

export { SAMPLE_REMOVAL_SYNC_HOLD_REASON, type SampleRemovalUndoState };

const SNAPSHOT_TIMEOUT_MS = 3000;
const UNDO_WINDOW_SECONDS = 60;
const DELETED_IDS_STORAGE_KEY = 'jivanos_state_v1_deleted_ids';

const CATEGORY_LABELS: Record<SampleCategoryKey, string> = {
  tasks: 'Tasks',
  habits: 'Habits',
  routineItems: 'Routine items',
  meds: 'Medications',
  goals: 'Goals',
  bills: 'Bills',
  inbox: 'Inbox',
  schedule: 'Schedule',
  logs: 'Logs',
};

const CATEGORY_ORDER: SampleCategoryKey[] = [
  'tasks',
  'habits',
  'routineItems',
  'meds',
  'goals',
  'bills',
  'inbox',
  'schedule',
  'logs',
];

function saveSnapshotWithTimeout(label: string): Promise<PreUpdateSnapshotRecord> {
  return new Promise<PreUpdateSnapshotRecord>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Backup snapshot timed out after 3 seconds. Nothing was removed.'));
      }
    }, SNAPSHOT_TIMEOUT_MS);

    savePreUpdateSnapshot(label)
      .then(record => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(record);
        }
      })
      .catch(err => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err instanceof Error ? err : new Error('Failed to save backup snapshot.'));
        }
      });
  });
}

interface RemoveSampleDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  scan: SampleDataScanResult;
  undoState: SampleRemovalUndoState | null;
  onRemovalComplete: (state: SampleRemovalUndoState) => void;
  onUndoComplete: () => void;
}

export const RemoveSampleDataModal: React.FC<RemoveSampleDataModalProps> = ({
  isOpen,
  onClose,
  scan,
  undoState,
  onRemovalComplete,
  onUndoComplete,
}) => {
  const {
    tasks,
    habits,
    routines,
    medications,
    doseLogs,
    hydration,
    goals,
    bills,
    inboxItems,
    scheduleItems,
    deleteTask,
    deleteHabit,
    deleteRoutineItem,
    deleteRoutine,
    deleteMedication,
    deleteGoal,
    deleteBill,
    deleteInboxItem,
    deleteScheduleItem,
    deleteDoseLog,
    deleteHydrationLog,
    flushStorageWritesNow,
    reloadStateFromLocalStorage,
  } = useApp();

  const affectedSlices = useMemo(
    () => ({
      tasks,
      habits,
      routines,
      medications,
      doseLogs,
      hydration,
      goals,
      bills,
      inboxItems,
      scheduleItems,
    }),
    [tasks, habits, routines, medications, doseLogs, hydration, goals, bills, inboxItems, scheduleItems]
  );

  // Capture the committed post-removal slice fingerprint right after removal renders
  useEffect(() => {
    if (!undoState || undoState.postRemovalFingerprint !== null) return;
    setPostRemovalFingerprintIfUnset(computeSampleAffectedSlicesFingerprint(affectedSlices));
  }, [undoState, affectedSlices]);

  const hasPostRemovalEdits = useMemo(
    () => isSamplePostRemovalEdited(undoState, affectedSlices),
    [undoState, affectedSlices]
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isRemoving, setIsRemoving] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useBackHandler(isOpen, onClose, { priority: BACK_PRIORITY.MODAL });

  // Initialize checked items whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSelectedIds(new Set(scan.items.filter(i => i.preChecked).map(i => `${i.source}:${i.id}`)));
  }, [isOpen]);

  // Countdown timer for Undo window
  useEffect(() => {
    if (!undoState) {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((undoState.expiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
    };
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [undoState]);

  const grouped = useMemo(() => {
    const map = new Map<SampleCategoryKey, DetectedSampleItem[]>();
    for (const cat of CATEGORY_ORDER) {
      const list = scan.items.filter(i => i.category === cat);
      if (list.length > 0) map.set(cat, list);
    }
    return map;
  }, [scan.items]);

  const { mounted, ref: dialogRef } = usePresence<HTMLDivElement>(isOpen, 'fadeScale', {
    duration: MOTION_KIT_TOKENS.dialogEnter,
  });

  if (!mounted) return null;

  const itemKey = (item: DetectedSampleItem) => `${item.source}:${item.id}`;

  const toggleItem = (key: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectUntouchedOnly = () => {
    setSelectedIds(new Set(scan.items.filter(i => !i.hasActivity).map(itemKey)));
  };

  const selectAll = () => {
    setSelectedIds(new Set(scan.items.map(itemKey)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const selectedItems = scan.items.filter(i => selectedIds.has(itemKey(i)));

  const handleConfirmRemoval = async () => {
    if (selectedItems.length === 0 || isRemoving) return;
    setIsRemoving(true);
    setErrorMsg(null);

    try {
      // Flush any debounced writes so snapshot captures exact live state
      flushStorageWritesNow();
      const snapshot = await saveSnapshotWithTimeout('pre-sample-removal');

      // Pause automatic sync pushes during the 60s Undo window so tombstones
      // are not uploaded to remote before the user decides whether to Undo.
      setAutoSyncPushHold(
        SAMPLE_REMOVAL_SYNC_HOLD_REASON,
        true,
        (UNDO_WINDOW_SECONDS + 5) * 1000
      );

      const removedRoutineItemsByRoutine = new Map<string, Set<string>>();
      const removedIds: string[] = [];

      for (const item of selectedItems) {
        removedIds.push(item.id);
        switch (item.source) {
          case 'task':
            deleteTask(item.id);
            break;
          case 'habit':
            deleteHabit(item.id);
            break;
          case 'routineItem':
            if (item.routineId) {
              deleteRoutineItem(item.routineId, item.id);
              const set = removedRoutineItemsByRoutine.get(item.routineId) || new Set<string>();
              set.add(item.id);
              removedRoutineItemsByRoutine.set(item.routineId, set);
            }
            break;
          case 'medication':
            deleteMedication(item.id);
            break;
          case 'goal':
            deleteGoal(item.id);
            break;
          case 'bill':
            deleteBill(item.id);
            break;
          case 'inbox':
            deleteInboxItem(item.id);
            break;
          case 'schedule':
            deleteScheduleItem(item.id);
            break;
          case 'doseLog':
            deleteDoseLog(item.id);
            break;
          case 'hydrationLog':
            deleteHydrationLog(item.id);
            break;
        }
      }

      // Clean up sample routine shells if every item inside them was removed
      for (const [routineId, removedSet] of removedRoutineItemsByRoutine.entries()) {
        const routine = routines.find(r => r.id === routineId);
        if (routine && routine.items.every(ri => removedSet.has(ri.id))) {
          removedIds.push(routineId);
          deleteRoutine(routineId);
        }
      }

      onRemovalComplete({
        removedCount: selectedItems.length,
        removedIds,
        snapshot,
        expiresAt: Date.now() + UNDO_WINDOW_SECONDS * 1000,
        postRemovalFingerprint: null,
      });
    } catch (err: any) {
      setAutoSyncPushHold(SAMPLE_REMOVAL_SYNC_HOLD_REASON, false);
      setErrorMsg(
        err?.message || 'Could not save a safety backup snapshot. Nothing was removed.'
      );
    } finally {
      setIsRemoving(false);
    }
  };

  const handleUndo = () => {
    if (!undoState || isUndoing) return;
    if (isSamplePostRemovalEdited(undoState, affectedSlices)) {
      setErrorMsg(SAMPLE_REMOVAL_UNDO_BLOCKED_REASON);
      return;
    }
    setIsUndoing(true);
    setErrorMsg(null);
    try {
      // Cancel/flush any pending delete timers before restoring snapshot keys
      flushStorageWritesNow();
      restorePreUpdateSnapshot(undoState.snapshot);
      // Explicitly strip undone IDs from deleted_ids even if the key was absent from the snapshot
      try {
        const undoneSet = new Set(undoState.removedIds || []);
        const rawDeleted = localStorage.getItem(DELETED_IDS_STORAGE_KEY);
        if (rawDeleted && undoneSet.size > 0) {
          const parsed = JSON.parse(rawDeleted);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter(
              (id: unknown) => typeof id === 'string' && !undoneSet.has(id)
            );
            localStorage.setItem(DELETED_IDS_STORAGE_KEY, JSON.stringify(cleaned));
          }
        }
      } catch {}
      reloadStateFromLocalStorage();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('jivanos:remote-data-applied', { detail: { markUnsynced: true } })
        );
      }
      setAutoSyncPushHold(SAMPLE_REMOVAL_SYNC_HOLD_REASON, false);
      onUndoComplete();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not restore the backup snapshot.');
    } finally {
      setIsUndoing(false);
    }
  };

  const showingPostRemoval = Boolean(undoState && secondsLeft > 0);

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60"
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Remove Sample Data"
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Remove Sample Data
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Items you created, your tags, and your lists are never touched.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {showingPostRemoval && undoState ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
                    Removed {undoState.removedCount} item{undoState.removedCount === 1 ? '' : 's'}
                  </div>
                  <p className="text-xs text-emerald-800/90 dark:text-emerald-200/80 mt-0.5">
                    {hasPostRemovalEdits
                      ? SAMPLE_REMOVAL_UNDO_BLOCKED_REASON
                      : `A backup snapshot was saved before removal. You can undo within ${secondsLeft}s.`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={isUndoing || hasPostRemovalEdits}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isUndoing ? 'Restoring...' : `Undo (${secondsLeft}s)`}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : scan.totalCount === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-zinc-400">
              No legacy sample items remain on this device.
            </div>
          ) : (
            <>
              {/* Category counts summary */}
              <div className="grid grid-cols-3 gap-2">
                {CATEGORY_ORDER.filter(cat => scan.countsByCategory[cat] > 0).map(cat => (
                  <div
                    key={cat}
                    className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/70 dark:border-zinc-700/70 flex items-center justify-between text-xs"
                  >
                    <span className="text-slate-600 dark:text-zinc-300 truncate">
                      {CATEGORY_LABELS[cat]}
                    </span>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-white ml-1">
                      {scan.countsByCategory[cat]}
                    </span>
                  </div>
                ))}
              </div>

              {/* Quick selection helpers */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-zinc-400">
                  {scan.untouchedCount} untouched &middot; {scan.withActivityCount} with activity
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectUntouchedOnly}
                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Untouched
                  </button>
                  <button
                    type="button"
                    onClick={selectAll}
                    className="font-semibold text-slate-600 dark:text-zinc-300 hover:underline cursor-pointer"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="font-semibold text-slate-500 dark:text-zinc-400 hover:underline cursor-pointer"
                  >
                    None
                  </button>
                </div>
              </div>

              {/* Per-category checkable list */}
              <div className="space-y-3">
                {Array.from(grouped.entries()).map(([cat, list]) => (
                  <div key={cat} className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 px-1">
                      {CATEGORY_LABELS[cat]} ({list.length})
                    </div>
                    <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
                      {list.map(item => {
                        const key = itemKey(item);
                        const checked = selectedIds.has(key);
                        return (
                          <label
                            key={key}
                            className="flex items-center justify-between gap-2.5 px-3 py-2 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800/60 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleItem(key)}
                                className="w-4 h-4 rounded accent-indigo-600 shrink-0 cursor-pointer"
                              />
                              <span className="text-xs font-medium text-slate-800 dark:text-zinc-100 truncate">
                                {item.title}
                              </span>
                            </div>
                            <span
                              className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap ${
                                item.hasActivity
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                              }`}
                            >
                              {item.hasActivity
                                ? `Has your activity${item.activityReason ? ` · ${item.activityReason}` : ''}`
                                : 'Untouched'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {!showingPostRemoval && scan.totalCount > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/40 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              Snapshot saved before removal
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={isRemoving}
                className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoval}
                disabled={selectedItems.length === 0 || isRemoving}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isRemoving
                  ? 'Saving backup...'
                  : `Remove ${selectedItems.length} item${selectedItems.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
