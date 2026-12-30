import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ANALOG_CLOCK_GEOMETRY,
  ANALOG_NUMERALS,
  ANALOG_TICKS,
  CLOCK_CARD_HEIGHT,
  CLOCK_CARD_RADIUS,
  CLOCK_CARD_WIDTH,
  CLOCK_COLORS,
  CLOCK_FONT_FAMILY,
  DIGITAL_CLOCK_GEOMETRY,
  SQUIRCLE_PATH_D,
  WEEK_START,
  WEEK_STRIP_GEOMETRY,
  buildClockWeekStrip,
  computeClockHandAngles,
  formatClockAriaLabel,
  formatDateRowParts,
  formatIsoDateLocal,
  getClockMinuteKey,
  getMsUntilNextLocalMidnight,
} from './clockCardConstants';

export interface ClockCardProps {
  now?: Date;
  className?: string;
}

export const ClockCard: React.FC<ClockCardProps> = React.memo(({ now: injectedNow, className }) => {
  const [internalNow, setInternalNow] = useState<Date>(() => new Date());
  const isControlled = injectedNow !== undefined;
  const activeNow = injectedNow ?? internalNow;

  // 1s aligned tick + local midnight timer + foreground resume sync (uncontrolled mode only)
  useEffect(() => {
    if (isControlled) return;

    let tickTimeoutId: number | undefined;
    let tickIntervalId: number | undefined;
    let midnightTimeoutId: number | undefined;

    const clearTimers = () => {
      if (tickTimeoutId !== undefined) {
        window.clearTimeout(tickTimeoutId);
        tickTimeoutId = undefined;
      }
      if (tickIntervalId !== undefined) {
        window.clearInterval(tickIntervalId);
        tickIntervalId = undefined;
      }
      if (midnightTimeoutId !== undefined) {
        window.clearTimeout(midnightTimeoutId);
        midnightTimeoutId = undefined;
      }
    };

    const scheduleMidnight = (refDate: Date) => {
      if (midnightTimeoutId !== undefined) {
        window.clearTimeout(midnightTimeoutId);
      }
      const ms = getMsUntilNextLocalMidnight(refDate);
      midnightTimeoutId = window.setTimeout(() => {
        const next = new Date();
        setInternalNow(next);
        scheduleMidnight(next);
      }, ms);
    };

    const startTimers = () => {
      clearTimers();
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const msUntilNextSecond = 1000 - (Date.now() % 1000);
      const isInteractionBusy = () =>
        Date.now() < ((globalThis as { __jivanosInteractionUntil?: number }).__jivanosInteractionUntil ?? 0);
      tickTimeoutId = window.setTimeout(() => {
        tickTimeoutId = undefined;
        if (!isInteractionBusy()) setInternalNow(new Date());
        tickIntervalId = window.setInterval(() => {
          if (!isInteractionBusy()) setInternalNow(new Date());
        }, 1000);
      }, msUntilNextSecond);
      scheduleMidnight(new Date());
    };

    const syncNow = () => {
      const current = new Date();
      setInternalNow(current);
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        startTimers();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearTimers();
      } else {
        syncNow();
      }
    };

    startTimers();

    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearTimers();
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isControlled]);

  const todayIso = formatIsoDateLocal(activeNow);
  const minuteKey = getClockMinuteKey(activeNow);

  const ariaLabelRef = useRef<{ key: string; label: string } | null>(null);
  if (!ariaLabelRef.current || ariaLabelRef.current.key !== minuteKey) {
    ariaLabelRef.current = {
      key: minuteKey,
      label: formatClockAriaLabel(activeNow),
    };
  }
  const ariaLabel = ariaLabelRef.current.label;

  const weekStrip = useMemo(() => {
    const [y, m, d] = todayIso.split('-').map(Number);
    return buildClockWeekStrip(new Date(y, m - 1, d), WEEK_START);
  }, [todayIso]);

  const clock = useMemo(() => {
    const hours24 = activeNow.getHours();
    const rawMinutes = activeNow.getMinutes();
    const rawSeconds = activeNow.getSeconds();
    const displayHours = hours24 % 12 || 12;
    const angles = computeClockHandAngles(hours24, rawMinutes, rawSeconds);
    const dateRow = formatDateRowParts(activeNow);

    return {
      hours: String(displayHours).padStart(2, '0'),
      minutes: String(rawMinutes).padStart(2, '0'),
      seconds: String(rawSeconds).padStart(2, '0'),
      ampm: hours24 >= 12 ? 'PM' : 'AM',
      dateRow,
      ...angles,
    };
  }, [activeNow]);

  const a = ANALOG_CLOCK_GEOMETRY;
  const d = DIGITAL_CLOCK_GEOMETRY;
  const wrapperClassName = className ? `block w-full ${className}` : 'block w-full';

  return (
    <div
      data-clock-card="final"
      className={wrapperClassName}
      style={{ lineHeight: 0, userSelect: 'none' }}
    >
      <svg
        viewBox={`0 0 ${CLOCK_CARD_WIDTH} ${CLOCK_CARD_HEIGHT}`}
        width="100%"
        className="block w-full h-auto aspect-[400/170]"
        role="img"
        aria-label={ariaLabel}
      >
        {/* Card Surface: 400x170, radius 22, always white fill, 1px border #C9CFDD */}
        <rect
          data-clock-part="card-bg"
          x="0.5"
          y="0.5"
          width={CLOCK_CARD_WIDTH - 1}
          height={CLOCK_CARD_HEIGHT - 1}
          rx={CLOCK_CARD_RADIUS}
          fill={CLOCK_COLORS.CARD_BG}
          stroke={CLOCK_COLORS.CARD_BORDER}
          strokeWidth="1"
        />

        {/* LEFT: 145x145 Squircle Analog Clock centered at (85, 85) */}
        <g aria-hidden="true" data-clock-part="analog">
          <path
            data-clock-part="squircle"
            d={SQUIRCLE_PATH_D}
            fill={CLOCK_COLORS.FACE}
            stroke={CLOCK_COLORS.NAVY}
            strokeWidth={a.rimWidth}
            strokeLinejoin="round"
          />

          {/* 60 Equal-Arc-Length Ticks pointing inward along curve normal */}
          {ANALOG_TICKS.map(tick => (
            <line
              key={tick.index}
              data-clock-tick={tick.index}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={tick.color}
              strokeWidth={tick.width}
              strokeLinecap="round"
            />
          ))}

          {/* 12 Numerals on |x|^4 + |y|^4 = 50^4 at k/12 arc-length fractions */}
          {ANALOG_NUMERALS.map(item => (
            <text
              key={item.num}
              data-clock-numeral={item.num}
              x={item.x}
              y={item.y}
              fill={item.color}
              fontFamily={CLOCK_FONT_FAMILY}
              fontSize={a.numeralFontSize}
              fontWeight={a.numeralFontWeight}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {item.num}
            </text>
          ))}

          {/* Hands drawn above numerals, pivot at (85, 85) */}
          <g transform={`translate(${a.cx}, ${a.cy})`}>
            <polygon
              data-clock-hand="hour"
              points={a.hourHandPoints}
              fill={CLOCK_COLORS.RED}
              stroke={CLOCK_COLORS.FACE}
              strokeWidth={a.handStrokeWidth}
              strokeLinejoin="round"
              transform={`rotate(${clock.hourAngle})`}
            />
            <polygon
              data-clock-hand="minute"
              points={a.minuteHandPoints}
              fill={CLOCK_COLORS.NAVY}
              stroke={CLOCK_COLORS.FACE}
              strokeWidth={a.handStrokeWidth}
              strokeLinejoin="round"
              transform={`rotate(${clock.minuteAngle})`}
            />
          </g>

          <line
            data-clock-hand="second"
            x1={a.cx}
            y1={a.cy + a.secondHandY1}
            x2={a.cx}
            y2={a.cy + a.secondHandY2}
            stroke={CLOCK_COLORS.GREEN}
            strokeWidth={a.secondHandWidth}
            strokeLinecap="round"
            transform={`rotate(${clock.secondAngle} ${a.cx} ${a.cy})`}
          />

          {/* Centre Cap: NAVY r=6 with white dot r=2.4 */}
          <circle
            data-clock-part="center-cap"
            cx={a.cx}
            cy={a.cy}
            r={a.capOuterRadius}
            fill={CLOCK_COLORS.NAVY}
          />
          <circle
            data-clock-part="center-dot"
            cx={a.cx}
            cy={a.cy}
            r={a.capInnerRadius}
            fill={CLOCK_COLORS.WHITE}
          />
        </g>

        {/* Vertical 2px solid DIVIDER at x=171, y=17..153 */}
        <line
          data-clock-part="vertical-divider"
          x1={a.dividerX}
          y1={a.dividerY1}
          x2={a.dividerX}
          y2={a.dividerY2}
          stroke={CLOCK_COLORS.DIVIDER}
          strokeWidth={a.dividerWidth}
          aria-hidden="true"
        />

        {/* RIGHT: Digital Time Block (solid fills only, zero ghost/unlit segments) */}
        <g data-clock-part="digital-row" aria-label="Digital time">
          <text
            data-clock-part="hours"
            x={d.hoursX}
            y={d.mainBaselineY}
            fill={CLOCK_COLORS.RED}
            fontFamily={CLOCK_FONT_FAMILY}
            fontSize={d.mainFontSize}
            fontWeight={700}
            textLength={d.hoursWidth}
            lengthAdjust="spacingAndGlyphs"
          >
            {clock.hours}
          </text>

          {/* Colon: two NAVY circles r=3.8 at x=260, y=34 and y=54 */}
          <circle
            data-clock-part="colon-dot"
            cx={d.colonX}
            cy={d.colonY1}
            r={d.colonRadius}
            fill={CLOCK_COLORS.NAVY}
            aria-hidden="true"
          />
          <circle
            data-clock-part="colon-dot"
            cx={d.colonX}
            cy={d.colonY2}
            r={d.colonRadius}
            fill={CLOCK_COLORS.NAVY}
            aria-hidden="true"
          />

          <text
            data-clock-part="minutes"
            x={d.minutesX}
            y={d.mainBaselineY}
            fill={CLOCK_COLORS.NAVY}
            fontFamily={CLOCK_FONT_FAMILY}
            fontSize={d.mainFontSize}
            fontWeight={700}
            textLength={d.minutesWidth}
            lengthAdjust="spacingAndGlyphs"
          >
            {clock.minutes}
          </text>

          {/* AM/PM Pill ABOVE seconds at x=344, y=14, 39x19 */}
          <g data-clock-part="ampm-pill">
            <rect
              data-clock-part="ampm-pill-rect"
              x={d.ampmPillX}
              y={d.ampmPillY}
              width={d.ampmPillWidth}
              height={d.ampmPillHeight}
              rx={d.ampmPillRadius}
              fill={CLOCK_COLORS.GREEN_TINT}
              stroke={CLOCK_COLORS.GREEN_BORDER}
              strokeWidth={d.ampmPillBorderWidth}
            />
            <text
              data-clock-part="ampm"
              x={d.ampmTextCenterX}
              y={d.ampmTextCenterY}
              fill={CLOCK_COLORS.GREEN}
              fontFamily={CLOCK_FONT_FAMILY}
              fontSize={d.ampmFontSize}
              fontWeight={700}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {clock.ampm}
            </text>
          </g>

          {/* Seconds bottom-aligned at y=74 */}
          <text
            data-clock-part="seconds"
            x={d.secondsX}
            y={d.secondsBaselineY}
            fill={CLOCK_COLORS.GREEN}
            fontFamily={CLOCK_FONT_FAMILY}
            fontSize={d.secondsFontSize}
            fontWeight={700}
            textLength={d.secondsWidth}
            lengthAdjust="spacingAndGlyphs"
          >
            {clock.seconds}
          </text>
        </g>

        {/* Horizontal 3px solid round-cap DIVIDER at y=86 from x=183.5 to x=381.5 */}
        <line
          data-clock-part="date-divider"
          x1={d.dateDividerX1}
          y1={d.dateDividerY}
          x2={d.dateDividerX2}
          y2={d.dateDividerY}
          stroke={CLOCK_COLORS.DIVIDER}
          strokeWidth={d.dateDividerWidth}
          strokeLinecap="round"
          aria-hidden="true"
        />

        {/* Date Row: baseline y=111, weight 800, 16px, textLength=201, lengthAdjust="spacing" */}
        <text
          data-clock-part="date-row"
          aria-label="Current date"
          x={d.contentStartX}
          y={d.dateBaselineY}
          fill={CLOCK_COLORS.NAVY}
          fontFamily={CLOCK_FONT_FAMILY}
          fontSize={d.dateFontSize}
          fontWeight={d.dateFontWeight}
          textLength={d.dateTextLength}
          lengthAdjust="spacing"
        >
          <tspan data-clock-part="date-day" fill={CLOCK_COLORS.RED}>
            {clock.dateRow.weekday}
          </tspan>
          <tspan data-clock-part="date-middle" fill={CLOCK_COLORS.NAVY}>
            {clock.dateRow.middle}
          </tspan>
          <tspan data-clock-part="date-year" fill={CLOCK_COLORS.GREEN}>
            {clock.dateRow.year}
          </tspan>
        </text>

        {/* Week Strip: Sunday-first; today=solid GREEN (or solid RED on Sunday) */}
        <g data-clock-part="week-strip" aria-label="Current week">
          {weekStrip.map((day, idx) => {
            const colX = WEEK_STRIP_GEOMETRY.colCenters[idx];
            return (
              <g key={day.isoDate} data-week-col={idx} data-date-iso={day.isoDate}>
                <text
                  data-week-letter={idx}
                  x={colX}
                  y={WEEK_STRIP_GEOMETRY.letterY}
                  fill={day.letterColor}
                  fontFamily={CLOCK_FONT_FAMILY}
                  fontSize={WEEK_STRIP_GEOMETRY.letterFontSize}
                  fontWeight={700}
                  textAnchor="middle"
                >
                  {day.letter}
                </text>
                <circle
                  data-week-chip-circle={idx}
                  cx={colX}
                  cy={WEEK_STRIP_GEOMETRY.chipCenterY}
                  r={WEEK_STRIP_GEOMETRY.chipRadius}
                  fill={day.chipFill}
                />
                <text
                  data-week-chip-text={idx}
                  x={colX}
                  y={WEEK_STRIP_GEOMETRY.chipCenterY}
                  fill={day.chipTextColor}
                  fontFamily={CLOCK_FONT_FAMILY}
                  fontSize={WEEK_STRIP_GEOMETRY.chipFontSize}
                  fontWeight={700}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {day.dayNumber}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
});

ClockCard.displayName = 'ClockCard';
