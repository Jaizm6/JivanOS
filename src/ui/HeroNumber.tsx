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
  /** Defaults to true per UI Layout Rules (~28px number, 11px uppercase label). */
  compact?: boolean;
  /** Optional inline layout placing the uppercase label beside the number on the same baseline block. */
  inlineLabel?: boolean;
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
  compact = true,
  inlineLabel = false,
  className = '',
}) => {
  const { effectiveMode, isMinimal } = useUiMode();

  const labelEl = (
    <span
      className={`text-[11px] font-extrabold uppercase text-[var(--ui-muted)] leading-none whitespace-nowrap ${
        isMinimal ? 'tracking-wider' : 'tracking-[0.08em]'
      }`}
    >
      {label}
    </span>
  );

  const valueEl = (
    <CountUp
      value={value}
      decimals={decimals}
      prefix={prefix}
      suffix={suffix}
      durationMs={durationMs}
      formatter={formatter}
      className={
        compact
          ? 'text-[28px] font-black leading-none tracking-[-0.03em] tabular-nums text-[var(--ui-ink)]'
          : 'ui-hero-display text-[var(--ui-ink)]'
      }
    />
  );

  return (
    <div
      data-ui-primitive="hero-number"
      data-ui-variant={compact ? 'compact' : 'large'}
      data-ui-mode={effectiveMode}
      className={`flex flex-col gap-0.5 ${ALIGN_CLASS_MAP[align]} ${className}`}
    >
      {inlineLabel ? (
        <div className="flex items-baseline gap-2 flex-wrap min-w-0">
          {valueEl}
          {labelEl}
        </div>
      ) : (
        <>
          {labelEl}
          {valueEl}
        </>
      )}
      {sublabel && (
        <span className="text-[12px] font-medium text-[var(--ui-muted)] leading-tight">
          {sublabel}
        </span>
      )}
    </div>
  );
};
