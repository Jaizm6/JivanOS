import React from 'react';
import { useUiMode } from './uiMode';

export interface StitchButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
  fullWidth?: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

export const StitchButton: React.FC<StitchButtonProps> = ({
  variant = 'primary',
  fullWidth = false,
  icon,
  children,
  className = '',
  type = 'button',
  disabled,
  ...rest
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const variantClass =
    variant === 'secondary' ? 'ui-stitch-btn--secondary' : 'ui-stitch-btn--primary';
  const modeClass = isMinimal ? 'ui-stitch-btn--minimal' : 'ui-stitch-btn--funky';
  const pressClass = isMinimal || disabled ? '' : 'active:scale-[0.98]';

  return (
    <button
      type={type}
      disabled={disabled}
      data-ui-primitive="stitch-button"
      data-variant={variant}
      data-ui-mode={effectiveMode}
      className={`ui-stitch-btn ${variantClass} ${modeClass} ${pressClass} ${
        fullWidth ? 'w-full' : ''
      } min-h-[48px] px-5 inline-flex items-center justify-center gap-2 text-xs sm:text-[13px] tracking-tight touch-manipulation cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
      {...rest}
    >
      {icon && <span className="shrink-0 inline-flex items-center">{icon}</span>}
      <span>{children}</span>
    </button>
  );
};
