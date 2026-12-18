import React from 'react';
import { useUiMode } from './uiMode';

export interface DashedDividerProps {
  className?: string;
  label?: string;
}

export const DashedDivider: React.FC<DashedDividerProps> = ({
  className = '',
  label,
}) => {
  const { effectiveMode, isMinimal } = useUiMode();
  const modeClass = isMinimal ? 'ui-dashed-divider--minimal' : 'ui-dashed-divider--funky';

  if (label) {
    return (
      <div
        role="separator"
        aria-label={label}
        data-ui-primitive="dashed-divider"
        data-ui-mode={effectiveMode}
        className={`flex items-center gap-2.5 w-full ${className}`}
      >
        <hr className={`ui-dashed-divider ${modeClass} flex-1`} />
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--ui-muted)] shrink-0">
          {label}
        </span>
        <hr className={`ui-dashed-divider ${modeClass} flex-1`} />
      </div>
    );
  }

  return (
    <hr
      role="separator"
      data-ui-primitive="dashed-divider"
      data-ui-mode={effectiveMode}
      className={`ui-dashed-divider ${modeClass} ${className}`}
    />
  );
};
