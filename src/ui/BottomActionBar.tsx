import React from 'react';
import { useUiMode } from './uiMode';

export interface BottomActionBarProps {
  children: React.ReactNode;
  position?: 'sticky' | 'fixed' | 'static';
  className?: string;
  ariaLabel?: string;
}

export const BottomActionBar: React.FC<BottomActionBarProps> = ({
  children,
  position = 'sticky',
  className = '',
  ariaLabel = 'Actions',
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const modeClass = isMinimal
    ? 'ui-bottom-action-bar--minimal'
    : 'ui-bottom-action-bar--funky';
  const positionClass =
    position === 'fixed'
      ? 'fixed inset-x-0 bottom-0 z-40'
      : position === 'sticky'
        ? 'sticky bottom-0 z-30'
        : 'relative';

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      data-ui-primitive="bottom-action-bar"
      data-ui-mode={effectiveMode}
      className={`ui-bottom-action-bar ${modeClass} ${positionClass} w-full px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2.5 ${className}`}
    >
      {children}
    </div>
  );
};
