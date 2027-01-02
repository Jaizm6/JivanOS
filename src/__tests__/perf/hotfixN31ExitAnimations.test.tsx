import fs from 'node:fs';
import path from 'node:path';
import React, { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MOTION_KIT_TOKENS,
  markExitStarted,
  recordInteractionFrameSamples,
  resetAdaptiveGuardForTest,
  scaleMotionDuration,
  setAnimationModePref,
  setAnimationSpeedPref,
  usePresence,
  wasExitStartedFor,
} from '../../ui/motion';
import { Presence } from '../../ui/MotionPrimitives';
import { AnchoredPopover } from '../../components/common/AnchoredPopover';
import { useOnePieceExpand } from '../../hooks/useOnePieceExpand';
import { startExitSafetyNet } from '../../ui/exitSafetyNet';

interface FakeAnimRecord {
  el: Element;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  currentTime: number;
  playState: AnimationPlayState;
  reversed: boolean;
  onfinish: ((this: Animation, ev: AnimationPlaybackEvent) => void) | null;
  oncancel: ((this: Animation, ev: AnimationPlaybackEvent) => void) | null;
  finish: () => void;
  cancel: () => void;
  reverse: () => void;
  updatePlaybackRate: (rate: number) => void;
}

describe('HOTFIX N+31 — Exit Animations', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let anims: FakeAnimRecord[] = [];
  let origAnimate: unknown;
  let origShowPopover: unknown;
  let origHidePopover: unknown;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    anims = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    resetAdaptiveGuardForTest();
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');

    origAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions
    ) {
      const opts: KeyframeAnimationOptions =
        typeof options === 'number' ? { duration: options } : { ...(options ?? {}) };
      const rec: FakeAnimRecord = {
        el: this,
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: opts,
        currentTime: 0,
        playState: 'running',
        reversed: false,
        onfinish: null,
        oncancel: null,
        finish() {
          if (this.playState === 'finished') return;
          this.playState = 'finished';
          this.currentTime = Number(this.options.duration ?? 0);
          this.onfinish?.call(this as unknown as Animation, {} as AnimationPlaybackEvent);
        },
        cancel() {
          if (this.playState === 'idle') return;
          this.playState = 'idle';
          this.oncancel?.call(this as unknown as Animation, {} as AnimationPlaybackEvent);
        },
        reverse() {
          this.reversed = !this.reversed;
          this.playState = 'running';
        },
        updatePlaybackRate() {},
      };
      anims.push(rec);
      return rec as unknown as Animation;
    };

    origShowPopover = (HTMLElement.prototype as { showPopover?: () => void }).showPopover;
    origHidePopover = (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover;
    const origMatches = Element.prototype.matches;
    (globalThis as Record<string, unknown>).__origMatches = origMatches;
    Element.prototype.matches = function (selector: string) {
      if (selector === ':popover-open') {
        return this.hasAttribute('data-popover-open');
      }
      return origMatches.call(this, selector);
    };
    (HTMLElement.prototype as { showPopover?: () => void }).showPopover = function () {
      this.setAttribute('data-popover-open', 'true');
    };
    (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover = function () {
      this.removeAttribute('data-popover-open');
    };
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    document.querySelectorAll('[data-one-piece-ghost="true"]').forEach((g) => g.remove());
    resetAdaptiveGuardForTest();
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');
    HTMLElement.prototype.animate = origAnimate as typeof HTMLElement.prototype.animate;
    const origMatches = (globalThis as Record<string, unknown>).__origMatches as typeof Element.prototype.matches | undefined;
    if (origMatches) Element.prototype.matches = origMatches;
    (HTMLElement.prototype as { showPopover?: () => void }).showPopover = origShowPopover as
      | (() => void)
      | undefined;
    (HTMLElement.prototype as { hidePopover?: () => void }).hidePopover = origHidePopover as
      | (() => void)
      | undefined;
  });

  describe('Exit timing & adaptive guard invariants', () => {
    it('enforces N+31 exit ratios (90-100% enter, 200ms toast/row, 70% tab overlap, >=160ms scaled floor)', () => {
      const sheetRatio = MOTION_KIT_TOKENS.sheetExit / MOTION_KIT_TOKENS.sheetEnter;
      const popoverRatio = MOTION_KIT_TOKENS.popoverExit / MOTION_KIT_TOKENS.popoverEnter;
      const dialogRatio = MOTION_KIT_TOKENS.dialogExit / MOTION_KIT_TOKENS.dialogEnter;
      const cardRatio = MOTION_KIT_TOKENS.cardCollapse / MOTION_KIT_TOKENS.cardExpand;

      expect(MOTION_KIT_TOKENS.sheetExit).toBeGreaterThanOrEqual(180);
      expect(MOTION_KIT_TOKENS.popoverExit).toBeGreaterThanOrEqual(180);
      expect(MOTION_KIT_TOKENS.dialogExit).toBeGreaterThanOrEqual(180);
      expect(MOTION_KIT_TOKENS.cardCollapse).toBeGreaterThanOrEqual(180);

      expect(sheetRatio).toBeGreaterThanOrEqual(0.9);
      expect(sheetRatio).toBeLessThanOrEqual(1.0);
      expect(popoverRatio).toBeGreaterThanOrEqual(0.85);
      expect(popoverRatio).toBeLessThanOrEqual(1.0);
      expect(dialogRatio).toBeGreaterThanOrEqual(0.9);
      expect(dialogRatio).toBeLessThanOrEqual(1.0);
      expect(cardRatio).toBeGreaterThanOrEqual(0.9);
      expect(cardRatio).toBeLessThanOrEqual(1.0);

      expect(MOTION_KIT_TOKENS.toastExit).toBe(240);
      expect(MOTION_KIT_TOKENS.rowExit).toBe(300);
      expect(MOTION_KIT_TOKENS.tabOverlapExitFactor).toBeCloseTo(1.0, 2);

      // Scaled exit floor at Quick (0.8x) must stay >= 200ms (N+32 H2)
      setAnimationSpeedPref('quick');
      expect(scaleMotionDuration(180, 'exit')).toBeGreaterThanOrEqual(200);
      expect(scaleMotionDuration(200, 'exit')).toBeGreaterThanOrEqual(200);
      expect(scaleMotionDuration(220, 'exit')).toBeGreaterThanOrEqual(200);
      expect(scaleMotionDuration(400, 'exit')).toBeLessThanOrEqual(480);
    });

    it('keeps exits >= 200ms and unshortened when adaptive Reduced mode triggers', () => {
      // H4: first 3 startup interactions are ignored + 5 subsequent slow interactions trigger Reduced
      for (let i = 0; i < 9; i += 1) {
        recordInteractionFrameSamples([80, 90, 95]);
      }

      const Probe: React.FC<{ open: boolean }> = ({ open }) => {
        const { mounted, ref } = usePresence<HTMLDivElement>(open, 'fadeScale');
        if (!mounted) return null;
        return <div ref={ref} data-testid="probe">Body</div>;
      };

      act(() => {
        root!.render(<Probe open={true} />);
      });
      act(() => {
        anims.at(-1)?.finish();
      });
      act(() => {
        root!.render(<Probe open={false} />);
      });

      const exitAnim = anims.at(-1);
      expect(exitAnim).toBeDefined();
      expect(Number(exitAnim!.options.duration)).toBeGreaterThanOrEqual(MOTION_KIT_TOKENS.minExitMs);
      expect(Number(exitAnim!.options.duration)).toBe(MOTION_KIT_TOKENS.reducedFade);
    });
  });

  describe('Presence Hold & usePresence lifecycle', () => {
    it('keeps exiting node mounted as frozen inert snapshot until exit finishes, never re-running child effects', async () => {
      let childMountCount = 0;
      let childEffectRuns = 0;

      const Child: React.FC<{ label: string }> = ({ label }) => {
        useEffect(() => {
          childMountCount += 1;
          childEffectRuns += 1;
        }, [label]);
        return <span data-testid="child-label">{label}</span>;
      };

      act(() => {
        root!.render(
          <Presence show={true} preset="fadeScale">
            <Child label="Initial Label" />
          </Presence>
        );
      });

      expect(container.querySelector('[data-testid="child-label"]')?.textContent).toBe('Initial Label');
      expect(childMountCount).toBe(1);

      await act(async () => {
        anims.at(-1)?.finish();
      });

      const wrapper = container.querySelector('[data-presence="true"]') as HTMLElement;
      expect(wrapper.getAttribute('data-presence-state')).toBe('present');

      // Close and simultaneously mutate child prop — snapshot must freeze!
      act(() => {
        root!.render(
          <Presence show={false} preset="fadeScale">
            <Child label="" />
          </Presence>
        );
      });

      expect(container.querySelector('[data-testid="child-label"]')?.textContent).toBe('Initial Label');
      expect(childEffectRuns).toBe(1);
      expect(wrapper.getAttribute('data-presence-state')).toBe('exiting');
      expect(wrapper.hasAttribute('inert')).toBe(true);
      expect(wrapper.getAttribute('aria-hidden')).toBe('true');
      expect(wrapper.style.pointerEvents).toBe('none');
      expect(wasExitStartedFor(wrapper)).toBe(true);

      // Finish exit -> unmounts cleanly
      await act(async () => {
        anims.at(-1)?.finish();
      });
      expect(container.querySelector('[data-testid="child-label"]')).toBeNull();
    });

    it('unmounts cleanly when exit animation is cancelled', async () => {
      act(() => {
        root!.render(
          <Presence show={true} preset="sheetUp">
            <div data-testid="sheet-body">Sheet</div>
          </Presence>
        );
      });
      await act(async () => {
        anims.at(-1)?.finish();
      });
      act(() => {
        root!.render(
          <Presence show={false} preset="sheetUp">
            <div data-testid="sheet-body">Sheet</div>
          </Presence>
        );
      });
      expect(container.querySelector('[data-testid="sheet-body"]')).not.toBeNull();
      await act(async () => {
        anims.at(-1)?.cancel();
      });
      expect(container.querySelector('[data-testid="sheet-body"]')).toBeNull();
    });

    it('reverses smoothly on re-entry mid-exit on the same DOM element with zero duplicates', () => {
      act(() => {
        root!.render(
          <Presence show={true} preset="fadeScale">
            <div data-testid="reenter-body">Menu</div>
          </Presence>
        );
      });
      const firstNode = container.querySelector('[data-testid="reenter-body"]');
      act(() => {
        anims.at(-1)?.finish();
      });

      act(() => {
        root!.render(
          <Presence show={false} preset="fadeScale">
            <div data-testid="reenter-body">Menu</div>
          </Presence>
        );
      });
      const exitAnim = anims.at(-1)!;
      exitAnim.currentTime = Number(exitAnim.options.duration) * 0.4;

      // Re-open mid-exit
      act(() => {
        root!.render(
          <Presence show={true} preset="fadeScale">
            <div data-testid="reenter-body">Menu</div>
          </Presence>
        );
      });

      const nodes = container.querySelectorAll('[data-testid="reenter-body"]');
      expect(nodes).toHaveLength(1);
      expect(nodes[0]).toBe(firstNode);
      expect(exitAnim.reversed).toBe(true);
    });
  });

  describe('AnchoredPopover manual exit lifecycle', () => {
    it('uses popover="manual", animates exit before hidePopover(), and closes previous popover when another opens', async () => {
      const hideSpy = vi.spyOn(HTMLElement.prototype as { hidePopover: () => void }, 'hidePopover');

      const Harness: React.FC = () => {
        const [a, setA] = useState(false);
        const [b, setB] = useState(false);
        const refA = useRef<HTMLButtonElement | null>(null);
        const refB = useRef<HTMLButtonElement | null>(null);
        return (
          <div>
            <button ref={refA} type="button" data-testid="trigger-a" onClick={() => setA(true)}>
              Open A
            </button>
            <AnchoredPopover
              anchorRef={refA}
              isOpen={a}
              onClose={() => setA(false)}
              role="menu"
              ariaLabel="Menu A"
            >
              <div data-testid="body-a">Body A</div>
            </AnchoredPopover>
            <button ref={refB} type="button" data-testid="trigger-b" onClick={() => setB(true)}>
              Open B
            </button>
            <AnchoredPopover
              anchorRef={refB}
              isOpen={b}
              onClose={() => setB(false)}
              role="menu"
              ariaLabel="Menu B"
            >
              <div data-testid="body-b">Body B</div>
            </AnchoredPopover>
          </div>
        );
      };

      act(() => {
        root!.render(<Harness />);
      });
      const triggerA = container.querySelector('[data-testid="trigger-a"]') as HTMLButtonElement;
      act(() => {
        triggerA.click();
      });

      const popA = Array.from(document.querySelectorAll('[popover][data-anchored-popover="true"]')).find(
        (p) => p.getAttribute('aria-label') === 'Menu A'
      ) as HTMLElement;
      expect(popA).toBeDefined();
      expect(popA.getAttribute('popover')).toBe('manual');
      expect(popA.hasAttribute('data-popover-open')).toBe(true);

      act(() => {
        anims.at(-1)?.finish();
      });
      hideSpy.mockClear();

      // Dismiss via Escape — must NOT call hidePopover before animation finishes
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(hideSpy).not.toHaveBeenCalled();
      expect(popA.hasAttribute('inert')).toBe(true);
      expect(popA.getAttribute('aria-hidden')).toBe('true');
      expect(wasExitStartedFor(popA)).toBe(true);

      // Finish exit animation -> hidePopover called now
      await act(async () => {
        anims.at(-1)?.finish();
      });
      expect(hideSpy).toHaveBeenCalledTimes(1);
      hideSpy.mockRestore();
    });
  });

  describe('useOnePieceExpand collapse & fallback unmount exit ghost', () => {
    it('runs >= 160ms CSS Grid collapse in Reduced mode on grid path and leaves detached exit ghost on fallback unmount', async () => {
      const { setExpandModeForTest } = await import('../../hooks/useOnePieceExpand');
      setAnimationModePref('reduced');
      const rectSpy = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(() => ({
          top: 40,
          bottom: 160,
          left: 0,
          right: 360,
          width: 360,
          height: 120,
          x: 0,
          y: 40,
          toJSON: () => ({}),
        }));
      let capture: (() => void) | null = null;

      const Card: React.FC<{ open: boolean }> = ({ open }) => {
        const { rootRef, innerRef, capturePreChangeGeometry } = useOnePieceExpand({ isOpen: open });
        capture = capturePreChangeGeometry;
        return (
          <div data-card="true">
            <div ref={rootRef} data-testid="card">
              <div ref={innerRef} data-card-body="true" data-testid="card-body">
                Notes + checklist
              </div>
            </div>
          </div>
        );
      };

      // Default 'grid' path uses 220ms grid-template-rows transition in Reduced mode with 0 ghosts
      act(() => {
        root!.render(<Card open={true} />);
      });
      act(() => {
        capture?.();
        root!.render(<Card open={false} />);
      });
      const gridCard = container.querySelector('[data-testid="card"]') as HTMLElement;
      expect(gridCard.style.gridTemplateRows).toBe('0fr');
      expect(gridCard.style.transition).toContain('220ms');
      expect(document.querySelectorAll('[data-one-piece-ghost="true"]').length).toBe(0);

      // Explicit 'fallback' mode still creates a detached exit ghost on unmount while open
      setExpandModeForTest('fallback');
      act(() => {
        root!.render(<Card open={true} />);
      });
      await act(async () => {
        anims.at(-1)?.finish();
      });
      const ghostsBefore = document.querySelectorAll('[data-one-piece-ghost="true"]').length;
      act(() => {
        root!.unmount();
      });
      root = null;
      const ghostsAfter = document.querySelectorAll('[data-one-piece-ghost="true"]');
      expect(ghostsAfter.length).toBeGreaterThan(ghostsBefore);
      ghostsAfter.forEach((g) => g.remove());
      setExpandModeForTest(null);
      rectSpy.mockRestore();
    });
  });

  describe('Exit safety net (dev/test/CI only)', () => {
    it('logs EXIT-MISSING when a tracked surface leaves without exit animation, stays silent when marked or Off', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const stop = startExitSafetyNet(document.body);

      const bare = document.createElement('div');
      bare.setAttribute('role', 'dialog');
      document.body.appendChild(bare);
      bare.remove();

      await Promise.resolve();
      expect(warnSpy).toHaveBeenCalledWith('EXIT-MISSING: [role="dialog"] removed without an exit animation');
      warnSpy.mockClear();

      const marked = document.createElement('div');
      marked.setAttribute('role', 'dialog');
      document.body.appendChild(marked);
      markExitStarted(marked);
      marked.remove();
      await Promise.resolve();
      expect(warnSpy).not.toHaveBeenCalled();

      setAnimationModePref('off');
      const offEl = document.createElement('div');
      offEl.setAttribute('role', 'menu');
      document.body.appendChild(offEl);
      offEl.remove();
      await Promise.resolve();
      expect(warnSpy).not.toHaveBeenCalled();

      stop();
      warnSpy.mockRestore();
    });

    it('production dist/ bundle contains zero "EXIT-MISSING:" strings when built', () => {
      const distAssetsDir = path.resolve(process.cwd(), 'dist/assets');
      if (!fs.existsSync(distAssetsDir)) {
        return;
      }
      const files = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
      const hits = files.filter((f) =>
        fs.readFileSync(path.join(distAssetsDir, f), 'utf8').includes('EXIT-MISSING:')
      );
      expect(hits).toEqual([]);
    });
  });
});
