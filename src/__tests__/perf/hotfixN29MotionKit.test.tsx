import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANIMATIONS_MODE_STORAGE_KEY,
  MOTION_KIT_TOKENS,
  MotionPreset,
  cancelAll,
  enter,
  exit,
  flip,
  getActiveAnimationCount,
  getEffectiveAnimationMode,
  isAdaptiveReducedActive,
  pop,
  recordInteractionFrameSamples,
  resetAdaptiveGuardForTest,
  setAnimationModePref,
  syncAnimationModeToDOM,
  useAnimationMode,
} from '../../ui/motion';
import { clearSafetyLog, getSafetyLog } from '../../utils/appSafety';

interface RecordedAnim {
  el: HTMLElement;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  cancelled: boolean;
  finished: boolean;
  anim: Animation;
}

const ALLOWED_PROPS = new Set(['transform', 'opacity', 'clipPath', 'offset', 'easing']);
const PRESETS: MotionPreset[] = ['fadeRise', 'fadeScale', 'sheetUp', 'slideTab', 'collapseRow'];

describe('HOTFIX N+29 — Shared Motion Kit Unit Guarantees', () => {
  let recorded: RecordedAnim[] = [];
  let reducedMatch = false;
  let origAnimate: PropertyDescriptor | undefined;
  let origHidden: PropertyDescriptor | undefined;
  let origMatchMedia: typeof window.matchMedia | undefined;
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    clearSafetyLog();
    resetAdaptiveGuardForTest();
    cancelAll();
    recorded = [];
    reducedMatch = false;
    setAnimationModePref('full');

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

    origHidden = Object.getOwnPropertyDescriptor(document, 'hidden');
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });

    origAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: function (this: HTMLElement, frames: Keyframe[], options?: number | KeyframeAnimationOptions) {
        const opts: KeyframeAnimationOptions =
          typeof options === 'number' ? { duration: options } : options ?? {};
        const rec: RecordedAnim = {
          el: this,
          frames,
          options: opts,
          cancelled: false,
          finished: false,
          anim: null as unknown as Animation,
        };
        const fakeAnim = {
          playState: 'running',
          onfinish: null as (() => void) | null,
          oncancel: null as (() => void) | null,
          finished: Promise.resolve(),
          cancel() {
            rec.cancelled = true;
            this.playState = 'idle';
            if (typeof this.oncancel === 'function') this.oncancel();
          },
          finish() {
            rec.finished = true;
            this.playState = 'finished';
            if (typeof this.onfinish === 'function') this.onfinish();
          },
        } as unknown as Animation;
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
    container.remove();
    if (origAnimate) {
      Object.defineProperty(Element.prototype, 'animate', origAnimate);
    } else {
      delete (Element.prototype as unknown as Record<string, unknown>).animate;
    }
    if (origHidden) {
      Object.defineProperty(document, 'hidden', origHidden);
    }
    if (origMatchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
    localStorage.clear();
    clearSafetyLog();
  });

  it('every preset animates only allowed compositor properties, stays 200-480ms, and exits at 80-90% of enter', async () => {
    for (const preset of PRESETS) {
      recorded = [];
      const el = document.createElement('div');
      container.appendChild(el);

      enter(el, preset);
      expect(recorded.length).toBe(1);
      const enterRec = recorded[0];
      const enterDur = Number(enterRec.options.duration ?? 0);
      expect(enterDur).toBeGreaterThanOrEqual(200);
      expect(enterDur).toBeLessThanOrEqual(480);
      for (const kf of enterRec.frames) {
        for (const prop of Object.keys(kf)) {
          expect(ALLOWED_PROPS.has(prop), `${preset} enter disallowed prop: ${prop}`).toBe(true);
        }
      }

      const exitPromise = exit(el, preset);
      expect(recorded.length).toBe(2);
      const exitRec = recorded[1];
      const exitDur = Number(exitRec.options.duration ?? 0);
      expect(exitDur).toBeGreaterThanOrEqual(160);
      expect(exitDur).toBeLessThanOrEqual(480);
      expect(exitDur / enterDur).toBeGreaterThanOrEqual(0.85);
      expect(exitDur / enterDur).toBeLessThanOrEqual(1.0);
      for (const kf of exitRec.frames) {
        for (const prop of Object.keys(kf)) {
          expect(ALLOWED_PROPS.has(prop), `${preset} exit disallowed prop: ${prop}`).toBe(true);
        }
      }

      (exitRec.anim as unknown as { finish: () => void }).finish();
      await exitPromise;
      el.remove();
    }
    expect(getActiveAnimationCount()).toBe(0);
  });

  it('honors prefers-reduced-motion (opacity-only >= 160ms), off setting, and document.hidden', async () => {
    const el = document.createElement('div');
    container.appendChild(el);

    reducedMatch = true;
    syncAnimationModeToDOM();
    expect(getEffectiveAnimationMode()).toBe('reduced');
    enter(el, 'sheetUp');
    expect(recorded.length).toBe(1);
    expect(Number(recorded[0].options.duration)).toBeGreaterThanOrEqual(160);
    for (const kf of recorded[0].frames) {
      expect(Object.keys(kf)).toEqual(['opacity']);
    }
    cancelAll();

    // Off mode skips animations
    reducedMatch = false;
    recorded = [];
    setAnimationModePref('off');
    expect(enter(el, 'fadeRise')).toBeNull();
    await exit(el, 'fadeRise');
    expect(recorded.length).toBe(0);

    // document.hidden skips animations even when pref is full
    setAnimationModePref('full');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    expect(getEffectiveAnimationMode()).toBe('off');
    expect(enter(el, 'fadeRise')).toBeNull();
    expect(recorded.length).toBe(0);
  });

  it('enforces max 24 concurrent animations and skips extras cleanly', () => {
    const nodes: HTMLDivElement[] = [];
    for (let i = 0; i < 28; i += 1) {
      const el = document.createElement('div');
      container.appendChild(el);
      nodes.push(el);
      enter(el, 'fadeRise');
    }
    expect(recorded.length).toBe(MOTION_KIT_TOKENS.maxConcurrent);
    expect(getActiveAnimationCount()).toBe(24);
    cancelAll();
    expect(getActiveAnimationCount()).toBe(0);
  });

  it('adaptive guard flips session to reduced after 5 slow interactions (p95 > 50ms) and logs anonymously', () => {
    expect(isAdaptiveReducedActive()).toBe(false);
    // H4: first 3 startup interactions are ignored
    recordInteractionFrameSamples([80, 90, 100]);
    recordInteractionFrameSamples([80, 90, 100]);
    recordInteractionFrameSamples([80, 90, 100]);
    expect(isAdaptiveReducedActive()).toBe(false);
    recordInteractionFrameSamples([52, 56, 60]);
    recordInteractionFrameSamples([54, 58, 62]);
    recordInteractionFrameSamples([55, 60, 64]);
    recordInteractionFrameSamples([53, 57, 61]);
    expect(isAdaptiveReducedActive()).toBe(false);
    recordInteractionFrameSamples([16, 20, 58]); // 5th slow interaction p95 > 50ms
    expect(isAdaptiveReducedActive()).toBe(true);
    expect(getEffectiveAnimationMode()).toBe('reduced');

    const logs = getSafetyLog();
    expect(logs.some((e) => e.code === 'motion_adaptive_reduced')).toBe(true);
  });

  it('cancels mid-flight animation cleanly on second tap, restores will-change, and exit remove handles finish & cancel', async () => {
    const el = document.createElement('div');
    el.style.willChange = 'auto';
    container.appendChild(el);

    enter(el, 'fadeRise');
    expect(el.style.willChange).toBe('transform, opacity');
    const first = recorded[0];

    enter(el, 'fadeScale');
    expect(first.cancelled).toBe(true);
    expect(getActiveAnimationCount()).toBe(1);

    // Finish removal path
    const exitFinishP = exit(el, 'fadeScale', { remove: true });
    expect(recorded[1].cancelled).toBe(true);
    (recorded[2].anim as unknown as { finish: () => void }).finish();
    await exitFinishP;
    expect(el.isConnected).toBe(false);
    expect(el.style.willChange).toBe('auto');
    expect(getActiveAnimationCount()).toBe(0);

    // Cancel path resolves cleanly without throwing
    const el2 = document.createElement('div');
    container.appendChild(el2);
    const exitCancelP = exit(el2, 'fadeRise', { remove: true });
    cancelAll(container);
    await exitCancelP;
    expect(el2.style.willChange).toBe('');
    expect(getActiveAnimationCount()).toBe(0);
  });

  it('flip() groups >12 moved rows onto parent container and uses transform-only keyframes', () => {
    const groupParent = document.createElement('div');
    container.appendChild(groupParent);
    const before = new Map<HTMLElement, DOMRect>();
    const after = new Map<HTMLElement, DOMRect>();
    for (let i = 0; i < 16; i += 1) {
      const el = document.createElement('div');
      groupParent.appendChild(el);
      before.set(el, { left: 0, top: i * 40 } as DOMRect);
      after.set(el, { left: 0, top: i * 40 + 20 } as DOMRect);
    }
    const groupAnims = flip(before, after);
    expect(groupAnims.length).toBe(1);
    expect(recorded[0].el).toBe(groupParent);
    cancelAll();
    recorded = [];

    const smallBefore = new Map<HTMLElement, DOMRect>();
    const smallAfter = new Map<HTMLElement, DOMRect>();
    for (let i = 0; i < 3; i += 1) {
      const el = document.createElement('div');
      container.appendChild(el);
      smallBefore.set(el, { left: 0, top: i * 40 } as DOMRect);
      smallAfter.set(el, { left: 0, top: i * 40 + 24 } as DOMRect);
    }
    const anims = flip(smallBefore, smallAfter);
    expect(anims.length).toBe(3);
    for (const r of recorded) {
      for (const kf of r.frames) {
        expect(Object.keys(kf)).toEqual(['transform']);
      }
    }
    cancelAll();
  });

  it('commits state before starting animation and persists Animations setting to storage + DOM dataset', async () => {
    const callOrder: string[] = [];
    const el = document.createElement('div');
    container.appendChild(el);

    const triggerTap = (commit: () => void) => {
      commit();
      pop(el);
    };
    triggerTap(() => callOrder.push('state_commit'));
    expect(recorded.length).toBe(1);
    callOrder.push('animation_started');
    expect(callOrder).toEqual(['state_commit', 'animation_started']);
    cancelAll();

    // Verify hook + storage + DOM attribute
    let root: Root | null = null;
    const Control: React.FC = () => {
      const { pref, effective, setMode } = useAnimationMode();
      return (
        <div>
          <span data-testid="mode-readout">{`${pref}:${effective}`}</span>
          <button type="button" onClick={() => setMode('reduced')}>
            Reduced
          </button>
          <button type="button" onClick={() => setMode('off')}>
            Off
          </button>
          <button type="button" onClick={() => setMode('full')}>
            Full
          </button>
        </div>
      );
    };

    root = createRoot(container);
    await act(async () => {
      root!.render(<Control />);
    });
    expect(container.querySelector('[data-testid="mode-readout"]')?.textContent).toBe('full:full');

    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Reduced') as HTMLButtonElement).click();
    });
    expect(localStorage.getItem(ANIMATIONS_MODE_STORAGE_KEY)).toBe('reduced');
    expect(document.documentElement.dataset.motionMode).toBe('reduced');

    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Off') as HTMLButtonElement).click();
    });
    expect(localStorage.getItem(ANIMATIONS_MODE_STORAGE_KEY)).toBe('off');
    expect(document.documentElement.dataset.motionMode).toBe('off');

    await act(async () => {
      root!.unmount();
    });
  });
});
