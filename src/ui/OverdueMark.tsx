import React from 'react';
import { AlertCircle } from 'lucide-react';

export interface OverdueMarkProps {
  label?: string;
  className?: string;
}

/**
 * Compact overdue indicator that keeps accessible "Overdue" text while never intercepting card taps.
 */
export const OverdueMark: React.FC<OverdueMarkProps> = ({
  label = 'Overdue',
  className = '',
}) => (
  <span
    data-ui-primitive="overdue-mark"
    data-task-overdue-chip="true"
    aria-label={label}
    title={label}
    style={{
      color: 'var(--level-1-ink)',
      backgroundColor: 'var(--level-1-tint)',
      borderColor: 'var(--level-1-border)',
    }}
    className={`pointer-events-none inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full border text-[9.5px] font-bold leading-tight shrink-0 whitespace-nowrap ${className}`}
  >
    <AlertCircle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
    <span>{label}</span>
  </span>
);
