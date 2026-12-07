import React from 'react';
import { ArrowLeft } from 'lucide-react';

export type BackButtonSize = 'sm' | 'md' | 'lg';
export type BackButtonVariant = 'ghost' | 'surface' | 'tonal' | 'custom';

export interface BackButtonProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  ariaLabel?: string;
  title?: string;
  size?: BackButtonSize;
  variant?: BackButtonVariant;
  className?: string;
  style?: React.CSSProperties;
  id?: string;
  iconClassName?: string;
}

const SIZE_CLASSES: Record<BackButtonSize, { button: string; icon: string }> = {
  sm: {
    button: 'w-8 h-8 min-w-[32px] min-h-[32px]',
    icon: 'w-4 h-4 stroke-[2.2]',
  },
  md: {
    button: 'w-9 h-9 min-w-[36px] min-h-[36px]',
    icon: 'w-4.5 h-4.5 stroke-[2.2]',
  },
  lg: {
    button: 'w-10 h-10 min-w-[40px] min-h-[40px]',
    icon: 'w-5 h-5 stroke-[2.1]',
  },
};

const VARIANT_CLASSES: Record<BackButtonVariant, string> = {
  ghost:
    'rounded-full hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-900 dark:text-zinc-100',
  surface:
    'rounded-[12px] bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/90 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 shadow-2xs',
  tonal:
    'rounded-full bg-[#f3f6fc] dark:bg-zinc-900 hover:bg-slate-200/80 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200/70 dark:border-zinc-800',
  custom: 'rounded-full border',
};

/**
 * Standardized icon-only "←" back button used systematically across JivanOS.
 * Renders strictly the ArrowLeft icon with accessible label & tactile press feedback.
 */
export const BackButton: React.FC<BackButtonProps> = ({
  onClick,
  ariaLabel = 'Back',
  title,
  size = 'md',
  variant = 'ghost',
  className = '',
  style,
  id,
  iconClassName = '',
}) => {
  const sizeSpec = SIZE_CLASSES[size];
  const variantClass = VARIANT_CLASSES[variant];

  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      style={style}
      className={`inline-flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer ${sizeSpec.button} ${variantClass} ${className}`.trim()}
    >
      <ArrowLeft className={`${sizeSpec.icon} ${iconClassName}`.trim()} aria-hidden="true" />
    </button>
  );
};
