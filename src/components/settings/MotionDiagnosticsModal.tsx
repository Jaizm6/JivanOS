import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  armMotionDiagnostics,
  clearMotionDiagnostics,
  collectMotionDiagEnv,
  formatMotionDiagnosticsReport,
  getMotionDiagnosticRecords,
  isDiagnosticsRecorderArmed,
  setDiagnosticSlowMo3x,
  subscribeMotionDiagnostics,
} from '../../ui/motionDiagnostics';
import { isSlowMo3xEnabled } from '../../ui/motion';
import { M3Switch } from '../common/PetalExpressive';

export interface MotionDiagnosticsModalProps {
  onClose: () => void;
}

export const MotionDiagnosticsModal: React.FC<MotionDiagnosticsModalProps> = ({ onClose }) => {
  const [armed, setArmed] = useState(() => isDiagnosticsRecorderArmed());
  const [slowMo, setSlowMo] = useState(() => isSlowMo3xEnabled());
  const [copied, setCopied] = useState(false);
  const [report, setReport] = useState(() =>
    formatMotionDiagnosticsReport(collectMotionDiagEnv(), getMotionDiagnosticRecords())
  );

  useEffect(() => {
    const sync = () => {
      setArmed(isDiagnosticsRecorderArmed());
      setSlowMo(isSlowMo3xEnabled());
      setReport(formatMotionDiagnosticsReport(collectMotionDiagEnv(), getMotionDiagnosticRecords()));
    };
    const unsub = subscribeMotionDiagnostics(sync);
    sync();
    return unsub;
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60"
      // no-exit-animation: wrapped in <Presence> by SettingsManager.tsx
      role="dialog"
      aria-modal="true"
      aria-label="Motion diagnostics"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 p-4 space-y-3 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">Motion diagnostics</h4>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/80 dark:border-zinc-700/70 text-xs font-semibold text-slate-800 dark:text-zinc-100">
            <span>Arm recording</span>
            <M3Switch
              checked={armed}
              onChange={(next) => {
                armMotionDiagnostics(next);
                setArmed(next);
              }}
              size="sm"
              id="diag-arm-switch"
            />
          </label>
          <label className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/80 dark:border-zinc-700/70 text-xs font-semibold text-slate-800 dark:text-zinc-100">
            <span>Slow-mo x3</span>
            <M3Switch
              checked={slowMo}
              onChange={(next) => {
                setDiagnosticSlowMo3x(next);
                setSlowMo(next);
              }}
              size="sm"
              id="diag-slowmo-switch"
            />
          </label>
        </div>

        <pre
          data-testid="motion-diag-report"
          className="p-3 rounded-xl bg-slate-100 dark:bg-zinc-950 text-[10.5px] leading-snug font-mono text-slate-800 dark:text-zinc-200 overflow-x-auto whitespace-pre max-h-[55vh]"
        >
          {report}
        </pre>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              clearMotionDiagnostics();
              setCopied(false);
            }}
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-200 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-semibold cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => {
              void handleCopy();
            }}
            className="min-h-[44px] px-3.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
          >
            {copied ? 'Copied' : 'Copy report'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default MotionDiagnosticsModal;
