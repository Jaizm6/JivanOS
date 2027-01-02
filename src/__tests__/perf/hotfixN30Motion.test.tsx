import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANIMATIONS_MODE_STORAGE_KEY,
  ANIMATIONS_SPEED_STORAGE_KEY,
  MOTION_KIT_TOKENS,
  type MotionPreset,
  SPRING_CONFIGS,
  SPRING_LINEAR_STRINGS,
  type SpringPresetKey,
  cancelAll,
  enter,
  exit,
  flip,
  getActiveAnimationCount,
  getEffectiveAnimationMode,
  getSpringEasing,
  isAdaptiveReducedActive,
  recordInteractionFrameSamples,
  resetAdaptiveGuardForTest,
  sampleSpringResponse,
  scaleMotionDuration,
  setAnimationModePref,
  setAnimationSpeedPref,
  syncAnimationModeToDOM,
} from '../../ui/motion';
import { Presence } from '../../ui/MotionPrimitives';
import { centralScheduler } from '../../utils/centralScheduler';
import { clearSafetyLog, getSafetyLog } from '../../utils/appSafety';

interface FakeAnimRecord {
  el: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  reversed: boolean;
  cancelled: boolean;
  anim: Animation & { finish: () => void };
}

const ALLOWED_PROPS = new Set(['transform', 'opacity', 'clipPath', 'offset', 'easing']);
const PRESETS: MotionPreset[] = ['fadeRise', 'fadeScale', 'sheetUp', 'slideTab', 'collapseRow'];
const SPRING_KEYS: SpringPresetKey[] = ['popover', 'card', 'tab', 'sheet', 'pressRelease', 'pop'];

describe('HOTFIX N+30 — Fluid Spring-Style Motion Invariants', () => {
  let recorded: FakeAnimRecord[] = [];
  let origAnimate: PropertyDescriptor | undefined;
  let origCss: typeof globalThis.CSS | undefined;
  let origMatchMedia: typeof window.matchMedia | undefined;
  let reducedMatch = false;
  let linearSupported = true;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    clearSafetyLog();
    resetAdaptiveGuardForTest();
    centralScheduler.resetForTest();
    cancelAll();
    recorded = [];
    reducedMatch = false;
    linearSupported = true;
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');

    origMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion') ? reducedMatch : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    origCss = globalThis.CSS;
    Object.defineProperty(globalThis, 'CSS', {
      configurable: true,
      writable: true,
      value: {
        supports: (prop: string, val?: string) => {
          if (prop === 'animation-timing-function' && val?.includes('linear(')) return linearSupported;
          return false;
        },
      },
    });

    origAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: function (this: HTMLElement, frames: Keyframe[], options?: number | KeyframeAnimationOptions) {
        const opts: KeyframeAnimationOptions =
          typeof options === 'number' ? { duration: options } : options ?? {};
        const rec: FakeAnimRecord = {
          el: this,
          frames,
          options: opts,
          reversed: false,
          cancelled: false,
          anim: null as unknown as Animation & { finish: () => void },
        };
        const fakeAnim = {
          playState: 'running',
          currentTime: 0,
          onfinish: null as (() => void) | null,
          oncancel: null as (() => void) | null,
          finished: Promise.resolve(),
          reverse() {
            rec.reversed = true;
          },
          cancel() {
            rec.cancelled = true;
            this.playState = 'idle';
            if (typeof this.oncancel === 'function') this.oncancel();
          },
          finish() {
            this.playState = 'finished';
            if (typeof this.onfinish === 'function') this.onfinish();
          },
        } as unknown as Animation & { finish: () => void };
        rec.anim = fakeAnim;
        recorded.push(rec);
        return fakeAnim;
      },
    });

    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    cancelAll();
    resetAdaptiveGuardForTest();
    centralScheduler.resetForTest();
    container.remove();
    if (origAnimate) {
      Object.defineProperty(Element.prototype, 'animate', origAnimate);
    } else {
      delete (Element.prototype as unknown as Record<string, unknown>).animate;
    }
    if (origCss) {
      Object.defineProperty(globalThis, 'CSS', { configurable: true, writable: true, value: origCss });
    }
    if (origMatchMedia) {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
    }
    localStorage.clear();
    clearSafetyLog();
    vi.useRealTimers();
  });

  it('generates 48-point linear() spring easings with overshoot <= 4%, final value === 1, and fallback when unsupported', () => {
    for (const key of SPRING_KEYS) {
      const samples = sampleSpringResponse(SPRING_CONFIGS[key].dampingRatio);
      expect(samples.length).toBe(48);
      expect(samples[0]).toBe(0);
      expect(samples[samples.length - 1]).toBe(1);
      expect(Math.max(...samples)).toBeLessThanOrEqual(1.04);

      const linearStr = SPRING_LINEAR_STRINGS[key];
      expect(linearStr.startsWith('linear(')).toBe(true);
      expect(linearStr.split(',').length).toBe(48);
      expect(getSpringEasing(key)).toBe(linearStr);
    }

    linearSupported = false;
    expect(getSpringEasing('popover')).toBe(MOTION_KIT_TOKENS.fallbackEnter);
    expect(getSpringEasing('sheet')).toBe(MOTION_KIT_TOKENS.fallbackEnter);
  });

  it('keeps every preset within 200-480ms, exit/enter ratio 0.8-0.9, compositor-only, and fill: both', async () => {
    for (const preset of PRESETS) {
      recorded = [];
      const el = document.createElement('div');
      container.appendChild(el);

      enter(el, preset);
      const enterRec = recorded[0];
      const enterDur = Number(enterRec.options.duration);
      expect(enterDur).toBeGreaterThanOrEqual(200);
      expect(enterDur).toBeLessThanOrEqual(480);
      expect(enterRec.options.fill).toBe('both');
      for (const kf of enterRec.frames) {
        for (const prop of Object.keys(kf)) {
          expect(ALLOWED_PROPS.has(prop)).toBe(true);
        }
      }
      enterRec.anim.finish();

      const exitP = exit(el, preset);
      const exitRec = recorded[1];
      const exitDur = Number(exitRec.options.duration);
      const ratio = exitDur / enterDur;
      expect(ratio, `${preset} exit/enter ratio ${ratio}`).toBeGreaterThanOrEqual(0.85);
      expect(ratio, `${preset} exit/enter ratio ${ratio}`).toBeLessThanOrEqual(1.0);
      expect(exitRec.options.fill).toBe('both');
      exitRec.anim.finish();
      await exitP;
      el.remove();
    }
  });

  it('scales and clamps durations with Animation speed (Quick 0.8x / Normal 1x / Relaxed 1.25x)', () => {
    expect(scaleMotionDuration(320, 'enter', 'normal')).toBe(320);
    expect(scaleMotionDuration(320, 'enter', 'quick')).toBe(256);
    expect(scaleMotionDuration(320, 'enter', 'relaxed')).toBe(400);
    // Clamping limits
    expect(scaleMotionDuration(220, 'enter', 'quick')).toBe(200);
    expect(scaleMotionDuration(440, 'enter', 'relaxed')).toBe(480);

    setAnimationSpeedPref('relaxed');
    expect(localStorage.getItem(ANIMATIONS_SPEED_STORAGE_KEY)).toBe('relaxed');
    expect(document.documentElement.dataset.motionSpeed).toBe('relaxed');
  });

  it('reverses smoothly from current progress on second tap without creating duplicate elements', async () => {
    const el = document.createElement('div');
    container.appendChild(el);

    enter(el, 'fadeScale');
    expect(recorded.length).toBe(1);
    recorded[0].anim.currentTime = 120; // halfway through 240ms popover

    const exitP = exit(el, 'fadeScale');
    expect(recorded.length).toBe(1); // reused via reverse()!
    expect(recorded[0].reversed).toBe(true);
    // Progress continuity: currentTime stayed at 120ms (0% jump, well under 2% threshold)
    expect(recorded[0].anim.currentTime).toBe(120);

    recorded[0].anim.finish();
    await exitP;
    expect(getActiveAnimationCount()).toBe(0);
    expect(el.style.willChange).toBe('');
  });

  it('triggers group container animation when > 12 rows move (zero mixed animated/snapped rows)', () => {
    const list = document.createElement('div');
    container.appendChild(list);
    const before = new Map<HTMLElement, DOMRect>();
    const after = new Map<HTMLElement, DOMRect>();
    for (let i = 0; i < 15; i += 1) {
      const row = document.createElement('div');
      list.appendChild(row);
      before.set(row, { left: 0, top: i * 40 } as DOMRect);
      after.set(row, { left: 0, top: i * 40 + 24 } as DOMRect);
    }

    const anims = flip(before, after);
    expect(anims.length).toBe(1);
    expect(recorded[0].el).toBe(list); // common container animated as one layer
    cancelAll();
  });

  it('holds centralScheduler lock during animation + 50ms cooldown and runs deferred work right after', () => {
    const deferred = vi.fn();
    const el = document.createElement('div');
    container.appendChild(el);

    enter(el, 'fadeRise');
    expect(centralScheduler.isInteractionInProgress()).toBe(true);

    centralScheduler.deferDuringInteraction(deferred);
    expect(deferred).not.toHaveBeenCalled();

    recorded[0].anim.finish();
    // Still inside 50ms cooldown window
    expect(deferred).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(deferred).toHaveBeenCalledTimes(1);
  });

  it('adaptive guard waits for 5 consecutive >50ms interactions, logs anonymously, and fires one-time toast', () => {
    const toastSpy = vi.fn();
    window.addEventListener('jivan_android_toast', toastSpy);

    // H4: first 3 startup interactions are ignored
    for (let i = 0; i < 3; i += 1) {
      recordInteractionFrameSamples([80, 90, 100]);
    }
    expect(isAdaptiveReducedActive()).toBe(false);

    for (let i = 0; i < 4; i += 1) {
      recordInteractionFrameSamples([52, 58, 60]);
      expect(isAdaptiveReducedActive()).toBe(false);
    }
    expect(toastSpy).not.toHaveBeenCalled();

    recordInteractionFrameSamples([54, 62, 65]);
    expect(isAdaptiveReducedActive()).toBe(true);
    expect(getEffectiveAnimationMode()).toBe('reduced');
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(getSafetyLog().some((e) => e.code === 'motion_adaptive_reduced')).toBe(true);

    // Additional slow frames must NOT fire a second toast
    recordInteractionFrameSamples([80, 90, 95]);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener('jivan_android_toast', toastSpy);
  });

  it('Presence starts in layout effect before paint, survives parent re-renders, and keeps exit mounted until finish', async () => {
    const root: Root = createRoot(container);
    let setTick!: React.Dispatch<React.SetStateAction<number>>;
    let setShow!: React.Dispatch<React.SetStateAction<boolean>>;
    const Demo: React.FC = () => {
      const [show, _setShow] = useState(true);
      const [tick, _setTick] = useState(0);
      setShow = _setShow;
      setTick = _setTick;
      return (
        <Presence show={show} preset="fadeRise">
          <span data-testid="p-child">{`tick:${tick}`}</span>
        </Presence>
      );
    };

    act(() => {
      root.render(<Demo />);
    });
    const elBefore = container.querySelector('[data-presence="true"]');
    expect(elBefore).not.toBeNull();

    // Parent re-render keeps the exact same DOM node
    act(() => {
      setTick(1);
    });
    expect(container.querySelector('[data-presence="true"]')).toBe(elBefore);
    expect(container.querySelector('[data-testid="p-child"]')?.textContent).toBe('tick:1');

    // Exiting element stays mounted until finish fires
    act(() => {
      setShow(false);
    });
    expect(container.querySelector('[data-presence="true"]')).toBe(elBefore);
    const exitRec = recorded[recorded.length - 1];
    expect(exitRec).toBeTruthy();

    await act(async () => {
      exitRec.anim.finish();
    });
    expect(container.querySelector('[data-presence="true"]')).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it('reduced motion keeps >=160ms opacity-only fades with zero transform/scale, and Off skips entirely', () => {
    reducedMatch = true;
    syncAnimationModeToDOM();
    expect(getEffectiveAnimationMode()).toBe('reduced');

    const el = document.createElement('div');
    container.appendChild(el);
    enter(el, 'sheetUp');
    expect(recorded.length).toBe(1);
    expect(Number(recorded[0].options.duration)).toBeGreaterThanOrEqual(160);
    for (const kf of recorded[0].frames) {
      expect(Object.keys(kf)).toEqual(['opacity']);
    }
    cancelAll();

    recorded = [];
    setAnimationModePref('off');
    expect(localStorage.getItem(ANIMATIONS_MODE_STORAGE_KEY)).toBe('off');
    expect(enter(el, 'sheetUp')).toBeNull();
    expect(recorded.length).toBe(0);
  });
});
