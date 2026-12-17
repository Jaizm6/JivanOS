import { getVisualEffectsState } from './visualEffects';

/**
 * Determines whether the current device/settings should run in low-effects mode
 * (disabling expensive card/overlay backdrop-filter blur passes while preserving layout & colors).
 */
export function isLowEffectsDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (!getVisualEffectsState().part3PixiGlassGlow) {
      return true;
    }
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return true;
    }
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined;
    if (typeof cores === 'number' && cores > 0 && cores <= 4) {
      return true;
    }
    const mem =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined;
    if (typeof mem === 'number' && mem > 0 && mem <= 4) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Synchronizes `document.documentElement.dataset.lowFx` (`"true"` | `"false"`).
 */
export function syncLowEffectsAttribute(): boolean {
  const lowFx = isLowEffectsDevice();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.lowFx = lowFx ? 'true' : 'false';
  }
  return lowFx;
}
