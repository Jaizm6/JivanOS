import React from 'react';
import { MessageSquare, Plus, Check } from 'lucide-react';
import { getProgressScaleStyle } from '../utils/motion';

export interface CardProgressBarProps {
  pct: number;
  size: 'sm' | 'md';
  done?: boolean;
  accentColor?: string;
  dataChecklistProgressBar?: boolean;
  className?: string;
}

/**
 * Fixed-width inline progress bar driven by --progress-w-sm (24px) / --progress-w-md (48px), 3px tall.
 */
export const CardProgressBar: React.FC<CardProgressBarProps> = ({
  pct,
  size,
  done = false,
  accentColor,
  dataChecklistProgressBar = false,
  className = '',
}) => (
  <span
    aria-hidden="true"
    data-ui-primitive="card-progress-bar"
    data-progress-size={size}
    data-checklist-progress-bar={dataChecklistProgressBar ? 'true' : undefined}
    className={`pointer-events-none ${
      size === 'sm' ? 'progress-track-sm' : 'progress-track-md'
    } rounded-full bg-slate-200/90 dark:bg-slate-700/80 overflow-hidden inline-flex shrink-0 ${className}`}
  >
    <span
      className={`w-full h-full rounded-full transition-transform duration-[220ms] ${
        accentColor ? '' : done ? 'bg-emerald-500' : 'bg-[var(--ui-brand,theme(colors.indigo.500))]'
      }`}
      style={getProgressScaleStyle(
        pct,
        'x',
        accentColor ? { backgroundColor: accentColor } : undefined
      )}
    />
  </span>
);

export interface CardChecklistBlockProps {
  completed: number;
  total: number;
  children?: React.ReactNode;
  addRow?: React.ReactNode;
  headingLabel?: string;
  className?: string;
}

export const CardChecklistBlock: React.FC<CardChecklistBlockProps> = ({
  completed,
  total,
  children,
  addRow,
  headingLabel = 'Checklist',
  className = '',
}) => {
  const hasItems = total > 0;
  const pct = hasItems ? Math.round((completed / total) * 100) : 0;
  const allDone = hasItems && completed === total;

  return (
    <div
      data-expanded-section="checklist"
      className={`rounded-2xl bg-slate-50/90 dark:bg-slate-800/45 border border-slate-200/70 dark:border-slate-800/90 p-2 space-y-1 ${className}`}
    >
      {hasItems && (
        <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 tabular-nums">
            {headingLabel} ({completed}/{total})
          </span>
          <CardProgressBar pct={pct} size="md" done={allDone} />
        </div>
      )}
      {children}
      {addRow}
    </div>
  );
};

export interface CardChecklistAddRowProps {
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export const CardChecklistAddRow: React.FC<CardChecklistAddRowProps> = ({
  value,
  placeholder = 'Add step or subtask...',
  onChange,
  onSubmit,
}) => (
  <div className="flex items-center gap-2 px-2 py-1 rounded-xl bg-white/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700/70">
    <Plus className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
    <input
      type="text"
      value={value}
      onChange={e => onChange(e.target.value)}
      onClick={e => e.stopPropagation()}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          onSubmit();
        }
      }}
      placeholder={placeholder}
      className="w-full bg-transparent text-xs text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
    />
    {value.trim().length > 0 && (
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          onSubmit();
        }}
        className="px-2.5 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold shrink-0 cursor-pointer transition"
      >
        Add
      </button>
    )}
  </div>
);

export interface CardChecklistToggleRowProps {
  title: string;
  completed: boolean;
  onToggle: () => void;
}

export const CardChecklistToggleRow: React.FC<CardChecklistToggleRowProps> = ({
  title,
  completed,
  onToggle,
}) => (
  <button
    type="button"
    onClick={e => {
      e.stopPropagation();
      onToggle();
    }}
    className="w-full flex items-center gap-2 text-left py-1.5 px-2 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition cursor-pointer"
  >
    <span
      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
        completed
          ? 'bg-emerald-500 border-emerald-500 text-white'
          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
      }`}
    >
      {completed && <Check className="w-3 h-3 stroke-[3]" />}
    </span>
    <span
      className={`text-xs flex-1 min-w-0 break-words ${
        completed
          ? 'line-through text-slate-400 dark:text-slate-500'
          : 'text-slate-700 dark:text-slate-200'
      }`}
    >
      {title}
    </span>
  </button>
);

export interface CardNoteBubbleProps {
  note: string;
  clamp?: boolean;
  className?: string;
}

export const CardNoteBubble: React.FC<CardNoteBubbleProps> = ({
  note,
  clamp = true,
  className = '',
}) => (
  <div
    data-expanded-section="notes"
    className={`py-1.5 px-3 rounded-r-xl rounded-l-sm border-l-[3px] border-l-amber-400 bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/40 dark:border-amber-800/30 text-[11.5px] text-amber-900 dark:text-amber-200 flex items-start gap-2 ${className}`}
  >
    <MessageSquare className="w-3.5 h-3.5 shrink-0 text-amber-500 mt-0.5" />
    <span
      className={`${clamp ? 'line-clamp-3' : 'whitespace-pre-wrap break-words'} flex-1 min-w-0 leading-relaxed`}
    >
      {note}
    </span>
  </div>
);

export const CardChipsRow: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div
    data-expanded-section="chips"
    className={`flex items-center gap-1.5 flex-wrap text-[11px] ${className}`}
  >
    {children}
  </div>
);

export const CardActionsRow: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div
    data-expanded-section="actions"
    className={`flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/70 ${className}`}
  >
    {children}
  </div>
);

export interface CardExpandedContentProps {
  header?: React.ReactNode;
  checklist?: React.ReactNode;
  note?: React.ReactNode;
  chips?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Single shared expanded layout for BOTH inline dropdown and floating hero popup.
 * Order: header -> checklist -> note -> chips -> actions.
 */
export const CardExpandedContent: React.FC<CardExpandedContentProps> = ({
  header,
  checklist,
  note,
  chips,
  actions,
  className = '',
}) => (
  <div data-expanded-section="root" className={`space-y-2.5 ${className}`}>
    {header}
    {checklist}
    {note}
    {chips}
    {actions}
  </div>
);
