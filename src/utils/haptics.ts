import { isMinimalUiMode } from '../ui/uiMode';

/**
 * Global Haptic Feedback Utility
 * Unified semantic haptics API (tap, select, success, warning, heavy) with 30ms throttle,
 * honoring the user setting, Minimal UI mode, and native Capacitor Haptics when present.
 */

type SemanticKind = 'tap' | 'select' | 'success' | 'warning' | 'heavy';

interface CapacitorHapticsPlugin {
  impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
  selectionChanged?: () => Promise<void>;
  notification?: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
}

function getCapacitorHapticsPlugin(): CapacitorHapticsPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: { Plugins?: { Haptics?: CapacitorHapticsPlugin } };
  }).Capacitor;
  return cap?.Plugins?.Haptics ?? null;
}

export class HapticFeedbackService {
  private isEnabled: boolean = true;
  private lastTriggerTime: number = 0;
  private minIntervalMs: number = 30; // 30ms global throttle against overlapping vibrations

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

  private canFireNow(): boolean {
    if (!this.isEnabled) return false;
    if (isMinimalUiMode()) return false;
    if (typeof window === 'undefined') return false;

    const now = Date.now();
    if (now - this.lastTriggerTime < this.minIntervalMs) {
      return false;
    }
    this.lastTriggerTime = now;
    return true;
  }

  private dispatchHardware(pattern: number | number[], kind: SemanticKind): boolean {
    if (!this.canFireNow()) return false;

    const plugin = getCapacitorHapticsPlugin();
    if (plugin) {
      try {
        if (kind === 'select' && typeof plugin.selectionChanged === 'function') {
          void plugin.selectionChanged().catch(() => {});
          return true;
        }
        if (kind === 'success' && typeof plugin.notification === 'function') {
          void plugin.notification({ type: 'SUCCESS' }).catch(() => {});
          return true;
        }
        if (kind === 'warning' && typeof plugin.notification === 'function') {
          void plugin.notification({ type: 'WARNING' }).catch(() => {});
          return true;
        }
        if (typeof plugin.impact === 'function') {
          const style = kind === 'heavy' ? 'HEAVY' : kind === 'tap' ? 'LIGHT' : 'MEDIUM';
          void plugin.impact({ style }).catch(() => {});
          return true;
        }
      } catch {
        // Fall through to navigator.vibrate
      }
    }

    if (
      typeof navigator !== 'undefined' &&
      'vibrate' in navigator &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        return Boolean(navigator.vibrate(pattern));
      } catch {
        return false;
      }
    }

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

export const haptics = new HapticFeedbackService();
export const triggerHaptic = (pattern: number | number[] = 10) => haptics.trigger(pattern);
