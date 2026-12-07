import React from 'react';

interface SettingsSubpageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  actions?: React.ReactNode;
}

/**
 * Compact Material 3 Expressive single-row header for Settings sub-screens.
 * Back navigation is anchored systematically in the top Navbar next to the drawer button.
 */
export const SettingsSubpageHeader: React.FC<SettingsSubpageHeaderProps> = ({
  title,
  actions,
}) => {
  return (
    <div
      data-inpage-header="true"
      className="flex items-center justify-between gap-2 min-h-[38px] pt-1 pb-0.5 px-1 w-full min-w-0"
    >
      <h1 className="text-[20px] sm:text-[22px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate flex-1 min-w-0">
        {title}
      </h1>

      {actions && (
        <div className="flex items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
};
