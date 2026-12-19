import React from 'react';
import { Plus } from 'lucide-react';
import { haptics } from '../utils/haptics';
import { useUiMode } from './uiMode';

export type AddIconButtonSize = 'sm' | 'md';
export type AddIconButtonVariant =
  | 'accent'
  | 'emerald'
  | 'indigo'
  | 'amber'
  | 'rose'
  | 'teal'
  | 'violet'
  | 'neutral';

export interface AddIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title' | 'aria-label'> {
  label: string;
  size?: AddIconButtonSize;
  variant?: AddIconButtonVariant;
  dashed?: boolean;
  /** Small icon-only context-adding variant (e.g., Kanban column, Eisenhower quadrant, routine). */
  context?: boolean;
  /** Overrides data-testid (defaults to "add-entry", or "add-context" when context=true). */
  testId?: string;
  iconClassName?: string;
}

const VARIANT_CLASSES: Record<AddIconButtonVariant, string> = {
  accent:
    'bg-[var(--ui-brand)] text-white border-[var(--ui-brand)] hover:brightness-105',
  emerald:
    'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-500',
  indigo:
    'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-500',
  amber:
    'bg-amber-600 text-white border-amber-600 hover:bg-amber-500',
  rose:
    'bg-rose-600 text-white border-rose-600 hover:bg-rose-500',
  teal:
    'bg-teal-600 text-white border-teal-600 hover:bg-teal-500',
  violet:
    'bg-violet-600 text-white border-violet-600 hover:bg-violet-500',
  neutral:
    'bg-[var(--ui-surface)] text-[var(--ui-ink)] border-[var(--ui-divider-dash)] hover:bg-[var(--ui-surface-2)]',
};

/**
 * Shared icon-only add entry point button enforcing UI Layout Rules:
 * - Plus icon only (zero visible text)
 * - Accessible aria-label & tooltip title
 * - Minimum 44x44 px interactive hit area for page-level add-entry buttons
 * - Small compact variant when `context` is true (pre-fills a column/quadrant/routine)
 * - Synchronous haptics.select() feedback & :active scale
 */
export const AddIconButton: React.FC<AddIconButtonProps> = ({
  label,
  size = 'md',
  variant = 'accent',
  dashed = false,
  context = false,
  testId,
  className = '',
  iconClassName = '',
  onClick,
  type = 'button',
  ...rest
}) => {
  const { effectiveMode, isMinimal } = useUiMode();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    haptics.select();
    onClick?.(e);
  };

  const sizeClass = context
    ? 'w-7 h-7 min-w-[28px] min-h-[28px] rounded-lg'
    : `min-w-[44px] min-h-[44px] w-11 h-11 ${size === 'sm' ? 'rounded-xl' : 'rounded-2xl'}`;
  const iconSizeClass = context
    ? 'w-3.5 h-3.5 stroke-[2.5]'
    : size === 'sm'
    ? 'w-4 h-4 stroke-[2.5]'
    : 'w-[18px] h-[18px] stroke-[2.5]';
  const borderStyleClass = dashed && !isMinimal ? 'border border-dashed' : 'border border-solid';
  const resolvedTestId = testId ?? (context ? 'add-context' : 'add-entry');

  return (
    <button
      {...rest}
      type={type}
      onClick={handleClick}
      aria-label={label}
      title={label}
      data-testid={resolvedTestId}
      data-ui-primitive="add-icon-button"
      data-ui-mode={effectiveMode}
      className={`inline-flex items-center justify-center p-0 shrink-0 cursor-pointer shadow-2xs transition-transform duration-150 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${sizeClass} ${borderStyleClass} ${VARIANT_CLASSES[variant]} ${className}`}
    >
      <Plus className={`${iconSizeClass} ${iconClassName}`} aria-hidden="true" />
    </button>
  );
};
