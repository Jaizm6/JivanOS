import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, ShieldAlert, X } from 'lucide-react';
import {
  StartupIntegrityReport,
  StorageHealthState,
  applyPendingSwUpdate,
  clearIntegrityBannerAfterRestore,
  downloadRecoverableData,
  exitSafeMode,
  getSafeModeReason,
  getStartupIntegrityReport,
  isSafeModeActive,
  startFreshPreservingRecoveryCopies,
  subscribeStorageHealth,
  subscribeSwUpdate,
} from '../../utils/appSafety';
import {
  getNewestValidAutoSafetySnapshot,
  restorePreUpdateSnapshot,
} from '../../utils/localBackupEngine';

export interface SafetyBannersProps {
  onFlushUnsaved: () => void;
  onReloadState: () => void;
}

export const SafetyBanners: React.FC<SafetyBannersProps> = ({
  onFlushUnsaved,
  onReloadState,
}) => {
  const [integrity, setIntegrity] = useState<StartupIntegrityReport>(() =>
    getStartupIntegrityReport()
  );
  const [safeMode, setSafeMode] = useState(() => isSafeModeActive());
  const [safeModeReason] = useState(() => getSafeModeReason());
  const [health, setHealth] = useState<StorageHealthState>({
    failedKeys: [],
    quotaExceeded: false,
    lastError: null,
    quotaUsageBytes: null,
    quotaLimitBytes: null,
    quotaRatio: null,
    isNearQuota: false,
  });
  const [updateWaiting, setUpdateWaiting] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubHealth = subscribeStorageHealth(setHealth);
    const unsubSw = subscribeSwUpdate((reg) => {
      setUpdateWaiting(Boolean(reg?.waiting));
    });
    return () => {
      unsubHealth();
      unsubSw();
    };
  }, []);

  const handleRestoreLatest = async () => {
    const snap = await getNewestValidAutoSafetySnapshot();
    if (!snap) {
      setStatusMsg('No valid automatic backup found yet. Export what is recoverable or start fresh.');
      return;
    }
    try {
      restorePreUpdateSnapshot(snap);
      clearIntegrityBannerAfterRestore();
      setIntegrity(getStartupIntegrityReport());
      onReloadState();
      setStatusMsg('Latest backup restored.');
    } catch {
      setStatusMsg('Could not restore the latest backup.');
    }
  };

  const handleExportRecoverable = () => {
    const ok = downloadRecoverableData();
    setStatusMsg(ok ? 'Recovery export started.' : 'Could not export recovery data.');
  };

  const handleStartFresh = () => {
    startFreshPreservingRecoveryCopies();
    setIntegrity(getStartupIntegrityReport());
    onReloadState();
    setStatusMsg('Started fresh. Your recovery copy is preserved in device storage.');
  };

  const handleExitSafeMode = () => {
    exitSafeMode();
    setSafeMode(false);
  };

  const handleRetrySave = () => {
    onFlushUnsaved();
  };

  const handleApplyUpdate = () => {
    applyPendingSwUpdate(onFlushUnsaved);
  };

  const showStorageBanner = health.failedKeys.length > 0 || health.isNearQuota;

  if (!integrity.hasCorruption && !safeMode && !showStorageBanner && !(updateWaiting && !updateDismissed) && !statusMsg) {
    return null;
  }

  return (
    <div className="relative z-40 max-w-4xl mx-auto px-3 pt-2 space-y-2 w-full">
      {integrity.hasCorruption && (
        <div
          role="alert"
          data-testid="integrity-recovery-banner"
          className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 p-3.5 text-rose-900 dark:text-rose-100 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="min-w-0 text-xs leading-relaxed">
              <div className="font-bold text-sm">Stored data needs recovery</div>
              <p>
                A damaged data entry was detected and copied safely to a recovery key without overwriting it.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRestoreLatest}
              className="min-h-[44px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
            >
              Restore latest backup
            </button>
            <button
              type="button"
              onClick={handleExportRecoverable}
              className="min-h-[44px] px-3.5 rounded-xl border border-rose-400 dark:border-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export what&apos;s recoverable
            </button>
            <button
              type="button"
              onClick={handleStartFresh}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 text-slate-800 dark:text-zinc-200 text-xs font-semibold cursor-pointer"
            >
              Start fresh
            </button>
          </div>
        </div>
      )}

      {safeMode && (
        <div
          role="alert"
          data-testid="safe-mode-banner"
          className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 p-3.5 text-amber-950 dark:text-amber-100 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2 text-xs min-w-0">
            <ShieldAlert className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-bold">Safe mode active</div>
              <p>{safeModeReason || 'Sync and background tasks are paused until you confirm.'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExitSafeMode}
            className="min-h-[44px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer shrink-0"
          >
            Exit safe mode
          </button>
        </div>
      )}

      {showStorageBanner && (
        <div
          role="alert"
          data-testid="storage-health-banner"
          className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 text-amber-950 dark:text-amber-100 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="text-xs min-w-0">
            {health.lastError
              ? health.lastError
              : `Storage is ${Math.round((health.quotaRatio || 0) * 100)}% full. Export a backup soon to keep your data safe.`}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {health.failedKeys.length > 0 && (
              <button
                type="button"
                onClick={handleRetrySave}
                className="min-h-[44px] px-3 rounded-xl bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={handleExportRecoverable}
              className="min-h-[44px] px-3 rounded-xl border border-amber-400 dark:border-amber-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export my data
            </button>
          </div>
        </div>
      )}

      {updateWaiting && !updateDismissed && (
        <div
          role="status"
          data-testid="sw-update-banner"
          className="rounded-2xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 p-3 text-indigo-950 dark:text-indigo-100 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="text-xs font-semibold">
            Update available — save your edits and apply whenever you&apos;re ready.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleApplyUpdate}
              className="min-h-[44px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
            >
              Update now
            </button>
            <button
              type="button"
              onClick={() => setUpdateDismissed(true)}
              aria-label="Dismiss update prompt"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-indigo-300 dark:border-indigo-700 inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-xl bg-slate-100 dark:bg-zinc-800 px-3 py-2 text-xs text-slate-800 dark:text-zinc-200 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="Dismiss message"
            className="p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
