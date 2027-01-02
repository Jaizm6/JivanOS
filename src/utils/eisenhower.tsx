import React from 'react';
import { Ban } from 'lucide-react';
import { Priority, EisenhowerQuadrant } from '../types';
import { HighPriorityIcon, MediumPriorityIcon, LowPriorityIcon } from '../components/common/PriorityIcon';
import { LEVEL_META } from '../ui/levelScale';

export interface EisenhowerConfig {
  priority: Priority;
  quadrant: EisenhowerQuadrant;
  label: string;
  shortLabel: string;
  formula: string; // e.g., "Urgent + Important"
  actionDescription: string;
  urgency: boolean;
  importance: boolean;
  color: string; // hex
  badgeClass: string;
  cardBorderClass: string;
  indicatorClass: string;
  iconColorClass: string;
  buttonClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export const EISENHOWER_MATRIX: Record<string, EisenhowerConfig> = {
  high: {
    priority: 'high',
    quadrant: 'urgent_important',
    label: LEVEL_META.P1.longLabel,
    shortLabel: LEVEL_META.P1.shortLabel,
    formula: `${LEVEL_META.P1.longLabel} Priority`,
    actionDescription: 'Urgent, pressing tasks, hard deadlines',
    urgency: true,
    importance: true,
    color: LEVEL_META.P1.light.dot,
    badgeClass: 'bg-[var(--level-1-tint)] text-[var(--level-1-ink)] border-[var(--level-1-border)]',
    cardBorderClass: 'border-[var(--level-1-border)]',
    indicatorClass: 'bg-[var(--level-1-dot)]',
    iconColorClass: 'text-[var(--level-1-ink)]',
    buttonClass: 'bg-[var(--level-1-tint)] text-[var(--level-1-ink)] border-[var(--level-1-border)]',
    Icon: HighPriorityIcon,
  },
  medium: {
    priority: 'medium',
    quadrant: 'not_urgent_important',
    label: LEVEL_META.P2.longLabel,
    shortLabel: LEVEL_META.P2.shortLabel,
    formula: `${LEVEL_META.P2.longLabel} Priority`,
    actionDescription: 'Strategy, planning, important work',
    urgency: false,
    importance: true,
    color: LEVEL_META.P2.light.dot,
    badgeClass: 'bg-[var(--level-2-tint)] text-[var(--level-2-ink)] border-[var(--level-2-border)]',
    cardBorderClass: 'border-[var(--level-2-border)]',
    indicatorClass: 'bg-[var(--level-2-dot)]',
    iconColorClass: 'text-[var(--level-2-ink)]',
    buttonClass: 'bg-[var(--level-2-tint)] text-[var(--level-2-ink)] border-[var(--level-2-border)]',
    Icon: MediumPriorityIcon,
  },
  low: {
    priority: 'low',
    quadrant: 'not_urgent_not_important',
    label: LEVEL_META.P3.longLabel,
    shortLabel: LEVEL_META.P3.shortLabel,
    formula: `${LEVEL_META.P3.longLabel} Priority`,
    actionDescription: 'Routine, flexible, minor tasks',
    urgency: false,
    importance: false,
    color: LEVEL_META.P3.light.dot,
    badgeClass: 'bg-[var(--level-3-tint)] text-[var(--level-3-ink)] border-[var(--level-3-border)]',
    cardBorderClass: 'border-[var(--level-3-border)]',
    indicatorClass: 'bg-[var(--level-3-dot)]',
    iconColorClass: 'text-[var(--level-3-ink)]',
    buttonClass: 'bg-[var(--level-3-tint)] text-[var(--level-3-ink)] border-[var(--level-3-border)]',
    Icon: LowPriorityIcon,
  },
  P1: {
    priority: 'high',
    quadrant: 'urgent_important',
    label: LEVEL_META.P1.longLabel,
    shortLabel: LEVEL_META.P1.shortLabel,
    formula: `${LEVEL_META.P1.longLabel} Priority`,
    actionDescription: 'Urgent, pressing tasks, hard deadlines',
    urgency: true,
    importance: true,
    color: LEVEL_META.P1.light.dot,
    badgeClass: 'bg-[var(--level-1-tint)] text-[var(--level-1-ink)] border-[var(--level-1-border)]',
    cardBorderClass: 'border-[var(--level-1-border)]',
    indicatorClass: 'bg-[var(--level-1-dot)]',
    iconColorClass: 'text-[var(--level-1-ink)]',
    buttonClass: 'bg-[var(--level-1-tint)] text-[var(--level-1-ink)] border-[var(--level-1-border)]',
    Icon: HighPriorityIcon,
  },
  P2: {
    priority: 'medium',
    quadrant: 'not_urgent_important',
    label: LEVEL_META.P2.longLabel,
    shortLabel: LEVEL_META.P2.shortLabel,
    formula: `${LEVEL_META.P2.longLabel} Priority`,
    actionDescription: 'Strategy, deep work, planning',
    urgency: false,
    importance: true,
    color: LEVEL_META.P2.light.dot,
    badgeClass: 'bg-[var(--level-2-tint)] text-[var(--level-2-ink)] border-[var(--level-2-border)]',
    cardBorderClass: 'border-[var(--level-2-border)]',
    indicatorClass: 'bg-[var(--level-2-dot)]',
    iconColorClass: 'text-[var(--level-2-ink)]',
    buttonClass: 'bg-[var(--level-2-tint)] text-[var(--level-2-ink)] border-[var(--level-2-border)]',
    Icon: MediumPriorityIcon,
  },
  P3: {
    priority: 'low',
    quadrant: 'urgent_not_important',
    label: LEVEL_META.P3.longLabel,
    shortLabel: LEVEL_META.P3.shortLabel,
    formula: `${LEVEL_META.P3.eisenhowerWord} · Delegate`,
    actionDescription: 'Requests, chores, assignments',
    urgency: true,
    importance: false,
    color: LEVEL_META.P3.light.dot,
    badgeClass: 'bg-[var(--level-3-tint)] text-[var(--level-3-ink)] border-[var(--level-3-border)]',
    cardBorderClass: 'border-[var(--level-3-border)]',
    indicatorClass: 'bg-[var(--level-3-dot)]',
    iconColorClass: 'text-[var(--level-3-ink)]',
    buttonClass: 'bg-[var(--level-3-tint)] text-[var(--level-3-ink)] border-[var(--level-3-border)]',
    Icon: LowPriorityIcon,
  },
  P4: {
    priority: 'low',
    quadrant: 'not_urgent_not_important',
    label: LEVEL_META.P4.longLabel,
    shortLabel: LEVEL_META.P4.shortLabel,
    formula: `${LEVEL_META.P4.longLabel} Priority`,
    actionDescription: 'Low-value noise, dismiss',
    urgency: false,
    importance: false,
    color: LEVEL_META.P4.light.dot,
    badgeClass: 'bg-[var(--level-4-tint)] text-[var(--level-4-ink)] border-[var(--level-4-border)]',
    cardBorderClass: 'border-[var(--level-4-border)]',
    indicatorClass: 'bg-[var(--level-4-dot)]',
    iconColorClass: 'text-[var(--level-4-ink)]',
    buttonClass: 'bg-[var(--level-4-tint)] text-[var(--level-4-ink)] border-[var(--level-4-border)]',
    Icon: LowPriorityIcon,
  },
};

export const QUADRANT_TO_PRIORITY: Record<EisenhowerQuadrant, Priority> = {
  urgent_important: 'high',
  not_urgent_important: 'medium',
  urgent_not_important: 'low',
  not_urgent_not_important: 'low',
  neither: 'low',
};

export function getEisenhowerMeta(key?: Priority | EisenhowerQuadrant | string): EisenhowerConfig {
  if (!key) return EISENHOWER_MATRIX.high;
  const k = key.toLowerCase();
  if (k === 'high' || k === 'p1' || k === 'urgent_important') return EISENHOWER_MATRIX.high;
  if (k === 'medium' || k === 'p2' || k === 'not_urgent_important') return EISENHOWER_MATRIX.medium;
  if (k === 'low' || k === 'p3' || k === 'p4' || k === 'urgent_not_important' || k === 'not_urgent_not_important' || k === 'neither') return EISENHOWER_MATRIX.low;
  return EISENHOWER_MATRIX.high;
}

export function cycleEisenhower(currentPriority: Priority | string): {
  nextPriority: Priority;
  nextQuadrant: EisenhowerQuadrant;
  meta: EisenhowerConfig;
} {
  const cycleOrder: Record<string, Priority> = {
    high: 'medium',
    medium: 'low',
    low: 'high',
    p1: 'medium',
    p2: 'low',
    p3: 'high',
    p4: 'high',
    P1: 'medium',
    P2: 'low',
    P3: 'high',
    P4: 'high',
  };
  const key = (currentPriority || 'medium').toLowerCase();
  const nextP = cycleOrder[key] || 'high';
  const meta = EISENHOWER_MATRIX[nextP] || EISENHOWER_MATRIX.high;
  return {
    nextPriority: nextP,
    nextQuadrant: meta.quadrant,
    meta,
  };
}

/**
 * Eisenhower Badge / Button Component
 */
export const EisenhowerBadge: React.FC<{
  priority?: Priority;
  quadrant?: EisenhowerQuadrant;
  showFormula?: boolean;
  isInteractive?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  size?: 'sm' | 'md';
  className?: string;
}> = ({
  priority,
  quadrant,
  showFormula = false,
  isInteractive = false,
  onClick,
  size = 'sm',
  className = '',
}) => {
  const meta = getEisenhowerMeta(priority || (quadrant ? QUADRANT_TO_PRIORITY[quadrant] : 'P1'));
  const IconComponent = meta.Icon;

  const baseContent = (
    <>
      <IconComponent className={size === 'sm' ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span className="font-bold">{meta.label}</span>
      {showFormula && (
        <span className="text-[9px] opacity-75 font-normal hidden sm:inline">
          ({meta.formula})
        </span>
      )}
    </>
  );

  if (isInteractive) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold transition shadow-2xs cursor-pointer select-none ${meta.buttonClass} ${className}`}
        title={`Eisenhower: ${meta.label} (${meta.formula}) — Click to cycle`}
      >
        {baseContent}
      </button>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${meta.badgeClass} ${className}`}
      title={`${meta.label}: ${meta.formula}`}
    >
      {baseContent}
    </span>
  );
};
