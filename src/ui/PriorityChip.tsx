import React from 'react';
import { useUiMode } from './uiMode';

export type PriorityLevel = 'high' | 'medium' | 'low' | 'none';

const PRIORITY_META: Record<
  PriorityLevel,
  { label: string; dotClass: string; textClass: string }
> = {
  high: {
    label: 'High',
    dotClass: 'bg-rose-500 dark:bg-rose-400',
    textClass: 'text-rose-700 dark:text-rose-300',
  },
  medium: {
    label: 'Med',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    textClass: 'text-amber-700 dark:text-amber-300',
  },
  low: {
    label: 'Low',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
    textClass: 'text-emerald-700 dark:text-emerald-300',
  },
  none: {
    label: 'None',
    dotClass: 'bg-slate-400 dark:bg-zinc-500',
    textClass: 'text-[var(--ui-muted)]',
  },
};

export interface PriorityChipProps {
  priority: PriorityLevel;
  className?: string;
}

export const PriorityChip: React.FC<PriorityChipProps> = ({
  priority,
  className = '',
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const meta = PRIORITY_META[priority] || PRIORITY_META.none;

  return (
    <span
      data-ui-primitive="priority-chip"
      data-priority={priority}
      data-ui-mode={effectiveMode}
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold leading-tight bg-[var(--ui-surface-2)] ${
        isMinimal
          ? 'border border-[var(--ui-divider-dash)] border-solid'
          : 'border border-dashed border-[var(--ui-stitch-border)]'
      } ${meta.textClass} shrink-0 whitespace-nowrap ${className}`}
    >
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`}
      />
      <span>{meta.label}</span>
    </span>
  );
};
