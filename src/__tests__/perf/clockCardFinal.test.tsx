import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClockCard } from '../../components/layout/ClockCard';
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
  NUMERAL_CURVE,
  SQUIRCLE_PATH_D,
  TICK_CURVE,
  VERTICAL_BALANCE,
  WEEK_START,
  WEEK_STRIP_GEOMETRY,
  computeClockHandAngles,
  pointAtArcFraction,
} from '../../components/layout/clockCardConstants';

function getWeekCols(container: HTMLElement) {
  return Array.from(container.querySelectorAll('[data-week-col]')).map(col => {
    const letter = col.querySelector('[data-week-letter]')!;
    const circle = col.querySelector('[data-week-chip-circle]')!;
    const numText = col.querySelector('[data-week-chip-text]')!;
    return {
      isoDate: col.getAttribute('data-date-iso'),
      letter: letter.textContent,
      letterColor: letter.getAttribute('fill'),
      letterY: Number(letter.getAttribute('y')),
      letterFontSize: Number(letter.getAttribute('font-size')),
      letterFontWeight: Number(letter.getAttribute('font-weight')),
      letterFont: letter.getAttribute('font-family'),
      chipFill: circle.getAttribute('fill'),
      chipStroke: circle.getAttribute('stroke'),
      chipStrokeWidth: circle.getAttribute('stroke-width'),
      chipCx: Number(circle.getAttribute('cx')),
      chipCy: Number(circle.getAttribute('cy')),
      chipR: Number(circle.getAttribute('r')),
      number: numText.textContent,
      numberColor: numText.getAttribute('fill'),
      numberFontSize: Number(numText.getAttribute('font-size')),
      numberFontWeight: Number(numText.getAttribute('font-weight')),
      numberFont: numText.getAttribute('font-family'),
    };
  });
}

function getRotationAngle(transform: string | null): number {
  const m = transform?.match(/rotate\(([-0-9.]+)/);
  return m ? Number(m[1]) : NaN;
}

describe('CLOCK CARD FINAL — Generic, Theme-Independent 400x170 SVG', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 15, 22, 6)); // Mon 28 Dec 2026, 03:22:06 PM
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('imports only React and ./clockCardConstants (no project, theme, storage, or network dependencies)', () => {
    const componentPath = resolve(process.cwd(), 'src/components/layout/ClockCard.tsx');
    const constantsPath = resolve(process.cwd(), 'src/components/layout/clockCardConstants.ts');
    const componentSrc = readFileSync(componentPath, 'utf8');
    const constantsSrc = readFileSync(constantsPath, 'utf8');

    const componentImports = Array.from(componentSrc.matchAll(/from\s+['"]([^'"]+)['"]/g)).map(m => m[1]);
    expect(componentImports).toEqual(['react', './clockCardConstants']);

    const constantsImports = Array.from(constantsSrc.matchAll(/from\s+['"]([^'"]+)['"]/g)).map(m => m[1]);
    expect(constantsImports).toEqual([]);

    for (const src of [componentSrc, constantsSrc]) {
      expect(src).not.toMatch(/\b(localStorage|sessionStorage|fetch|XMLHttpRequest|useContext|createContext|useTheme|clock-card-)\b/);
    }
  });

  it('defines exact colour tokens (always white card) and removes dark-mode CSS overrides', () => {
    expect(CLOCK_COLORS).toMatchObject({
      RED: '#B5122B',
      NAVY: '#0F172A',
      GREEN: '#0F7A3A',
      SLATE: '#64748B',
      FACE: '#F7F8FC',
      GREEN_TINT: '#E6F6EA',
      GREEN_BORDER: '#9FD3AE',
      CHIP: '#F1F3F9',
      RED_TINT: '#FDE8EB',
      DIVIDER: '#D3D8E4',
      CARD_BORDER: '#C9CFDD',
      CARD_BG: '#FFFFFF',
      WHITE: '#FFFFFF',
    });

    const cssPath = resolve(process.cwd(), 'src/index.css');
    const cssSrc = readFileSync(cssPath, 'utf8');
    expect(cssSrc).toContain("font-family: 'Roboto Condensed'");
    expect(cssSrc).not.toMatch(/\.clock-card-/);
  });

  it('renders 400x170 card, r=22, white fill, 1px #C9CFDD border, no min-height/margins, padding 14, and solid dividers', async () => {
    await act(async () => {
      root.render(<ClockCard now={new Date(2026, 11, 28, 15, 22, 6)} className="custom-host-class" />);
    });

    const wrapper = container.querySelector('[data-clock-card="final"]') as HTMLElement;
    const svg = wrapper.querySelector('svg')!;
    const rect = svg.querySelector('[data-clock-part="card-bg"]')!;

    expect(wrapper.className).toContain('custom-host-class');
    expect(wrapper.className).not.toMatch(/\b(min-h-|m-|mt-|mb-|mx-|my-)/);
    expect(wrapper.style.minHeight).toBe('');
    expect(wrapper.style.margin).toBe('');

    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${CLOCK_CARD_WIDTH} ${CLOCK_CARD_HEIGHT}`);
    expect(svg.getAttribute('width')).toBe('100%');
    expect(svg.getAttribute('role')).toBe('img');
    const svgClass = svg.getAttribute('class') || '';
    expect(svgClass).not.toMatch(/\b(min-h-|m-|mt-|mb-|mx-|my-)/);
    expect(svgClass).toContain('aspect-[400/170]');

    expect(rect.getAttribute('rx')).toBe(String(CLOCK_CARD_RADIUS));
    expect(rect.getAttribute('fill')).toBe('#FFFFFF');
    expect(rect.getAttribute('stroke')).toBe(CLOCK_COLORS.CARD_BORDER);
    expect(rect.getAttribute('stroke-width')).toBe('1');

    // No gradients or filters anywhere in the SVG
    expect(svg.querySelectorAll('defs, linearGradient, radialGradient, filter, feDropShadow')).toHaveLength(0);

    // Top & bottom padding: 14 each (±1)
    const pillY = Number(svg.querySelector('[data-clock-part="ampm-pill-rect"]')!.getAttribute('y'));
    const digitTop = Number(svg.querySelector('[data-clock-part="hours"]')!.getAttribute('y')) - DIGITAL_CLOCK_GEOMETRY.mainDigitHeight;
    const chip = svg.querySelector('[data-week-chip-circle="0"]')!;
    const weekBottom = Number(chip.getAttribute('cy')) + Number(chip.getAttribute('r'));
    const topGap = Math.min(pillY, digitTop);
    const bottomGap = CLOCK_CARD_HEIGHT - weekBottom;

    expect(pillY).toBe(14);
    expect(digitTop).toBe(14);
    expect(topGap).toBe(VERTICAL_BALANCE.digitalTopY);
    expect(weekBottom).toBe(VERTICAL_BALANCE.weekStripBottomY);
    expect(bottomGap).toBe(14);
    expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(1);

    // Vertical divider: x=171, y=17..153, width 2, solid #D3D8E4
    const vDiv = svg.querySelector('[data-clock-part="vertical-divider"]')!;
    expect(vDiv.getAttribute('x1')).toBe('171');
    expect(vDiv.getAttribute('x2')).toBe('171');
    expect(vDiv.getAttribute('y1')).toBe('17');
    expect(vDiv.getAttribute('y2')).toBe('153');
    expect(vDiv.getAttribute('stroke-width')).toBe('2');
    expect(vDiv.getAttribute('stroke')).toBe('#D3D8E4');

    // Horizontal divider: x=183.5..381.5, y=86, width 3, round caps, solid #D3D8E4
    const hDiv = svg.querySelector('[data-clock-part="date-divider"]')!;
    expect(hDiv.getAttribute('x1')).toBe('183.5');
    expect(hDiv.getAttribute('x2')).toBe('381.5');
    expect(hDiv.getAttribute('y1')).toBe('86');
    expect(hDiv.getAttribute('y2')).toBe('86');
    expect(hDiv.getAttribute('stroke-width')).toBe('3');
    expect(hDiv.getAttribute('stroke-linecap')).toBe('round');
    expect(hDiv.getAttribute('stroke')).toBe('#D3D8E4');

    // Spacing balance: divider bottom (87.5) -> date cap top ≈ date baseline (111) -> week letters cap top (±1)
    const dateCapTop = DIGITAL_CLOCK_GEOMETRY.dateBaselineY - DIGITAL_CLOCK_GEOMETRY.dateFontSize * 0.72;
    const letterCapTop = WEEK_STRIP_GEOMETRY.letterY - WEEK_STRIP_GEOMETRY.letterFontSize * 0.72;
    const dividerBottomY = DIGITAL_CLOCK_GEOMETRY.dateDividerY + DIGITAL_CLOCK_GEOMETRY.dateDividerWidth / 2;
    const gapAboveDate = dateCapTop - dividerBottomY;
    const gapBelowDate = letterCapTop - DIGITAL_CLOCK_GEOMETRY.dateBaselineY;
    expect(Math.abs(gapAboveDate - gapBelowDate)).toBeLessThanOrEqual(1);
    expect(ANALOG_CLOCK_GEOMETRY.cy).toBe(85);
  });

  it('renders 145x145 squircle at (85,85), 60 equal-arc ticks (<=1%), 12 numerals on r=50 curve, and >=2px hand-to-tick clearance', async () => {
    await act(async () => {
      root.render(<ClockCard now={new Date(2026, 11, 28, 15, 22, 6)} />);
    });

    const squircle = container.querySelector('[data-clock-part="squircle"]')!;
    expect(squircle.getAttribute('d')).toBe(SQUIRCLE_PATH_D);
    expect(squircle.getAttribute('fill')).toBe(CLOCK_COLORS.FACE);
    expect(squircle.getAttribute('stroke')).toBe(CLOCK_COLORS.NAVY);
    expect(squircle.getAttribute('stroke-width')).toBe('5');
    const pointCount = (SQUIRCLE_PATH_D.match(/[ML]/g) || []).length;
    expect(pointCount).toBeGreaterThanOrEqual(96);

    // 60 ticks spaced evenly by arc length within 1%
    const tickEls = container.querySelectorAll('[data-clock-tick]');
    expect(tickEls).toHaveLength(60);
    const expectedArcStep = TICK_CURVE.perimeter / 60;
    for (let k = 0; k < 60; k++) {
      const a = pointAtArcFraction(TICK_CURVE, ANALOG_TICKS[k].arcFraction);
      const b = pointAtArcFraction(TICK_CURVE, ANALOG_TICKS[(k + 1) % 60].arcFraction);
      const chordDist = Math.hypot(b.x - a.x, b.y - a.y);
      expect(Math.abs(chordDist - expectedArcStep) / expectedArcStep).toBeLessThanOrEqual(0.01);
    }

    expect(tickEls[0].getAttribute('stroke')).toBe(CLOCK_COLORS.RED);
    expect(tickEls[0].getAttribute('stroke-width')).toBe('3.4');
    expect(tickEls[0].getAttribute('stroke-linecap')).toBe('round');
    expect(ANALOG_TICKS[0].length).toBe(8);

    expect(tickEls[5].getAttribute('stroke')).toBe(CLOCK_COLORS.NAVY);
    expect(tickEls[5].getAttribute('stroke-width')).toBe('2.6');
    expect(ANALOG_TICKS[5].length).toBe(8);

    expect(tickEls[1].getAttribute('stroke')).toBe(CLOCK_COLORS.SLATE);
    expect(tickEls[1].getAttribute('stroke-width')).toBe('1.1');
    expect(ANALOG_TICKS[1].length).toBe(4.5);

    // Hand-to-tick clearance >= 2px across all 60 ticks
    const minTickInnerRadius = Math.min(
      ...ANALOG_TICKS.map(t =>
        Math.hypot(t.x2 - ANALOG_CLOCK_GEOMETRY.cx, t.y2 - ANALOG_CLOCK_GEOMETRY.cy)
      )
    );
    expect(minTickInnerRadius - ANALOG_CLOCK_GEOMETRY.secondHandTipRadius).toBeGreaterThanOrEqual(2);
    expect(minTickInnerRadius - ANALOG_CLOCK_GEOMETRY.minuteHandTipRadius).toBeGreaterThanOrEqual(2);
    expect(minTickInnerRadius - ANALOG_CLOCK_GEOMETRY.hourHandTipRadius).toBeGreaterThanOrEqual(2);

    // 12 numerals positioned on |x|^4 + |y|^4 = 50^4 at k/12 arc-length fractions
    const numEls = container.querySelectorAll('[data-clock-numeral]');
    expect(numEls).toHaveLength(12);
    ANALOG_NUMERALS.forEach((item, k) => {
      const expectedPt = pointAtArcFraction(NUMERAL_CURVE, k / 12);
      expect(Number(numEls[k].getAttribute('x'))).toBeCloseTo(85 + expectedPt.x, 4);
      expect(Number(numEls[k].getAttribute('y'))).toBeCloseTo(85 + expectedPt.y, 4);
      expect(numEls[k].textContent).toBe(String(k === 0 ? 12 : k));
      expect(numEls[k].getAttribute('fill')).toBe(k === 0 ? CLOCK_COLORS.RED : CLOCK_COLORS.NAVY);
      expect(numEls[k].getAttribute('font-size')).toBe('14');
      expect(numEls[k].getAttribute('font-weight')).toBe('800');
      expect(numEls[k].getAttribute('text-anchor')).toBe('middle');
      expect(numEls[k].getAttribute('dominant-baseline')).toBe('central');
    });

    // Exact hand shapes & centre cap
    const hourHand = container.querySelector('[data-clock-hand="hour"]')!;
    const minuteHand = container.querySelector('[data-clock-hand="minute"]')!;
    const secondHand = container.querySelector('[data-clock-hand="second"]')!;
    const capOuter = container.querySelector('[data-clock-part="center-cap"]')!;
    const capInner = container.querySelector('[data-clock-part="center-dot"]')!;

    expect(hourHand.getAttribute('points')).toBe('-4.5,13 -9,0 0,-36 9,0 4.5,13');
    expect(hourHand.getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(hourHand.getAttribute('stroke')).toBe(CLOCK_COLORS.FACE);
    expect(hourHand.getAttribute('stroke-width')).toBe('1');

    expect(minuteHand.getAttribute('points')).toBe('-2.4,15 -4.2,0 0,-48 4.2,0 2.4,15');
    expect(minuteHand.getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);
    expect(minuteHand.getAttribute('stroke')).toBe(CLOCK_COLORS.FACE);
    expect(minuteHand.getAttribute('stroke-width')).toBe('1');

    expect(secondHand.getAttribute('stroke')).toBe(CLOCK_COLORS.GREEN);
    expect(secondHand.getAttribute('stroke-width')).toBe('2');
    expect(secondHand.getAttribute('stroke-linecap')).toBe('round');
    expect(secondHand.getAttribute('y1')).toBe('101'); // 85 + 16
    expect(secondHand.getAttribute('y2')).toBe('29'); // 85 - 56

    expect(capOuter.getAttribute('r')).toBe('6');
    expect(capOuter.getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);
    expect(capInner.getAttribute('r')).toBe('2.4');
    expect(capInner.getAttribute('fill')).toBe('#FFFFFF');
  });

  it('matches exact hand angles at 12:00:00, 03:00:00, 06:00:00, 09:00:00, 03:22:06 PM, and 11:51:53', async () => {
    const cases = [
      { h: 12, m: 0, s: 0 },
      { h: 3, m: 0, s: 0 },
      { h: 6, m: 0, s: 0 },
      { h: 9, m: 0, s: 0 },
      { h: 15, m: 22, s: 6 },
      { h: 11, m: 51, s: 53 },
    ];

    for (const tc of cases) {
      await act(async () => {
        root.render(<ClockCard now={new Date(2026, 11, 28, tc.h, tc.m, tc.s)} />);
      });

      const expected = computeClockHandAngles(tc.h, tc.m, tc.s);
      const hAngle = getRotationAngle(container.querySelector('[data-clock-hand="hour"]')!.getAttribute('transform'));
      const mAngle = getRotationAngle(container.querySelector('[data-clock-hand="minute"]')!.getAttribute('transform'));
      const sAngle = getRotationAngle(container.querySelector('[data-clock-hand="second"]')!.getAttribute('transform'));

      expect(hAngle).toBeCloseTo(expected.hourAngle, 4);
      expect(mAngle).toBeCloseTo(expected.minuteAngle, 4);
      expect(sAngle).toBeCloseTo(expected.secondAngle, 4);
    }
  });

  it('renders digital block, AM/PM edge cases (00:00, 11:59, 12:00, 23:59), date row DD-MM-YYYY, and zero ghosts', async () => {
    await act(async () => {
      root.render(<ClockCard now={new Date(2026, 11, 28, 15, 22, 6)} />);
    });

    const hours = container.querySelector('[data-clock-part="hours"]')!;
    const minutes = container.querySelector('[data-clock-part="minutes"]')!;
    const seconds = container.querySelector('[data-clock-part="seconds"]')!;
    const colonDots = container.querySelectorAll('[data-clock-part="colon-dot"]');
    const pillRect = container.querySelector('[data-clock-part="ampm-pill-rect"]')!;
    const ampm = container.querySelector('[data-clock-part="ampm"]')!;
    const dateRow = container.querySelector('[data-clock-part="date-row"]')!;

    // Hours "03"
    expect(hours.textContent).toBe('03');
    expect(hours.getAttribute('x')).toBe('182');
    expect(hours.getAttribute('y')).toBe('74');
    expect(hours.getAttribute('textLength')).toBe('68');
    expect(hours.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
    expect(hours.getAttribute('font-size')).toBe('84');
    expect(hours.getAttribute('font-weight')).toBe('700');
    expect(hours.getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(hours.getAttribute('font-family')).toBe(CLOCK_FONT_FAMILY);

    // Minutes "22"
    expect(minutes.textContent).toBe('22');
    expect(minutes.getAttribute('x')).toBe('270');
    expect(minutes.getAttribute('y')).toBe('74');
    expect(minutes.getAttribute('textLength')).toBe('68');
    expect(minutes.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
    expect(minutes.getAttribute('font-size')).toBe('84');
    expect(minutes.getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);

    // Colon dots at (260, 34) and (260, 54)
    expect(colonDots).toHaveLength(2);
    expect(colonDots[0].getAttribute('cx')).toBe('260');
    expect(colonDots[0].getAttribute('cy')).toBe('34');
    expect(colonDots[0].getAttribute('r')).toBe('3.8');
    expect(colonDots[0].getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);
    expect(colonDots[1].getAttribute('cx')).toBe('260');
    expect(colonDots[1].getAttribute('cy')).toBe('54');
    expect(colonDots[1].getAttribute('r')).toBe('3.8');

    // Seconds "06"
    expect(seconds.textContent).toBe('06');
    expect(seconds.getAttribute('x')).toBe('344');
    expect(seconds.getAttribute('y')).toBe('74');
    expect(seconds.getAttribute('textLength')).toBe('39');
    expect(seconds.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
    expect(seconds.getAttribute('font-size')).toBe('47');
    expect(seconds.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN);

    // AM/PM pill at (344, 14), 39x19, rx=9.5, text centred at (363.5, 24)
    expect(pillRect.getAttribute('x')).toBe('344');
    expect(pillRect.getAttribute('y')).toBe('14');
    expect(pillRect.getAttribute('width')).toBe('39');
    expect(pillRect.getAttribute('height')).toBe('19');
    expect(pillRect.getAttribute('rx')).toBe('9.5');
    expect(pillRect.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN_TINT);
    expect(pillRect.getAttribute('stroke')).toBe(CLOCK_COLORS.GREEN_BORDER);
    expect(pillRect.getAttribute('stroke-width')).toBe('1.2');
    expect(ampm.textContent).toBe('PM');
    expect(ampm.getAttribute('x')).toBe('363.5');
    expect(ampm.getAttribute('y')).toBe('24');
    expect(ampm.getAttribute('font-size')).toBe('11');
    expect(ampm.getAttribute('font-weight')).toBe('700');
    expect(ampm.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN);

    // Date row: MON 28-12-2026, y=111, weight 800, 16px, lengthAdjust="spacing", 3 colours
    expect(dateRow.textContent).toBe('MON 28-12-2026');
    expect(dateRow.getAttribute('x')).toBe('182');
    expect(dateRow.getAttribute('y')).toBe('111');
    expect(dateRow.getAttribute('font-size')).toBe('16');
    expect(dateRow.getAttribute('font-weight')).toBe('800');
    expect(dateRow.getAttribute('textLength')).toBe('201');
    expect(dateRow.getAttribute('lengthAdjust')).toBe('spacing');
    expect(dateRow.querySelector('[data-clock-part="date-day"]')!.textContent).toBe('MON');
    expect(dateRow.querySelector('[data-clock-part="date-day"]')!.getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(dateRow.querySelector('[data-clock-part="date-middle"]')!.textContent).toBe(' 28-12-');
    expect(dateRow.querySelector('[data-clock-part="date-middle"]')!.getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);
    expect(dateRow.querySelector('[data-clock-part="date-year"]')!.textContent).toBe('2026');
    expect(dateRow.querySelector('[data-clock-part="date-year"]')!.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN);

    // Zero ghost / unlit / shadow segment elements
    expect(container.querySelectorAll('[data-ghost], [data-unlit], filter, feDropShadow')).toHaveLength(0);

    // AM/PM boundary cases
    const ampmCases = [
      { h: 0, m: 0, s: 0, expectedH: '12', expectedM: '00', expectedAmpm: 'AM' },
      { h: 11, m: 59, s: 0, expectedH: '11', expectedM: '59', expectedAmpm: 'AM' },
      { h: 12, m: 0, s: 0, expectedH: '12', expectedM: '00', expectedAmpm: 'PM' },
      { h: 23, m: 59, s: 59, expectedH: '11', expectedM: '59', expectedAmpm: 'PM' },
    ];
    for (const tc of ampmCases) {
      await act(async () => {
        root.render(<ClockCard now={new Date(2026, 11, 28, tc.h, tc.m, tc.s)} />);
      });
      expect(container.querySelector('[data-clock-part="hours"]')!.textContent).toBe(tc.expectedH);
      expect(container.querySelector('[data-clock-part="minutes"]')!.textContent).toBe(tc.expectedM);
      expect(container.querySelector('[data-clock-part="ampm"]')!.textContent).toBe(tc.expectedAmpm);
    }
  });

  it('week strip: Sunday-first, every weekday Sun..Sat, solid RED on Sunday-today, sole solid GREEN otherwise, month/year/leap boundaries', async () => {
    expect(WEEK_START).toBe(0);

    // Every weekday Sun 2026-12-27 .. Sat 2027-01-02 (also tests year boundary!)
    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      await act(async () => {
        root.render(<ClockCard now={new Date(2026, 11, 27 + dayOffset, 9, 0, 0)} />);
      });

      const cols = getWeekCols(container);
      expect(cols.map(c => c.letter)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
      expect(cols.map(c => c.number)).toEqual(['27', '28', '29', '30', '31', '1', '2']);
      expect(cols.map(c => c.chipCx)).toEqual([...WEEK_STRIP_GEOMETRY.colCenters]);
      cols.forEach(c => {
        expect(c.letterY).toBe(129);
        expect(c.letterFontSize).toBe(9);
        expect(c.letterFontWeight).toBe(700);
        expect(c.chipCy).toBe(146);
        expect(c.chipR).toBe(10);
        expect(c.numberFontSize).toBe(10.5);
        expect(c.numberFontWeight).toBe(700);
        expect(c.chipStroke).toBeNull();
      });

      // Only Sunday letter uses RED
      expect(cols.filter(c => c.letterColor === CLOCK_COLORS.RED)).toHaveLength(1);
      expect(cols[0].letterColor).toBe(CLOCK_COLORS.RED);

      if (dayOffset === 0) {
        // Sunday is today: solid RED chip, white number, no ring, no green chip
        expect(cols[0].chipFill).toBe(CLOCK_COLORS.RED);
        expect(cols[0].numberColor).toBe('#FFFFFF');
        expect(cols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(0);
      } else {
        // Sunday is NOT today: RED_TINT chip, RED number; today is sole solid GREEN chip
        expect(cols[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
        expect(cols[0].numberColor).toBe(CLOCK_COLORS.RED);
        expect(cols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(1);
        expect(cols[dayOffset].letterColor).toBe(CLOCK_COLORS.GREEN);
        expect(cols[dayOffset].chipFill).toBe(CLOCK_COLORS.GREEN);
        expect(cols[dayOffset].numberColor).toBe('#FFFFFF');
      }

      // Every other day (incl. Saturday when not today) is neutral
      for (let i = 1; i < 7; i++) {
        if (i !== dayOffset) {
          expect(cols[i].letterColor).toBe(CLOCK_COLORS.SLATE);
          expect(cols[i].chipFill).toBe(CLOCK_COLORS.CHIP);
          expect(cols[i].numberColor).toBe(CLOCK_COLORS.NAVY);
        }
      }
    }

    // Month boundary: Thu 2026-12-31
    await act(async () => {
      root.render(<ClockCard now={new Date(2026, 11, 31, 23, 59, 0)} />);
    });
    expect(container.querySelector('[data-clock-part="date-row"]')!.textContent).toBe('THU 31-12-2026');
    expect(getWeekCols(container).map(c => c.number)).toEqual(['27', '28', '29', '30', '31', '1', '2']);
    expect(getWeekCols(container)[4].chipFill).toBe(CLOCK_COLORS.GREEN);

    // Leap day: Thu 2024-02-29
    await act(async () => {
      root.render(<ClockCard now={new Date(2024, 1, 29, 9, 0, 0)} />);
    });
    expect(container.querySelector('[data-clock-part="date-row"]')!.textContent).toBe('THU 29-02-2024');
    expect(getWeekCols(container).map(c => c.number)).toEqual(['25', '26', '27', '28', '29', '1', '2']);
    expect(getWeekCols(container)[4].chipFill).toBe(CLOCK_COLORS.GREEN);
  });

  it('updates aria-label at most once per minute, ticks live when uncontrolled, rolls over at midnight, and cleans up timers', async () => {
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');

    vi.setSystemTime(new Date(2026, 11, 28, 15, 22, 6));
    await act(async () => {
      root.render(<ClockCard />);
    });

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-label')).toBe('Clock 03:22:06 PM, Monday 28 December 2026');

    // Advance 3 seconds inside the same minute — visible seconds update, aria-label stays unchanged
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(container.querySelector('[data-clock-part="seconds"]')!.textContent).toBe('09');
    expect(svg.getAttribute('aria-label')).toBe('Clock 03:22:06 PM, Monday 28 December 2026');

    // Advance to next minute (15:23:00) — aria-label updates once
    await act(async () => {
      vi.advanceTimersByTime(51000);
    });
    expect(container.querySelector('[data-clock-part="minutes"]')!.textContent).toBe('23');
    expect(svg.getAttribute('aria-label')).toBe('Clock 03:23:00 PM, Monday 28 December 2026');

    // Jump to Sat 2026-12-26 23:59:59 and resume foreground
    vi.setSystemTime(new Date(2026, 11, 26, 23, 59, 59));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(getWeekCols(container)[6].chipFill).toBe(CLOCK_COLORS.GREEN);

    // Roll over to Sun 2026-12-27 00:00:01 — solid RED chip on Sunday
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    const sundayCols = getWeekCols(container);
    expect(sundayCols.map(c => c.number)).toEqual(['27', '28', '29', '30', '31', '1', '2']);
    expect(sundayCols[0].chipFill).toBe(CLOCK_COLORS.RED);
    expect(sundayCols[0].numberColor).toBe('#FFFFFF');
    expect(sundayCols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(0);

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(clearIntervalSpy).toHaveBeenCalled();
  });
});
