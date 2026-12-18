import { useCallback, useSyncExternalStore } from 'react';
import { isLowEffectsDevice } from '../utils/effectCapabilities';

export type UiModePreference = 'minimal' | 'funky' | 'auto';
export type EffectiveUiMode = 'minimal' | 'funky';

export const UI_MODE_STORAGE_KEY = 'jivanos_ui_mode_v1';
export const UI_MODE_CHANGED_EVENT = 'jivanos:ui-mode-changed';
const JANK_SESSION_KEY = 'jivanos_watchdog_jank_v1';

let runtimeJankDetected = false;
let watchdogStarted = false;

interface UiModeSnapshot {
  preference: UiModePreference;
  effectiveMode: EffectiveUiMode;
  isMinimal: boolean;
  shouldReduceMotion: boolean;
}

const listeners = new Set<() => void>();
let globalListenersAttached = false;
let cachedSnapshot: UiModeSnapshot | null = null;

function notifyUiModeListeners(): void {
  cachedSnapshot = null;
  listeners.forEach(listener => {
    try {
      listener();
    } catch {}
  });
}

function attachGlobalListeners(): void {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;

  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === UI_MODE_STORAGE_KEY) {
      syncUiModeToDOM();
      notifyUiModeListeners();
    }
  };
  const onUiModeEvent = () => notifyUiModeListeners();
  const onMediaChange = () => {
    syncUiModeToDOM();
    notifyUiModeListeners();
  };

  window.addEventListener(UI_MODE_CHANGED_EVENT, onUiModeEvent);
  window.addEventListener('storage', onStorage);
  try {
    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      mq.addEventListener?.('change', onMediaChange);
    }
  } catch {
    // Ignore matchMedia listener errors
  }
}

function subscribeUiMode(listener: () => void): () => void {
  attachGlobalListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getUiModeSnapshot(): UiModeSnapshot {
  const preference = getUiModePreference();
  const reducedMotion = prefersReducedMotion();
  const effectiveMode = resolveEffectiveUiMode(preference);
  const shouldReduceMotion = reducedMotion || effectiveMode === 'minimal';
  if (
    cachedSnapshot &&
    cachedSnapshot.preference === preference &&
    cachedSnapshot.effectiveMode === effectiveMode &&
    cachedSnapshot.shouldReduceMotion === shouldReduceMotion
  ) {
    return cachedSnapshot;
  }
  cachedSnapshot = {
    preference,
    effectiveMode,
    isMinimal: effectiveMode === 'minimal',
    shouldReduceMotion,
  };
  return cachedSnapshot;
}

const SERVER_SNAPSHOT: UiModeSnapshot = {
  preference: 'auto',
  effectiveMode: 'funky',
  isMinimal: false,
  shouldReduceMotion: false,
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function isJankDetected(): boolean {
  if (runtimeJankDetected) return true;
  if (typeof window === 'undefined') return false;
  try {
    if ((window as unknown as { __JIVAN_JANK_DETECTED__?: boolean }).__JIVAN_JANK_DETECTED__) {
      return true;
    }
    return window.sessionStorage?.getItem(JANK_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

export function reportJankDetected(): void {
  if (runtimeJankDetected) return;
  runtimeJankDetected = true;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.setItem(JANK_SESSION_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    syncUiModeToDOM();
    notifyUiModeListeners();
    window.dispatchEvent(new CustomEvent(UI_MODE_CHANGED_EVENT));
  }
}

export function resetJankDetection(): void {
  runtimeJankDetected = false;
  if (typeof window !== 'undefined') {
    try {
      delete (window as unknown as { __JIVAN_JANK_DETECTED__?: boolean }).__JIVAN_JANK_DETECTED__;
      window.sessionStorage?.removeItem(JANK_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    syncUiModeToDOM();
    notifyUiModeListeners();
    window.dispatchEvent(new CustomEvent(UI_MODE_CHANGED_EVENT));
  }
}

/**
 * Lightweight event-driven long-task watchdog (zero idle rAF polling overhead).
 * Flags sustained frame stalls (>= 3 longtasks > 110ms within 8s) so `auto` falls back cleanly to `minimal`.
 */
export function startJankWatchdog(): () => void {
  if (typeof window === 'undefined' || watchdogStarted) return () => {};
  if (typeof PerformanceObserver === 'undefined') return () => {};

  watchdogStarted = true;
  const recentSpikes: number[] = [];
  let observer: PerformanceObserver | null = null;

  try {
    const supported = PerformanceObserver.supportedEntryTypes;
    if (!Array.isArray(supported) || !supported.includes('longtask')) {
      return () => {
        watchdogStarted = false;
      };
    }
    observer = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const now = Date.now();
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].duration > 110) {
          recentSpikes.push(now);
        }
      }
      while (recentSpikes.length > 0 && now - recentSpikes[0] > 8000) {
        recentSpikes.shift();
      }
      if (recentSpikes.length >= 3) {
        reportJankDetected();
        observer?.disconnect();
      }
    });
    observer.observe({ entryTypes: ['longtask'] });
  } catch {
    // Ignore environments restricting longtask observers
  }

  return () => {
    watchdogStarted = false;
    try {
      observer?.disconnect();
    } catch {}
  };
}

export function getUiModePreference(): UiModePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
    if (raw === 'minimal' || raw === 'funky' || raw === 'auto') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

export function resolveEffectiveUiMode(
  pref: UiModePreference = getUiModePreference()
): EffectiveUiMode {
  if (pref === 'minimal') return 'minimal';
  if (pref === 'funky') return 'funky';
  // auto -> funky unless reduced motion, low-end device, or watchdog jank detected
  if (prefersReducedMotion() || isLowEffectsDevice() || isJankDetected()) {
    return 'minimal';
  }
  return 'funky';
}

export function isMinimalUiMode(): boolean {
  return resolveEffectiveUiMode() === 'minimal';
}

export function shouldDisableMotion(): boolean {
  return prefersReducedMotion() || isMinimalUiMode();
}

export function syncUiModeToDOM(): EffectiveUiMode {
  const pref = getUiModePreference();
  const effective = resolveEffectiveUiMode(pref);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.uiMode = effective;
    document.documentElement.dataset.uiModePref = pref;
  }
  return effective;
}

export function setUiModePreference(mode: UiModePreference): UiModePreference {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(UI_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage quota errors
    }
    syncUiModeToDOM();
    notifyUiModeListeners();
    window.dispatchEvent(new CustomEvent(UI_MODE_CHANGED_EVENT, { detail: mode }));
  }
  return mode;
}

export interface UseUiModeResult {
  preference: UiModePreference;
  effectiveMode: EffectiveUiMode;
  isMinimal: boolean;
  shouldReduceMotion: boolean;
  setMode: (mode: UiModePreference) => void;
}

export function useUiMode(): UseUiModeResult {
  const snap = useSyncExternalStore(
    subscribeUiMode,
    getUiModeSnapshot,
    () => SERVER_SNAPSHOT
  );

  const setMode = useCallback((mode: UiModePreference) => {
    setUiModePreference(mode);
  }, []);

  return {
    preference: snap.preference,
    effectiveMode: snap.effectiveMode,
    isMinimal: snap.isMinimal,
    shouldReduceMotion: snap.shouldReduceMotion,
    setMode,
  };
}
