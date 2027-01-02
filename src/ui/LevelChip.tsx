import React from 'react';
import {
  LevelSlot,
  getLevelChipStyle,
  getLevelDotStyle,
  getLevelLabel,
  getLevelMeta,
  resolveLevelSlot,
} from './levelScale';

export interface LevelChipProps {
  slot?: LevelSlot;
  task?: { priority?: string | null; quadrant?: string | null } | null;
  variant?: 'short' | 'long' | 'eisenhower';
  showDot?: boolean;
  showSubLabel?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  className?: string;
}

/**
 * Shared priority / Eisenhower level chip powered solely by levelScale CSS tokens.
 * Non-interactive chips use pointer-events-none so taps bubble directly to the card dropdown toggle.
 */
export const LevelChip: React.FC<LevelChipProps> = ({
  slot: explicitSlot,
  task,
  variant = 'short',
  showDot = true,
  showSubLabel = false,
  onClick,
  title,
  className = '',
}) => {
  const slot = explicitSlot ?? resolveLevelSlot(task);
  const meta = getLevelMeta(slot);
  const label = getLevelLabel(slot, variant);
  const chipStyle = getLevelChipStyle(slot);
  const dotStyle = getLevelDotStyle(slot);
  const ariaText =
    variant === 'eisenhower'
      ? `Eisenhower: ${meta.eisenhowerWord} (${meta.eisenhowerSubLabel})`
      : `Priority: ${meta.longLabel}`;

  const inner = (
    <>
      {showDot && (
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={dotStyle}
        />
      )}
      <span>{label}</span>
      {showSubLabel && variant === 'eisenhower' && (
        <span className="opacity-75 font-medium">· {meta.eisenhowerSubLabel}</span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        data-ui-primitive="level-chip"
        data-level-slot={slot}
        onClick={(e) => {
          e.stopPropagation();
          onClick(e);
        }}
        title={title || `${ariaText} (Tap to cycle)`}
        aria-label={ariaText}
        style={chipStyle}
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[10.5px] font-bold leading-tight cursor-pointer active:scale-95 transition-transform shrink-0 whitespace-nowrap ${className}`}
      >
        {inner}
      </button>
    );
  }

  return (
    <span
      data-ui-primitive="level-chip"
      data-level-slot={slot}
      aria-label={ariaText}
      title={title}
      style={chipStyle}
      className={`pointer-events-none inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold leading-tight shrink-0 whitespace-nowrap ${className}`}
    >
      {inner}
    </span>
  );
};
