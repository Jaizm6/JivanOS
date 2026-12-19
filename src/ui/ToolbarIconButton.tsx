import React from 'react';
import { haptics } from '../utils/haptics';
import { useUiMode } from './uiMode';

export interface ToolbarIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title' | 'aria-label'> {
  icon: React.ReactNode;
  label: string;
  /** Highlighted ring state (used for Search when open or query active). */
  active?: boolean;
  /** Small notification dot badge (used for Filter when any non-default filter is active). */
  hasDot?: boolean;
  testId?: string;
}

/**
 * Shared toolbar icon-only button enforcing UI Layout Rules (HOTFIX 3):
 * - Fixed 44x44 px hit area, zero visible text
 * - Instant :active scale and synchronous haptics.select()
 * - Optional highlighted ring (`active`) or small dot badge (`hasDot`)
 */
export const ToolbarIconButton: React.FC<ToolbarIconButtonProps> = ({
  icon,
  label,
  active = false,
  hasDot = false,
  testId,
  onClick,
  className = '',
  type = 'button',
  ...rest
}) => {
  const { effectiveMode } = useUiMode();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    haptics.select();
    onClick?.(e);
  };

  return (
    <button
      {...rest}
      type={type}
      onClick={handleClick}
      aria-label={label}
      title={label}
      data-testid={testId}
      data-ui-primitive="toolbar-icon-button"
      data-active={active ? 'true' : 'false'}
      data-has-dot={hasDot ? 'true' : 'false'}
      data-ui-mode={effectiveMode}
      className={`relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 p-0 rounded-xl shrink-0 cursor-pointer border transition-transform duration-150 active:scale-95 ${
        active
          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border-indigo-400/80 ring-2 ring-indigo-500/35'
          : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
      } ${className}`}
    >
      <span className="inline-flex items-center justify-center" aria-hidden="true">
        {icon}
      </span>
      {hasDot && (
        <span
          data-testid="toolbar-filter-dot"
          aria-hidden="true"
          className="absolute top-2 right-2 w-2 h-2 rounded-full bg-indigo-600 dark:bg-indigo-400 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </button>
  );
};
