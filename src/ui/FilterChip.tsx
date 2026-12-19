import React, { useEffect, useRef, useState } from 'react';
import { haptics } from '../utils/haptics';
import { useUiMode } from './uiMode';

export type FilterChipTone =
  | 'default'
  | 'cream'
  | 'pink'
  | 'sage'
  | 'butter'
  | 'lavender'
  | 'peach';

const TONE_BG_CLASS: Record<FilterChipTone, string> = {
  default: 'bg-[var(--ui-surface)]',
  cream: 'bg-[var(--ui-cream)]',
  pink: 'bg-[var(--ui-dusty-pink)]',
  sage: 'bg-[var(--ui-sage)]',
  butter: 'bg-[var(--ui-butter)]',
  lavender: 'bg-[var(--ui-lavender)]',
  peach: 'bg-[var(--ui-peach)]',
};

export interface FilterChipProps {
  icon: React.ReactNode;
  label: string;
  count?: number;
  selected: boolean;
  onSelect: () => void;
  tone?: FilterChipTone;
  className?: string;
  id?: string;
}

const LONG_PRESS_MS = 400;

/**
 * Shared icon-only filter chip enforcing UI Layout Rules (HOTFIX 3):
 * - Unselected: icon-only (zero visible text)
 * - Selected: expands to show icon + name + count (opacity fade only, no width/height animation)
 * - Always has aria-label with name and count, >=44px hit area, and haptics.select()
 * - Shows tooltip with name + count on 400ms long-press
 * - Auto-scrolls selected chip into view inside horizontal containers
 */
export const FilterChip: React.FC<FilterChipProps> = ({
  icon,
  label,
  count,
  selected,
  onSelect,
  tone = 'default',
  className = '',
  id,
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [showTooltip, setShowTooltip] = useState(false);

  const ariaLabel = typeof count === 'number' ? `${label} (${count})` : label;

  useEffect(() => {
    if (selected && buttonRef.current && typeof buttonRef.current.scrollIntoView === 'function') {
      buttonRef.current.scrollIntoView({
        behavior: isMinimal ? 'auto' : 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    }
  }, [selected, isMinimal]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const clearLongPress = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handlePointerDown = () => {
    clearLongPress();
    timerRef.current = window.setTimeout(() => {
      setShowTooltip(true);
    }, LONG_PRESS_MS);
  };

  const handlePointerEnd = () => {
    clearLongPress();
    if (showTooltip) {
      window.setTimeout(() => setShowTooltip(false), 1200);
    }
  };

  const handleClick = () => {
    clearLongPress();
    setShowTooltip(false);
    haptics.select();
    onSelect();
  };

  const modeClass = isMinimal ? 'ui-stitch-chip--minimal' : 'ui-stitch-chip--funky';
  const stateClass = selected
    ? 'ui-stitch-chip--active shadow-2xs'
    : `${isMinimal ? 'bg-[var(--ui-surface)]' : TONE_BG_CLASS[tone]} hover:bg-[var(--ui-surface-2)]`;

  return (
    <div className="relative inline-flex shrink-0">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerEnd}
        onBlur={() => setShowTooltip(false)}
        aria-pressed={selected}
        aria-label={ariaLabel}
        title={ariaLabel}
        data-testid="filter-chip"
        data-ui-primitive="filter-chip"
        data-selected={selected ? 'true' : 'false'}
        data-ui-mode={effectiveMode}
        className={`ui-stitch-chip ${modeClass} ${stateClass} inline-flex items-center justify-center min-h-[44px] min-w-[44px] ${
          selected ? 'px-3 gap-1.5' : 'w-11 px-0'
        } text-[12px] font-bold leading-none whitespace-nowrap cursor-pointer shrink-0 select-none active:scale-95 transition-transform duration-150 ${className}`}
      >
        <span className="inline-flex items-center justify-center shrink-0" aria-hidden="true">
          {icon}
        </span>
        {selected && (
          <span
            className="inline-flex items-center gap-1 transition-opacity duration-150 opacity-100"
            data-testid="filter-chip-label"
          >
            <span>{label}</span>
            {typeof count === 'number' && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold tabular-nums leading-none bg-white/25 text-white">
                {count}
              </span>
            )}
          </span>
        )}
      </button>

      {showTooltip && (
        <div
          role="tooltip"
          data-testid="filter-chip-tooltip"
          className="absolute left-1/2 -translate-x-1/2 -top-8 z-50 px-2 py-1 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-slate-900 text-[11px] font-bold whitespace-nowrap shadow-md pointer-events-none"
        >
          {ariaLabel}
        </div>
      )}
    </div>
  );
};
