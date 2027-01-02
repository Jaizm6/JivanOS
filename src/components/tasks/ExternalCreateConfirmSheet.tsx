import React from 'react';
import { Calendar, CheckSquare, ExternalLink, Link2, X } from 'lucide-react';
import {
  formatExternalAppName,
  resolveTaskOrEventFromDue,
  type ExternalIntakePayloadV1,
} from '../../utils/externalIntake';
import { SourceLinkChip } from '../common/SourceLinkChip';

export interface ExternalCreateConfirmSheetProps {
  payload: ExternalIntakePayloadV1;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ExternalCreateConfirmSheet: React.FC<ExternalCreateConfirmSheetProps> = ({
  payload,
  onConfirm,
  onCancel,
}) => {
  const appName = formatExternalAppName(payload.source.app);
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const resolved = resolveTaskOrEventFromDue(payload.due, todayStr);
  const entityWord = resolved.entityType === 'event' ? 'event' : 'task';
  const checklistCount = payload.checklist?.length || 0;

  return (
    <div
      className="fixed inset-0 z-[100001] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      // no-exit-animation: wrapped in <Presence> by App.tsx
      role="dialog"
      aria-modal="true"
      aria-labelledby="external-create-title"
      data-testid="external-create-sheet"
    >
      <div className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="external-create-title"
                className="text-base font-bold text-slate-900 dark:text-zinc-100 leading-tight"
              >
                Add {entityWord} from {appName}?
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                JivanOS will own this {entityWord} and its reminders.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-zinc-800 p-3.5 space-y-2">
          <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100 break-words">
            {payload.title}
          </p>
          {payload.notes && (
            <p className="text-xs text-slate-600 dark:text-zinc-400 line-clamp-3 break-words">
              {payload.notes}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-slate-600 dark:text-zinc-400">
            <SourceLinkChip source={payload.source} />
            {resolved.entityType === 'event' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800">
                <Calendar className="w-3 h-3 text-indigo-500" />
                <span>
                  {resolved.date} · {resolved.startTime}–{resolved.endTime}
                </span>
              </span>
            ) : (
              payload.due && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800">
                  <Calendar className="w-3 h-3 text-indigo-500" />
                  <span>
                    {resolved.dueDate}
                    {resolved.dueTime ? ` · ${resolved.dueTime}` : ''}
                  </span>
                </span>
              )
            )}
            {checklistCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800">
                <CheckSquare className="w-3 h-3 text-emerald-500" />
                <span>{checklistCount} checklist items</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[48px] px-5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-sm font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="external-create-confirm"
            onClick={onConfirm}
            className="min-h-[48px] px-6 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition-colors cursor-pointer"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
};

export interface ExternalReturnBannerProps {
  appName: string;
  returnUrl: string;
  message: string;
  onDismiss: () => void;
}

export const ExternalReturnBanner: React.FC<ExternalReturnBannerProps> = ({
  appName,
  returnUrl,
  message,
  onDismiss,
}) => (
  <div
    data-testid="external-return-banner"
    className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[100001] flex items-center gap-2 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3.5 py-2 shadow-xl border border-white/10 dark:border-black/10 max-w-[calc(100vw-24px)]"
  >
    <span className="text-xs font-semibold truncate">{message}</span>
    <a
      href={returnUrl}
      rel="noopener noreferrer"
      onClick={onDismiss}
      className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
    >
      <span>Back to {appName}</span>
      <ExternalLink className="w-3 h-3" />
    </a>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss"
      className="min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer shrink-0"
    >
      <X className="w-3.5 h-3.5" />
    </button>
  </div>
);
