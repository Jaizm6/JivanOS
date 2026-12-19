import { APP_VERSION } from './appVersion';
import {
  APP_BUILD_ID,
  CURRENT_APP_BUILD_VERSION,
  INSTALLED_VERSION_STORAGE_KEY,
  SCHEMA_VERSION_STORAGE_KEY,
} from './dataMigrations';
import { getAllSnapshotsSummary } from './localBackupEngine';
import {
  NativeReminderDiagnostics,
  notificationService,
} from './notifications';
import { HapticDiagnostics, haptics } from './haptics';

export interface CoreCheckReport {
  schemaVersion: string;
  appVersion: string;
  buildId: string;
  installedBuildVersion: string;
  stateKeyCount: number;
  totalJivanKeyCount: number;
  itemCounts: {
    tasks: number;
    habits: number;
    meds: number;
    bills: number;
    goals: number;
  };
  corruptStateKeys: string[];
  snapshotCount: number;
  preUpdateSnapshotCount: number;
  newestSnapshotTime: string;
  storagePersistent: string;
  scheduledNativeReminders: number | 'n/a';
  capacitorNotificationPermission: string;
  exactAlarmPermission: string;
  batteryOptimizationExempt: string;
  registeredVsStoredReminders: string;
  nativeDiagnostics: NativeReminderDiagnostics | null;
  hapticsDiagnostics: HapticDiagnostics;
  text: string;
}

function readArrayCount(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Strictly read-only diagnostic snapshot of JivanOS local storage, snapshots,
 * storage persistence, native scheduled reminders, and Capacitor permission.
 * Never modifies user data or prompts for permissions.
 */
export async function runCoreCheck(): Promise<CoreCheckReport> {
  const schemaRaw =
    typeof localStorage !== 'undefined' ? localStorage.getItem(SCHEMA_VERSION_STORAGE_KEY) : null;
  const schemaVersion = schemaRaw || '1 (baseline/unset)';

  const installedBuildVersion =
    (typeof localStorage !== 'undefined' && localStorage.getItem(INSTALLED_VERSION_STORAGE_KEY)) ||
    'unset';

  let stateKeyCount = 0;
  let totalJivanKeyCount = 0;
  const corruptStateKeys: string[] = [];

  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith('jivanos_')) {
        totalJivanKeyCount++;
      }
      if (key.startsWith('jivanos_state_v1_')) {
        stateKeyCount++;
        const raw = localStorage.getItem(key);
        if (raw !== null) {
          try {
            JSON.parse(raw);
          } catch {
            corruptStateKeys.push(key);
          }
        }
      }
    }
  }

  const itemCounts = {
    tasks: readArrayCount('jivanos_state_v1_tasks'),
    habits: readArrayCount('jivanos_state_v1_habits'),
    meds: readArrayCount('jivanos_state_v1_meds'),
    bills: readArrayCount('jivanos_state_v1_bills'),
    goals: readArrayCount('jivanos_state_v1_goals'),
  };

  const snapSummary = await getAllSnapshotsSummary();
  const newestSnapshotTime = snapSummary.newestTimestamp || 'none';

  let storagePersistent = 'unsupported';
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      const granted = await navigator.storage.persisted();
      storagePersistent = granted ? 'granted' : 'not granted';
    }
  } catch {
    storagePersistent = 'unknown';
  }

  let scheduledNativeReminders: number | 'n/a' = 'n/a';
  let capacitorNotificationPermission = 'n/a (not Capacitor)';
  let exactAlarmPermission = 'n/a';
  let batteryOptimizationExempt = 'n/a';
  let registeredVsStoredReminders = 'n/a';
  let nativeDiagnostics: NativeReminderDiagnostics | null = null;

  try {
    const cap = typeof window !== 'undefined' ? (window as any).Capacitor : null;
    const isNative = Boolean(
      cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : cap.isNative)
    );

    if (isNative) {
      nativeDiagnostics = await notificationService.getNativeReminderDiagnostics();
      if (nativeDiagnostics) {
        exactAlarmPermission = nativeDiagnostics.exactAlarmGranted ? 'granted' : 'denied';
        batteryOptimizationExempt = nativeDiagnostics.batteryOptimizationExempt ? 'exempt' : 'restricted';
        registeredVsStoredReminders = `${nativeDiagnostics.registeredCount} registered / ${nativeDiagnostics.storedCount} stored`;
        scheduledNativeReminders = nativeDiagnostics.registeredCount;
      } else {
        const cachedCount = notificationService.getLastNativeScheduledCount();
        if (typeof cachedCount === 'number') {
          scheduledNativeReminders = cachedCount;
        } else {
          const localNotifs = cap?.Plugins?.LocalNotifications;
          if (localNotifs && typeof localNotifs.getPending === 'function') {
            const pending = await localNotifs.getPending();
            if (Array.isArray(pending?.notifications)) {
              scheduledNativeReminders = pending.notifications.length;
            }
          }
        }
      }

      const localNotifs = cap?.Plugins?.LocalNotifications;
      if (localNotifs && typeof localNotifs.checkPermissions === 'function') {
        const perm = await localNotifs.checkPermissions();
        capacitorNotificationPermission = perm?.display || 'unknown';
      } else if (nativeDiagnostics) {
        capacitorNotificationPermission = nativeDiagnostics.notificationsEnabled ? 'granted' : 'denied';
      } else {
        capacitorNotificationPermission = 'plugin unavailable';
      }
    }
  } catch {
    // Keep safe defaults
  }

  const formatTs = (ts?: number) => {
    if (!ts || !Number.isFinite(ts)) return 'n/a';
    try {
      return new Date(ts).toISOString();
    } catch {
      return String(ts);
    }
  };

  const nextFiveLines =
    nativeDiagnostics && Array.isArray(nativeDiagnostics.nextReminders)
      ? nativeDiagnostics.nextReminders.length === 0
        ? ['  none']
        : nativeDiagnostics.nextReminders.slice(0, 5).map(
            r => `  - [${r.id}] ${formatTs(r.targetTs)} (${r.category}, ${r.method}) ${r.title}`
          )
      : ['  n/a'];

  const lastTwentyFireLines =
    nativeDiagnostics && Array.isArray(nativeDiagnostics.lastFires)
      ? nativeDiagnostics.lastFires.length === 0
        ? ['  none']
        : nativeDiagnostics.lastFires.slice(-20).map(
            f =>
              `  - [${f.id}] target=${formatTs(f.targetTs)} fired=${formatTs(f.firedAt)} delay=${f.delaySec}s (${f.method})`
          )
      : ['  n/a'];

  const lastReschedLine =
    nativeDiagnostics && nativeDiagnostics.lastReschedule
      ? `${nativeDiagnostics.lastReschedule.reason} @ ${formatTs(nativeDiagnostics.lastReschedule.at)} (registered=${nativeDiagnostics.lastReschedule.registeredCount}, stored=${nativeDiagnostics.lastReschedule.storedCount}, expired=${nativeDiagnostics.lastReschedule.expiredCount}, missed12h=${nativeDiagnostics.lastReschedule.missedLast12hCount})`
      : nativeDiagnostics
        ? 'none'
        : 'n/a';

  const hapticsDiagnostics = haptics.getDiagnostics();
  const hapticsLine = `Haptics: enabled=${hapticsDiagnostics.enabled}, supported=${hapticsDiagnostics.supported} (${hapticsDiagnostics.backend}), lastPulse=${hapticsDiagnostics.lastPulseAt ? formatTs(hapticsDiagnostics.lastPulseAt) : 'never'}, lastSkip=${hapticsDiagnostics.lastSkipReason ? `${hapticsDiagnostics.lastSkipReason} @ ${formatTs(hapticsDiagnostics.lastSkipAt ?? undefined)}` : 'none'}`;

  const lines = [
    `JivanOS Core Check (${new Date().toISOString()})`,
    `App Version: v${APP_VERSION} (build ${CURRENT_APP_BUILD_VERSION}, stored: ${installedBuildVersion})`,
    `Build ID: ${APP_BUILD_ID}`,
    `Schema Version: ${schemaVersion}`,
    `Storage Keys: ${stateKeyCount} jivanos_state_v1_* (${totalJivanKeyCount} total jivanos_*)`,
    `Items: tasks=${itemCounts.tasks}, habits=${itemCounts.habits}, meds=${itemCounts.meds}, bills=${itemCounts.bills}, goals=${itemCounts.goals}`,
    `Corrupt state keys: ${corruptStateKeys.length === 0 ? 'none' : corruptStateKeys.join(', ')}`,
    `Snapshots (IDB): ${snapSummary.totalCount} total (${snapSummary.preUpdateCount} pre-update), newest=${newestSnapshotTime}`,
    `Storage Persistence: ${storagePersistent}`,
    hapticsLine,
    `Scheduled Native Reminders: ${scheduledNativeReminders}`,
    `Native Reminders (registered/stored): ${registeredVsStoredReminders}`,
    `Exact Alarm Permission: ${exactAlarmPermission}`,
    `Battery Optimization: ${batteryOptimizationExempt}`,
    `Notification Permission (Capacitor): ${capacitorNotificationPermission}`,
    `Inexact Fallbacks Recorded: ${nativeDiagnostics ? nativeDiagnostics.inexactFallbackCount : 'n/a'}`,
    `Last Reschedule: ${lastReschedLine}`,
    `Next 5 Reminders:`,
    ...nextFiveLines,
    `Last 20 Fires (delay):`,
    ...lastTwentyFireLines,
  ];

  return {
    schemaVersion,
    appVersion: `${APP_VERSION} (${CURRENT_APP_BUILD_VERSION})`,
    buildId: APP_BUILD_ID,
    installedBuildVersion,
    stateKeyCount,
    totalJivanKeyCount,
    itemCounts,
    corruptStateKeys,
    snapshotCount: snapSummary.totalCount,
    preUpdateSnapshotCount: snapSummary.preUpdateCount,
    newestSnapshotTime,
    storagePersistent,
    scheduledNativeReminders,
    capacitorNotificationPermission,
    exactAlarmPermission,
    batteryOptimizationExempt,
    registeredVsStoredReminders,
    nativeDiagnostics,
    hapticsDiagnostics,
    text: lines.join('\n'),
  };
}
