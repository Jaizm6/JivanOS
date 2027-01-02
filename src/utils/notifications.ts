import { soundEngine, AlarmToneType, NotificationDisplayStyle } from './audio';
import {
  NOTIFICATION_ACTION_EVENT,
  NOTIFICATION_OPEN_EVENT,
  NotificationPayloadV1,
  buildNotificationPayload,
  parseNotificationPayload,
} from './notificationDeepLink';
import {
  type ChecklistNotificationContent,
  type ChecklistRoutingData,
  buildChecklistNotificationContent,
  buildChecklistSnapshotKey,
  buildInPlaceUpdateOptions,
  getPlatformMaxActions,
  resolveItemChecklist,
} from './notificationChecklist';
import { saveChecklistSnapshot } from './notificationChecklistOutbox';
import {
  NATIVE_CHECKLIST_ACTION_EVENT,
  dispatchNativeChecklistOpenAction,
  type NativeChecklistNotificationPayload,
  type NativeChecklistRow,
} from './notificationChecklistBridge';

export type NotificationPermissionStatus = 'default' | 'granted' | 'denied' | 'unsupported';

export interface ScheduledReminder {
  id: string;
  taskId: string;
  title: string;
  targetTs: number;
  label?: string;
  dueTime?: string;
  location?: string;
  timerRef?: number | ReturnType<typeof setTimeout>;
}

export interface ScheduledSystemReminder {
  id: string;
  entityId?: string;
  scheduledTime?: string;
  occurrenceDate?: string;
  title: string;
  body: string;
  targetTs: number;
  category: 'task' | 'medication' | 'habit' | 'bill' | 'schedule' | 'water' | 'quote' | 'goal' | 'focus';
  isAlarm?: boolean;
  notificationStyle?: NotificationDisplayStyle;
  sound?: 'pill' | 'water' | 'task' | 'alarm' | 'drop' | 'drip';
  payload?: NotificationPayloadV1;
}

export interface NativeReminderFireDiag {
  id: number;
  targetTs: number;
  firedAt: number;
  delaySec: number;
  method: string;
  category?: string;
  title?: string;
}

export interface NativeReminderRescheduleDiag {
  reason: string;
  at: number;
  registeredCount: number;
  storedCount: number;
  expiredCount: number;
  missedLast12hCount: number;
  inexactCount?: number;
}

export interface NativeReminderDiagnostics {
  exactAlarmGranted: boolean;
  batteryOptimizationExempt: boolean;
  notificationsEnabled: boolean;
  sdkInt: number;
  registeredCount: number;
  storedCount: number;
  nextReminders: Array<{
    id: number;
    targetTs: number;
    title: string;
    category: string;
    method: string;
  }>;
  lastFires: NativeReminderFireDiag[];
  lastReschedule: NativeReminderRescheduleDiag | null;
  inexactFallbackCount: number;
  totalDiagEvents: number;
}

interface JivanSystemNotificationsBridge {
  checkOverlayPermission?: () => Promise<{ granted: boolean }>;
  requestOverlayPermission?: () => Promise<{ granted: boolean }>;
  checkNotificationPermission?: () => Promise<{ enabled: boolean }>;
  requestNotificationPermission?: () => Promise<{ granted: boolean; state?: string }>;
  checkExactAlarmPermission?: () => Promise<{ granted: boolean; sdkInt?: number }>;
  requestExactAlarmPermission?: () => Promise<{ granted: boolean }>;
  checkBatteryOptimization?: () => Promise<{ exempt: boolean }>;
  requestIgnoreBatteryOptimizations?: () => Promise<{ exempt: boolean }>;
  getReminderDiagnostics?: () => Promise<NativeReminderDiagnostics>;
  drainOutbox?: () => Promise<{ entries: unknown[] }>;
  markOutboxApplied?: (options: { ids: string[] }) => Promise<{ markedCount: number }>;
  updateChecklistNotification?: (
    options: NativeChecklistNotificationPayload
  ) => Promise<{ updated: boolean }>;
  dismissChecklistNotification?: (options: {
    id: number;
    tag?: string;
    category?: string;
    entityId?: string;
    occurrenceDate?: string;
  }) => Promise<{ dismissed: boolean }>;
  syncReminders?: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      category: string;
      entityId?: string;
      scheduledTime?: string;
      occurrenceDate?: string;
      payload?: NotificationPayloadV1;
      notificationStyle: NotificationDisplayStyle;
      isAlarm: boolean;
      targetTs: number;
      tag?: string;
      checklistRows?: NativeChecklistRow[];
      autoCompleteRule?: 'none' | 'any' | 'all';
      parentUpdatedAt?: number;
      hasAddAmount?: boolean;
      snoozeMinutes?: number;
    }>;
  }) => Promise<{ scheduledCount: number; storedCount?: number }>;
  showNow?: (options: {
    id: number;
    title: string;
    body: string;
    category: string;
    entityId?: string;
    scheduledTime?: string;
    occurrenceDate?: string;
    payload?: NotificationPayloadV1;
    notificationStyle: NotificationDisplayStyle;
    isAlarm: boolean;
    tag?: string;
    checklistRows?: NativeChecklistRow[];
    autoCompleteRule?: 'none' | 'any' | 'all';
    parentUpdatedAt?: number;
    hasAddAmount?: boolean;
    snoozeMinutes?: number;
  }) => Promise<{ delivered: boolean }>;
  consumePendingActions?: () => Promise<{
    actions: Array<{
      action: string;
      entityId?: string;
      taskId?: string;
      category?: string;
      scheduledTime?: string;
      occurrenceDate?: string;
      payload?: NotificationPayloadV1 | string;
    }>;
  }>;
  addListener?: (eventName: string, listenerFunc: (event: any) => void) => Promise<{ remove: () => void }>;
}

interface CapacitorLocalNotificationsPlugin {
  checkPermissions?: () => Promise<{ display: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>;
  requestPermissions?: () => Promise<{ display: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    sound?: string;
    vibration?: boolean;
    lights?: boolean;
  }) => Promise<void>;
  registerActionTypes?: (options: {
    types: Array<{ id: string; actions: Array<{ id: string; title: string; destructive?: boolean; foreground?: boolean }> }>;
  }) => Promise<void>;
  schedule?: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
      actionTypeId?: string;
      extra?: Record<string, any>;
      schedule?: { at: Date; allowWhileIdle?: boolean };
      sound?: string;
      smallIcon?: string;
    }>;
  }) => Promise<any>;
  cancel?: (options: { notifications: Array<{ id: number }> }) => Promise<void>;
  addListener?: (eventName: string, listenerFunc: (event: any) => void) => Promise<{ remove: () => void }>;
}

const NORMAL_PANEL_CHANNEL_ID = 'jivanos_channel_normal_panel';
const REMINDER_CHANNEL_ID = 'jivanos_reminders';
const ALARM_CHANNEL_ID = 'jivanos_alarms';
const TASK_ACTION_TYPE_ID = 'JIVAN_TASK_ACTIONS';
const MED_ACTION_TYPE_ID = 'JIVAN_MED_ACTIONS';
const BILL_ACTION_TYPE_ID = 'JIVAN_BILL_ACTIONS';
const HABIT_ACTION_TYPE_ID = 'JIVAN_HABIT_ACTIONS';
const WATER_ACTION_TYPE_ID = 'JIVAN_WATER_ACTIONS';
const SYNCED_IDS_STORAGE_KEY = 'jivanos_native_scheduled_ids';

function getActionTypeIdForCategory(category?: string): string {
  const cat = (category || 'task').toLowerCase();
  if (cat === 'medication') return MED_ACTION_TYPE_ID;
  if (cat === 'bill' || cat === 'bills') return BILL_ACTION_TYPE_ID;
  if (cat === 'habit') return HABIT_ACTION_TYPE_ID;
  if (cat === 'water') return WATER_ACTION_TYPE_ID;
  return TASK_ACTION_TYPE_ID;
}

export function getCategoryWebActions(
  category?: string,
  hasEntity = true
): Array<{ action: string; title: string }> {
  const cat = (category || 'task').toLowerCase();
  if (cat === 'water') {
    return [
      { action: 'drink', title: '💧 Drink 1 glass' },
      { action: 'snooze_15', title: '⏱ Snooze 15m' },
      { action: 'skip', title: 'Skip' },
    ];
  }
  if (!hasEntity) {
    return [{ action: 'open', title: 'Open JivanOS' }];
  }
  if (cat === 'medication') {
    return [
      { action: 'taken', title: '✓ Taken' },
      { action: 'snooze_10', title: '⏱ Snooze 10m' },
      { action: 'skip', title: 'Skip Dose' },
    ];
  }
  if (cat === 'bill' || cat === 'bills') {
    return [
      { action: 'paid', title: '✓ Mark Paid' },
      { action: 'snooze_30', title: '⏱ Snooze 30m' },
      { action: 'skip', title: 'Skip' },
    ];
  }
  if (cat === 'habit') {
    return [
      { action: 'done', title: '✓ Done' },
      { action: 'snooze_10', title: '⏱ Snooze 10m' },
      { action: 'skip', title: 'Skip Today' },
    ];
  }
  return [
    { action: 'done', title: '✓ Done' },
    { action: 'snooze_5', title: '⏱ Snooze 5m' },
    { action: 'skip', title: 'Skip' },
  ];
}

export const NATIVE_SYNC_WINDOW_DAYS = 30;
export const NATIVE_SYNC_MAX_ITEMS = 600;
export const FALLBACK_SYNC_WINDOW_DAYS = 7;
export const FALLBACK_SYNC_MAX_ITEMS = 64;

export function buildNativeSyncWindow(
  items: ScheduledSystemReminder[],
  now: number = Date.now()
): ScheduledSystemReminder[] {
  const maxWindowMs = NATIVE_SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return items
    .filter(i => Number.isFinite(i.targetTs) && i.targetTs >= now && i.targetTs <= now + maxWindowMs)
    .sort((a, b) => a.targetTs - b.targetTs)
    .slice(0, NATIVE_SYNC_MAX_ITEMS);
}

export function hashToInt32(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  const positive = Math.abs(hash) % 2000000000;
  return positive === 0 ? 1 : positive;
}

const WEB_TEST_FIRE_STORAGE_KEY = 'jivanos_web_test_fire_v1';

export interface ScheduledOneMinuteTestInfo {
  id: string;
  numericId: number;
  targetTs: number;
  scheduledAt: number;
  viaNative: boolean;
}

export class NotificationService {
  private static instance: NotificationService;
  private worker: Worker | null = null;
  private fallbackInterval: ReturnType<typeof setInterval> | null = null;
  private workerCallbacks: Set<() => void> = new Set();
  private swRegistration: ServiceWorkerRegistration | null = null;
  private scheduledReminders: Map<string, ScheduledReminder> = new Map();
  private syncedWebTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private nativePermission: NotificationPermissionStatus = 'default';
  private nativeInitialized = false;
  private lastNativeScheduledCount: number | null = null;
  private lastSyncedItems: ScheduledSystemReminder[] = [];
  private activeTestReminder: ScheduledSystemReminder | null = null;
  private checklistDataProvider: (() => ChecklistRoutingData) | null = null;

  registerChecklistDataProvider(provider: (() => ChecklistRoutingData) | null): void {
    this.checklistDataProvider = provider;
  }

  getLastNativeScheduledCount(): number | null {
    return this.lastNativeScheduledCount;
  }

  static getInstance(): NotificationService {
    if (!NotificationService.instance) {
      NotificationService.instance = new NotificationService();
    }
    return NotificationService.instance;
  }

  constructor() {
    if (typeof window !== 'undefined') {
      this.initServiceWorker();
      this.initNativeCapacitorNotifications();
      this.initBackgroundTicker();

      const handleWake = () => {
        soundEngine.resume();
        this.flushPendingNativeActions();
        this.triggerCallbacks();
      };
      window.addEventListener('visibilitychange', handleWake);
      window.addEventListener('focus', handleWake);

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', event => {
          const msg = event.data || {};
          const { type, action, entityId, taskId, category, scheduledTime, occurrenceDate, subtaskId, subItemId, opId, tag } = msg;
          const payload =
            parseNotificationPayload(msg.payload) ||
            parseNotificationPayload({ category: category || 'task', entityId: entityId || taskId, taskId, scheduledTime, occurrenceDate, subtaskId, action });
          if (tag && action !== 'tick_next' && action !== 'tick_item') {
            void this.clearNotificationByTag(tag);
          }
          if (type === 'NOTIFICATION_OPEN') {
            window.dispatchEvent(
              new CustomEvent(NOTIFICATION_OPEN_EVENT, {
                detail: {
                  payload,
                  entityId: payload?.id || entityId || taskId,
                  taskId: taskId || payload?.id || entityId,
                  category: category || payload?.type,
                  scheduledTime: payload?.scheduledTime || scheduledTime,
                  occurrenceDate: payload?.occurrenceDate || occurrenceDate,
                  tag,
                },
              })
            );
          } else if (type === 'NOTIFICATION_ACTION' && action) {
            window.dispatchEvent(
              new CustomEvent(NOTIFICATION_ACTION_EVENT, {
                detail: {
                  action,
                  payload,
                  entityId: payload?.id || entityId || taskId,
                  taskId: taskId || payload?.id || entityId,
                  category: category || payload?.type,
                  scheduledTime: payload?.scheduledTime || scheduledTime,
                  occurrenceDate: payload?.occurrenceDate || occurrenceDate,
                  subItemId,
                  opId,
                  tag,
                },
              })
            );
          } else if (type === 'NOTIFICATION_ACTION_SNOOZE' && (entityId || taskId || payload?.id)) {
            window.dispatchEvent(
              new CustomEvent(NOTIFICATION_ACTION_EVENT, {
                detail: {
                  action: 'snooze_5',
                  payload,
                  entityId: payload?.id || entityId || taskId,
                  taskId: taskId || payload?.id || entityId,
                  category: category || payload?.type || 'task',
                  scheduledTime: payload?.scheduledTime || scheduledTime,
                },
              })
            );
          } else if (type === 'NOTIFICATION_ACTION_COMPLETE' && (entityId || taskId || payload?.id)) {
            window.dispatchEvent(
              new CustomEvent(NOTIFICATION_ACTION_EVENT, {
                detail: {
                  action: 'complete',
                  payload,
                  entityId: payload?.id || entityId || taskId,
                  taskId: taskId || payload?.id || entityId,
                  category: category || payload?.type || 'task',
                  scheduledTime: payload?.scheduledTime || scheduledTime,
                },
              })
            );
          }
        });
      }
    }
  }

  private getNativePlugin(): CapacitorLocalNotificationsPlugin | null {
    if (typeof window === 'undefined') return null;
    const cap = (window as any).Capacitor;
    if (!cap) return null;
    const isNative = typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : Boolean(cap.isNative);
    if (!isNative) return null;
    return cap.Plugins?.LocalNotifications || null;
  }

  private getSystemOverlayPlugin(): JivanSystemNotificationsBridge | null {
    if (typeof window === 'undefined') return null;
    const cap = (window as any).Capacitor;
    if (!cap) return null;
    const isNative = typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : Boolean(cap.isNative);
    if (!isNative) return null;
    return cap.Plugins?.JivanSystemNotifications || null;
  }

  isNativePlatform(): boolean {
    return this.getNativePlugin() !== null || this.getSystemOverlayPlugin() !== null;
  }

  async hasPhoneOverlayPermission(): Promise<boolean> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.checkOverlayPermission) return false;
    try {
      const res = await sysPlugin.checkOverlayPermission();
      return Boolean(res?.granted);
    } catch {
      return false;
    }
  }

  async requestPhoneOverlayPermission(): Promise<boolean> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.requestOverlayPermission) return false;
    try {
      const res = await sysPlugin.requestOverlayPermission();
      return Boolean(res?.granted);
    } catch {
      return false;
    }
  }

  async checkExactAlarmPermission(): Promise<{ granted: boolean; sdkInt?: number } | null> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.checkExactAlarmPermission) return null;
    try {
      const res = await sysPlugin.checkExactAlarmPermission();
      return { granted: Boolean(res?.granted), sdkInt: res?.sdkInt };
    } catch {
      return null;
    }
  }

  async requestExactAlarmPermission(): Promise<boolean> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.requestExactAlarmPermission) return false;
    try {
      const res = await sysPlugin.requestExactAlarmPermission();
      return Boolean(res?.granted);
    } catch {
      return false;
    }
  }

  async checkBatteryOptimization(): Promise<boolean | null> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.checkBatteryOptimization) return null;
    try {
      const res = await sysPlugin.checkBatteryOptimization();
      return Boolean(res?.exempt);
    } catch {
      return null;
    }
  }

  async requestIgnoreBatteryOptimizations(): Promise<boolean> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.requestIgnoreBatteryOptimizations) return false;
    try {
      const res = await sysPlugin.requestIgnoreBatteryOptimizations();
      return Boolean(res?.exempt);
    } catch {
      return false;
    }
  }

  async getNativeReminderDiagnostics(): Promise<NativeReminderDiagnostics | null> {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.getReminderDiagnostics) return null;
    try {
      const res = await sysPlugin.getReminderDiagnostics();
      return res || null;
    } catch {
      return null;
    }
  }

  async clearNotificationByTag(tag?: string): Promise<void> {
    if (!tag) return;
    try {
      const reg = await this.getActiveSwRegistration();
      if (reg && typeof reg.getNotifications === 'function') {
        const list = await reg.getNotifications({ tag });
        list.forEach(n => n.close());
      }
    } catch {
      // Non-fatal
    }
  }

  async flushPendingNativeActions() {
    const sysPlugin = this.getSystemOverlayPlugin();
    if (!sysPlugin || !sysPlugin.consumePendingActions) return;
    try {
      const res = await sysPlugin.consumePendingActions();
      const list = res?.actions || [];
      if (Array.isArray(list)) {
        list.forEach(item => {
          if (!item || !item.action) return;
          const payload =
            parseNotificationPayload(item.payload) ||
            parseNotificationPayload({
              category: item.category || 'task',
              entityId: item.entityId || item.taskId,
              taskId: item.taskId,
              scheduledTime: item.scheduledTime,
              occurrenceDate: item.occurrenceDate,
              action: item.action,
            });
          const isTap = item.action === 'tap' || item.action === 'open';
          window.dispatchEvent(
            new CustomEvent(isTap ? NOTIFICATION_OPEN_EVENT : NOTIFICATION_ACTION_EVENT, {
              detail: {
                action: item.action,
                payload,
                entityId: payload?.id || item.entityId || item.taskId,
                taskId: item.taskId || payload?.id || item.entityId,
                category: item.category || payload?.type || 'task',
                scheduledTime: payload?.scheduledTime || item.scheduledTime,
                occurrenceDate: payload?.occurrenceDate || item.occurrenceDate,
              },
            })
          );
        });
      }
    } catch {
      // Ignore if not running inside native APK
    }
  }

  private async initNativeCapacitorNotifications() {
    const plugin = this.getNativePlugin();
    const sysPlugin = this.getSystemOverlayPlugin();
    if ((!plugin && !sysPlugin) || this.nativeInitialized) return;
    this.nativeInitialized = true;

    try {
      if (sysPlugin) {
        if (sysPlugin.addListener) {
          await sysPlugin.addListener('reminderActionPerformed', (event: any) => {
            if (!event?.action) return;
            const payload =
              parseNotificationPayload(event.payload) ||
              parseNotificationPayload({
                category: event.category || 'task',
                entityId: event.entityId || event.taskId,
                taskId: event.taskId,
                scheduledTime: event.scheduledTime,
                occurrenceDate: event.occurrenceDate,
                action: event.action,
              });
            const isTap =
              event.action === 'tap' ||
              event.action === 'open' ||
              event.action === 'open_more' ||
              event.action === 'add_amount';
            window.dispatchEvent(
              new CustomEvent(isTap ? NOTIFICATION_OPEN_EVENT : NOTIFICATION_ACTION_EVENT, {
                detail: {
                  action: event.action,
                  payload,
                  entityId: payload?.id || event.entityId || event.taskId,
                  taskId: event.taskId || payload?.id || event.entityId,
                  category: event.category || payload?.type || 'task',
                  scheduledTime: payload?.scheduledTime || event.scheduledTime,
                  occurrenceDate: payload?.occurrenceDate || event.occurrenceDate,
                },
              })
            );
          });
          await sysPlugin.addListener('checklistActionPerformed', (event: any) => {
            if (!event?.action) return;
            if (event.action === 'open_more' || event.action === 'add_amount') {
              const type = event.type || event.category || 'task';
              const itemId = event.itemId || event.entityId || '';
              if (itemId && (type === 'task' || type === 'habit' || type === 'medication' || type === 'goal')) {
                dispatchNativeChecklistOpenAction({
                  action: event.action,
                  type,
                  itemId,
                  occurrenceDate: event.occurrenceDate,
                  scheduledTime: event.scheduledTime,
                });
              }
              return;
            }
            window.dispatchEvent(
              new CustomEvent(NATIVE_CHECKLIST_ACTION_EVENT, { detail: event })
            );
          });
        }
        await this.flushPendingNativeActions();
      }

      if (plugin?.createChannel) {
        await plugin.createChannel({
          id: NORMAL_PANEL_CHANNEL_ID,
          name: 'Normal Phone Panel Notifications',
          description: 'Standard reminders delivered quietly to your phone notification panel',
          importance: 3, // IMPORTANCE_DEFAULT (stays in phone notification panel without forced popup card)
          visibility: 1,
          vibration: true,
          lights: true,
        });
        await plugin.createChannel({
          id: REMINDER_CHANNEL_ID,
          name: 'Heads-Up & Pop-Up Reminder Alerts',
          description: 'Heads-up banner and pop-up reminder alerts for tasks, habits, hydration & bills',
          importance: 5,
          visibility: 1,
          vibration: true,
          lights: true,
        });
        await plugin.createChannel({
          id: ALARM_CHANNEL_ID,
          name: 'Urgent Task & Medication Alarms',
          description: 'High-priority alarms that break through lock screen & tray (audio only, zero vibration)',
          importance: 5,
          visibility: 1,
          vibration: false,
          lights: true,
        });
      }

      if (plugin.registerActionTypes) {
        await plugin.registerActionTypes({
          types: [
            {
              id: TASK_ACTION_TYPE_ID,
              actions: [
                { id: 'done', title: 'Done' },
                { id: 'snooze_5', title: 'Snooze 5m' },
                { id: 'skip', title: 'Skip' },
              ],
            },
            {
              id: MED_ACTION_TYPE_ID,
              actions: [
                { id: 'taken', title: 'Taken' },
                { id: 'snooze_10', title: 'Snooze 10m' },
                { id: 'skip', title: 'Skip Dose' },
              ],
            },
            {
              id: BILL_ACTION_TYPE_ID,
              actions: [
                { id: 'paid', title: 'Mark Paid' },
                { id: 'snooze_30', title: 'Snooze 30m' },
                { id: 'skip', title: 'Skip' },
              ],
            },
            {
              id: HABIT_ACTION_TYPE_ID,
              actions: [
                { id: 'done', title: 'Done' },
                { id: 'snooze_10', title: 'Snooze 10m' },
                { id: 'skip', title: 'Skip Today' },
              ],
            },
            {
              id: WATER_ACTION_TYPE_ID,
              actions: [
                { id: 'drink', title: 'Drink 1 glass' },
                { id: 'snooze_15', title: 'Snooze 15m' },
                { id: 'skip', title: 'Skip' },
              ],
            },
          ],
        });
      }

      if (plugin.addListener) {
        await plugin.addListener('localNotificationActionPerformed', (event: any) => {
          const actionId = event?.actionId;
          const extra = event?.notification?.extra || {};
          const payload =
            parseNotificationPayload(extra.payload) ||
            parseNotificationPayload({
              category: extra.category || 'task',
              entityId: extra.entityId || extra.taskId,
              taskId: extra.taskId,
              scheduledTime: extra.scheduledTime,
              occurrenceDate: extra.occurrenceDate,
              subtaskId: extra.subtaskId,
            });
          const entityId = payload?.id || extra.entityId || extra.taskId;
          const category = extra.category || payload?.type || 'task';
          const scheduledTime = payload?.scheduledTime || extra.scheduledTime;
          if (!actionId || actionId === 'tap' || actionId === 'open') {
            window.dispatchEvent(
              new CustomEvent(NOTIFICATION_OPEN_EVENT, {
                detail: {
                  payload,
                  entityId,
                  taskId: extra.taskId || entityId,
                  category,
                  scheduledTime,
                  occurrenceDate: payload?.occurrenceDate || extra.occurrenceDate,
                },
              })
            );
            return;
          }
          window.dispatchEvent(
            new CustomEvent(NOTIFICATION_ACTION_EVENT, {
              detail: {
                action: actionId,
                payload,
                entityId,
                taskId: extra.taskId || entityId,
                category,
                scheduledTime,
                occurrenceDate: payload?.occurrenceDate || extra.occurrenceDate,
              },
            })
          );
        });
      }

      if (plugin.checkPermissions) {
        const perm = await plugin.checkPermissions();
        if (perm?.display === 'granted') {
          this.nativePermission = 'granted';
        } else if (perm?.display === 'denied') {
          this.nativePermission = 'denied';
        } else {
          this.nativePermission = 'default';
        }
      }
    } catch {
      // Ignore native init warnings on unsupported webviews
    }
  }

  private async initServiceWorker() {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      this.swRegistration = reg;
    } catch {
      // Service worker registration skipped in restricted iframe
    }
  }

  private async getActiveSwRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (this.swRegistration && 'showNotification' in this.swRegistration) {
      return this.swRegistration;
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>(resolve => setTimeout(() => resolve(null), 1200)),
        ]);
        if (reg && 'showNotification' in reg) {
          this.swRegistration = reg;
          return reg;
        }
      } catch {}
    }
    return null;
  }

  private initBackgroundTicker() {
    if (typeof window === 'undefined' || !window.Worker) return;

    try {
      const workerCode = `
        let timer = null;
        let boundaryTimer = null;
        function scheduleNextMinuteBoundary() {
          if (boundaryTimer) clearTimeout(boundaryTimer);
          const now = Date.now();
          const msToNextMinute = 60000 - (now % 60000) + 15;
          boundaryTimer = setTimeout(function() {
            self.postMessage('tick');
            scheduleNextMinuteBoundary();
          }, msToNextMinute);
        }
        self.onmessage = function(e) {
          if (e.data === 'start') {
            if (!timer) {
              timer = setInterval(function() {
                self.postMessage('tick');
              }, 1500);
            }
            scheduleNextMinuteBoundary();
          } else if (e.data === 'stop') {
            if (timer) {
              clearInterval(timer);
              timer = null;
            }
            if (boundaryTimer) {
              clearTimeout(boundaryTimer);
              boundaryTimer = null;
            }
          }
        };
      `;

      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const workerUrl = URL.createObjectURL(blob);
      this.worker = new Worker(workerUrl);

      this.worker.onmessage = e => {
        if (e.data === 'tick') {
          this.triggerCallbacks();
        }
      };

      this.worker.postMessage('start');
    } catch {
      if (!this.fallbackInterval) {
        this.fallbackInterval = setInterval(() => {
          this.triggerCallbacks();
        }, 1500);
      }
    }
  }

  subscribeTick(callback: () => void): () => void {
    this.workerCallbacks.add(callback);
    return () => {
      this.workerCallbacks.delete(callback);
    };
  }

  private triggerCallbacks() {
    this.workerCallbacks.forEach(cb => {
      try {
        cb();
      } catch {
        // Safe callback execution
      }
    });
  }

  isSupported(): boolean {
    if (this.isNativePlatform()) return true;
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  getPermission(): NotificationPermissionStatus {
    if (this.isNativePlatform()) return this.nativePermission;
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission as NotificationPermissionStatus;
  }

  async checkPermissionAsync(): Promise<NotificationPermissionStatus> {
    if (this.isNativePlatform()) {
      const plugin = this.getNativePlugin();
      const sysPlugin = this.getSystemOverlayPlugin();
      try {
        if (plugin?.checkPermissions) {
          const perm = await plugin.checkPermissions();
          if (perm?.display === 'granted') {
            this.nativePermission = 'granted';
            return 'granted';
          }
          if (perm?.display === 'denied') {
            if (sysPlugin?.checkNotificationPermission) {
              try {
                const nativeRes = await sysPlugin.checkNotificationPermission();
                if (nativeRes?.enabled) {
                  this.nativePermission = 'granted';
                  return 'granted';
                }
              } catch {}
            }
            this.nativePermission = 'denied';
            return 'denied';
          }
          this.nativePermission = 'default';
          return 'default';
        }
        if (sysPlugin?.checkNotificationPermission) {
          const nativeRes = await sysPlugin.checkNotificationPermission();
          this.nativePermission = nativeRes?.enabled ? 'granted' : 'denied';
          return this.nativePermission;
        }
      } catch {
        // Keep last known nativePermission on transient plugin error
      }
      return this.nativePermission;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission as NotificationPermissionStatus;
  }

  async requestPermission(): Promise<boolean> {
    const plugin = this.getNativePlugin();
    if (plugin) {
      try {
        if (plugin.requestPermissions) {
          const res = await plugin.requestPermissions();
          const granted = res?.display === 'granted';
          this.nativePermission = granted ? 'granted' : 'denied';
          return granted;
        }
      } catch {
        return false;
      }
    }

    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    try {
      const res = await Notification.requestPermission();
      return res === 'granted';
    } catch {
      return false;
    }
  }

  async ensurePermissionSilentlyOnAction(): Promise<boolean> {
    const current = this.getPermission();
    if (current === 'granted') return true;
    if (current === 'default') {
      return await this.requestPermission();
    }
    return false;
  }

  scheduleExactAlarm(reminder: {
    id: string;
    taskId: string;
    title: string;
    targetTs: number;
    label?: string;
    dueTime?: string;
    location?: string;
    onTrigger: () => void;
  }) {
    const existing = this.scheduledReminders.get(reminder.id);
    if (existing && existing.timerRef) {
      clearTimeout(existing.timerRef);
    }

    const now = Date.now();
    const delayMs = reminder.targetTs - now;

    if (delayMs > -1500 && delayMs <= 24 * 60 * 60 * 1000) {
      const timerRef = setTimeout(() => {
        this.scheduledReminders.delete(reminder.id);
        reminder.onTrigger();
      }, Math.max(0, delayMs));

      this.scheduledReminders.set(reminder.id, {
        id: reminder.id,
        taskId: reminder.taskId,
        title: reminder.title,
        targetTs: reminder.targetTs,
        label: reminder.label,
        dueTime: reminder.dueTime,
        location: reminder.location,
        timerRef,
      });
    }
  }

  cancelAlarm(id: string) {
    const existing = this.scheduledReminders.get(id);
    if (existing && existing.timerRef) {
      clearTimeout(existing.timerRef);
    }
    this.scheduledReminders.delete(id);
  }

  /**
   * Synchronize upcoming reminders/alarms directly with Android LocalNotifications
   * (so OS heads-up & lockscreen notifications fire outside the app even when closed)
   * AND register exact in-browser fallback timers.
   */
  async syncScheduledReminders(items: ScheduledSystemReminder[]) {
    const now = Date.now();
    this.lastSyncedItems = items;
    const mergedItems = [...items];
    if (this.activeTestReminder) {
      if (this.activeTestReminder.targetTs > now - 1500) {
        if (!mergedItems.some(i => i.id === this.activeTestReminder!.id)) {
          mergedItems.push(this.activeTestReminder);
        }
      } else {
        this.activeTestReminder = null;
      }
    }
    const upcoming = buildNativeSyncWindow(mergedItems, now);
    const fallbackMaxWindowMs = FALLBACK_SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const fallbackUpcoming = upcoming
      .filter(i => i.targetTs <= now + fallbackMaxWindowMs)
      .slice(0, FALLBACK_SYNC_MAX_ITEMS);

    // 1. Update Web exact timers for upcoming 24h
    this.syncedWebTimers.forEach(t => clearTimeout(t));
    this.syncedWebTimers.clear();
    upcoming.forEach(item => {
      const effectiveStyle = soundEngine.resolveEffectiveDisplayStyle(
        item.notificationStyle,
        item.isAlarm ? 'alarm' : 'notification'
      );
      const delayMs = item.targetTs - Date.now();
      if (delayMs > -1500 && delayMs <= 24 * 60 * 60 * 1000) {
        const timer = setTimeout(() => {
          this.syncedWebTimers.delete(item.id);
          const firedAt = Date.now();
          if (item.id.startsWith('test_reminder_')) {
            const delaySec = Math.round(((firedAt - item.targetTs) / 1000) * 10) / 10;
            const fireRecord: NativeReminderFireDiag = {
              id: hashToInt32(item.id),
              targetTs: item.targetTs,
              firedAt,
              delaySec,
              method: 'web_timer',
              category: item.category,
              title: item.title,
            };
            try {
              localStorage.setItem(WEB_TEST_FIRE_STORAGE_KEY, JSON.stringify(fireRecord));
            } catch {}
            console.info('[JivanOS Test Reminder] Fired', {
              id: fireRecord.id,
              targetTs: item.targetTs,
              firedAt,
              delaySec,
              method: 'web_timer',
            });
          }
          // Immediately fire checkReminders callbacks at the exact millisecond so chime & in-app/OS alerts have zero delay
          this.triggerCallbacks();
          // Also ensure OS notification fires if not already emitted by checkReminders
          this.notify(item.title, {
            body: item.body,
            tag: item.id,
            taskId: item.entityId,
            entityId: item.entityId,
            scheduledTime: item.scheduledTime,
            occurrenceDate: item.occurrenceDate,
            payload: item.payload,
            category: item.category,
            sound: item.sound || (item.isAlarm ? 'alarm' : 'task'),
            isAlarm: item.isAlarm,
            notificationStyle: effectiveStyle,
            skipSound: true,
          });
        }, Math.max(0, delayMs));
        this.syncedWebTimers.set(item.id, timer);
      }
    });

    // 2. Prefer JivanSystemNotificationsPlugin (phone-wide AlarmManager + Pop-Up Card / Dynamic Pill / Normal Panel)
    const sysPlugin = this.getSystemOverlayPlugin();
    if (sysPlugin && sysPlugin.syncReminders) {
      try {
        const plugin = this.getNativePlugin();
        if (this.nativePermission !== 'granted' && plugin?.checkPermissions) {
          const p = await plugin.checkPermissions();
          if (p?.display === 'granted') {
            this.nativePermission = 'granted';
          }
        }
        const nativeItems = upcoming.map(item => {
          const resolvedStyle = soundEngine.resolveEffectiveDisplayStyle(
            item.notificationStyle,
            item.isAlarm ? 'alarm' : 'notification'
          );
          return {
            id: hashToInt32(item.id),
            title: item.title,
            body: item.body,
            category: item.category,
            entityId: item.entityId,
            scheduledTime: item.scheduledTime,
            occurrenceDate: item.occurrenceDate,
            payload:
              item.payload ||
              buildNotificationPayload({
                type: item.category,
                id: item.entityId,
                occurrenceDate: item.occurrenceDate,
                scheduledTime: item.scheduledTime,
              }),
            notificationStyle: resolvedStyle,
            isAlarm: Boolean(item.isAlarm),
            targetTs: item.targetTs,
          };
        });
        const res = await sysPlugin.syncReminders({ notifications: nativeItems });
        if (typeof res?.scheduledCount === 'number') {
          this.lastNativeScheduledCount = res.scheduledCount;
        }
        return;
      } catch {
        // Fall through to standard Capacitor LocalNotifications fallback
      }
    }

    // 3. Fallback: Sync standard Capacitor LocalNotifications when running in Capacitor APK
    const plugin = this.getNativePlugin();
    if (!plugin || !plugin.schedule) return;

    try {
      if (this.nativePermission !== 'granted' && plugin.checkPermissions) {
        const p = await plugin.checkPermissions();
        if (p?.display === 'granted') {
          this.nativePermission = 'granted';
        }
      }
      if (this.nativePermission !== 'granted') return;

      // Cancel previously synced dynamic IDs
      try {
        const prevRaw = localStorage.getItem(SYNCED_IDS_STORAGE_KEY);
        if (prevRaw && plugin.cancel) {
          const prevIds: number[] = JSON.parse(prevRaw);
          if (Array.isArray(prevIds) && prevIds.length > 0) {
            await plugin.cancel({ notifications: prevIds.map(id => ({ id })) });
          }
        }
      } catch {}

      if (fallbackUpcoming.length === 0) {
        localStorage.setItem(SYNCED_IDS_STORAGE_KEY, '[]');
        return;
      }

      const mapped = fallbackUpcoming.map(item => {
        const numId = hashToInt32(item.id);
        const resolvedStyle = soundEngine.resolveEffectiveDisplayStyle(
          item.notificationStyle,
          item.isAlarm ? 'alarm' : 'notification'
        );
        const channelId = item.isAlarm
          ? ALARM_CHANNEL_ID
          : resolvedStyle === 'normal_panel'
            ? NORMAL_PANEL_CHANNEL_ID
            : REMINDER_CHANNEL_ID;
        const payload =
          item.payload ||
          buildNotificationPayload({
            type: item.category,
            id: item.entityId,
            occurrenceDate: item.occurrenceDate,
            scheduledTime: item.scheduledTime,
          });
        return {
          id: numId,
          title: item.title,
          body: item.body,
          channelId,
          actionTypeId:
            item.entityId || item.category === 'water'
              ? getActionTypeIdForCategory(item.category)
              : undefined,
          extra: {
            payload,
            taskId: item.entityId,
            entityId: item.entityId,
            scheduledTime: item.scheduledTime,
            occurrenceDate: item.occurrenceDate,
            category: item.category,
            notificationStyle: resolvedStyle,
            isAlarm: Boolean(item.isAlarm),
          },
          schedule: {
            at: new Date(item.targetTs),
            allowWhileIdle: true,
          },
        };
      });

      await plugin.schedule({ notifications: mapped });
      this.lastNativeScheduledCount = mapped.length;
      localStorage.setItem(SYNCED_IDS_STORAGE_KEY, JSON.stringify(mapped.map(m => m.id)));
    } catch {
      // Non-fatal in case Android exact alarm permission wasn't granted yet
    }
  }

  // Dispatch audible alert + OS system notification outside the app (Native APK + Chrome SW + Desktop)
  async notify(
    title: string,
    options?: {
      body?: string;
      icon?: string;
      tag?: string;
      sound?: 'pill' | 'water' | 'task' | 'alarm' | 'drop' | 'drip';
      tone?: AlarmToneType;
      taskId?: string;
      entityId?: string;
      scheduledTime?: string;
      occurrenceDate?: string;
      subtaskId?: string;
      payload?: NotificationPayloadV1;
      vibrate?: boolean;
      category?: string;
      isAlarm?: boolean;
      notificationStyle?: NotificationDisplayStyle;
      skipSound?: boolean;
    }
  ) {
    const category = options?.category || 'task';
    const resolvedEntityId = options?.entityId || options?.taskId;
    const resolvedPayload =
      options?.payload ||
      buildNotificationPayload({
        type: category,
        id: resolvedEntityId,
        occurrenceDate: options?.occurrenceDate,
        scheduledTime: options?.scheduledTime,
        subtaskId: options?.subtaskId,
      });
    const soundAllowed = soundEngine.isSoundEnabled(category);
    const resolvedStyle = soundEngine.resolveEffectiveDisplayStyle(
      options?.notificationStyle,
      options?.isAlarm ? 'alarm' : 'notification'
    );

    // 1. Play synthetic audible alarm chime if enabled for this type
    if (soundAllowed && !options?.skipSound) {
      if (options?.sound === 'drop' || options?.sound === 'drip') {
        soundEngine.playWaterDripNotification();
      } else if (options?.sound === 'water') {
        soundEngine.playWaterChime();
      } else if (options?.sound === 'pill') {
        soundEngine.playPillChime();
      } else if (options?.sound === 'task' || options?.sound === 'alarm') {
        soundEngine.playAlarmChime(options?.tone);
      } else {
        soundEngine.playWaterDropNotification();
      }
    }

    const baseBodyText = options?.body || 'JivanOS Reminder';
    const tagStr = options?.tag || `alert_${Date.now()}`;

    // Read fresh checklist rows from app data (payload stays IDs only; non-checklist items stay untouched)
    const checklist = this.checklistDataProvider
      ? resolveItemChecklist(resolvedPayload, this.checklistDataProvider())
      : null;
    const defaultWebActions = getCategoryWebActions(category, Boolean(resolvedEntityId));
    const checklistContent: ChecklistNotificationContent = buildChecklistNotificationContent({
      title,
      baseBody: baseBodyText,
      checklist,
      maxActions: getPlatformMaxActions(),
      category,
      defaultActions: defaultWebActions,
    });
    const bodyText = checklistContent.hasChecklist ? checklistContent.body : baseBodyText;
    const webActions = checklistContent.hasChecklist ? checklistContent.actions : defaultWebActions;

    if (checklist && checklistContent.hasChecklist) {
      void saveChecklistSnapshot({
        key: buildChecklistSnapshotKey(resolvedPayload.type, resolvedPayload.id, resolvedPayload.occurrenceDate),
        title,
        baseBody: baseBodyText,
        tag: tagStr,
        category: resolvedPayload.type,
        itemId: resolvedPayload.id,
        occurrenceDate: resolvedPayload.occurrenceDate,
        scheduledTime: resolvedPayload.scheduledTime,
        autoCompleteRule: checklist.autoCompleteRule,
        parentUpdatedAt: checklist.parentUpdatedAt,
        isRoutineItem: checklist.isRoutineItem,
        routineId: checklist.routineId,
        rows: checklist.rows,
        updatedAt: Date.now(),
      });
    }

    // 2A. Native Android Phone-Wide Notification & System Overlay Bridge (JivanSystemNotificationsPlugin)
    const sysPlugin = this.getSystemOverlayPlugin();
    if (sysPlugin && sysPlugin.showNow) {
      try {
        const nativeRows: NativeChecklistRow[] | undefined =
          checklist && checklistContent.hasChecklist
            ? checklist.rows.map(r => ({ id: r.id, label: r.text, checked: Boolean(r.completed) }))
            : undefined;
        await sysPlugin.showNow({
          id: hashToInt32(tagStr),
          title,
          body: bodyText,
          category,
          entityId: resolvedEntityId,
          scheduledTime: options?.scheduledTime,
          occurrenceDate: options?.occurrenceDate,
          payload: resolvedPayload,
          notificationStyle: resolvedStyle,
          isAlarm: Boolean(options?.isAlarm),
          ...(nativeRows && checklist
            ? {
                tag: tagStr,
                checklistRows: nativeRows,
                autoCompleteRule:
                  checklist.autoCompleteRule === 'all'
                    ? 'all'
                    : checklist.autoCompleteRule === 'any'
                      ? 'any'
                      : 'none',
                parentUpdatedAt: checklist.parentUpdatedAt ? Date.parse(checklist.parentUpdatedAt) || 0 : 0,
                hasAddAmount: resolvedPayload.type === 'medication',
                snoozeMinutes:
                  resolvedPayload.type === 'medication' || resolvedPayload.type === 'habit' ? 10 : 5,
              }
            : {}),
        });
        return;
      } catch {
        // Fall through to standard LocalNotifications plugin
      }
    }

    // 2B. Native Android Capacitor System Notification (status bar + lock screen + heads-up banner)
    const plugin = this.getNativePlugin();
    if (plugin && plugin.schedule) {
      try {
        if (this.nativePermission === 'default' && plugin.checkPermissions) {
          const perm = await plugin.checkPermissions();
          this.nativePermission = perm?.display === 'granted' ? 'granted' : this.nativePermission;
        }
        if (this.nativePermission === 'granted') {
          const channelId = options?.isAlarm
            ? ALARM_CHANNEL_ID
            : resolvedStyle === 'normal_panel'
              ? NORMAL_PANEL_CHANNEL_ID
              : REMINDER_CHANNEL_ID;
          await plugin.schedule({
            notifications: [
              {
                id: hashToInt32(tagStr),
                title,
                body: bodyText,
                channelId,
                actionTypeId:
                  resolvedEntityId || category === 'water'
                    ? getActionTypeIdForCategory(category)
                    : undefined,
                extra: {
                  payload: resolvedPayload,
                  taskId: resolvedEntityId,
                  entityId: resolvedEntityId,
                  scheduledTime: options?.scheduledTime,
                  occurrenceDate: options?.occurrenceDate,
                  subtaskId: options?.subtaskId,
                  category,
                  notificationStyle: resolvedStyle,
                  isAlarm: Boolean(options?.isAlarm),
                },
                schedule: {
                  at: new Date(Date.now() + 120),
                  allowWhileIdle: true,
                },
              },
            ],
          });
          return;
        }
      } catch {
        // Fall through to Service Worker notification if native plugin call failed
      }
    }

    // 3. Web / Android Chrome PWA System Notification via Service Worker (works outside the app in phone notification panel!)
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      const isInteractiveBanner = resolvedStyle !== 'normal_panel' || Boolean(options?.isAlarm);
      const notifOptions: any = {
        body: bodyText,
        icon: options?.icon || '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: tagStr,
        requireInteraction: isInteractiveBanner,
        renotify: true,
        silent: false,
        // Strict zero-vibration rule for alarms
        vibrate: options?.isAlarm || options?.vibrate === false ? undefined : [220, 100, 220],
        data: {
          payload: resolvedPayload,
          taskId: resolvedEntityId,
          entityId: resolvedEntityId,
          scheduledTime: options?.scheduledTime,
          occurrenceDate: options?.occurrenceDate,
          subtaskId: options?.subtaskId,
          category,
          notificationStyle: resolvedStyle,
          isAlarm: Boolean(options?.isAlarm),
          timestamp: Date.now(),
        },
      };

      const swOptions = {
        ...notifOptions,
        actions: webActions,
      };

      try {
        const reg = await this.getActiveSwRegistration();
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(title, swOptions as unknown as NotificationOptions);
          return;
        }
      } catch {
        // Fallback below
      }

      try {
        new Notification(title, notifOptions);
      } catch {
        // Chrome Android forbids `new Notification()` without SW; SW branch handles Chrome Android
      }
    }
  }

  /**
   * Silently updates an existing checklist notification in place (same tag, renotify=false, no sound/vibration).
   */
  async updateNotificationInPlace(params: {
    tag: string;
    title: string;
    content: ChecklistNotificationContent;
    payload: NotificationPayloadV1;
    category?: string;
    occurrenceDate?: string;
    scheduledTime?: string;
  }): Promise<void> {
    if (!params.tag || typeof window === 'undefined') return;
    const swOptions = buildInPlaceUpdateOptions(
      {
        tag: params.tag,
        data: {
          payload: params.payload,
          taskId: params.payload.type === 'task' ? params.payload.id : undefined,
          entityId: params.payload.id,
          scheduledTime: params.scheduledTime || params.payload.scheduledTime,
          occurrenceDate: params.occurrenceDate || params.payload.occurrenceDate,
          category: params.category || params.payload.type,
          timestamp: Date.now(),
        },
      },
      params.content
    );
    try {
      const reg = await this.getActiveSwRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(params.title, swOptions as unknown as NotificationOptions);
      }
    } catch {
      // Non-fatal in environments without SW registration
    }
  }

  async scheduleOneMinuteTestReminder(delayMs: number = 60_000): Promise<ScheduledOneMinuteTestInfo> {
    soundEngine.resume();
    if (this.getPermission() !== 'granted' && this.isSupported()) {
      await this.requestPermission().catch(() => false);
    }
    const scheduledAt = Date.now();
    const targetTs = scheduledAt + Math.max(1000, delayMs);
    const id = `test_reminder_${scheduledAt}`;
    const numericId = hashToInt32(id);
    const d = new Date(targetTs);
    const scheduledTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

    try {
      localStorage.removeItem(WEB_TEST_FIRE_STORAGE_KEY);
    } catch {}

    this.activeTestReminder = {
      id,
      entityId: id,
      scheduledTime,
      title: '⏱ Test Reminder (1m)',
      body: 'Scheduled 1-minute reliability test fired!',
      targetTs,
      category: 'task',
      isAlarm: false,
      notificationStyle: soundEngine.getNotificationDisplayStyle(),
      sound: 'task',
    };

    const viaNative = this.isNativePlatform();
    await this.syncScheduledReminders(this.lastSyncedItems);
    console.info('[JivanOS Test Reminder] Scheduled', {
      id: numericId,
      targetTs,
      scheduledAt,
      viaNative,
    });

    return {
      id,
      numericId,
      targetTs,
      scheduledAt,
      viaNative,
    };
  }

  async getTestReminderFireStatus(
    numericId: number,
    targetTs: number
  ): Promise<NativeReminderFireDiag | null> {
    const diag = await this.getNativeReminderDiagnostics();
    if (diag && Array.isArray(diag.lastFires)) {
      const nativeMatch = diag.lastFires.find(
        f => f && f.id === numericId && f.firedAt >= targetTs - 5000
      );
      if (nativeMatch) {
        return nativeMatch;
      }
    }
    try {
      const raw = localStorage.getItem(WEB_TEST_FIRE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as NativeReminderFireDiag;
        if (parsed && parsed.id === numericId) {
          return parsed;
        }
      }
    } catch {}
    return null;
  }

  async testNotificationAlert(tone?: AlarmToneType): Promise<{ success: boolean; message: string }> {
    soundEngine.resume();

    let granted = this.getPermission() === 'granted';
    if (!granted && this.isSupported()) {
      granted = await this.requestPermission();
    }

    await this.notify('🔔 Test Reminder: JivanOS Alert', {
      body: 'System-level OS banner, sound chime, and lock-screen alert verified!',
      sound: 'alarm',
      tone: tone || soundEngine.getTone(),
      tag: 'test_alert',
      isAlarm: true,
    });

    if (granted) {
      return { success: true, message: 'Audible alarm played & system OS notification delivered outside the app!' };
    } else {
      return { success: true, message: 'Audible chime played. Allow system notifications to receive alerts outside the app.' };
    }
  }
}

export const notificationService = NotificationService.getInstance();
