import { useEffect, useSyncExternalStore } from 'react';
import { PreUpdateSnapshotRecord } from '../../utils/localBackupEngine';
import { SampleDataScanInput } from '../../utils/sampleDataDetector';
import { setAutoSyncPushHold } from '../../sync/UnifiedSyncBackupCoordinator';

export const SAMPLE_REMOVAL_SYNC_HOLD_REASON = 'sample-removal-undo';
export const SAMPLE_REMOVAL_UNDO_BLOCKED_REASON =
  "You've made changes since removal, so Undo is no longer available.";

export interface SampleRemovalUndoState {
  removedCount: number;
  removedIds: string[];
  snapshot: PreUpdateSnapshotRecord;
  expiresAt: number;
  postRemovalFingerprint: string | null;
}

export function computeSampleAffectedSlicesFingerprint(slices: SampleDataScanInput): string {
  const raw = JSON.stringify({
    tasks: slices.tasks,
    habits: slices.habits,
    routines: slices.routines,
    medications: slices.medications,
    doseLogs: slices.doseLogs,
    hydration: slices.hydration,
    goals: slices.goals,
    bills: slices.bills,
    inboxItems: slices.inboxItems,
    scheduleItems: slices.scheduleItems,
  });

  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ ((i & 0xff) + 1);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${raw.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

export function isSamplePostRemovalEdited(
  undoState: SampleRemovalUndoState | null,
  currentSlices: SampleDataScanInput
): boolean {
  if (!undoState || undoState.postRemovalFingerprint === null) return false;
  return computeSampleAffectedSlicesFingerprint(currentSlices) !== undoState.postRemovalFingerprint;
}

let currentUndoState: SampleRemovalUndoState | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function clearExpiryTimer(): void {
  if (expiryTimer !== null) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
}

function scheduleExpiryTimer(targetState: SampleRemovalUndoState): void {
  clearExpiryTimer();
  const delayMs = Math.max(0, targetState.expiresAt - Date.now()) + 50;
  expiryTimer = setTimeout(() => {
    expiryTimer = null;
    if (currentUndoState === targetState) {
      currentUndoState = null;
      setAutoSyncPushHold(SAMPLE_REMOVAL_SYNC_HOLD_REASON, false);
      notifyListeners();
    }
  }, delayMs);
}

export function getSampleRemovalUndoState(): SampleRemovalUndoState | null {
  if (currentUndoState && currentUndoState.expiresAt <= Date.now()) {
    clearExpiryTimer();
    currentUndoState = null;
    setAutoSyncPushHold(SAMPLE_REMOVAL_SYNC_HOLD_REASON, false);
  }
  return currentUndoState;
}

export function setSampleRemovalUndoState(next: SampleRemovalUndoState | null): void {
  if (!next || next.expiresAt <= Date.now()) {
    clearSampleRemovalUndoState();
    return;
  }
  currentUndoState = next;
  scheduleExpiryTimer(next);
  notifyListeners();
}

export function setPostRemovalFingerprintIfUnset(fingerprint: string): void {
  if (!currentUndoState || currentUndoState.postRemovalFingerprint !== null) return;
  const updated: SampleRemovalUndoState = {
    ...currentUndoState,
    postRemovalFingerprint: fingerprint,
  };
  currentUndoState = updated;
  scheduleExpiryTimer(updated);
  notifyListeners();
}

export function clearSampleRemovalUndoState(): void {
  clearExpiryTimer();
  const hadState = currentUndoState !== null;
  currentUndoState = null;
  setAutoSyncPushHold(SAMPLE_REMOVAL_SYNC_HOLD_REASON, false);
  if (hadState) {
    notifyListeners();
  }
}

function subscribeSampleRemovalUndo(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSampleRemovalUndoState(
  currentSlices?: SampleDataScanInput
): SampleRemovalUndoState | null {
  const undoState = useSyncExternalStore(
    subscribeSampleRemovalUndo,
    getSampleRemovalUndoState,
    () => null
  );

  useEffect(() => {
    if (!undoState || undoState.postRemovalFingerprint !== null || !currentSlices) return;
    setPostRemovalFingerprintIfUnset(computeSampleAffectedSlicesFingerprint(currentSlices));
  }, [undoState, currentSlices]);

  return undoState;
}
