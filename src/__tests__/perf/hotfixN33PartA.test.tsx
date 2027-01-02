import React, { useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MOTION_KIT_TOKENS,
  closingRegistry,
  registerClosing,
  finishClosing,
  queuePostCloseWork,
  resetClosingRegistryForTest,
  resetAdaptiveGuardForTest,
  scaleCardDuration,
  setAnimationModePref,
  setAnimationSpeedPref,
  setSlowMo3xEnabled,
} from '../../ui/motion';
import {
  setExpandModeForTest,
  getExpandMode,
  useOnePieceExpand,
} from '../../hooks/useOnePieceExpand';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import {
  AnchoredPopover,
  type AnchoredPopoverHandle,
  POPOVER_EXIT_VISIBLE_SPAN,
} from '../../components/common/AnchoredPopover';
import { FormHeroTitleCard } from '../../components/common/FormPrimitives';
import {
  evaluateMotionSuspects,
  formatMotionDiagnosticsReportFromData,
} from '../../ui/motionDiagnosticsReport';

interface MockWaapiRecord {
  el: Element;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  finish: () => void;
  cancel: () => void;
  reverse: ReturnType<typeof vi.fn>;
  currentTime: number;
  playState: AnimationPlayState;
}

function installMockWaapi() {
  const recorded: MockWaapiRecord[] = [];
  const origAnimate = HTMLElement.prototype.animate;
  const origShowPopover = HTMLElement.prototype.showPopover;
  const origHidePopover = HTMLElement.prototype.hidePopover;

  HTMLElement.prototype.animate = function (
    this: HTMLElement,
    frames: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions
  ) {
    const opts: KeyframeAnimationOptions =
      typeof options === 'number' ? { duration: options } : { ...(options || {}) };
    const frameList = Array.isArray(frames) ? frames : [];
    const animObj: MockWaapiRecord & {
      onfinish: (() => void) | null;
      oncancel: (() => void) | null;
      finished: Promise<void>;
    } = {
      el: this,
      frames: frameList,
      options: opts,
      onfinish: null,
      oncancel: null,
      currentTime: 0,
      playState: 'running',
      finished: Promise.resolve(),
      reverse: vi.fn(),
      finish: () => {
        animObj.playState = 'finished';
        animObj.onfinish?.();
      },
      cancel: () => {
        animObj.playState = 'idle';
        animObj.oncancel?.();
      },
    };
    recorded.push(animObj);
    return animObj as unknown as Animation;
  };

  HTMLElement.prototype.showPopover = vi.fn(function (this: HTMLElement) {
    this.setAttribute('data-popover-open', 'true');
  });
  HTMLElement.prototype.hidePopover = vi.fn(function (this: HTMLElement) {
    this.removeAttribute('data-popover-open');
  });

  return {
    recorded,
    restore: () => {
      HTMLElement.prototype.animate = origAnimate;
      HTMLElement.prototype.showPopover = origShowPopover;
      HTMLElement.prototype.hidePopover = origHidePopover;
    },
  };
}

describe('HOTFIX N+33 Part A — Smooth CSS Grid Card Collapse, Closing Registry, Popovers & Diagnostics', () => {
  let container: HTMLDivElement;
  let root: Root | null;
  let waapi: ReturnType<typeof installMockWaapi>;

  beforeEach(() => {
    resetClosingRegistryForTest();
    resetAdaptiveGuardForTest();
    setExpandModeForTest(null);
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    waapi = installMockWaapi();
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    waapi.restore();
    resetClosingRegistryForTest();
    resetAdaptiveGuardForTest();
    setExpandModeForTest(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('A1: scales card durations cleanly (380ms Normal, 300ms Quick floor, 480ms Relaxed cap, Slow-mo x3)', () => {
    expect(scaleCardDuration(380, 'normal')).toBe(380);
    expect(scaleCardDuration(380, 'quick')).toBe(304);
    expect(scaleCardDuration(300, 'quick')).toBe(300);
    expect(scaleCardDuration(380, 'relaxed')).toBe(475);
    expect(scaleCardDuration(420, 'relaxed')).toBe(480);

    setSlowMo3xEnabled(true);
    expect(scaleCardDuration(380, 'normal')).toBe(1140);
    setSlowMo3xEnabled(false);
  });

  it('A1: CSS Grid path uses 380ms asymmetric fade, zero ghost clones, freezes closing child renders, and supports fallback mode', async () => {
    expect(getExpandMode()).toBe('grid');
    let childRenderCount = 0;

    const SpyBody: React.FC<{ version: number }> = ({ version }) => {
      childRenderCount += 1;
      return <div data-testid="spy-body">v{version}</div>;
    };

    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      const [version, setVersion] = useState(1);
      return (
        <div data-card="true">
          <button
            type="button"
            data-testid="toggle"
            onClick={() => {
              setOpen((v) => !v);
              setVersion((n) => n + 1);
            }}
          >
            Toggle
          </button>
          <SmoothCollapse isOpen={open} onePiece path="card:test">
            <SpyBody version={version} />
          </SmoothCollapse>
        </div>
      );
    };

    // Collapsed initial mount -> ZERO getComputedStyle / getBoundingClientRect calls
    const gcsSpy = vi.spyOn(window, 'getComputedStyle');
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    await act(async () => {
      root?.render(<Harness />);
    });
    expect(gcsSpy).not.toHaveBeenCalled();
    expect(rectSpy).not.toHaveBeenCalled();
    gcsSpy.mockRestore();
    rectSpy.mockRestore();

    const toggle = container.querySelector('[data-testid="toggle"]') as HTMLButtonElement;
    const collapseRoot = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    const inner = collapseRoot.firstElementChild as HTMLElement;

    // Expand -> 1fr + 30% opacity delay (114ms) + 70% fade duration (266ms)
    await act(async () => {
      toggle.click();
    });
    expect(collapseRoot.style.gridTemplateRows).toBe('1fr');
    expect(collapseRoot.style.transition).toContain('grid-template-rows 380ms cubic-bezier(0.4, 0, 0.2, 1)');
    expect(inner.style.transition).toContain('opacity 266ms cubic-bezier(0.4, 0, 0.2, 1) 114ms');
    expect(inner.style.opacity).toBe('1');
    expect(childRenderCount).toBe(1);

    // Finish expand
    await act(async () => {
      const ev = new Event('transitionend');
      Object.defineProperty(ev, 'propertyName', { value: 'grid-template-rows' });
      collapseRoot.dispatchEvent(ev);
    });

    // Collapse -> 0fr + 0ms delay + 55% fade duration (209ms), zero ghosts, frozen child render count, inert + aria-hidden
    await act(async () => {
      toggle.click();
    });
    expect(document.querySelectorAll('[data-one-piece-ghost="true"]').length).toBe(0);
    expect(collapseRoot.style.gridTemplateRows).toBe('0fr');
    expect(collapseRoot.getAttribute('aria-hidden')).toBe('true');
    expect(collapseRoot.hasAttribute('inert')).toBe(true);
    expect(inner.style.transition).toContain('opacity 209ms cubic-bezier(0.4, 0, 0.2, 1) 0ms');
    expect(inner.style.opacity).toBe('0');
    expect(container.querySelector('[data-testid="spy-body"]')?.textContent).toBe('v2');
    // Child did NOT re-render to v3 during close!
    expect(childRenderCount).toBe(1);

    // Re-open mid-close -> retargets cleanly with 1 body (zero duplicate bodies)
    await act(async () => {
      toggle.click();
    });
    expect(container.querySelectorAll('[data-testid="spy-body"]').length).toBe(1);
    expect(collapseRoot.style.gridTemplateRows).toBe('1fr');
    expect(collapseRoot.hasAttribute('inert')).toBe(false);

    // Collapse again and verify fallback timer unmounts cleanly after dur + 100ms
    vi.useFakeTimers();
    await act(async () => {
      toggle.click();
    });
    expect(container.querySelector('[data-testid="spy-body"]')).not.toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(490);
    });
    expect(container.querySelector('[data-testid="spy-body"]')).toBeNull();
  });

  it('A1: FormHeroTitleCard uses SmoothCollapse instead of bare mount/unmount cut', async () => {
    await act(async () => {
      root?.render(
        <FormHeroTitleCard
          value=""
          onChange={() => {}}
          placeholder="Title"
        />
      );
    });
    expect(container.querySelector('[data-smooth-collapse="true"]')).not.toBeNull();
  });

  it('A2: closingRegistry defers queued list/storage work while closing and flushes ONCE on finish with key coalescing', async () => {
    vi.useFakeTimers();
    const ran: string[] = [];

    registerClosing('card:a', 380, 'card:task');
    expect(closingRegistry.isAnyClosing()).toBe(true);

    // Duplicate keys coalesce to latest fn
    queuePostCloseWork(() => ran.push('stale'), { key: 'storage:tasks', path: 'card:task' });
    queuePostCloseWork(() => ran.push('fresh'), { key: 'storage:tasks', path: 'card:task' });
    queuePostCloseWork(() => ran.push('resort'), { key: 'list:resort', path: 'card:task' });
    expect(ran).toEqual([]);

    // Finish closing triggers single batched flush inside startTransition
    await act(async () => {
      finishClosing('card:a');
      await vi.advanceTimersByTimeAsync(16);
    });
    expect(ran).toEqual(['fresh', 'resort']);
    expect(closingRegistry.isAnyClosing()).toBe(false);

    // 70% fallback flush if finishClosing hasn't arrived yet
    ran.length = 0;
    registerClosing('card:b', 300, 'card:habit');
    queuePostCloseWork(() => ran.push('at70pct'), { key: 'fallback:work', path: 'card:habit' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(220);
    });
    expect(ran).toEqual(['at70pct']);
  });

  it('A3: AnchoredPopover freezes option snapshot in BOTH controlled and imperative modes, uses >=0.55 visible span, and closes before ancestor card inert', async () => {
    expect(MOTION_KIT_TOKENS.popoverExit).toBe(240);
    expect(MOTION_KIT_TOKENS.popoverEnter).toBe(280);
    expect(POPOVER_EXIT_VISIBLE_SPAN).toBeGreaterThanOrEqual(0.55);

    // 1) Controlled + Ancestor Card Collapse closes child popover BEFORE card sets inert
    const ControlledCardHarness: React.FC = () => {
      const [cardOpen, setCardOpen] = useState(true);
      const [menuOpen, setMenuOpen] = useState(true);
      const [filterLabel, setFilterLabel] = useState('All');
      const trigRef = useRef<HTMLButtonElement | null>(null);
      return (
        <div>
          <button type="button" data-testid="card-close" onClick={() => setCardOpen(false)}>
            Collapse card
          </button>
          <SmoothCollapse isOpen={cardOpen} onePiece path="card:parent">
            <div>
              <button ref={trigRef} type="button" data-testid="trig-label" onClick={() => setMenuOpen((v) => !v)}>
                {filterLabel}
              </button>
              <AnchoredPopover
                isOpen={menuOpen}
                onClose={() => setMenuOpen(false)}
                anchorRef={trigRef}
                role="menu"
                path="popover:child"
              >
                <button
                  type="button"
                  data-testid="opt-done"
                  onClick={() => {
                    setFilterLabel('Done');
                    setMenuOpen(false);
                  }}
                >
                  {menuOpen ? 'Active Option' : 'Mutated Closed Text'}
                </button>
              </AnchoredPopover>
            </div>
          </SmoothCollapse>
        </div>
      );
    };

    await act(async () => {
      root?.render(<ControlledCardHarness />);
    });
    await act(async () => {
      waapi.recorded.at(-1)?.finish();
    });
    const ctrlTrig = container.querySelector('[data-testid="trig-label"]') as HTMLButtonElement;
    // Trigger selection mutates trigger label immediately while frozen popover option keeps Closing Snapshot
    await act(async () => {
      (document.querySelector('[data-testid="opt-done"]') as HTMLButtonElement).click();
    });
    expect(ctrlTrig.textContent).toBe('Done');
    const optEl = document.querySelector('[data-testid="opt-done"]') as HTMLElement;
    expect(optEl.textContent).toBe('Active Option');
    expect(waapi.recorded.at(-1)?.options.easing).toBe('cubic-bezier(0.4, 0, 0.2, 1)');
    expect(waapi.recorded.at(-1)?.options.duration).toBe(240);
    await act(async () => {
      waapi.recorded.at(-1)?.finish();
    });

    // 2) Imperative mode (openPopover / closePopover) freezes option snapshot
    const ImpHarness: React.FC<{ label: string }> = ({ label }) => {
      const trigRef = useRef<HTMLButtonElement | null>(null);
      const popRef = useRef<AnchoredPopoverHandle | null>(null);
      return (
        <div>
          <button ref={trigRef} type="button" data-testid="imp-open" onClick={() => popRef.current?.show()}>
            Open Imp
          </button>
          <button type="button" data-testid="imp-close" onClick={() => popRef.current?.hide()}>
            Close Imp
          </button>
          <AnchoredPopover ref={popRef} anchorRef={trigRef} role="menu" path="popover:imp">
            <span data-testid="imp-text">{label}</span>
          </AnchoredPopover>
        </div>
      );
    };

    await act(async () => {
      root?.render(<ImpHarness label="Imperative First" />);
    });
    await act(async () => {
      (container.querySelector('[data-testid="imp-open"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      waapi.recorded.at(-1)?.finish();
    });
    await act(async () => {
      (container.querySelector('[data-testid="imp-close"]') as HTMLButtonElement).click();
      root?.render(<ImpHarness label="Mutated After Close" />);
    });
    expect(document.querySelector('[data-testid="imp-text"]')?.textContent).toBe('Imperative First');
  });

  it('A5: Diagnostics includes expandMode header and flags CLOSED-FIRST when body snaps shut at +16ms', () => {
    const baseEnv = {
      appVersion: '4.5.0',
      buildDate: '2027-01-01',
      userAgentShort: 'Chrome/132',
      dpr: 2.6,
      cores: 8,
      memoryGb: 8,
      prefersReduced: false,
      animSetting: 'full',
      speedSetting: 'normal',
      slowMo3x: false,
      guardMode: 'Normal' as const,
      guardReason: null,
      guardSlowCount: 0,
      expandMode: 'grid' as const,
      popoverApi: true,
      cssAnchor: true,
      linearEasing: true,
      waapi: true,
      visibilityState: 'visible',
      loafSupported: true,
    };

    const brokenClose = [
      {
        path: 'card:task',
        type: 'close' as const,
        tFinishMs: 380,
        tRemovedMs: 'kept' as const,
        actualDurationMs: 380,
        direction: 'grid',
        visibleSpan: 0.452,
        sample16ms: { inDom: true, opacity: 0.92 },
        sample100ms: { inDom: true, opacity: 0.3 },
        sampleHalfMs: { inDom: true, opacity: 0.1 },
        bodyHeight16ms: 0.12,
        bodyHeight100ms: 0.0,
        maxFrameMs: 12,
        framesOver50: 0,
        postCloseWorkMs: 0,
        loafMaxMs: 0,
        loafFile: null,
      },
    ];
    const brokenSuspects = evaluateMotionSuspects(baseEnv, brokenClose);
    expect(brokenSuspects.some((s) => s.code === 'CLOSED-FIRST')).toBe(true);
    expect(brokenSuspects.some((s) => s.code === 'EXIT-FRONT-LOADED')).toBe(false);

    const healthyClose = [
      {
        ...brokenClose[0],
        bodyHeight16ms: 0.96,
        bodyHeight100ms: 0.68,
      },
    ];
    const healthySuspects = evaluateMotionSuspects(baseEnv, healthyClose);
    expect(healthySuspects).toEqual([]);

    const report = formatMotionDiagnosticsReportFromData(baseEnv, healthyClose);
    expect(report).toContain('exp=grid');
    expect(report).toContain('h16=0.96 h100=0.68');
    expect(report.split('\n').length).toBeLessThanOrEqual(45);
  });
});
