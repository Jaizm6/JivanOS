import React from 'react';
import { CountUp } from './MotionPrimitives';
import { useUiMode } from './uiMode';

export interface HeroNumberProps {
  label: string;
  value: number;
  sublabel?: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  durationMs?: number;
  formatter?: (val: number) => string;
  align?: 'left' | 'center' | 'right';
  className?: string;
}

const ALIGN_CLASS_MAP = {
  left: 'items-start text-left',
  center: 'items-center text-center',
  right: 'items-end text-right',
} as const;

export const HeroNumber: React.FC<HeroNumberProps> = ({
  label,
  value,
  sublabel,
  prefix = '',
  suffix = '',
  decimals = 0,
  durationMs,
  formatter,
  align = 'left',
  className = '',
}) => {
  const { effectiveMode, isMinimal } = useUiMode();

  return (
    <div
      data-ui-primitive="hero-number"
      data-ui-mode={effectiveMode}
      className={`flex flex-col gap-0.5 ${ALIGN_CLASS_MAP[align]} ${className}`}
    >
      <span
        className={`text-[11px] font-extrabold uppercase tracking-wider text-[var(--ui-muted)] ${
          isMinimal ? '' : 'tracking-[0.08em]'
        }`}
      >
        {label}
      </span>
      <CountUp
        value={value}
        decimals={decimals}
        prefix={prefix}
        suffix={suffix}
        durationMs={durationMs}
        formatter={formatter}
        className="ui-hero-display text-[var(--ui-ink)]"
      />
      {sublabel && (
        <span className="text-xs font-medium text-[var(--ui-muted)] leading-snug">
          {sublabel}
        </span>
      )}
    </div>
  );
};
