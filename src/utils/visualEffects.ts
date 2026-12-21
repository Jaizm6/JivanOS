import { useEffect, useState } from 'react';
import { syncLowEffectsAttribute } from './effectCapabilities';
import { isMinimalUiMode } from '../ui/uiMode';
import { getMotionProfile } from './motion';

export interface VisualEffectsState {
  part1MojsBurst: boolean;
  part2SpringPhysics: boolean;
  part3PixiGlassGlow: boolean;
}

export type MojsBurstVariant =
  | 'task'
  | 'habit'
  | 'bill'
  | 'med'
  | 'water'
  | 'goal'
  | 'subtask';

export interface MojsBurstEventDetail {
  x?: number;
  y?: number;
  variant?: MojsBurstVariant;
}

const STORAGE_KEY = 'jivanos_visual_effects_v1';
export const VISUAL_EFFECTS_EVENT = 'jivanos:visual-effects-changed';
export const MOJS_BURST_EVENT = 'jivanos:mojs-burst';

export const DEFAULT_VISUAL_EFFECTS: VisualEffectsState = {
  part1MojsBurst: true,
  part2SpringPhysics: true,
  part3PixiGlassGlow: true,
};

let lastBurstTimestamp = 0;

export function getVisualEffectsState(): VisualEffectsState {
  if (typeof window === 'undefined') return DEFAULT_VISUAL_EFFECTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VISUAL_EFFECTS;
    const parsed = JSON.parse(raw) as Partial<VisualEffectsState>;
    return {
      part1MojsBurst:
        typeof parsed.part1MojsBurst === 'boolean' ? parsed.part1MojsBurst : true,
      part2SpringPhysics:
        typeof parsed.part2SpringPhysics === 'boolean' ? parsed.part2SpringPhysics : true,
      part3PixiGlassGlow:
        typeof parsed.part3PixiGlassGlow === 'boolean' ? parsed.part3PixiGlassGlow : true,
    };
  } catch {
    return DEFAULT_VISUAL_EFFECTS;
  }
}

export function applyVisualEffectsToDOM(state: VisualEffectsState): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-vfx-burst', state.part1MojsBurst ? 'true' : 'false');
  root.setAttribute('data-vfx-spring', state.part2SpringPhysics ? 'true' : 'false');
  root.setAttribute('data-vfx-glass-glow', state.part3PixiGlassGlow ? 'true' : 'false');
  syncLowEffectsAttribute();
}

export function saveVisualEffectsState(
  next: Partial<VisualEffectsState>
): VisualEffectsState {
  const merged: VisualEffectsState = {
    ...getVisualEffectsState(),
    ...next,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
  applyVisualEffectsToDOM(merged);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<VisualEffectsState>(VISUAL_EFFECTS_EVENT, { detail: merged })
    );
  }
  return merged;
}

/**
 * Triggers a viewport-fixed, never-clipped Mo.js particle & ray burst at the
 * tapped coordinates (or custom x/y) whenever Part 1 is enabled.
 * Includes a 90ms deduplication window so simultaneous inline + context triggers
 * emit one crisp burst per user completion.
 */
export function triggerMojsBurst(detail: MojsBurstEventDetail = {}): void {
  if (typeof window === 'undefined') return;
  if (isMinimalUiMode() || !getMotionProfile().allowParticles) return;
  if (!getVisualEffectsState().part1MojsBurst) return;
  const now = performance.now();
  if (lastBurstTimestamp > 0 && now >= lastBurstTimestamp && now - lastBurstTimestamp < 90) return;
  lastBurstTimestamp = now;
  window.dispatchEvent(
    new CustomEvent<MojsBurstEventDetail>(MOJS_BURST_EVENT, { detail })
  );
}

export function useVisualEffects(): VisualEffectsState {
  const [state, setState] = useState<VisualEffectsState>(() => getVisualEffectsState());

  useEffect(() => {
    const sync = (e?: Event) => {
      const custom = e as CustomEvent<VisualEffectsState> | undefined;
      setState(custom?.detail || getVisualEffectsState());
    };
    window.addEventListener(VISUAL_EFFECTS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(VISUAL_EFFECTS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return state;
}
