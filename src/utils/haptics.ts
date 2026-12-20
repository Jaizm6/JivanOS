import { getUiModePreference } from '../ui/uiMode';

/**
 * Global Haptic Feedback Utility
 * Unified semantic haptics API (tap, select, success, warning, heavy) with 30ms throttle,
 * honoring the user setting, Minimal UI mode, and native Capacitor Haptics when present.
 * Records skip diagnostics (category: ui, code: haptic_skipped) rate-limited to once/minute per reason.
 */

type SemanticKind = 'tap' | 'select' | 'success' | 'warning' | 'heavy';

export type HapticSkipReason =
  | 'disabled'
  | 'minimal_mode'
  | 'throttled'
  | 'unsupported'
  | 'not_user_gesture';

export interface HapticDiagnostics {
  enabled: boolean;
  supported: boolean;
  backend: 'capacitor' | 'android' | 'vibrate' | 'none';
  lastPulseAt: number | null;
  lastSkipReason: HapticSkipReason | null;
  lastSkipAt: number | null;
}

interface CapacitorHapticsPlugin {
  impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
  selectionChanged?: () => Promise<void>;
  notification?: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
}

interface AndroidHapticsBridge {
  isSupported?: () => boolean;
  pulse?: (durationMs: number, kind?: string) => boolean;
  pattern?: (csvTimings: string) => boolean;
}

const SKIP_LOG_COOLDOWN_MS = 60_000;

function getCapacitorHapticsPlugin(): CapacitorHapticsPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: { Plugins?: { Haptics?: CapacitorHapticsPlugin } };
  }).Capacitor;
  return cap?.Plugins?.Haptics ?? null;
}

function getAndroidHapticsBridge(): AndroidHapticsBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as {
    JivanAndroidHaptics?: AndroidHapticsBridge;
  }).JivanAndroidHaptics;
  if (!bridge || (typeof bridge.pulse !== 'function' && typeof bridge.pattern !== 'function')) {
    return null;
  }
  try {
    if (typeof bridge.isSupported === 'function' && !bridge.isSupported()) {
      return null;
    }
  } catch {
    return null;
  }
  return bridge;
}

function hasNavigatorVibrate(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'vibrate' in navigator &&
    typeof navigator.vibrate === 'function'
  );
}

export class HapticFeedbackService {
  private isEnabled: boolean = true;
  private lastTriggerTime: number = 0;
  private minIntervalMs: number = 30; // 30ms global throttle against overlapping vibrations
  private lastPulseAt: number | null = null;
  private lastSkipReason: HapticSkipReason | null = null;
  private lastSkipAt: number | null = null;
  private lastSkipLogByReason: Partial<Record<HapticSkipReason, number>> = {};

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('jivanos_haptics_enabled');
        if (saved !== null) {
          this.isEnabled = saved === 'true';
        }
      } catch {
        // Ignore storage access errors
      }
    }
  }

  public setEnabled(enabled: boolean) {
    this.isEnabled = enabled;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jivanos_haptics_enabled', String(enabled));
      } catch {}
    }
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }

  public getDiagnostics(): HapticDiagnostics {
    const hasCap = Boolean(getCapacitorHapticsPlugin());
    const hasAndroidBridge = Boolean(getAndroidHapticsBridge());
    const hasVib = hasNavigatorVibrate();
    return {
      enabled: this.isEnabled,
      supported: hasCap || hasAndroidBridge || hasVib,
      backend: hasCap ? 'capacitor' : hasAndroidBridge ? 'android' : hasVib ? 'vibrate' : 'none',
      lastPulseAt: this.lastPulseAt,
      lastSkipReason: this.lastSkipReason,
      lastSkipAt: this.lastSkipAt,
    };
  }

  private recordSkip(reason: HapticSkipReason): void {
    const now = Date.now();
    this.lastSkipReason = reason;
    this.lastSkipAt = now;

    const prevLogged = this.lastSkipLogByReason[reason] ?? 0;
    if (prevLogged === 0 || now < prevLogged || now - prevLogged >= SKIP_LOG_COOLDOWN_MS) {
      this.lastSkipLogByReason[reason] = now;
      console.debug('[ui] haptic_skipped', {
        category: 'ui',
        code: 'haptic_skipped',
        reason,
        at: now,
      });
    }
  }

  private canFireNow(): boolean {
    if (!this.isEnabled) {
      this.recordSkip('disabled');
      return false;
    }
    if (getUiModePreference() === 'minimal') {
      this.recordSkip('minimal_mode');
      return false;
    }
    if (typeof window === 'undefined') {
      this.recordSkip('unsupported');
      return false;
    }

    const now = Date.now();
    if (
      this.lastTriggerTime > 0 &&
      now >= this.lastTriggerTime &&
      now - this.lastTriggerTime < this.minIntervalMs
    ) {
      this.recordSkip('throttled');
      return false;
    }
    return true;
  }

  private dispatchHardware(pattern: number | number[], kind: SemanticKind): boolean {
    if (!this.canFireNow()) return false;

    const plugin = getCapacitorHapticsPlugin();
    if (plugin) {
      try {
        if (kind === 'select' && typeof plugin.selectionChanged === 'function') {
          this.lastTriggerTime = Date.now();
          this.lastPulseAt = this.lastTriggerTime;
          void plugin.selectionChanged().catch(() => {});
          return true;
        }
        if (kind === 'success' && typeof plugin.notification === 'function') {
          this.lastTriggerTime = Date.now();
          this.lastPulseAt = this.lastTriggerTime;
          void plugin.notification({ type: 'SUCCESS' }).catch(() => {});
          return true;
        }
        if (kind === 'warning' && typeof plugin.notification === 'function') {
          this.lastTriggerTime = Date.now();
          this.lastPulseAt = this.lastTriggerTime;
          void plugin.notification({ type: 'WARNING' }).catch(() => {});
          return true;
        }
        if (typeof plugin.impact === 'function') {
          const style = kind === 'heavy' ? 'HEAVY' : kind === 'tap' ? 'LIGHT' : 'MEDIUM';
          this.lastTriggerTime = Date.now();
          this.lastPulseAt = this.lastTriggerTime;
          void plugin.impact({ style }).catch(() => {});
          return true;
        }
      } catch {
        // Fall through to navigator.vibrate
      }
    }

    const androidBridge = getAndroidHapticsBridge();
    if (androidBridge) {
      try {
        let ok = false;
        if (Array.isArray(pattern) && typeof androidBridge.pattern === 'function') {
          ok = Boolean(androidBridge.pattern(pattern.join(',')));
        } else if (typeof androidBridge.pulse === 'function') {
          const duration = Array.isArray(pattern)
            ? pattern.reduce((sum, val) => sum + (Number(val) || 0), 0)
            : Number(pattern) || 15;
          ok = Boolean(androidBridge.pulse(Math.max(8, duration), kind));
        }
        if (ok) {
          this.lastTriggerTime = Date.now();
          this.lastPulseAt = this.lastTriggerTime;
          return true;
        }
      } catch {
        // Fall through to navigator.vibrate
      }
    }

    if (hasNavigatorVibrate()) {
      try {
        const ok = Boolean(navigator.vibrate(pattern));
        if (ok) {
          this.lastTriggerTime = Date.now();
          this.lastPulseAt = this.lastTriggerTime;
          return true;
        }
        this.recordSkip('not_user_gesture');
        return false;
      } catch {
        this.recordSkip('not_user_gesture');
        return false;
      }
    }

    this.recordSkip('unsupported');
    return false;
  }

  /**
   * Core micro-vibration method (keeps backwards compatibility).
   */
  public trigger(pattern: number | number[] = 10): boolean {
    return this.dispatchHardware(pattern, 'tap');
  }

  /** Light tactile press (8ms / LIGHT impact) */
  public tap(): boolean {
    return this.dispatchHardware(8, 'tap');
  }

  /** Crisp selection/tab/toggle pulse (10ms / selectionChanged) */
  public select(): boolean {
    return this.dispatchHardware(10, 'select');
  }

  /** Distinct completion pulse ([10, 22, 12] / SUCCESS notification) */
  public success(): boolean {
    return this.dispatchHardware([10, 22, 12], 'success');
  }

  /** Delete / archive warning double pulse ([18, 28, 18] / WARNING notification) */
  public warning(): boolean {
    return this.dispatchHardware([18, 28, 18], 'warning');
  }

  /** Heavy milestone / drop / lock confirmation (24ms / HEAVY impact) */
  public heavy(): boolean {
    return this.dispatchHardware(24, 'heavy');
  }

  // Legacy aliases routed cleanly to semantic primitives
  public tick() {
    return this.success();
  }

  public pop() {
    return this.success();
  }

  public coin() {
    return this.success();
  }

  public knock() {
    return this.heavy();
  }

  public celebration() {
    return this.heavy();
  }

  /**
   * Alarms do not vibrate per user preference
   */
  public alarm() {
    // Intentionally silent on vibration
  }

  public complete(type?: 'task' | 'habit' | 'streak' | 'medicine' | 'bill') {
    if (type === 'streak') {
      return this.heavy();
    }
    return this.success();
  }

  public toggle() {
    return this.select();
  }

  public modal() {
    return this.tap();
  }

  public light() {
    return this.tap();
  }
}

export type HapticPreset = 'tick' | 'light' | 'medium';

const HAPTIC_PRESET_DURATIONS_MS: Record<HapticPreset, number> = {
  tick: 10,
  light: 12,
  medium: 22,
};

export function getHapticDurationMs(preset: HapticPreset = 'tick'): number {
  return HAPTIC_PRESET_DURATIONS_MS[preset] ?? HAPTIC_PRESET_DURATIONS_MS.tick;
}

export function triggerHaptic(preset: HapticPreset = 'tick'): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(getHapticDurationMs(preset)));
  } catch {
    return false;
  }
}

export const haptics = new HapticFeedbackService();

