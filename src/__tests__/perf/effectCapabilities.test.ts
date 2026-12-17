import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLowEffectsDevice, syncLowEffectsAttribute } from '../../utils/effectCapabilities';
import { saveVisualEffectsState } from '../../utils/visualEffects';

describe('Step 2f — effectCapabilities low-effects guard', () => {
  const originalCores = Object.getOwnPropertyDescriptor(navigator, 'hardwareConcurrency');
  const originalMem = Object.getOwnPropertyDescriptor(navigator, 'deviceMemory');
  const originalMatchMedia = window.matchMedia;

  const setHardware = (cores: number, deviceMemory: number, reducedMotion = false) => {
    Object.defineProperty(navigator, 'hardwareConcurrency', {
      configurable: true,
      get: () => cores,
    });
    Object.defineProperty(navigator, 'deviceMemory', {
      configurable: true,
      get: () => deviceMemory,
    });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  };

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.lowFx;
    setHardware(8, 8, false);
    saveVisualEffectsState({ part3PixiGlassGlow: true });
  });

  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.lowFx;
    if (originalCores) {
      Object.defineProperty(navigator, 'hardwareConcurrency', originalCores);
    }
    if (originalMem) {
      Object.defineProperty(navigator, 'deviceMemory', originalMem);
    }
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  it('returns false and sets data-low-fx="false" on high-spec devices with glass glow enabled', () => {
    expect(isLowEffectsDevice()).toBe(false);
    expect(syncLowEffectsAttribute()).toBe(false);
    expect(document.documentElement.dataset.lowFx).toBe('false');
  });

  it('triggers low-effects mode when part3PixiGlassGlow is disabled', () => {
    saveVisualEffectsState({ part3PixiGlassGlow: false });
    expect(isLowEffectsDevice()).toBe(true);
    expect(document.documentElement.dataset.lowFx).toBe('true');
  });

  it('triggers low-effects mode when prefers-reduced-motion, hardwareConcurrency <= 4, or deviceMemory <= 4', () => {
    setHardware(8, 8, true);
    expect(syncLowEffectsAttribute()).toBe(true);
    expect(document.documentElement.dataset.lowFx).toBe('true');

    setHardware(4, 8, false);
    expect(syncLowEffectsAttribute()).toBe(true);

    setHardware(8, 4, false);
    expect(syncLowEffectsAttribute()).toBe(true);
  });
});
