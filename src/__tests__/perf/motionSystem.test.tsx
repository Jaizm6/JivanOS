// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  MOTION_TOKENS,
  MotionTabContent,
  PERF_LITE_STORAGE_KEY,
  animateCompositor,
  createUnifiedGestureController,
  getMotionProfile,
  getProgressScaleStyle,
  isImageCachedSync,
  markImageCached,
  sampleCriticallyDamped,
  setPerfLitePreference,
  syncPerfLiteToDOM,
  useCachedImage,
  useFirstRenderStagger,
} from '../../utils/motion';

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '__tests__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Shared Zero-Dependency Motion System', () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.removeItem(PERF_LITE_STORAGE_KEY);
    delete document.documentElement.dataset.perf;
    delete document.documentElement.dataset.perfPref;
    delete document.documentElement.dataset.uiMode;
    setPerfLitePreference('off');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
    window.matchMedia = originalMatchMedia;
    setPerfLitePreference('auto');
    vi.restoreAllMocks();
  });

  it('defines exact shared duration, distance, limit, and easing tokens', () => {
    expect(MOTION_TOKENS.durations.micro).toBe(140);
    expect(MOTION_TOKENS.durations.press).toBe(160);
    expect(MOTION_TOKENS.durations.tab).toBe(160);
    expect(MOTION_TOKENS.durations.innerTab).toBe(160);
    expect(MOTION_TOKENS.durations.drawerOpen).toBe(260);
    expect(MOTION_TOKENS.durations.drawerClose).toBe(225);
    expect(MOTION_TOKENS.durations.sheetOpen).toBe(260);
    expect(MOTION_TOKENS.durations.sheetClose).toBe(225);
    expect(MOTION_TOKENS.durations.toastOpen).toBe(240);
    expect(MOTION_TOKENS.durations.toastClose).toBe(200);
    expect(MOTION_TOKENS.durations.pop).toBe(180);
    expect(MOTION_TOKENS.durations.burst).toBe(600);
    expect(MOTION_TOKENS.durations.staggerStep).toBe(20);
    expect(MOTION_TOKENS.durations.reducedFade).toBe(100);
    expect(MOTION_TOKENS.durations.perfLite).toBe(150);

    expect(MOTION_TOKENS.distances.tabTranslatePx).toBe(6);
    expect(MOTION_TOKENS.distances.innerTabSlidePx).toBe(8);
    expect(MOTION_TOKENS.limits.maxStaggerItems).toBe(12);
    expect(MOTION_TOKENS.limits.maxBurstParticles).toBeLessThanOrEqual(20);
    expect(MOTION_TOKENS.limits.swipeVelocityPxMs).toBe(0.5);
    expect(MOTION_TOKENS.limits.swipeDistanceRatio).toBeGreaterThanOrEqual(0.35);
    expect(MOTION_TOKENS.limits.swipeDistanceRatio).toBeLessThanOrEqual(0.4);
    expect(MOTION_TOKENS.limits.pressScale).toBe(0.97);

    expect(MOTION_TOKENS.easings.floatingOvershoot).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');
  });

  it('clamps critically damped springs strictly to [0, 1] and restricts overshoot to floating elements', () => {
    for (let i = -5; i <= 25; i++) {
      const sample = sampleCriticallyDamped(i / 20);
      expect(sample).toBeGreaterThanOrEqual(0);
      expect(sample).toBeLessThanOrEqual(1);
    }
    expect(sampleCriticallyDamped(0)).toBe(0);
    expect(sampleCriticallyDamped(1)).toBe(1);

    const el = document.createElement('div');
    const animateMock = vi.fn().mockReturnValue({
      finished: Promise.resolve(),
      cancel: vi.fn(),
      playState: 'running',
      currentTime: 0,
    });
    el.animate = animateMock as unknown as typeof el.animate;

    // Non-floating edge panel must NOT use floatingOvershoot
    animateCompositor(
      el,
      [
        { transform: 'translate3d(0, 100%, 0)', opacity: 0 },
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      ],
      {
        duration: MOTION_TOKENS.durations.sheetOpen,
        easing: MOTION_TOKENS.easings.floatingOvershoot,
        floating: false,
      }
    );
    expect(animateMock).toHaveBeenCalledTimes(1);
    expect(animateMock.mock.calls[0][1].easing).toBe(MOTION_TOKENS.easings.criticallyDamped);

    // Floating badge/button MAY use floatingOvershoot
    animateCompositor(
      el,
      [{ transform: 'scale(0.84)', opacity: 0.85 }, { transform: 'scale(1)', opacity: 1 }],
      {
        duration: MOTION_TOKENS.durations.pop,
        easing: MOTION_TOKENS.easings.floatingOvershoot,
        floating: true,
      }
    );
    expect(animateMock.mock.calls[1][1].easing).toBe(MOTION_TOKENS.easings.floatingOvershoot);
  });

  it('strips non-compositor keys and respects prefers-reduced-motion & Performance Lite profiles', () => {
    const el = document.createElement('div');
    const animateMock = vi.fn().mockReturnValue({
      finished: Promise.resolve(),
      cancel: vi.fn(),
      playState: 'running',
      currentTime: 0,
    });
    el.animate = animateMock as unknown as typeof el.animate;

    // Reduced motion: 100ms opacity-only fade, zero transforms/springs/stagger/particles
    window.matchMedia = vi.fn().mockImplementation(() => ({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    const reducedProfile = getMotionProfile();
    expect(reducedProfile.reducedMotion).toBe(true);
    expect(reducedProfile.allowSprings).toBe(false);
    expect(reducedProfile.allowStagger).toBe(false);
    expect(reducedProfile.allowParticles).toBe(false);

    animateCompositor(
      el,
      [
        { transform: 'translate3d(0, 24px, 0)', opacity: 0, width: '100px' as unknown as undefined } as any,
        { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      ],
      { duration: 260, easing: MOTION_TOKENS.easings.floatingOvershoot, floating: true }
    );
    const reducedCall = animateMock.mock.calls[0];
    expect(reducedCall[1].duration).toBe(100);
    expect(reducedCall[0][0].transform).toBeUndefined();
    expect((reducedCall[0][0] as any).width).toBeUndefined();
    expect(reducedCall[0][0].opacity).toBe(0);
    expect(reducedCall[0][1].opacity).toBe(1);

    // Restore normal motion, enable Performance Lite ('on') -> data-perf="lite", 150ms ease-out
    window.matchMedia = originalMatchMedia;
    setPerfLitePreference('on');
    syncPerfLiteToDOM();
    expect(document.documentElement.dataset.perf).toBe('lite');
    const liteProfile = getMotionProfile();
    expect(liteProfile.perfLite).toBe(true);
    expect(liteProfile.allowStagger).toBe(false);
    expect(liteProfile.allowParticles).toBe(false);

    animateCompositor(
      el,
      [{ transform: 'translate3d(0, 12px, 0)', opacity: 0 }, { transform: 'translate3d(0, 0, 0)', opacity: 1 }],
      { duration: 260, easing: MOTION_TOKENS.easings.floatingOvershoot, floating: true }
    );
    const liteCall = animateMock.mock.calls[1];
    expect(liteCall[1].duration).toBe(150);
    expect(liteCall[1].easing).toBe('ease-out');

    const progressStyle = getProgressScaleStyle(62, 'x');
    expect(progressStyle.transform).toBe('scaleX(0.62)');
    expect(progressStyle.transformOrigin).toBe('left center');
    expect(progressStyle.transition).toContain('150ms ease-out');
  });

  it('drives button open/close and 1:1 Pointer Capture swipes through one unified 5-state machine', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));

    const el = document.createElement('div');
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    (el as any).setPointerCapture = setPointerCapture;
    (el as any).releasePointerCapture = releasePointerCapture;

    const states: string[] = [];
    const onOpenStateChange = vi.fn();
    const controller = createUnifiedGestureController({
      axis: 'y',
      closeDirection: 1,
      spanPx: 200,
      openDurationMs: MOTION_TOKENS.durations.sheetOpen,
      closeDurationMs: MOTION_TOKENS.durations.sheetClose,
      onOpenStateChange,
      onStateSnapshot: (snap) => states.push(snap.state),
    });

    controller.attachElement(el);
    expect(controller.getSnapshot().state).toBe('closed');

    // Open via button command -> 'opening' -> 'open'
    controller.open();
    expect(onOpenStateChange).toHaveBeenCalledWith(true);
    expect(controller.getSnapshot().state).toBe('opening');
    expect(controller.getSnapshot().isOpen).toBe(true);
    vi.advanceTimersByTime(320);
    expect(controller.getSnapshot().state).toBe('open');
    expect(states).toContain('opening');
    expect(states).toContain('open');

    // Drag partway (< 36%) and release slowly -> snaps back open
    const handlers = controller.getDragHandlers();
    handlers.onPointerDown({
      button: 0,
      pointerType: 'touch',
      pointerId: 7,
      clientX: 0,
      clientY: 100,
      currentTarget: el,
    } as unknown as React.PointerEvent<HTMLElement>);
    expect(setPointerCapture).toHaveBeenCalledWith(7);

    vi.advanceTimersByTime(200);
    handlers.onPointerMove({
      pointerId: 7,
      clientX: 0,
      clientY: 130, // 30 / 200 = 15% at 0.15 px/ms (< 0.5 px/ms)
    } as unknown as React.PointerEvent<HTMLElement>);
    expect(controller.getSnapshot().state).toBe('dragging');
    expect(controller.getSnapshot().progress).toBeCloseTo(0.85, 2);
    expect(el.style.transform).toContain('translate3d(0, 30.00px, 0)');

    handlers.onPointerUp({
      pointerId: 7,
      currentTarget: el,
    } as unknown as React.PointerEvent<HTMLElement>);
    expect(releasePointerCapture).toHaveBeenCalledWith(7);
    expect(controller.getSnapshot().isOpen).toBe(true);
    vi.advanceTimersByTime(320);
    expect(controller.getSnapshot().state).toBe('open');

    // Drag past distance threshold (> 36%) -> closes ('closing' -> 'closed')
    handlers.onPointerDown({
      button: 0,
      pointerType: 'touch',
      pointerId: 8,
      clientX: 0,
      clientY: 100,
      currentTarget: el,
    } as unknown as React.PointerEvent<HTMLElement>);
    handlers.onPointerMove({
      pointerId: 8,
      clientX: 0,
      clientY: 200, // 100 / 200 = 50% > 36%
    } as unknown as React.PointerEvent<HTMLElement>);
    handlers.onPointerUp({
      pointerId: 8,
      currentTarget: el,
    } as unknown as React.PointerEvent<HTMLElement>);
    expect(onOpenStateChange).toHaveBeenLastCalledWith(false);
    expect(controller.getSnapshot().state).toBe('closing');
    vi.advanceTimersByTime(320);
    expect(controller.getSnapshot().state).toBe('closed');
    expect(states).toContain('closing');
    expect(states).toContain('closed');

    vi.useRealTimers();
  });

  it('staggers only up to 12 items 20ms apart on first render, keeps MotionTabContent mounted, and detects cached images synchronously', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));

    const StaggerProbe: React.FC<{ tab: 'a' | 'b' }> = ({ tab }) => {
      const { shouldAnimateItem, getItemStaggerStyle } = useFirstRenderStagger(16);
      const cachedImg = useCachedImage('https://example.com/avatar.png');
      return (
        <div>
          <MotionTabContent active={tab === 'a'} direction="left">
            <span data-testid="keep-alive-marker">persistent-child</span>
          </MotionTabContent>
          <MotionTabContent active={tab === 'b'} direction="right">
            <span>second-tab</span>
          </MotionTabContent>
          <span data-testid="img-loaded">{String(cachedImg.isLoaded)}</span>
          <span data-testid="img-loading">{cachedImg.loading}</span>
          {Array.from({ length: 15 }).map((_, i) => (
            <div
              key={i}
              data-idx={i}
              data-stagger={String(shouldAnimateItem(i))}
              style={getItemStaggerStyle(i)}
            />
          ))}
        </div>
      );
    };

    markImageCached('https://example.com/avatar.png');
    expect(isImageCachedSync('https://example.com/avatar.png')).toBe(true);

    act(() => {
      root?.render(<StaggerProbe tab="a" />);
    });

    // Synchronous cached-image detection during initial render + eager loading
    expect(container?.querySelector('[data-testid="img-loaded"]')?.textContent).toBe('true');
    expect(container?.querySelector('[data-testid="img-loading"]')?.textContent).toBe('eager');

    // Items 0..11 animate 20ms apart; items >= 12 do NOT stagger
    const item0 = container?.querySelector('[data-idx="0"]') as HTMLElement;
    const item11 = container?.querySelector('[data-idx="11"]') as HTMLElement;
    const item12 = container?.querySelector('[data-idx="12"]') as HTMLElement;
    expect(item0.dataset.stagger).toBe('true');
    expect(item0.style.animationDelay).toBe('0ms');
    expect(item11.dataset.stagger).toBe('true');
    expect(item11.style.animationDelay).toBe('220ms');
    expect(item12.dataset.stagger).toBe('false');
    expect(item12.style.animationDelay).toBe('');

    // Advance past first-render stagger window, then switch tabs
    act(() => {
      vi.advanceTimersByTime(600);
    });
    act(() => {
      root?.render(<StaggerProbe tab="b" />);
    });

    // Keep-alive: persistent-child remains mounted (hidden via CSS class, never destroyed)
    expect(container?.querySelector('[data-testid="keep-alive-marker"]')).not.toBeNull();
    // Stagger never replays on re-render or tab switch
    expect((container?.querySelector('[data-idx="0"]') as HTMLElement).dataset.stagger).toBe('false');

    vi.useRealTimers();
  });

  it('enforces codebase hygiene: zero framer-motion imports and zero backdrop-blur classes across src/', () => {
    const srcDir = path.resolve(process.cwd(), 'src');
    const files = walkSourceFiles(srcDir);
    const framerImports: string[] = [];
    const backdropBlurs: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (/from ['"]framer-motion['"]|<motion\.[a-z]+/i.test(content)) {
        framerImports.push(path.relative(srcDir, file));
      }
      if (/backdrop-blur-/.test(content)) {
        backdropBlurs.push(path.relative(srcDir, file));
      }
    }

    expect(framerImports).toEqual([]);
    expect(backdropBlurs).toEqual([]);
  });
});
