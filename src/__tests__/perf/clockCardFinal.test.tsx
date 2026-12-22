import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarClockCard } from '../../components/layout/SidebarClockCard';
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
  DIGITAL_CLOCK_GEOMETRY,
  SQUIRCLE_PATH_D,
  TICK_CURVE,
  VERTICAL_BALANCE,
  WEEK_START,
  WEEK_STRIP_GEOMETRY,
  computeClockHandAngles,
  pointAtArcFraction,
} from '../../components/layout/clockCardConstants';

type MockFonts = {
  load: ReturnType<typeof vi.fn>;
  check?: ReturnType<typeof vi.fn>;
};

function setMockDocumentFonts(fonts: MockFonts | undefined) {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: fonts,
  });
}

function getWeekCols(container: HTMLElement) {
  return Array.from(container.querySelectorAll('[data-week-col]')).map(col => {
    const letter = col.querySelector('[data-week-letter]')!;
    const circle = col.querySelector('[data-week-chip-circle]')!;
    const numText = col.querySelector('[data-week-chip-text]')!;
    return {
      isoDate: col.getAttribute('data-date-iso'),
      letter: letter.textContent,
      letterColor: letter.getAttribute('fill'),
      letterY: letter.getAttribute('y'),
      letterFontSize: letter.getAttribute('font-size'),
      letterFont: letter.getAttribute('font-family'),
      chipFill: circle.getAttribute('fill'),
      chipStroke: circle.getAttribute('stroke'),
      chipStrokeWidth: circle.getAttribute('stroke-width'),
      chipCx: Number(circle.getAttribute('cx')),
      chipCy: Number(circle.getAttribute('cy')),
      chipR: Number(circle.getAttribute('r')),
      number: numText.textContent,
      numberColor: numText.getAttribute('fill'),
      numberFontSize: numText.getAttribute('font-size'),
      numberFont: numText.getAttribute('font-family'),
    };
  });
}

function getRotationAngle(transform: string | null): number {
  const m = transform?.match(/rotate\(([-0-9.]+)/);
  return m ? Number(m[1]) : NaN;
}

describe('HOTFIX N+10 — Clock Card Final Design (Squircle Left, Digital Right, Sunday-First Week Strip)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFontsDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 11, 51, 53)); // Mon 2026-12-21 11:51:53 AM
    originalFontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    setMockDocumentFonts({
      load: vi.fn().mockResolvedValue([]),
      check: vi.fn().mockReturnValue(true),
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    if (originalFontsDescriptor) {
      Object.defineProperty(document, 'fonts', originalFontsDescriptor);
    } else {
      delete (document as any).fonts;
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('defines exact N+10 colour tokens once and blocks first paint until Roboto Condensed 700 loads', async () => {
    expect(CLOCK_COLORS).toMatchObject({
      RED: '#B5122B',
      NAVY: '#0F172A',
      GREEN: '#0F7A3A',
      SLATE: '#64748B',
      DIVIDER: '#DCDFE8',
      FACE: '#F7F8FC',
      GREEN_TINT: '#E6F6EA',
      GREEN_BORDER: '#9FD3AE',
      CHIP: '#F1F3F9',
      RED_TINT: '#FDE8EB',
      CARD_BORDER: '#C9CFDD',
    });

    let resolveFont!: (value: unknown[]) => void;
    const pendingPromise = new Promise<unknown[]>(res => {
      resolveFont = res;
    });
    const loadSpy = vi.fn().mockReturnValue(pendingPromise);
    setMockDocumentFonts({
      load: loadSpy,
      check: vi.fn().mockReturnValue(false),
    });

    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    expect(loadSpy).toHaveBeenCalledWith(CLOCK_FONT_LOAD_SPEC);
    expect(container.querySelector('svg')).toBeNull();

    await act(async () => {
      resolveFont([]);
      await pendingPromise;
    });

    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('renders 400x170 card, r=22, border #C9CFDD, zero margins/min-height, and vertical symmetry ±1', async () => {
    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    const section = container.querySelector('[data-clock-card="final"]')!;
    const svg = section.querySelector('svg')!;
    const rect = svg.querySelector('[data-clock-part="card-bg"]')!;

    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${CLOCK_CARD_WIDTH} ${CLOCK_CARD_HEIGHT}`);
    expect(section.className).not.toMatch(/\b(min-h-|m-|mt-|mb-|mx-|my-)/);
    const svgClass = svg.getAttribute('class') || '';
    expect(svgClass).not.toMatch(/\b(min-h-|m-|mt-|mb-|mx-|my-)/);
    expect(svgClass).toContain('aspect-[400/170]');

    expect(rect.getAttribute('rx')).toBe(String(CLOCK_CARD_RADIUS));
    expect(rect.getAttribute('fill')).toBe(CLOCK_COLORS.CARD_BG);
    expect(rect.getAttribute('stroke')).toBe(CLOCK_COLORS.CARD_BORDER);
    expect(rect.getAttribute('stroke-width')).toBe('1');

    // Vertical balance: digital top y=20 to week strip bottom y=150 (top gap 20, bottom gap 20 ±1)
    const pillY = Number(svg.querySelector('[data-clock-part="ampm-pill-rect"]')!.getAttribute('y'));
    const digitTop = Number(svg.querySelector('[data-clock-part="hours"]')!.getAttribute('y')) - 60;
    const chip = svg.querySelector('[data-week-chip-circle="0"]')!;
    const weekBottom = Number(chip.getAttribute('cy')) + Number(chip.getAttribute('r'));
    const topGap = Math.min(pillY, digitTop);
    const bottomGap = CLOCK_CARD_HEIGHT - weekBottom;

    expect(topGap).toBe(VERTICAL_BALANCE.digitalTopY);
    expect(weekBottom).toBe(VERTICAL_BALANCE.weekStripBottomY);
    expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(1);

    // Vertical divider at x=171, y=23..147
    const vDiv = svg.querySelector('[data-clock-part="vertical-divider"]')!;
    expect(vDiv.getAttribute('x1')).toBe('171');
    expect(vDiv.getAttribute('x2')).toBe('171');
    expect(vDiv.getAttribute('y1')).toBe('23');
    expect(vDiv.getAttribute('y2')).toBe('147');
    expect(vDiv.getAttribute('stroke')).toBe(CLOCK_COLORS.DIVIDER);
  });

  it('renders 145x145 squircle at (85,85), 60 equal-arc ticks (<=1%), 12 numerals, and >=2px hand-to-tick clearance', async () => {
    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    const squircle = container.querySelector('[data-clock-part="squircle"]')!;
    expect(squircle.getAttribute('d')).toBe(SQUIRCLE_PATH_D);
    expect(squircle.getAttribute('fill')).toBe(CLOCK_COLORS.FACE);
    expect(squircle.getAttribute('stroke')).toBe(CLOCK_COLORS.NAVY);
    expect(squircle.getAttribute('stroke-width')).toBe('5');
    // At least 96 path points + closing Z
    const pointCount = (SQUIRCLE_PATH_D.match(/[ML]/g) || []).length;
    expect(pointCount).toBeGreaterThanOrEqual(96);

    // 60 ticks spaced evenly by arc length within 1%
    const tickEls = container.querySelectorAll('[data-clock-tick]');
    expect(tickEls).toHaveLength(60);
    expect(ANALOG_TICKS).toHaveLength(60);

    const expectedArcStep = TICK_CURVE.perimeter / 60;
    for (let k = 0; k < 60; k++) {
      const a = pointAtArcFraction(TICK_CURVE, ANALOG_TICKS[k].arcFraction);
      const b = pointAtArcFraction(TICK_CURVE, ANALOG_TICKS[(k + 1) % 60].arcFraction);
      const chordDist = Math.hypot(b.x - a.x, b.y - a.y);
      expect(Math.abs(chordDist - expectedArcStep) / expectedArcStep).toBeLessThanOrEqual(0.01);
    }

    // 12 o'clock tick is RED 8 long 3.4 wide; hour ticks NAVY 8 long 2.6 wide; minute ticks SLATE 4.5 long 1.1 wide
    expect(tickEls[0].getAttribute('stroke')).toBe(CLOCK_COLORS.RED);
    expect(tickEls[0].getAttribute('stroke-width')).toBe('3.4');
    expect(tickEls[0].getAttribute('stroke-linecap')).toBe('round');
    expect(tickEls[5].getAttribute('stroke')).toBe(CLOCK_COLORS.NAVY);
    expect(tickEls[5].getAttribute('stroke-width')).toBe('2.6');
    expect(tickEls[1].getAttribute('stroke')).toBe(CLOCK_COLORS.SLATE);
    expect(tickEls[1].getAttribute('stroke-width')).toBe('1.1');

    // Hand-to-tick clearance >= 2px across all 60 ticks and max hand tip (56)
    const minTickInnerRadius = Math.min(
      ...ANALOG_TICKS.map(t =>
        Math.hypot(t.x2 - ANALOG_CLOCK_GEOMETRY.cx, t.y2 - ANALOG_CLOCK_GEOMETRY.cy)
      )
    );
    expect(minTickInnerRadius - ANALOG_CLOCK_GEOMETRY.secondHandTipRadius).toBeGreaterThanOrEqual(2);
    expect(minTickInnerRadius - ANALOG_CLOCK_GEOMETRY.minuteHandTipRadius).toBeGreaterThanOrEqual(2);
    expect(minTickInnerRadius - ANALOG_CLOCK_GEOMETRY.hourHandTipRadius).toBeGreaterThanOrEqual(2);

    // 12 numerals, bold 800, 14px, 12 in RED, others NAVY
    const numEls = container.querySelectorAll('[data-clock-numeral]');
    expect(numEls).toHaveLength(12);
    expect(ANALOG_NUMERALS[0].num).toBe(12);
    expect(numEls[0].textContent).toBe('12');
    expect(numEls[0].getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(numEls[0].getAttribute('font-size')).toBe('14');
    expect(numEls[0].getAttribute('font-weight')).toBe('800');
    expect(numEls[0].getAttribute('text-anchor')).toBe('middle');
    expect(numEls[0].getAttribute('dominant-baseline')).toBe('central');
    expect(numEls[3].textContent).toBe('3');
    expect(numEls[3].getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);

    // Exact hand polygon shapes & centre cap
    const hourHand = container.querySelector('[data-clock-hand="hour"]')!;
    const minuteHand = container.querySelector('[data-clock-hand="minute"]')!;
    const secondHand = container.querySelector('[data-clock-hand="second"]')!;
    expect(hourHand.getAttribute('points')).toBe(ANALOG_CLOCK_GEOMETRY.hourHandPoints);
    expect(hourHand.getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(hourHand.getAttribute('stroke')).toBe(CLOCK_COLORS.FACE);
    expect(minuteHand.getAttribute('points')).toBe(ANALOG_CLOCK_GEOMETRY.minuteHandPoints);
    expect(minuteHand.getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);
    expect(minuteHand.getAttribute('stroke')).toBe(CLOCK_COLORS.FACE);
    expect(secondHand.getAttribute('stroke')).toBe(CLOCK_COLORS.GREEN);
    expect(secondHand.getAttribute('stroke-width')).toBe('2');
    expect(secondHand.getAttribute('y1')).toBe(String(ANALOG_CLOCK_GEOMETRY.cy + 16));
    expect(secondHand.getAttribute('y2')).toBe(String(ANALOG_CLOCK_GEOMETRY.cy - 56));
  });

  it('matches exact hand angles for 12:00:00, 03:00:00, 06:00:00, 09:00:00, and 11:51:53', async () => {
    const cases = [
      { h: 12, m: 0, s: 0 },
      { h: 3, m: 0, s: 0 },
      { h: 6, m: 0, s: 0 },
      { h: 9, m: 0, s: 0 },
      { h: 11, m: 51, s: 53 },
    ];

    for (const tc of cases) {
      vi.setSystemTime(new Date(2026, 11, 21, tc.h, tc.m, tc.s));
      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);
      await act(async () => {
        root.render(<SidebarClockCard />);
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

  it('renders digital block with exact positions, textLength, dot colon, AM/PM pill above seconds, date row, and zero ghost segments', async () => {
    vi.setSystemTime(new Date(2026, 11, 21, 23, 51, 53)); // Mon 21 Dec 2026, 11:51:53 PM
    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    const hours = container.querySelector('[data-clock-part="hours"]')!;
    const minutes = container.querySelector('[data-clock-part="minutes"]')!;
    const seconds = container.querySelector('[data-clock-part="seconds"]')!;
    const colonDots = container.querySelectorAll('[data-clock-part="colon-dot"]');
    const pillRect = container.querySelector('[data-clock-part="ampm-pill-rect"]')!;
    const ampm = container.querySelector('[data-clock-part="ampm"]')!;
    const dateDivider = container.querySelector('[data-clock-part="date-divider"]')!;
    const dateRow = container.querySelector('[data-clock-part="date-row"]')!;

    // Hours "11"
    expect(hours.textContent).toBe('11');
    expect(hours.getAttribute('x')).toBe('182');
    expect(hours.getAttribute('y')).toBe('80');
    expect(hours.getAttribute('textLength')).toBe('68');
    expect(hours.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
    expect(hours.getAttribute('font-size')).toBe('84');
    expect(hours.getAttribute('font-weight')).toBe('700');
    expect(hours.getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(hours.getAttribute('font-family')).toBe(CLOCK_FONT_FAMILY);

    // Minutes "51"
    expect(minutes.textContent).toBe('51');
    expect(minutes.getAttribute('x')).toBe('270');
    expect(minutes.getAttribute('y')).toBe('80');
    expect(minutes.getAttribute('textLength')).toBe('68');
    expect(minutes.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
    expect(minutes.getAttribute('font-size')).toBe('84');
    expect(minutes.getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);

    // Colon: two NAVY circles r=3.8 at x=260, y=40 and y=60
    expect(colonDots).toHaveLength(2);
    expect(colonDots[0].getAttribute('cx')).toBe('260');
    expect(colonDots[0].getAttribute('cy')).toBe('40');
    expect(colonDots[0].getAttribute('r')).toBe('3.8');
    expect(colonDots[0].getAttribute('fill')).toBe(CLOCK_COLORS.NAVY);
    expect(colonDots[1].getAttribute('cx')).toBe('260');
    expect(colonDots[1].getAttribute('cy')).toBe('60');
    expect(colonDots[1].getAttribute('r')).toBe('3.8');

    // Seconds "53"
    expect(seconds.textContent).toBe('53');
    expect(seconds.getAttribute('x')).toBe('344');
    expect(seconds.getAttribute('y')).toBe('80');
    expect(seconds.getAttribute('textLength')).toBe('39');
    expect(seconds.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs');
    expect(seconds.getAttribute('font-size')).toBe('47');
    expect(seconds.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN);

    // AM/PM pill above seconds at (344, 20), 39x19
    expect(pillRect.getAttribute('x')).toBe('344');
    expect(pillRect.getAttribute('y')).toBe('20');
    expect(pillRect.getAttribute('width')).toBe('39');
    expect(pillRect.getAttribute('height')).toBe('19');
    expect(pillRect.getAttribute('rx')).toBe('9.5');
    expect(pillRect.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN_TINT);
    expect(pillRect.getAttribute('stroke')).toBe(CLOCK_COLORS.GREEN_BORDER);
    expect(pillRect.getAttribute('stroke-width')).toBe('1.2');
    expect(ampm.textContent).toBe('PM');
    expect(ampm.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN);
    expect(ampm.getAttribute('font-size')).toBe('11');

    // Date row & divider
    expect(dateDivider.getAttribute('y1')).toBe('92');
    expect(dateDivider.getAttribute('y2')).toBe('92');
    expect(dateDivider.getAttribute('x1')).toBe('182');
    expect(dateDivider.getAttribute('x2')).toBe('383');
    expect(dateRow.textContent).toBe('MON 21 DECEMBER 2026');
    expect(dateRow.getAttribute('y')).toBe('110');
    expect(dateRow.getAttribute('font-size')).toBe('14');
    expect(dateRow.getAttribute('textLength')).toBe(String(DIGITAL_CLOCK_GEOMETRY.dateTextLength));
    expect(dateRow.querySelector('[data-clock-part="date-day"]')!.getAttribute('fill')).toBe(CLOCK_COLORS.RED);
    expect(dateRow.querySelector('[data-clock-part="date-year"]')!.getAttribute('fill')).toBe(CLOCK_COLORS.GREEN);

    // Zero ghost / unlit / shadow segment elements
    expect(container.querySelectorAll('[data-ghost], [data-unlit], filter, feDropShadow')).toHaveLength(0);
  });

  it('N+10 week strip: Sunday-first, only Sunday uses RED, Sunday-today keeps RED-TINT + 1.5px RED ring (no green fill)', async () => {
    expect(WEEK_START).toBe(0);

    // Mon 2026-12-21
    vi.setSystemTime(new Date(2026, 11, 21, 10, 0, 0));
    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    let cols = getWeekCols(container);
    expect(cols.map(c => c.letter)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    expect(cols.map(c => c.number)).toEqual(['20', '21', '22', '23', '24', '25', '26']);
    expect(cols.map(c => c.chipCx)).toEqual([...WEEK_STRIP_GEOMETRY.colCenters]);
    cols.forEach(c => {
      expect(c.letterY).toBe('123');
      expect(c.letterFontSize).toBe('9');
      expect(c.chipCy).toBe(140);
      expect(c.chipR).toBe(10);
      expect(c.numberFontSize).toBe('10.5');
    });

    // Only Sunday letter is RED; today (Mon) is GREEN; rest SLATE
    expect(cols.filter(c => c.letterColor === CLOCK_COLORS.RED)).toHaveLength(1);
    expect(cols[0].letterColor).toBe(CLOCK_COLORS.RED);
    expect(cols[1].letterColor).toBe(CLOCK_COLORS.GREEN);
    for (let i = 2; i < 7; i++) {
      expect(cols[i].letterColor).toBe(CLOCK_COLORS.SLATE);
    }

    // Only Sunday chip uses RED/RED_TINT; today (Mon) is sole solid GREEN chip; Saturday neutral CHIP/NAVY
    expect(cols[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
    expect(cols[0].numberColor).toBe(CLOCK_COLORS.RED);
    expect(cols[1].chipFill).toBe(CLOCK_COLORS.GREEN);
    expect(cols[1].numberColor).toBe(CLOCK_COLORS.WHITE);
    for (let i = 2; i < 7; i++) {
      expect(cols[i].chipFill).toBe(CLOCK_COLORS.CHIP);
      expect(cols[i].numberColor).toBe(CLOCK_COLORS.NAVY);
    }
    expect(cols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(1);
    expect(cols.filter(c => c.chipFill === CLOCK_COLORS.RED_TINT || c.chipFill === CLOCK_COLORS.RED)).toHaveLength(1);

    // Every day of the week (Sun Dec 20 .. Sat Dec 26) + year boundary (Fri 2027-01-01) + leap day (2024-02-29)
    for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
      vi.setSystemTime(new Date(2026, 11, 20 + dayOffset, 9, 0, 0));
      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);
      await act(async () => {
        root.render(<SidebarClockCard />);
      });

      cols = getWeekCols(container);
      expect(cols.map(c => c.number)).toEqual(['20', '21', '22', '23', '24', '25', '26']);
      expect(cols.filter(c => c.letterColor === CLOCK_COLORS.RED)).toHaveLength(1);
      expect(cols[0].letterColor).toBe(CLOCK_COLORS.RED);
      expect(cols[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
      expect(cols[0].numberColor).toBe(CLOCK_COLORS.RED);

      if (dayOffset === 0) {
        // Sunday is today: keeps RED_TINT w/ RED number, 1.5px RED ring, NO solid GREEN fill
        expect(cols[0].chipStroke).toBe(CLOCK_COLORS.RED);
        expect(cols[0].chipStrokeWidth).toBe('1.5');
        expect(cols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(0);
      } else {
        expect(cols[0].chipStrokeWidth).toBe('0');
        expect(cols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(1);
        expect(cols[dayOffset].chipFill).toBe(CLOCK_COLORS.GREEN);
        expect(cols[dayOffset].numberColor).toBe(CLOCK_COLORS.WHITE);
        expect(cols[dayOffset].letterColor).toBe(CLOCK_COLORS.GREEN);
      }
      if (dayOffset !== 6) {
        expect(cols[6].chipFill).toBe(CLOCK_COLORS.CHIP);
        expect(cols[6].letterColor).toBe(CLOCK_COLORS.SLATE);
      }
    }

    // Year boundary: Fri 2027-01-01 -> Dec 27..Jan 2
    vi.setSystemTime(new Date(2027, 0, 1, 9, 0, 0));
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<SidebarClockCard />);
    });
    cols = getWeekCols(container);
    expect(cols.map(c => c.number)).toEqual(['27', '28', '29', '30', '31', '1', '2']);
    expect(cols[5].chipFill).toBe(CLOCK_COLORS.GREEN);

    // Leap day: Thu 2024-02-29 -> Feb 25..Mar 2
    vi.setSystemTime(new Date(2024, 1, 29, 9, 0, 0));
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<SidebarClockCard />);
    });
    cols = getWeekCols(container);
    expect(cols.map(c => c.number)).toEqual(['25', '26', '27', '28', '29', '1', '2']);
    expect(cols[4].chipFill).toBe(CLOCK_COLORS.GREEN);
  });

  it('rolls over cleanly at midnight (including Saturday->Sunday week shift) and cleans up all timers', async () => {
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');

    vi.setSystemTime(new Date(2026, 11, 21, 23, 59, 59));
    await act(async () => {
      root.render(<SidebarClockCard />);
    });

    expect(getWeekCols(container)[1].chipFill).toBe(CLOCK_COLORS.GREEN);

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(getWeekCols(container)[1].chipFill).toBe(CLOCK_COLORS.CHIP);
    expect(getWeekCols(container)[2].chipFill).toBe(CLOCK_COLORS.GREEN);

    // Jump to Sat 2026-12-26 23:59:59 and return to foreground
    vi.setSystemTime(new Date(2026, 11, 26, 23, 59, 59));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(getWeekCols(container)[6].chipFill).toBe(CLOCK_COLORS.GREEN);

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    const sundayCols = getWeekCols(container);
    expect(sundayCols.map(c => c.number)).toEqual(['27', '28', '29', '30', '31', '1', '2']);
    expect(sundayCols[0].chipFill).toBe(CLOCK_COLORS.RED_TINT);
    expect(sundayCols[0].chipStroke).toBe(CLOCK_COLORS.RED);
    expect(sundayCols[0].chipStrokeWidth).toBe('1.5');
    expect(sundayCols.filter(c => c.chipFill === CLOCK_COLORS.GREEN)).toHaveLength(0);

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(clearIntervalSpy).toHaveBeenCalled();
  });
});
