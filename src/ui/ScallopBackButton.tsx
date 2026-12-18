import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { useUiMode } from './uiMode';

const SCALLOP_PATH =
  'M24 2C26.7 2 28.4 4.1 31 4.8C33.6 5.5 36.2 4.1 38.5 5.4C40.8 6.8 41.2 9.5 43.1 11.4C45 13.3 47.7 13.7 49.1 16C50.4 18.3 49 20.9 49.7 23.5C50.4 26.1 48 28.2 47.3 30.8C46.6 33.4 47.5 36.1 46 38.2C44.5 40.3 41.7 40.6 39.7 42.3C37.7 44 37.2 46.8 34.8 47.9C32.4 49 29.8 47.4 27.2 47.7C24.6 48 22.3 49.9 19.7 49.5C17.1 49.1 15.6 46.8 13.2 45.8C10.8 44.8 8.1 45.7 6.1 44C4.1 42.3 4.1 39.5 2.7 37.3C1.3 35.1 -0.6 33.1 0.1 30.5C0.8 27.9 2.9 26.2 3.2 23.5C3.5 20.8 1.7 18.6 2.8 16.2C3.9 13.8 6.6 13.3 8.4 11.4C10.2 9.5 10.6 6.8 12.9 5.5C15.2 4.2 17.8 5.5 20.4 4.8C22.2 4.3 22.3 2 24 2Z';

export interface ScallopBackButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  title?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
}

export const ScallopBackButton: React.FC<ScallopBackButtonProps> = ({
  onClick,
  ariaLabel = 'Back',
  title = 'Back',
  id,
  className = '',
  disabled = false,
}) => {
  const { effectiveMode, isMinimal } = useUiMode();

  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      data-ui-primitive="scallop-back-button"
      data-ui-mode={effectiveMode}
      className={`ui-scallop-btn relative inline-flex items-center justify-center w-12 h-12 min-w-[48px] min-h-[48px] shrink-0 touch-manipulation cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        isMinimal
          ? 'rounded-2xl bg-[var(--ui-surface)] border border-[var(--ui-divider-dash)]'
          : 'active:scale-[0.95] transition-transform'
      } ${className}`}
    >
      {!isMinimal && (
        <svg
          viewBox="0 0 50 51"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <path
            d={SCALLOP_PATH}
            fill="var(--ui-lavender)"
            stroke="var(--ui-stitch-border-strong)"
            strokeWidth="1.5"
            strokeDasharray="3 2.5"
          />
        </svg>
      )}
      <ChevronLeft className="relative z-[1] w-5 h-5 stroke-[2.5] text-[var(--ui-ink)]" />
    </button>
  );
};
