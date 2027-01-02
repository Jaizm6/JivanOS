import {
  CheckinMap,
  CheckinScale,
  CheckinSettings,
  DailyCheckin,
  WaterEntriesMap,
  WaterEntry,
  WaterSettings,
} from '../types';
import { ScheduledSystemReminder } from './notifications';
import { buildNotificationPayload } from './notificationDeepLink';

export const WATER_ENTRIES_STORAGE_KEY = 'jivanos_state_v1_water_entries';
export const WATER_SETTINGS_STORAGE_KEY = 'jivanos_state_v1_water_settings';
export const CHECKINS_STORAGE_KEY = 'jivanos_state_v1_checkins';
export const CHECKIN_SETTINGS_STORAGE_KEY = 'jivanos_state_v1_checkin_settings';

export const MAX_WATER_REMINDERS_PER_DAY = 12;
export const MAX_CHECKIN_NOTE_LENGTH = 280;

export const MOOD_OPTIONS: ReadonlyArray<{ value: CheckinScale; label: string }> = [
  { value: 1, label: 'Heavy' },
  { value: 2, label: 'Low' },
  { value: 3, label: 'Okay' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Bright' },
];

export const ENERGY_OPTIONS: ReadonlyArray<{ value: CheckinScale; label: string }> = [
  { value: 1, label: 'Drained' },
  { value: 2, label: 'Low' },
  { value: 3, label: 'Steady' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Energized' },
];

export const DEFAULT_WATER_SETTINGS: WaterSettings = {
  dailyGoal: 8,
  intervalMinutes: 90,
  startTime: '08:00',
  endTime: '21:00',
  reminderEnabled: false,
  mlPerGlass: 250,
};

export const DEFAULT_CHECKIN_SETTINGS: CheckinSettings = {
  reminderEnabled: false,
  reminderTime: '21:00',
};

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function getLocalDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidDateKey(val: unknown): val is string {
  return typeof val === 'string' && DATE_KEY_RE.test(val);
}

/**
 * Shifts a local YYYY-MM-DD key by deltaDays using local calendar arithmetic (DST-safe).
 */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  if (!isValidDateKey(dateKey)) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + deltaDays);
    return getLocalDateKey(fallback);
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  return getLocalDateKey(new Date(y, m - 1, d + deltaDays));
}

export function getLastNLocalDateKeys(anchorDateKey: string, count: number): string[] {
  const safeCount = Math.max(1, Math.min(90, Math.round(count)));
  const out: string[] = [];
  for (let offset = -(safeCount - 1); offset <= 0; offset++) {
    out.push(shiftLocalDateKey(anchorDateKey, offset));
  }
  return out;
}

export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    50
  );
  return Math.max(50, nextMidnight.getTime() - now.getTime());
}

export function clampTimeHHMM(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (TIME_HHMM_RE.test(trimmed)) return trimmed;
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return fallback;
  const hh = Math.max(0, Math.min(23, parseInt(m[1], 10)));
  const mm = Math.max(0, Math.min(59, parseInt(m[2], 10)));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function parseTimeToMinutesHHMM(hhmm: string): number {
  const clean = clampTimeHHMM(hhmm, '00:00');
  const [h, m] = clean.split(':').map(Number);
  return h * 60 + m;
}

export function sanitizeScaleValue(raw: unknown, fallback: CheckinScale = 3): CheckinScale {
  const num = typeof raw === 'number' ? Math.round(raw) : Math.round(Number(raw));
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(1, Math.min(5, num));
  return clamped as CheckinScale;
}

export function sanitizeSleepHours(raw: unknown, fallback = 7): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(4, Math.min(9, num));
  return Math.round(clamped * 2) / 2;
}

export function sanitizeCheckinNote(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_CHECKIN_NOTE_LENGTH);
}

export function canEditCheckinDate(dateKey: string, todayKey: string): boolean {
  if (!isValidDateKey(dateKey) || !isValidDateKey(todayKey)) return false;
  return dateKey === todayKey || dateKey === shiftLocalDateKey(todayKey, -1);
}

export function sanitizeWaterSettings(raw: unknown): WaterSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_WATER_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const dailyGoal = Number.isFinite(Number(obj.dailyGoal))
    ? Math.max(1, Math.min(24, Math.round(Number(obj.dailyGoal))))
    : DEFAULT_WATER_SETTINGS.dailyGoal;
  const intervalMinutes = Number.isFinite(Number(obj.intervalMinutes))
    ? Math.max(15, Math.min(360, Math.round(Number(obj.intervalMinutes))))
    : DEFAULT_WATER_SETTINGS.intervalMinutes;
  const startTime = clampTimeHHMM(obj.startTime, DEFAULT_WATER_SETTINGS.startTime);
  const endTime = clampTimeHHMM(obj.endTime, DEFAULT_WATER_SETTINGS.endTime);
  const mlPerGlass = Number.isFinite(Number(obj.mlPerGlass))
    ? Math.max(50, Math.min(1000, Math.round(Number(obj.mlPerGlass))))
    : DEFAULT_WATER_SETTINGS.mlPerGlass;
  return {
    dailyGoal,
    intervalMinutes,
    startTime,
    endTime,
    reminderEnabled: Boolean(obj.reminderEnabled),
    mlPerGlass,
    ...(typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? { updatedAt: obj.updatedAt }
      : {}),
  };
}

export function sanitizeCheckinSettings(raw: unknown): CheckinSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_CHECKIN_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    reminderEnabled: Boolean(obj.reminderEnabled),
    reminderTime: clampTimeHHMM(obj.reminderTime, DEFAULT_CHECKIN_SETTINGS.reminderTime),
    ...(typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? { updatedAt: obj.updatedAt }
      : {}),
  };
}

export function sanitizeWaterEntries(raw: unknown): WaterEntriesMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: WaterEntriesMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const dateKey = isValidDateKey(item.date) ? item.date : isValidDateKey(key) ? key : null;
    if (!dateKey) continue;
    const glassesRaw = Number(item.glasses);
    if (!Number.isFinite(glassesRaw)) continue;
    const glasses = Math.max(0, Math.min(64, Math.round(glassesRaw)));
    const updatedAt =
      typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
        ? item.updatedAt
        : 0;
    const entry: WaterEntry = {
      date: dateKey,
      glasses,
      updatedAt,
    };
    out[dateKey] = entry;
  }
  return out;
}

export function sanitizeCheckins(raw: unknown): CheckinMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: CheckinMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const dateKey = isValidDateKey(item.date) ? item.date : isValidDateKey(key) ? key : null;
    if (!dateKey) continue;
    const mood = sanitizeScaleValue(item.mood, 3);
    const energy = sanitizeScaleValue(item.energy, 3);
    const sleepHours = sanitizeSleepHours(item.sleepHours, 7);
    const note = sanitizeCheckinNote(item.note);
    const updatedAt =
      typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
        ? item.updatedAt
        : 0;
    const entry: DailyCheckin = {
      date: dateKey,
      mood,
      energy,
      sleepHours,
      ...(note ? { note } : {}),
      updatedAt,
    };
    out[dateKey] = entry;
  }
  return out;
}

export function mergeDatedRecordMap<T extends { updatedAt?: number }>(
  localRaw: Record<string, T> | undefined,
  remoteRaw: Record<string, T> | undefined,
  deletedSet?: Set<string>,
  tombstonePrefix?: string
): Record<string, T> {
  const local = localRaw && typeof localRaw === 'object' ? localRaw : {};
  const remote = remoteRaw && typeof remoteRaw === 'object' ? remoteRaw : {};
  const allDates = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const merged: Record<string, T> = {};

  for (const dateKey of allDates) {
    if (!isValidDateKey(dateKey)) continue;
    if (deletedSet && tombstonePrefix && deletedSet.has(`${tombstonePrefix}${dateKey}`)) {
      continue;
    }
    const l = local[dateKey];
    const r = remote[dateKey];
    if (l && !r) {
      merged[dateKey] = l;
    } else if (!l && r) {
      merged[dateKey] = r;
    } else if (l && r) {
      const lTime = typeof l.updatedAt === 'number' ? l.updatedAt : 0;
      const rTime = typeof r.updatedAt === 'number' ? r.updatedAt : 0;
      merged[dateKey] = rTime >= lTime ? r : l;
    }
  }
  return merged;
}

export interface Water7DaySummary {
  days: Array<{
    date: string;
    shortDay: string;
    glasses: number;
    ratio: number;
    reachedGoal: boolean;
  }>;
  averageGlasses: number;
  streakDays: number;
  loggedDays: number;
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function computeWaterFillPercent(glasses: number, dailyGoal: number): number {
  const safeGoal = Math.max(1, dailyGoal || DEFAULT_WATER_SETTINGS.dailyGoal);
  const safeGlasses = Math.max(0, glasses || 0);
  return Math.max(0, Math.min(100, Math.round((safeGlasses / safeGoal) * 100)));
}

export function computeWater7DaySummary(
  entries: WaterEntriesMap,
  settings: WaterSettings,
  todayKey: string
): Water7DaySummary {
  const goal = Math.max(1, settings.dailyGoal || DEFAULT_WATER_SETTINGS.dailyGoal);
  const dateKeys = getLastNLocalDateKeys(todayKey, 7);
  let sum = 0;
  let loggedDays = 0;

  const days = dateKeys.map(dateKey => {
    const glasses = Math.max(0, entries[dateKey]?.glasses || 0);
    if (glasses > 0) {
      sum += glasses;
      loggedDays++;
    }
    const [y, m, d] = dateKey.split('-').map(Number);
    const shortDay = WEEKDAY_SHORT[new Date(y, m - 1, d).getDay()] || dateKey.slice(5);
    return {
      date: dateKey,
      shortDay,
      glasses,
      ratio: Math.min(1, glasses / goal),
      reachedGoal: glasses >= goal,
    };
  });

  // Streak: consecutive days ending today (or yesterday if today not yet at goal)
  let streakDays = 0;
  const startOffset = (entries[todayKey]?.glasses || 0) >= goal ? 0 : -1;
  for (let i = 0; i < 90; i++) {
    const k = shiftLocalDateKey(todayKey, startOffset - i);
    if ((entries[k]?.glasses || 0) >= goal) {
      streakDays++;
    } else {
      break;
    }
  }

  return {
    days,
    averageGlasses: loggedDays > 0 ? Math.round((sum / 7) * 10) / 10 : 0,
    streakDays,
    loggedDays,
  };
}

export interface CheckinInsights {
  moodAvg7d: number | null;
  energyAvg7d: number | null;
  sleepAvg7d: number | null;
  loggedDays7d: number;
  sleepStrip14d: Array<{
    date: string;
    sleepHours: number | null;
    ratio: number;
  }>;
  hasEnoughData: boolean;
  emptyMessage: string | null;
}

export function computeCheckinInsights(
  checkins: CheckinMap,
  todayKey: string
): CheckinInsights {
  const keys7 = getLastNLocalDateKeys(todayKey, 7);
  const keys14 = getLastNLocalDateKeys(todayKey, 14);

  let moodSum = 0;
  let energySum = 0;
  let sleepSum = 0;
  let loggedDays7d = 0;

  for (const k of keys7) {
    const entry = checkins[k];
    if (!entry) continue;
    loggedDays7d++;
    moodSum += entry.mood;
    energySum += entry.energy;
    sleepSum += entry.sleepHours;
  }

  let loggedDays14d = 0;
  const sleepStrip14d = keys14.map(date => {
    const entry = checkins[date];
    if (entry) loggedDays14d++;
    const sleepHours = entry ? entry.sleepHours : null;
    return {
      date,
      sleepHours,
      ratio: sleepHours !== null ? Math.max(0.15, Math.min(1, (sleepHours - 3.5) / 5.5)) : 0,
    };
  });

  const hasEnoughData = loggedDays7d >= 3 || loggedDays14d >= 3;

  return {
    moodAvg7d: hasEnoughData && loggedDays7d > 0 ? Math.round((moodSum / loggedDays7d) * 10) / 10 : null,
    energyAvg7d:
      hasEnoughData && loggedDays7d > 0 ? Math.round((energySum / loggedDays7d) * 10) / 10 : null,
    sleepAvg7d: hasEnoughData && loggedDays7d > 0 ? Math.round((sleepSum / loggedDays7d) * 10) / 10 : null,
    loggedDays7d,
    sleepStrip14d,
    hasEnoughData,
    emptyMessage: hasEnoughData ? null : 'Not enough data yet',
  };
}

export function buildWaterSlotTimes(settings: WaterSettings): string[] {
  const startMin = parseTimeToMinutesHHMM(settings.startTime);
  const endMin = parseTimeToMinutesHHMM(settings.endTime);
  const interval = Math.max(15, Math.round(settings.intervalMinutes || 90));
  if (endMin < startMin) return [];

  const times: string[] = [];
  for (let min = startMin; min <= endMin && times.length < MAX_WATER_REMINDERS_PER_DAY; min += interval) {
    const hh = String(Math.floor(min / 60)).padStart(2, '0');
    const mm = String(min % 60).padStart(2, '0');
    times.push(`${hh}:${mm}`);
  }
  return times;
}

export interface HealthPackReminderInputs {
  now: Date;
  waterEntries?: WaterEntriesMap;
  waterSettings?: WaterSettings;
  checkinSettings?: CheckinSettings;
  horizonDays?: number;
}

export function generateWaterAndCheckinReminders(
  inputs: HealthPackReminderInputs
): ScheduledSystemReminder[] {
  const {
    now,
    waterEntries = {},
    waterSettings,
    checkinSettings,
    horizonDays = 2,
  } = inputs;
  const out: ScheduledSystemReminder[] = [];
  const nowTs = now.getTime();
  const todayKey = getLocalDateKey(now);

  if (waterSettings?.reminderEnabled) {
    const slots = buildWaterSlotTimes(waterSettings);
    const daysToSchedule = Math.max(1, Math.min(3, horizonDays));
    for (let offset = 0; offset < daysToSchedule; offset++) {
      const dateStr = shiftLocalDateKey(todayKey, offset);
      const glassesToday = waterEntries[dateStr]?.glasses || 0;
      if (glassesToday >= waterSettings.dailyGoal) {
        // Cancel/suppress remaining water reminders once goal is reached for this day
        continue;
      }
      const [y, m, d] = dateStr.split('-').map(Number);
      for (const timeStr of slots) {
        const [hh, mm] = timeStr.split(':').map(Number);
        const ts = new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
        if (ts > nowTs) {
          out.push({
            id: `water_${dateStr}_${timeStr}`,
            entityId: 'hydration',
            scheduledTime: timeStr,
            occurrenceDate: dateStr,
            title: '💧 Time for water',
            body: `${glassesToday}/${waterSettings.dailyGoal} glasses logged`,
            targetTs: ts,
            category: 'water',
            isAlarm: false,
            sound: 'water',
            payload: buildNotificationPayload({
              type: 'water',
              id: 'hydration',
              occurrenceDate: dateStr,
              scheduledTime: timeStr,
            }),
          });
        }
      }
    }
  }

  if (checkinSettings?.reminderEnabled) {
    const timeStr = clampTimeHHMM(checkinSettings.reminderTime, '21:00');
    const [hh, mm] = timeStr.split(':').map(Number);
    const daysToSchedule = Math.max(1, Math.min(7, horizonDays));
    for (let offset = 0; offset < daysToSchedule; offset++) {
      const dateStr = shiftLocalDateKey(todayKey, offset);
      const [y, m, d] = dateStr.split('-').map(Number);
      const ts = new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
      if (ts > nowTs) {
        out.push({
          id: `checkin_${dateStr}_${timeStr}`,
          entityId: 'daily_checkin',
          scheduledTime: timeStr,
          occurrenceDate: dateStr,
          title: '🌙 Evening check-in',
          body: 'Log your mood, energy, and sleep in Habits',
          targetTs: ts,
          category: 'habit',
          isAlarm: false,
          sound: 'water',
          payload: buildNotificationPayload({
            type: 'habit',
            id: '',
            occurrenceDate: dateStr,
            scheduledTime: timeStr,
          }),
        });
      }
    }
  }

  return out;
}
