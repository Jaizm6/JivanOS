import React, { useEffect, useMemo, useState } from 'react';
import {
  ANALOG_CLOCK_GEOMETRY,
  ANALOG_NUMERALS,
  ANALOG_TICKS,
  CLOCK_CARD_HEIGHT,
  CLOCK_CARD_RADIUS,
  CLOCK_CARD_WIDTH,
  CLOCK_COLORS,
  CLOCK_FONT_FAMILY,
  CLOCK_FONT_LOAD_SPEC,
  DAY_NAMES_SHORT,
  DIGITAL_CLOCK_GEOMETRY,
  MONTH_NAMES_UPPER,
  SQUIRCLE_PATH_D,
  WEEK_START,
  WEEK_STRIP_GEOMETRY,
  buildClockWeekStrip,
  computeClockHandAngles,
  formatIsoDateLocal,
  getMsUntilNextLocalMidnight,
} from './clockCardConstants';

function isClockFontInitiallyReady(): boolean {
  if (typeof document === 'undefined') return true;
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts || typeof fonts.load !== 'function') return true;
  if (typeof fonts.check === 'function' && fonts.check(CLOCK_FONT_LOAD_SPEC)) {
    return true;
  }
  return false;
}

export const SidebarClockCard: React.FC = React.memo(() => {
  const [fontReady, setFontReady] = useState<boolean>(isClockFontInitiallyReady);
  const [now, setNow] = useState<Date>(() => new Date());

  // Block first paint until locally bundled Roboto Condensed Bold 700 loads
  useEffect(() => {
    if (fontReady) return;
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts || typeof fonts.load !== 'function') {
      setFontReady(true);
      return;
    }

    let cancelled = false;
    fonts
      .load(CLOCK_FONT_LOAD_SPEC)
      .then(() => {
        if (!cancelled) setFontReady(true);
      })
      .catch(() => {
        if (!cancelled) setFontReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [fontReady]);

  // 1s aligned tick + local midnight timer + foreground resume sync (all cleaned up on unmount)
  useEffect(() => {
    let tickTimeoutId: number | undefined;
    let tickIntervalId: number | undefined;
    let midnightTimeoutId: number | undefined;

    const scheduleMidnight = (refDate: Date) => {
      if (midnightTimeoutId !== undefined) {
        window.clearTimeout(midnightTimeoutId);
      }
      const ms = getMsUntilNextLocalMidnight(refDate);
      midnightTimeoutId = window.setTimeout(() => {
        const next = new Date();
        setNow(next);
        scheduleMidnight(next);
      }, ms);
    };

    const syncNow = () => {
      const current = new Date();
      setNow(current);
      scheduleMidnight(current);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };

    const msUntilNextSecond = 1000 - (Date.now() % 1000);
    tickTimeoutId = window.setTimeout(() => {
      setNow(new Date());
      tickIntervalId = window.setInterval(() => {
        setNow(new Date());
      }, 1000);
    }, msUntilNextSecond);

    scheduleMidnight(new Date());

    window.addEventListener('focus', syncNow);
    window.addEventListener('pageshow', syncNow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (tickTimeoutId !== undefined) window.clearTimeout(tickTimeoutId);
      if (tickIntervalId !== undefined) window.clearInterval(tickIntervalId);
      if (midnightTimeoutId !== undefined) window.clearTimeout(midnightTimeoutId);
      window.removeEventListener('focus', syncNow);
      window.removeEventListener('pageshow', syncNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const todayIso = formatIsoDateLocal(now);

  const weekStrip = useMemo(() => {
    const [y, m, d] = todayIso.split('-').map(Number);
    return buildClockWeekStrip(new Date(y, m - 1, d), WEEK_START);
  }, [todayIso]);

  const clock = useMemo(() => {
    const hours24 = now.getHours();
    const rawMinutes = now.getMinutes();
    const rawSeconds = now.getSeconds();
    const displayHours = hours24 % 12 || 12;
    const angles = computeClockHandAngles(hours24, rawMinutes, rawSeconds);

    return {
      hours: String(displayHours).padStart(2, '0'),
      minutes: String(rawMinutes).padStart(2, '0'),
      seconds: String(rawSeconds).padStart(2, '0'),
      ampm: hours24 >= 12 ? 'PM' : 'AM',
      day: DAY_NAMES_SHORT[now.getDay()],
      dateNum: String(now.getDate()),
      monthName: MONTH_NAMES_UPPER[now.getMonth()],
      year: String(now.getFullYear()),
      ...angles,
    };
  }, [now]);

  if (!fontReady) {
    return null;
  }

  const a = ANALOG_CLOCK_GEOMETRY;
  const d = DIGITAL_CLOCK_GEOMETRY;

  return (
    <section
      aria-label="Live analog and digital clock"
      data-clock-card="final"
      className="w-full select-none overflow-hidden rounded-[22px]"
    >
      <svg
        viewBox={`0 0 ${CLOCK_CARD_WIDTH} ${CLOCK_CARD_HEIGHT}`}
        width="100%"
        className="block w-full h-auto aspect-[400/170]"
        role="img"
        aria-label={`${clock.hours}:${clock.minutes}:${clock.seconds} ${clock.ampm}, ${clock.day} ${clock.dateNum} ${clock.monthName} ${clock.year}`}
      >
        {/* Card Surface: 400x170, radius 22, white fill, 1px border #C9CFDD */}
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
          className="clock-card-surface"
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
            className="clock-card-squircle"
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
              className={tick.isHour && !tick.isTwelve ? 'clock-card-navy-stroke' : undefined}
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
              className={item.num === 12 ? undefined : 'clock-card-navy-text'}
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
              className="clock-card-hand-stroke"
            />
            <polygon
              data-clock-hand="minute"
              points={a.minuteHandPoints}
              fill={CLOCK_COLORS.NAVY}
              stroke={CLOCK_COLORS.FACE}
              strokeWidth={a.handStrokeWidth}
              strokeLinejoin="round"
              transform={`rotate(${clock.minuteAngle})`}
              className="clock-card-minute-hand"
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
            className="clock-card-navy-fill"
          />
          <circle
            data-clock-part="center-dot"
            cx={a.cx}
            cy={a.cy}
            r={a.capInnerRadius}
            fill={CLOCK_COLORS.WHITE}
            className="clock-card-cap-dot"
          />
        </g>

        {/* Vertical 1px DIVIDER at x=171, y=23..147 */}
        <line
          data-clock-part="vertical-divider"
          x1={a.dividerX}
          y1={a.dividerY1}
          x2={a.dividerX}
          y2={a.dividerY2}
          stroke={CLOCK_COLORS.DIVIDER}
          strokeWidth="1"
          className="clock-card-divider"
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

          {/* Colon: two NAVY circles r=3.8 at x=260, y=40 and y=60 */}
          <circle
            data-clock-part="colon-dot"
            cx={d.colonX}
            cy={d.colonY1}
            r={d.colonRadius}
            fill={CLOCK_COLORS.NAVY}
            className="clock-card-navy-fill"
            aria-hidden="true"
          />
          <circle
            data-clock-part="colon-dot"
            cx={d.colonX}
            cy={d.colonY2}
            r={d.colonRadius}
            fill={CLOCK_COLORS.NAVY}
            className="clock-card-navy-fill"
            aria-hidden="true"
          />

          <text
            data-clock-part="minutes"
            x={d.minutesX}
            y={d.mainBaselineY}
            fill={CLOCK_COLORS.NAVY}
            className="clock-card-navy-text"
            fontFamily={CLOCK_FONT_FAMILY}
            fontSize={d.mainFontSize}
            fontWeight={700}
            textLength={d.minutesWidth}
            lengthAdjust="spacingAndGlyphs"
          >
            {clock.minutes}
          </text>

          {/* AM/PM Pill ABOVE seconds at x=344, y=20, 39x19 */}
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
              className="clock-card-pill"
            />
            <text
              data-clock-part="ampm"
              x={d.ampmPillX + d.ampmPillWidth / 2}
              y={d.ampmPillY + d.ampmPillHeight / 2}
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

          {/* Seconds bottom-aligned at y=80 */}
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

        {/* Horizontal DIVIDER line at y=92 from x=182 to x=383 */}
        <line
          data-clock-part="date-divider"
          x1={d.contentStartX}
          y1={d.dateDividerY}
          x2={d.contentEndX}
          y2={d.dateDividerY}
          stroke={CLOCK_COLORS.DIVIDER}
          strokeWidth="1"
          className="clock-card-divider"
          aria-hidden="true"
        />

        {/* Date Row: baseline y=110, bold 14px, textLength=201 */}
        <text
          data-clock-part="date-row"
          aria-label="Current date"
          x={d.contentStartX}
          y={d.dateBaselineY}
          fill={CLOCK_COLORS.NAVY}
          className="clock-card-navy-text"
          fontFamily={CLOCK_FONT_FAMILY}
          fontSize={d.dateFontSize}
          fontWeight={700}
          textLength={d.dateTextLength}
          lengthAdjust="spacingAndGlyphs"
        >
          <tspan data-clock-part="date-day" fill={CLOCK_COLORS.RED}>
            {clock.day}
          </tspan>
          <tspan>{` ${clock.dateNum} ${clock.monthName} `}</tspan>
          <tspan data-clock-part="date-year" fill={CLOCK_COLORS.GREEN}>
            {clock.year}
          </tspan>
        </text>

        {/* Week Strip: Sunday-first, ONLY Sunday uses RED, Sunday-today gets 1.5px RED ring */}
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
                  stroke={day.chipStroke}
                  strokeWidth={day.chipStrokeWidth}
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
    </section>
  );
});

SidebarClockCard.displayName = 'SidebarClockCard';
