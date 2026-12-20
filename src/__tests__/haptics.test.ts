import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getHapticDurationMs, triggerHaptic } from '../utils/haptics';

describe('Zero-dependency haptics helper', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'vibrate');

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(navigator, 'vibrate', originalDescriptor);
    } else {
      delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    }
  });

  it('returns preset durations 10ms, 12ms, and 22ms from getHapticDurationMs', () => {
    expect(getHapticDurationMs()).toBe(10);
    expect(getHapticDurationMs('tick')).toBe(10);
    expect(getHapticDurationMs('light')).toBe(12);
    expect(getHapticDurationMs('medium')).toBe(22);
  });

  it("invokes navigator.vibrate(10) and returns true for triggerHaptic('tick')", () => {
    const vibrateMock = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateMock,
    });

    expect(triggerHaptic('tick')).toBe(true);
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith(10);

    expect(triggerHaptic('light')).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith(12);

    expect(triggerHaptic('medium')).toBe(true);
    expect(vibrateMock).toHaveBeenLastCalledWith(22);
  });

  it('returns false safely when navigator.vibrate is missing or throws', () => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    expect(triggerHaptic('tick')).toBe(false);

    const throwingVibrate = vi.fn(() => {
      throw new Error('Blocked');
    });
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: throwingVibrate,
    });
    expect(triggerHaptic('tick')).toBe(false);
    expect(throwingVibrate).toHaveBeenCalledWith(10);
  });
});
