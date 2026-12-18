import React from 'react';
import { useUiMode } from './uiMode';

export type SoftCardTone =
  | 'default'
  | 'cream'
  | 'pink'
  | 'sage'
  | 'butter'
  | 'lavender'
  | 'peach';

const TONE_BG_CLASS: Record<SoftCardTone, string> = {
  default: 'bg-[var(--ui-surface)]',
  cream: 'bg-[var(--ui-cream)]',
  pink: 'bg-[var(--ui-dusty-pink)]',
  sage: 'bg-[var(--ui-sage)]',
  butter: 'bg-[var(--ui-butter)]',
  lavender: 'bg-[var(--ui-lavender)]',
  peach: 'bg-[var(--ui-peach)]',
};

export interface SoftCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: SoftCardTone;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

const PADDING_CLASS = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
} as const;

export const SoftCard: React.FC<SoftCardProps> = ({
  tone = 'default',
  padding = 'md',
  children,
  className = '',
  ...rest
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const modeClass = isMinimal ? 'ui-soft-card--minimal' : 'ui-soft-card--funky';
  const resolvedTone = isMinimal ? 'bg-[var(--ui-surface)]' : TONE_BG_CLASS[tone];

  return (
    <div
      data-ui-primitive="soft-card"
      data-tone={tone}
      data-ui-mode={effectiveMode}
      className={`ui-soft-card ${modeClass} ${resolvedTone} ${PADDING_CLASS[padding]} rounded-[24px] ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};
