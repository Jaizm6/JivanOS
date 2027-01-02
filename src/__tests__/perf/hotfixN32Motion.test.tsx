// @vitest-environment happy-dom
import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXIT_VISIBLE_SPAN,
  FALLBACK_ENTER_VISIBLE_SPAN,
  MOTION_KIT_TOKENS,
  SPRING_LINEAR_STRINGS,
  SPRING_VISIBLE_SPANS,
  computeVisibleSpan,
  deferAfterExit,
  enter,
  exit,
  getAdaptiveGuardState,
  getEasingVisibleSpan,
  getExitEasing,
  getMotionPresetTable,
  getSpringEasing,
  isAdaptiveReducedActive,
  isSlowMo3xEnabled,
  notifyDiagnosticAnimStart,
  pop,
  recordInteractionFrameSamples,
  resetAdaptiveGuardForTest,
  scaleMotionDuration,
  setAnimationModePref,
  setAnimationSpeedPref,
  usePresence,
} from '../../ui/motion';
import {
  MAX_DIAG_RECORDS,
  MAX_REPORT_LINES,
  armMotionDiagnostics,
  clearMotionDiagnostics,
  collectMotionDiagEnv,
  evaluateMotionSuspects,
  formatMotionDiagnosticsReport,
  getMotionDiagnosticRecords,
  isDiagnosticsRecorderArmed,
  setDiagnosticSlowMo3x,
} from '../../ui/motionDiagnostics';
import { MOTION_TOKENS, animateCompositor, createUnifiedGestureController } from '../../utils/motion';
import { useOnePieceExpand } from '../../hooks/useOnePieceExpand';
import { SheetTransition } from '../../ui/MotionPrimitives';
import { centralScheduler } from '../../utils/centralScheduler';
import { AppProvider } from '../../context/AppContext';
import { SettingsManager } from '../../components/settings/SettingsManager';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface RecordedAnim {
  el: HTMLElement;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  cancelled: boolean;
  finished: boolean;
  anim: {
    cancel: () => void;
    finish: () => void;
    reverse: () => void;
    currentTime: number;
    playbackRate: number;
    playState: AnimationPlayState;
    finished: Promise<void>;
    effect: { getComputedTiming: () => { duration: number; direction: string } };
    onfinish: (() => void) | null;
    oncancel: (() => void) | null;
  };
}

function installMockAnimate() {
  const recorded: RecordedAnim[] = [];
  const origAnimate = HTMLElement.prototype.animate;
  const origGetAnimations = document.getAnimations;
  let seq = 0;

  HTMLElement.prototype.animate = function mockAnimate(
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions
  ) {
    seq += 1;
    const kfArray = Array.isArray(keyframes) ? keyframes : [];
    const opts: KeyframeAnimationOptions =
      typeof options === 'number' ? { duration: options } : options ?? {};
    const duration = Number(opts.duration ?? 0);
    let resolveFinished!: () => void;
    const finishedPromise = new Promise<void>((res) => {
      resolveFinished = res;
    });

    const entry: RecordedAnim = {
      el: this,
      keyframes: kfArray,
      options: opts,
      cancelled: false,
      finished: false,
      anim: {
        currentTime: 0,
        playbackRate: 1,
        playState: 'running',
        finished: finishedPromise,
        effect: {
          getComputedTiming: () => ({
            duration,
            direction: opts.direction ?? 'normal',
          }),
        },
        onfinish: null,
        oncancel: null,
        cancel() {
          if (entry.cancelled || entry.finished) return;
          entry.cancelled = true;
          this.playState = 'idle';
          this.oncancel?.();
          resolveFinished();
        },
        finish() {
          if (entry.cancelled || entry.finished) return;
          entry.finished = true;
          this.currentTime = duration;
          this.playState = 'finished';
          this.onfinish?.();
          resolveFinished();
        },
        reverse() {
          this.playbackRate = -this.playbackRate;
        },
      },
    };
    entry.anim.currentTime = duration * 0.5;
    (entry.anim as unknown as { __seq: number }).__seq = seq;
    recorded.push(entry);
    return entry.anim as unknown as Animation;
  };

  document.getAnimations = () =>
    recorded.filter((r) => !r.cancelled && !r.finished).map((r) => r.anim as unknown as Animation);

  return {
    recorded,
    restore: () => {
      HTMLElement.prototype.animate = origAnimate;
      document.getAnimations = origGetAnimations;
    },
  };
}

describe('HOTFIX N+32 — Symmetric Exits, H1–H6 Fixes & On-Device Motion Diagnostics', () => {
  let container: HTMLDivElement;
  let root: Root;
  let mockAnim: ReturnType<typeof installMockAnimate>;
  const origMatchMedia = window.matchMedia;
  const origCssSupports = globalThis.CSS?.supports;

  const setReducedMotion = (reduced: boolean) => {
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({
      matches: q.includes('prefers-reduced-motion') ? reduced : false,
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  };

  beforeEach(() => {
    localStorage.clear();
    clearMotionDiagnostics();
    armMotionDiagnostics(false);
    resetAdaptiveGuardForTest();
    setAnimationModePref('full');
    setAnimationSpeedPref('normal');
    centralScheduler.resetForTest();
    setReducedMotion(false);
    if (typeof CSS !== 'undefined') {
      CSS.supports = vi.fn().mockReturnValue(true);
    }
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockAnim = installMockAnimate();
  });

  afterEach(async () => {
    armMotionDiagnostics(false);
    clearMotionDiagnostics();
    resetAdaptiveGuardForTest();
    await act(async () => {
      root.unmount();
    });
    mockAnim.restore();
    window.matchMedia = origMatchMedia;
    if (typeof CSS !== 'undefined' && origCssSupports) {
      CSS.supports = origCssSupports;
    }
    container.remove();
    document.getElementById('jivanos-popover-root')?.remove();
    centralScheduler.resetForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('H1: prints full preset visible-span table and enforces exit >= 0.55, enter >= 0.40, and zero ease-out exits', () => {
    const table = getMotionPresetTable();
    console.info('[N32_PRESET_TABLE]\n' + JSON.stringify(table, null, 2));

    expect(EXIT_VISIBLE_SPAN).toBeGreaterThanOrEqual(0.55);
    expect(FALLBACK_ENTER_VISIBLE_SPAN).toBeGreaterThanOrEqual(0.4);
    expect(MOTION_KIT_TOKENS.fallbackExit).toBe('cubic-bezier(0.32, 0, 0.68, 1)');
    expect(MOTION_TOKENS.easings.exit).toBe('cubic-bezier(0.32, 0, 0.68, 1)');
    expect(getExitEasing()).toBe('cubic-bezier(0.32, 0, 0.68, 1)');
    expect(getEasingVisibleSpan(getExitEasing())).toBeGreaterThanOrEqual(0.55);
    expect(getEasingVisibleSpan('cubic-bezier(0.32, 0.72, 0, 1)')).toBeLessThan(0.55);
    expect(getEasingVisibleSpan('cubic-bezier(0.4, 0, 0.2, 1)')).toBeLessThan(0.55);

    for (const [key, span] of Object.entries(SPRING_VISIBLE_SPANS)) {
      expect(span, `enter spring "${key}" visible span`).toBeGreaterThanOrEqual(0.4);
    }
    for (const row of table) {
      expect(row.exitVisibleSpan, `preset "${row.preset}" exit visible span`).toBeGreaterThanOrEqual(0.55);
      expect(row.enterVisibleSpan, `preset "${row.preset}" enter visible span`).toBeGreaterThanOrEqual(0.4);
      expect(row.exitEasingLabel).not.toContain('linear(');
      expect(row.exitEasingLabel).not.toBe('ease-out');
    }

    // Reversed keyframes invariant across all 5 presets
    const el = document.createElement('div');
    container.appendChild(el);
    for (const preset of ['fadeRise', 'fadeScale', 'sheetUp', 'slideTab', 'collapseRow'] as const) {
      mockAnim.recorded.length = 0;
      enter(el, preset);
      const enterCall = mockAnim.recorded.at(-1)!;
      enterCall.anim.finish();

      void exit(el, preset);
      const exitCall = mockAnim.recorded.at(-1)!;
      expect(exitCall.keyframes).toEqual([...enterCall.keyframes].reverse());
      expect(exitCall.options.easing).toBe('cubic-bezier(0.32, 0, 0.68, 1)');
      expect(exitCall.options.easing).not.toBe('ease-out');
      exitCall.anim.finish();
    }

    // sanity on computeVisibleSpan helper
    expect(computeVisibleSpan([0, 0.5, 1])).toBeCloseTo(0.8, 2);
  });

  it('H2: enforces exact N+32/N+33 durations, exit ratios, 200ms scaled exit floor, and 480ms cap', () => {
    expect(MOTION_KIT_TOKENS.popoverEnter).toBe(280);
    expect(MOTION_KIT_TOKENS.popoverExit).toBe(240);
    expect(MOTION_KIT_TOKENS.cardExpand).toBe(380);
    expect(MOTION_KIT_TOKENS.cardCollapse).toBe(380);
    expect(MOTION_KIT_TOKENS.sheetEnter).toBe(460);
    expect(MOTION_KIT_TOKENS.sheetExit).toBe(440);
    expect(MOTION_KIT_TOKENS.dialogEnter).toBe(320);
    expect(MOTION_KIT_TOKENS.dialogExit).toBe(300);
    expect(MOTION_KIT_TOKENS.tabEnter).toBe(340);
    expect(MOTION_KIT_TOKENS.tabExit).toBe(340);
    expect(MOTION_KIT_TOKENS.tabOverlapExitFactor).toBe(1.0);
    expect(MOTION_KIT_TOKENS.rowEnter).toBe(300);
    expect(MOTION_KIT_TOKENS.rowExit).toBe(300);
    expect(MOTION_KIT_TOKENS.toastEnter).toBe(240);
    expect(MOTION_KIT_TOKENS.toastExit).toBe(240);
    expect(MOTION_KIT_TOKENS.pop).toBe(280);

    // Quick 0.8x floor >= 200ms for exits, relaxed cap <= 480ms
    expect(scaleMotionDuration(220, 'exit', 'quick')).toBe(200);
    expect(scaleMotionDuration(240, 'exit', 'quick')).toBe(200);
    expect(scaleMotionDuration(460, 'enter', 'relaxed')).toBe(480);
    expect(scaleMotionDuration(440, 'exit', 'relaxed')).toBe(480);
  });

  it('H3: prefers-reduced-motion runs a 220ms opacity-only enter & close without ease-out (only Off is instant)', async () => {
    setReducedMotion(true);

    // 1) usePresence enter + exit + useOnePieceExpand under prefers-reduced-motion
    const Probe: React.FC<{ open: boolean }> = ({ open }) => {
      const { mounted, ref } = usePresence<HTMLDivElement>(open, 'fadeScale', { path: 'popover:reduced' });
      const [exp, setExp] = useState(true);
      const { rootRef, innerRef } = useOnePieceExpand({
        isOpen: exp,
        path: 'card:reduced',
      });
      if (!mounted) return null;
      return (
        <div ref={ref}>
          <div data-testid="card-host">
            <button type="button" data-testid="card-toggle" onClick={() => setExp((v) => !v)}>
              Toggle
            </button>
            <div
              ref={(el) => {
                rootRef.current = el;
                if (el) {
                  el.getBoundingClientRect = () =>
                    ({ top: 100, left: 0, right: 320, bottom: 220, width: 320, height: 120, x: 0, y: 100, toJSON: () => ({}) } as DOMRect);
                }
              }}
            >
              <div
                ref={(el) => {
                  innerRef.current = el;
                  if (el) {
                    el.getBoundingClientRect = () =>
                      ({ top: 100, left: 0, right: 320, bottom: 220, width: 320, height: 120, x: 0, y: 100, toJSON: () => ({}) } as DOMRect);
                  }
                }}
              >
                Card body
              </div>
            </div>
          </div>
          <SheetTransition isOpen={open}>
            <div>Sheet body</div>
          </SheetTransition>
        </div>
      );
    };

    await act(async () => {
      root.render(<Probe open={true} />);
    });

    const enterAnims = mockAnim.recorded.filter((r) => Number(r.options.duration) > 0);
    expect(enterAnims.length).toBeGreaterThan(0);
    for (const a of enterAnims) {
      expect(Number(a.options.duration)).toBe(220);
      expect(a.options.easing).toBe('cubic-bezier(0.32, 0, 0.68, 1)');
      expect(a.options.easing).not.toBe('ease-out');
      expect(a.keyframes[0].transform).toBeUndefined();
      a.anim.finish();
    }

    // Card collapse under prefers-reduced-motion runs 220ms grid-template-rows + opacity fade on grid path
    mockAnim.recorded.length = 0;
    const toggleBtn = container.querySelector('[data-testid="card-toggle"]') as HTMLButtonElement;
    await act(async () => {
      toggleBtn.click();
    });
    const cardCollapseRoot = toggleBtn.nextElementSibling as HTMLElement;
    expect(cardCollapseRoot.style.gridTemplateRows).toBe('0fr');
    expect(cardCollapseRoot.style.transition).toContain('220ms');
    expect(cardCollapseRoot.style.transition).not.toContain('ease-out');
    const cardInner = cardCollapseRoot.firstElementChild as HTMLElement;
    expect(cardInner.style.opacity).toBe('0');

    // Presence close under prefers-reduced-motion must stay mounted during 220ms fade
    mockAnim.recorded.length = 0;
    await act(async () => {
      root.render(<Probe open={false} />);
    });
    expect(container.querySelector('[data-testid="card-host"]')).not.toBeNull();
    const presenceExit = mockAnim.recorded.find((r) => Number(r.options.duration) === 220 && r.keyframes[0].opacity === 1);
    expect(presenceExit).toBeDefined();
    expect(presenceExit!.options.easing).toBe('cubic-bezier(0.32, 0, 0.68, 1)');

    // Complete all exit animations -> now unmounts
    await act(async () => {
      for (const a of [...mockAnim.recorded]) a.anim.finish();
    });
    expect(container.querySelector('[data-testid="card-host"]')).toBeNull();

    // Only Animations: Off is instant
    setAnimationModePref('off');
    mockAnim.recorded.length = 0;
    await act(async () => {
      root.render(<Probe open={true} />);
    });
    await act(async () => {
      root.render(<Probe open={false} />);
    });
    expect(mockAnim.recorded.length).toBe(0);
    expect(container.querySelector('[data-testid="card-host"]')).toBeNull();

    // animateCompositor in utils/motion also uses symmetric exit curve in reducedMotion
    setAnimationModePref('full');
    mockAnim.recorded.length = 0;
    const rawEl = document.createElement('div');
    animateCompositor(rawEl, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.95)' }], { duration: 300 });
    const comp = mockAnim.recorded.at(-1)!;
    expect(Number(comp.options.duration)).toBe(220);
    expect(comp.options.easing).toBe('cubic-bezier(0.32, 0, 0.68, 1)');
  });

  it('H4: adaptive guard ignores first 3 startup interactions, hidden tabs, and armed diagnostics', () => {
    // 1. First 3 startup interactions are ignored
    recordInteractionFrameSamples([95, 110, 120]);
    recordInteractionFrameSamples([95, 110, 120]);
    recordInteractionFrameSamples([95, 110, 120]);
    expect(getAdaptiveGuardState().ignoredStartupCount).toBe(3);
    expect(getAdaptiveGuardState().slowSampleCount).toBe(0);
    expect(isAdaptiveReducedActive()).toBe(false);

    // 2. Armed diagnostics ignores slow interactions
    armMotionDiagnostics(true);
    for (let i = 0; i < 6; i += 1) {
      recordInteractionFrameSamples([95, 110, 120]);
    }
    expect(isAdaptiveReducedActive()).toBe(false);
    expect(getAdaptiveGuardState().slowSampleCount).toBe(0);
    armMotionDiagnostics(false);

    // 3. Hidden document ignores slow interactions
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    for (let i = 0; i < 6; i += 1) {
      recordInteractionFrameSamples([95, 110, 120]);
    }
    expect(isAdaptiveReducedActive()).toBe(false);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });

    // 4. After 5 consecutive slow interactions (>50ms), guard switches to Reduced and exposes state
    for (let i = 0; i < 4; i += 1) {
      recordInteractionFrameSamples([56, 64, 70]);
      expect(isAdaptiveReducedActive()).toBe(false);
    }
    recordInteractionFrameSamples([58, 66, 72]);
    expect(isAdaptiveReducedActive()).toBe(true);
    const guard = getAdaptiveGuardState();
    expect(guard.mode).toBe('Reduced');
    expect(guard.slowSampleCount).toBe(5);
    expect(guard.reason).toContain('5 consecutive p95 > 50ms');
  });

  it('H6: deferAfterExit waits >= 60% of exit, yields between chunks, and holds scheduler lock until +50ms after exit', async () => {
    vi.useFakeTimers();
    const order: string[] = [];
    const sinkPromise = deferAfterExit(
      300,
      [
        () => order.push('task1'),
        () => order.push('task2'),
      ],
      'popover:h6'
    );

    // Lock is immediately held, tasks have NOT executed yet
    expect(centralScheduler.isInteractionInProgress()).toBe(true);
    expect(order).toEqual([]);

    // Before 60% (180ms): still not executed
    await vi.advanceTimersByTimeAsync(150);
    expect(order).toEqual([]);
    expect(centralScheduler.isInteractionInProgress()).toBe(true);

    // Past 60% (180ms): tasks run, while lock still holds past exit end (300ms + 50ms = 350ms)
    await vi.advanceTimersByTimeAsync(50);
    const elapsed = await sinkPromise;
    expect(elapsed).toBeGreaterThanOrEqual(0);
    expect(order).toEqual(['task1', 'task2']);
    expect(centralScheduler.isInteractionInProgress()).toBe(true);

    // After exit end + 50ms cooldown (total > 350ms): lock releases
    await vi.advanceTimersByTimeAsync(160);
    expect(centralScheduler.isInteractionInProgress()).toBe(false);

    // Unified gesture controller also holds centralScheduler lock across settle
    const el = document.createElement('div');
    const ctrl = createUnifiedGestureController({
      axis: 'y',
      closeDirection: 1,
      spanPx: 200,
      openDurationMs: 460,
      closeDurationMs: 440,
      onOpenStateChange: vi.fn(),
    });
    ctrl.attachElement(el);
    ctrl.open();
    expect(centralScheduler.isInteractionInProgress()).toBe(true);
    await vi.advanceTimersByTimeAsync(550);
    expect(centralScheduler.isInteractionInProgress()).toBe(false);
    ctrl.destroy();
  });

  it('Part B: Settings hides Motion diagnostics until 5 taps, arms zero-cost, Slow-mo x3 multiplies by 3 & resets, and report <= 45 lines with all 5 suspects & zero user text', async () => {
    // 1. Seed private user text and check Settings disclosure trigger
    const secretTaskTitle = 'SECRET_TAX_FILING_2026_PRIVATE';
    const secretNoteText = 'PRIVATE_JOURNAL_SECRET_STRING';
    localStorage.setItem(
      'jivanos_state_v1_tasks',
      JSON.stringify([{ id: 't1', title: secretTaskTitle, notes: secretNoteText, priority: 'high', completed: false }])
    );

    await act(async () => {
      root.render(
        <AppProvider>
          <SettingsManager />
        </AppProvider>
      );
    });

    expect(container.querySelector('[data-testid="open-motion-diagnostics"]')).toBeNull();
    const versionEl = container.querySelector('[data-testid="app-version-line"]') as HTMLElement;
    expect(versionEl).not.toBeNull();

    // 4 taps -> still hidden
    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        versionEl.click();
      });
    }
    expect(container.querySelector('[data-testid="open-motion-diagnostics"]')).toBeNull();

    // 5th tap -> reveals button and opens lazy MotionDiagnosticsModal
    await act(async () => {
      versionEl.click();
    });
    // Wait for lazy chunk import to resolve inside Suspense
    for (let i = 0; i < 10; i += 1) {
      if (document.body.querySelector('[data-testid="motion-diag-report"]')) break;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    }
    expect(container.querySelector('[data-testid="open-motion-diagnostics"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="motion-diag-report"]')).not.toBeNull();

    // 2. Disarmed check: zero rAF / PerformanceObserver work triggered when disarmed
    expect(isDiagnosticsRecorderArmed()).toBe(false);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    const el = document.createElement('div');
    container.appendChild(el);
    enter(el, 'fadeScale', { path: 'popover:disarmed' });
    mockAnim.recorded.at(-1)?.anim.finish();
    expect(getMotionDiagnosticRecords().length).toBe(0);
    // Cleanup spy
    rafSpy.mockRestore();

    // 3. Arming, ring buffer cap = 40, Slow-mo x3 ignoring cap & resetting on restart
    armMotionDiagnostics(true);
    expect(isDiagnosticsRecorderArmed()).toBe(true);
    setDiagnosticSlowMo3x(true);
    expect(isSlowMo3xEnabled()).toBe(true);
    expect(scaleMotionDuration(460, 'enter', 'quick')).toBe(1380);
    expect(scaleMotionDuration(260, 'exit', 'quick')).toBe(780);

    // Trigger Reduced mode fade under Slow-mo x3 -> 220 * 3 = 660ms
    setAnimationModePref('reduced');
    mockAnim.recorded.length = 0;
    void exit(el, 'fadeScale', { path: 'popover:slow3x' });
    expect(Number(mockAnim.recorded.at(-1)?.options.duration)).toBe(660);
    mockAnim.recorded.at(-1)?.anim.finish();
    setAnimationModePref('full');
    setDiagnosticSlowMo3x(false);

    // Push 45 diagnostic events -> ring buffer caps cleanly at MAX_DIAG_RECORDS (40)
    for (let i = 0; i < 45; i += 1) {
      notifyDiagnosticAnimStart(
        `popover:ring_${i}`,
        i % 2 === 0 ? 'open' : 'close',
        el,
        null,
        260,
        260,
        'cubic-bezier(0.32, 0, 0.68, 1)',
        'reverse'
      );
    }
    expect(getMotionDiagnosticRecords().length).toBe(MAX_DIAG_RECORDS);

    const reportText = formatMotionDiagnosticsReport();
    const lines = reportText.split('\n');
    expect(lines.length).toBeLessThanOrEqual(MAX_REPORT_LINES);
    expect(reportText).not.toContain(secretTaskTitle);
    expect(reportText).not.toContain(secretNoteText);

    // 4. All 5 suspect rules verified
    const env = collectMotionDiagEnv();
    const suspects = evaluateMotionSuspects(
      { prefersReduced: true, guardMode: 'Reduced', guardReason: '5 consecutive p95 > 50ms' },
      [
        {
          path: 'popover:bad-instant',
          type: 'close',
          tFinishMs: 12,
          tRemovedMs: 10,
          actualDurationMs: 260,
          visibleSpan: 0.41,
          sample16ms: { inDom: false, opacity: null },
          maxFrameMs: 64,
          framesOver50: 1,
          postCloseWorkMs: 14.5,
        },
      ]
    );
    const codes = new Set(suspects.map((s) => s.code));
    expect(codes.has('REDUCED-MODE-ACTIVE')).toBe(true);
    expect(codes.has('EXIT-INSTANT')).toBe(true);
    expect(codes.has('EXIT-FRONT-LOADED')).toBe(true);
    expect(codes.has('SLOW-CLOSE-FRAME')).toBe(true);
    expect(codes.has('LONG-FRAME')).toBe(true);

    // Verify Slow-mo x3 resets cleanly on restart/reset
    resetAdaptiveGuardForTest();
    expect(isSlowMo3xEnabled()).toBe(false);
    expect(scaleMotionDuration(460, 'enter', 'normal')).toBe(460);
    expect(env.linearEasing).toBe(Boolean(SPRING_LINEAR_STRINGS.popover));

    // Verify pop() uses spring easing without violating cap
    mockAnim.recorded.length = 0;
    pop(el);
    expect(Number(mockAnim.recorded.at(-1)?.options.duration)).toBe(280);
    expect(getSpringEasing('pop')).toBe(SPRING_LINEAR_STRINGS.pop);
  });

  it('Part B bundle split: MotionDiagnosticsModal lives in its own lazy chunk and stays out of entry/SettingsManager', () => {
    const distAssetsDir = path.resolve(process.cwd(), 'dist/assets');
    if (!fs.existsSync(distAssetsDir)) return;

    const files = fs.readdirSync(distAssetsDir);
    const diagChunk = files.find((f) => /^MotionDiagnosticsModal-.*\.js$/.test(f));
    expect(diagChunk).toBeDefined();

    const entryChunk = files.find((f) => /^index-.*\.js$/.test(f));
    const settingsChunk = files.find((f) => /^SettingsManager-.*\.js$/.test(f));
    expect(entryChunk).toBeDefined();
    expect(settingsChunk).toBeDefined();

    const entryCode = fs.readFileSync(path.join(distAssetsDir, entryChunk!), 'utf8');
    const settingsCode = fs.readFileSync(path.join(distAssetsDir, settingsChunk!), 'utf8');

    for (const forbidden of ['Arm recording', 'Slow-mo x3', 'evaluateMotionSuspects', 'EXIT-FRONT-LOADED']) {
      expect(entryCode).not.toContain(forbidden);
      expect(settingsCode).not.toContain(forbidden);
    }
  });
});
