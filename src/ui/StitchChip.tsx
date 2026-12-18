import React from 'react';
import { useUiMode } from './uiMode';

export type StitchChipTone =
  | 'default'
  | 'cream'
  | 'pink'
  | 'sage'
  | 'butter'
  | 'lavender'
  | 'peach';

const TONE_CLASS_MAP: Record<StitchChipTone, string> = {
  default: 'bg-[var(--ui-surface)] text-[var(--ui-ink)]',
  cream: 'bg-[var(--ui-cream)] text-[var(--ui-ink)]',
  pink: 'bg-[var(--ui-dusty-pink)] text-[var(--ui-ink)]',
  sage: 'bg-[var(--ui-sage)] text-[var(--ui-ink)]',
  butter: 'bg-[var(--ui-butter)] text-[var(--ui-ink)]',
  lavender: 'bg-[var(--ui-lavender)] text-[var(--ui-ink)]',
  peach: 'bg-[var(--ui-peach)] text-[var(--ui-ink)]',
};

export interface StitchChipProps {
  children: React.ReactNode;
  active?: boolean;
  tone?: StitchChipTone;
  icon?: React.ReactNode;
  count?: number;
  size?: 'sm' | 'md';
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
  id?: string;
  type?: 'button' | 'submit' | 'reset';
}

export const StitchChip: React.FC<StitchChipProps> = ({
  children,
  active = false,
  tone = 'default',
  icon,
  count,
  size = 'sm',
  onClick,
  disabled = false,
  className = '',
  ariaLabel,
  title,
  id,
  type = 'button',
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const modeClass = isMinimal ? 'ui-stitch-chip--minimal' : 'ui-stitch-chip--funky';
  const sizeClass =
    size === 'md'
      ? 'min-h-[40px] px-3.5 py-2 text-xs gap-1.5'
      : 'px-3 py-1.5 text-[11px] gap-1.5';
  const stateClass = active ? 'ui-stitch-chip--active' : TONE_CLASS_MAP[tone];
  const baseClass = `ui-stitch-chip ${modeClass} ${stateClass} ${sizeClass} inline-flex items-center justify-center rounded-full font-bold whitespace-nowrap shrink-0 transition-colors ${className}`;

  const content = (
    <>
      {icon && <span className="shrink-0 inline-flex items-center">{icon}</span>}
      <span>{children}</span>
      {typeof count === 'number' && (
        <span
          className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold tabular-nums leading-none ${
            active
              ? 'bg-white/25 text-current'
              : 'bg-[var(--ui-surface-2)] text-[var(--ui-muted)]'
          }`}
        >
          {count}
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        id={id}
        type={type}
        onClick={onClick}
        disabled={disabled}
        aria-pressed={active}
        aria-label={ariaLabel}
        title={title}
        data-ui-primitive="stitch-chip"
        data-ui-mode={effectiveMode}
        data-active={active ? 'true' : 'false'}
        className={`${baseClass} cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      id={id}
      aria-label={ariaLabel}
      title={title}
      data-ui-primitive="stitch-chip"
      data-ui-mode={effectiveMode}
      data-active={active ? 'true' : 'false'}
      className={baseClass}
    >
      {content}
    </span>
  );
};
