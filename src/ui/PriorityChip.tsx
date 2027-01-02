import React from 'react';
import { useUiMode } from './uiMode';
import {
  LevelSlot,
  getLevelChipStyle,
  getLevelDotStyle,
  getLevelLabel,
  resolveLevelSlot,
} from './levelScale';

export type PriorityLevel = 'high' | 'medium' | 'low' | 'none';

/**
 * Maps a task's priority or Eisenhower quadrant into the restrained 4-level PriorityChip scale.
 * Kept stable for legacy callers & tests; display labels and colors come from levelScale.ts.
 */
export function mapTaskPriorityLevel(task?: {
  priority?: string | null;
  quadrant?: string | null;
} | null): PriorityLevel {
  if (!task) return 'none';
  const q = (task.quadrant || '').toString().toLowerCase().trim();
  if (q === 'urgent_important' || q === 'urgent-important') return 'high';
  if (q === 'not_urgent_important' || q === 'not-urgent-important') return 'medium';
  if (q === 'urgent_not_important' || q === 'urgent-not-important') return 'low';
  if (
    q === 'not_urgent_not_important' ||
    q === 'not-urgent-not-important' ||
    q === 'neither'
  ) {
    return 'none';
  }
  const p = (task.priority || '').toString().toLowerCase().trim();
  if (p === 'high' || p === 'p1') return 'high';
  if (p === 'medium' || p === 'p2') return 'medium';
  if (p === 'low' || p === 'p3' || p === 'p4') return 'low';
  return 'none';
}

function priorityLevelToSlot(priority: PriorityLevel): LevelSlot {
  if (priority === 'high') return 'P1';
  if (priority === 'medium') return 'P2';
  if (priority === 'low') return 'P3';
  return 'P4';
}

export interface PriorityChipProps {
  priority: PriorityLevel;
  slot?: LevelSlot;
  uiMode?: 'funky' | 'minimal';
  className?: string;
}

const PriorityChipInner: React.FC<{
  priority: PriorityLevel;
  slot?: LevelSlot;
  effectiveMode: 'funky' | 'minimal';
  className?: string;
}> = ({ priority, slot: explicitSlot, effectiveMode, className = '' }) => {
  const isMinimal = effectiveMode === 'minimal';
  const slot = explicitSlot ?? priorityLevelToSlot(priority);
  const label = priority === 'none' && !explicitSlot ? getLevelLabel('P4', 'short') : getLevelLabel(slot, 'short');
  const chipStyle = getLevelChipStyle(slot);
  const dotStyle = getLevelDotStyle(slot);

  return (
    <span
      data-ui-primitive="priority-chip"
      data-priority={priority}
      data-level-slot={slot}
      data-ui-mode={effectiveMode}
      style={chipStyle}
      className={`pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold leading-tight ${
        isMinimal ? 'border border-solid' : 'border border-dashed'
      } shrink-0 whitespace-nowrap ${className}`}
    >
      <span
        aria-hidden="true"
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={dotStyle}
      />
      <span>{label}</span>
    </span>
  );
};

const PriorityChipWithContext: React.FC<{
  priority: PriorityLevel;
  slot?: LevelSlot;
  className?: string;
}> = ({ priority, slot, className }) => {
  const { effectiveMode } = useUiMode();
  return (
    <PriorityChipInner
      priority={priority}
      slot={slot}
      effectiveMode={effectiveMode}
      className={className}
    />
  );
};

export const PriorityChip: React.FC<PriorityChipProps> = ({
  priority,
  slot,
  uiMode,
  className = '',
}) => {
  if (uiMode) {
    return (
      <PriorityChipInner
        priority={priority}
        slot={slot}
        effectiveMode={uiMode}
        className={className}
      />
    );
  }
  return <PriorityChipWithContext priority={priority} slot={slot} className={className} />;
};

export { resolveLevelSlot };
