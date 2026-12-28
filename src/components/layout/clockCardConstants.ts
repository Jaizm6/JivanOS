export const CLOCK_FONT_FAMILY = '"Roboto Condensed", "Arial Narrow", Arial, sans-serif';
export const CLOCK_FONT_LOAD_SPEC = '700 84px "Roboto Condensed"';

// Single shared week-start constant: 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
// Always Sunday-first regardless of device locale.
export const WEEK_START = 0 as const;

export const CLOCK_CARD_WIDTH = 400;
export const CLOCK_CARD_HEIGHT = 170;
export const CLOCK_CARD_RADIUS = 22;

export const CLOCK_COLORS = {
  CARD_BG: '#FFFFFF',
  CARD_BORDER: '#C9CFDD',
  RED: '#B5122B',
  NAVY: '#0F172A',
  GREEN: '#0F7A3A',
  SLATE: '#64748B',
  DIVIDER: '#D3D8E4',
  FACE: '#F7F8FC',
  GREEN_TINT: '#E6F6EA',
  GREEN_BORDER: '#9FD3AE',
  CHIP: '#F1F3F9',
  RED_TINT: '#FDE8EB',
  WHITE: '#FFFFFF',
} as const;

export const VERTICAL_BALANCE = {
  digitalTopY: 14,
  weekStripBottomY: 156,
  topGap: 14,
  bottomGap: 14,
  analogCenterY: 85,
} as const;

export const SQUIRCLE_EXPONENT = 4;
export const SQUIRCLE_OUTLINE_SAMPLES = 128; // >= 96 required
export const SQUIRCLE_CURVE_SAMPLES = 4096;

export const ANALOG_CLOCK_GEOMETRY = {
  cx: 85,
  cy: 85,
  size: 145,
  halfSize: 72.5,
  rimWidth: 5,
  tickTrackRadius: 66,
  tickCount: 60,
  minuteTickLength: 4.5,
  minuteTickWidth: 1.1,
  hourTickLength: 8,
  hourTickWidth: 2.6,
  twelveTickLength: 8,
  twelveTickWidth: 3.4,
  numeralTrackRadius: 50,
  numeralFontSize: 14,
  numeralFontWeight: 800,
  hourHandPoints: '-4.5,13 -9,0 0,-36 9,0 4.5,13',
  hourHandTipRadius: 36,
  minuteHandPoints: '-2.4,15 -4.2,0 0,-48 4.2,0 2.4,15',
  minuteHandTipRadius: 48,
  handStrokeWidth: 1,
  secondHandY1: 16,
  secondHandY2: -56,
  secondHandTipRadius: 56,
  secondHandWidth: 2,
  capOuterRadius: 6,
  capInnerRadius: 2.4,
  dividerX: 171,
  dividerY1: 17,
  dividerY2: 153,
  dividerWidth: 2,
} as const;

export const DIGITAL_CLOCK_GEOMETRY = {
  contentStartX: 182,
  contentEndX: 383,
  contentWidth: 201,
  hoursX: 182,
  hoursWidth: 68,
  minutesX: 270,
  minutesWidth: 68,
  mainFontSize: 84,
  mainBaselineY: 74,
  mainDigitHeight: 60,
  colonX: 260,
  colonY1: 34,
  colonY2: 54,
  colonRadius: 3.8,
  secondsX: 344,
  secondsWidth: 39,
  secondsFontSize: 47,
  secondsBaselineY: 74,
  secondsDigitHeight: 34,
  ampmPillX: 344,
  ampmPillY: 14,
  ampmPillWidth: 39,
  ampmPillHeight: 19,
  ampmPillRadius: 9.5,
  ampmPillBorderWidth: 1.2,
  ampmTextCenterX: 363.5,
  ampmTextCenterY: 24,
  ampmFontSize: 11,
  dateDividerX1: 183.5,
  dateDividerX2: 381.5,
  dateDividerY: 86,
  dateDividerWidth: 3,
  dateBaselineY: 111,
  dateFontSize: 16,
  dateFontWeight: 800,
  dateTextLength: 201,
} as const;

export const WEEK_STRIP_GEOMETRY = {
  colCenters: [191, 221.5, 252, 282.5, 313, 343.5, 374] as const,
  letterY: 129,
  letterFontSize: 9,
  chipCenterY: 146,
  chipRadius: 10,
  chipFontSize: 10.5,
} as const;

export const DAY_NAMES_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export const DAY_NAMES_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
export const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
export const MONTH_NAMES_UPPER = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
] as const;
export const MONTH_NAMES_TITLE = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface CurvePoint {
  x: number;
  y: number;
  s: number;
}

export interface SampledSuperellipse {
  points: CurvePoint[];
  perimeter: number;
}

export interface AnalogTick {
  index: number;
  arcFraction: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  length: number;
  width: number;
  color: string;
  isHour: boolean;
  isTwelve: boolean;
}

export interface AnalogNumeral {
  num: number;
  arcFraction: number;
  x: number;
  y: number;
  color: string;
}

function superellipsePoint(radius: number, exponent: number, angleRad: number): { x: number; y: number } {
  const ct = Math.cos(angleRad);
  const st = Math.sin(angleRad);
  const p = 2 / exponent;
  return {
    x: radius * Math.sign(ct) * Math.pow(Math.abs(ct), p),
    y: radius * Math.sign(st) * Math.pow(Math.abs(st), p),
  };
}

export function sampleSuperellipse(
  radius: number,
  exponent: number = SQUIRCLE_EXPONENT,
  steps: number = SQUIRCLE_CURVE_SAMPLES
): SampledSuperellipse {
  const points: CurvePoint[] = [];
  let perimeter = 0;

  for (let i = 0; i <= steps; i++) {
    // Start at 12 o'clock (-pi/2) and traverse clockwise
    const angle = -Math.PI / 2 + (i / steps) * Math.PI * 2;
    const { x, y } = superellipsePoint(radius, exponent, angle);
    if (i > 0) {
      const prev = points[i - 1];
      perimeter += Math.hypot(x - prev.x, y - prev.y);
    }
    points.push({ x, y, s: perimeter });
  }

  return { points, perimeter };
}

export function pointAtArcFraction(curve: SampledSuperellipse, fraction: number): { x: number; y: number } {
  const wrapped = ((fraction % 1) + 1) % 1;
  const pts = curve.points;
  const quarterStep = pts.length - 1;
  if (quarterStep % 4 === 0) {
    const exactQuarter = wrapped * 4;
    if (Math.abs(exactQuarter - Math.round(exactQuarter)) < 1e-12) {
      const idx = (Math.round(exactQuarter) % 4) * (quarterStep / 4);
      return { x: pts[idx].x, y: pts[idx].y };
    }
  }
  const target = wrapped * curve.perimeter;

  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].s <= target) lo = mid;
    else hi = mid;
  }

  const a = pts[lo];
  const b = pts[hi];
  const span = b.s - a.s || 1;
  const t = (target - a.s) / span;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

export function buildSquirclePath(
  cx: number = ANALOG_CLOCK_GEOMETRY.cx,
  cy: number = ANALOG_CLOCK_GEOMETRY.cy,
  radius: number = ANALOG_CLOCK_GEOMETRY.halfSize,
  exponent: number = SQUIRCLE_EXPONENT,
  segments: number = SQUIRCLE_OUTLINE_SAMPLES
): string {
  const parts: string[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = -Math.PI / 2 + (i / segments) * Math.PI * 2;
    const { x, y } = superellipsePoint(radius, exponent, angle);
    const cmd = i === 0 ? 'M' : 'L';
    parts.push(`${cmd}${(cx + x).toFixed(3)},${(cy + y).toFixed(3)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function inwardNormalForSuperellipse4(x: number, y: number): { nx: number; ny: number } {
  // Gradient of F(x, y) = x^4 + y^4 - r^4 is (4x^3, 4y^3), so inward normal is (-x^3, -y^3) normalized.
  const rx = -x * x * x;
  const ry = -y * y * y;
  const len = Math.hypot(rx, ry) || 1;
  return { nx: rx / len, ny: ry / len };
}

export const SQUIRCLE_PATH_D = buildSquirclePath();
export const TICK_CURVE = sampleSuperellipse(ANALOG_CLOCK_GEOMETRY.tickTrackRadius);
export const NUMERAL_CURVE = sampleSuperellipse(ANALOG_CLOCK_GEOMETRY.numeralTrackRadius);

export const ANALOG_TICKS: readonly AnalogTick[] = Array.from(
  { length: ANALOG_CLOCK_GEOMETRY.tickCount },
  (_, k) => {
    const arcFraction = k / ANALOG_CLOCK_GEOMETRY.tickCount;
    const p = pointAtArcFraction(TICK_CURVE, arcFraction);
    const { nx, ny } = inwardNormalForSuperellipse4(p.x, p.y);
    const isTwelve = k === 0;
    const isHour = k % 5 === 0;
    const length = isTwelve
      ? ANALOG_CLOCK_GEOMETRY.twelveTickLength
      : isHour
        ? ANALOG_CLOCK_GEOMETRY.hourTickLength
        : ANALOG_CLOCK_GEOMETRY.minuteTickLength;
    const width = isTwelve
      ? ANALOG_CLOCK_GEOMETRY.twelveTickWidth
      : isHour
        ? ANALOG_CLOCK_GEOMETRY.hourTickWidth
        : ANALOG_CLOCK_GEOMETRY.minuteTickWidth;
    const color = isTwelve
      ? CLOCK_COLORS.RED
      : isHour
        ? CLOCK_COLORS.NAVY
        : CLOCK_COLORS.SLATE;

    return {
      index: k,
      arcFraction,
      x1: ANALOG_CLOCK_GEOMETRY.cx + p.x,
      y1: ANALOG_CLOCK_GEOMETRY.cy + p.y,
      x2: ANALOG_CLOCK_GEOMETRY.cx + p.x + nx * length,
      y2: ANALOG_CLOCK_GEOMETRY.cy + p.y + ny * length,
      length,
      width,
      color,
      isHour,
      isTwelve,
    };
  }
);

export const ANALOG_NUMERALS: readonly AnalogNumeral[] = Array.from({ length: 12 }, (_, k) => {
  const arcFraction = k / 12;
  const p = pointAtArcFraction(NUMERAL_CURVE, arcFraction);
  const num = k === 0 ? 12 : k;
  return {
    num,
    arcFraction,
    x: ANALOG_CLOCK_GEOMETRY.cx + p.x,
    y: ANALOG_CLOCK_GEOMETRY.cy + p.y,
    color: num === 12 ? CLOCK_COLORS.RED : CLOCK_COLORS.NAVY,
  };
});

export function computeClockHandAngles(hours24: number, minutes: number, seconds: number) {
  return {
    hourAngle: (hours24 % 12) * 30 + minutes * 0.5 + seconds * (0.5 / 60),
    minuteAngle: minutes * 6 + seconds * 0.1,
    secondAngle: seconds * 6,
  };
}

export interface WeekStripDay {
  isoDate: string;
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
  letter: string;
  dayNumber: number;
  isToday: boolean;
  isSunday: boolean;
  letterColor: string;
  chipFill: string;
  chipTextColor: string;
  chipStroke: string;
  chipStrokeWidth: number;
  isSolidGreen: boolean;
}

export function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildClockWeekStrip(today: Date, weekStart: number = WEEK_START): WeekStripDay[] {
  const todayIso = formatIsoDateLocal(today);
  const startOffset = (today.getDay() - weekStart + 7) % 7;
  const weekStartDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - startOffset);

  const days: WeekStripDay[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStartDate.getFullYear(), weekStartDate.getMonth(), weekStartDate.getDate() + i);
    const dow = d.getDay();
    const isoDate = formatIsoDateLocal(d);
    const isToday = isoDate === todayIso;
    const isSunday = dow === 0;

    // Final Clock Card week-strip rules (always Sunday-first):
    // - Sunday (not today): RED letter, RED_TINT chip, RED number, no ring.
    // - Today (not Sunday): GREEN letter, solid GREEN chip, white number.
    // - Today when Sunday: RED letter, solid RED chip, white number, no ring.
    // - Every other day (incl. Saturday): SLATE letter, CHIP fill, NAVY number.
    const letterColor = isSunday
      ? CLOCK_COLORS.RED
      : isToday
        ? CLOCK_COLORS.GREEN
        : CLOCK_COLORS.SLATE;

    const chipFill = isSunday
      ? isToday
        ? CLOCK_COLORS.RED
        : CLOCK_COLORS.RED_TINT
      : isToday
        ? CLOCK_COLORS.GREEN
        : CLOCK_COLORS.CHIP;

    const chipTextColor = isToday
      ? CLOCK_COLORS.WHITE
      : isSunday
        ? CLOCK_COLORS.RED
        : CLOCK_COLORS.NAVY;

    days.push({
      isoDate,
      dayOfWeek: dow,
      letter: DAY_LETTERS[dow],
      dayNumber: d.getDate(),
      isToday,
      isSunday,
      letterColor,
      chipFill,
      chipTextColor,
      chipStroke: 'none',
      chipStrokeWidth: 0,
      isSolidGreen: !isSunday && isToday,
    });
  }
  return days;
}

export interface ClockDateRowParts {
  weekday: string;
  middle: string;
  year: string;
}

export function formatDateRowParts(date: Date): ClockDateRowParts {
  const weekday = DAY_NAMES_SHORT[date.getDay()];
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear());
  return {
    weekday,
    middle: ` ${dd}-${mm}-`,
    year,
  };
}

export function formatClockAriaLabel(date: Date): string {
  const hours24 = date.getHours();
  const displayHours = String(hours24 % 12 || 12).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const ampm = hours24 >= 12 ? 'PM' : 'AM';
  const weekdayFull = DAY_NAMES_FULL[date.getDay()];
  const dayNum = String(date.getDate()).padStart(2, '0');
  const monthTitle = MONTH_NAMES_TITLE[date.getMonth()];
  const year = String(date.getFullYear());
  return `Clock ${displayHours}:${minutes}:${seconds} ${ampm}, ${weekdayFull} ${dayNum} ${monthTitle} ${year}`;
}

export function getClockMinuteKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}-${date.getHours()}-${date.getMinutes()}`;
}

export function getMsUntilNextLocalMidnight(now: Date): number {
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 20);
  return Math.max(50, nextMidnight.getTime() - now.getTime());
}
