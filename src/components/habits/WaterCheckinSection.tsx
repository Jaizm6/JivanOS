import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Droplets,
  Undo2,
  Settings,
  Smile,
  Moon,
  Bell,
  BellOff,
  CheckCircle2,
  Minus,
  Plus,
} from 'lucide-react';
import { useAppActions, useAppSelector, shallowEqual } from '../../context/AppContext';
import {
  CheckinScale,
  CheckinSettings,
  WaterSettings,
} from '../../types';
import {
  DEFAULT_CHECKIN_SETTINGS,
  DEFAULT_WATER_SETTINGS,
  ENERGY_OPTIONS,
  MAX_CHECKIN_NOTE_LENGTH,
  MOOD_OPTIONS,
  canEditCheckinDate,
  computeCheckinInsights,
  computeWater7DaySummary,
  computeWaterFillPercent,
  getLocalDateKey,
  sanitizeSleepHours,
  shiftLocalDateKey,
} from '../../utils/healthPack';
import { CompletionPop, Presence } from '../../ui/MotionPrimitives';
import { SoftCard } from '../../ui';
import { haptics } from '../../utils/haptics';

export interface WaterCheckinSectionProps {
  selectedDateStr?: string;
}

const WATER_WAVE_MS = 1200;
const INTERVAL_PRESETS = [60, 90, 120, 180];

export const WaterCheckinSection: React.FC<WaterCheckinSectionProps> = React.memo(({
  selectedDateStr,
}) => {
  const rawClipId = useId();
  const clipPathId = `water-glass-clip-${rawClipId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const {
    waterEntriesRaw,
    waterSettingsRaw,
    checkinsRaw,
    checkinSettingsRaw,
    currentLocalDate,
  } = useAppSelector(
    s => ({
      waterEntriesRaw: s.waterEntries,
      waterSettingsRaw: s.waterSettings,
      checkinsRaw: s.checkins,
      checkinSettingsRaw: s.checkinSettings,
      currentLocalDate: s.currentLocalDate,
    }),
    shallowEqual
  );

  const actions = useAppActions();

  const waterEntries = waterEntriesRaw ?? {};
  const waterSettings: WaterSettings = waterSettingsRaw ?? DEFAULT_WATER_SETTINGS;
  const checkins = checkinsRaw ?? {};
  const checkinSettings: CheckinSettings = checkinSettingsRaw ?? DEFAULT_CHECKIN_SETTINGS;
  const todayKey = currentLocalDate || getLocalDateKey();
  const yesterdayKey = useMemo(() => shiftLocalDateKey(todayKey, -1), [todayKey]);

  // --- PART B1: WATER GLASS TRACKER STATE ---
  const waterDateKey =
    selectedDateStr && /^\d{4}-\d{2}-\d{2}$/.test(selectedDateStr)
      ? selectedDateStr
      : todayKey;
  const glassesLogged = Math.max(0, waterEntries[waterDateKey]?.glasses ?? 0);
  const dailyGoal = Math.max(1, waterSettings.dailyGoal || DEFAULT_WATER_SETTINGS.dailyGoal);
  const mlPerGlass = waterSettings.mlPerGlass || DEFAULT_WATER_SETTINGS.mlPerGlass;
  const fillPercent = computeWaterFillPercent(glassesLogged, dailyGoal);
  const isGoalReached = glassesLogged >= dailyGoal;

  const [isWaving, setIsWaving] = useState(false);
  const waveTimerRef = useRef<number | null>(null);
  const [goalPopKey, setGoalPopKey] = useState(0);
  const prevGoalReachedRef = useRef(isGoalReached);
  const [isWaterSettingsOpen, setIsWaterSettingsOpen] = useState(false);

  // Trigger haptic vibrate(10) and CompletionPop only when transitioning to goal reached
  useEffect(() => {
    if (isGoalReached && !prevGoalReachedRef.current) {
      setGoalPopKey(k => k + 1);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
      } catch {
        // Ignore blocked vibrate calls
      }
    }
    prevGoalReachedRef.current = isGoalReached;
  }, [isGoalReached]);

  useEffect(() => {
    return () => {
      if (waveTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(waveTimerRef.current);
      }
    };
  }, []);

  const triggerWaterWave = () => {
    if (waveTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(waveTimerRef.current);
    }
    setIsWaving(true);
    if (typeof window !== 'undefined') {
      waveTimerRef.current = window.setTimeout(() => {
        waveTimerRef.current = null;
        setIsWaving(false);
      }, WATER_WAVE_MS);
    }
  };

  const handleAddGlass = () => {
    actions.addWaterGlass?.(1, waterDateKey);
    triggerWaterWave();
    haptics.select();
    try {
      actions.soundEngine?.playWaterDropNotification?.();
    } catch {
      // Ignore audio errors
    }
  };

  const handleUndoGlass = () => {
    if (glassesLogged <= 0) return;
    actions.undoLastWaterGlass?.(waterDateKey);
    triggerWaterWave();
    haptics.toggle();
  };

  const waterSummary7d = useMemo(
    () => computeWater7DaySummary(waterEntries, waterSettings, todayKey),
    [waterEntries, waterSettings, todayKey]
  );

  // --- PART B2: MOOD / ENERGY / SLEEP CHECK-IN STATE ---
  const [activeCheckinDate, setActiveCheckinDate] = useState<string>(todayKey);

  // Sync check-in day if top date strip selects an explicit date (including older read-only dates)
  useEffect(() => {
    if (selectedDateStr && /^\d{4}-\d{2}-\d{2}$/.test(selectedDateStr)) {
      setActiveCheckinDate(selectedDateStr);
    }
  }, [selectedDateStr]);

  const isCheckinEditable = canEditCheckinDate(activeCheckinDate, todayKey);
  const existingCheckin = checkins[activeCheckinDate];

  const [mood, setMood] = useState<CheckinScale>(existingCheckin?.mood ?? 3);
  const [energy, setEnergy] = useState<CheckinScale>(existingCheckin?.energy ?? 3);
  const [sleepHours, setSleepHours] = useState<number>(existingCheckin?.sleepHours ?? 7);
  const [note, setNote] = useState<string>(existingCheckin?.note ?? '');
  const [savedToastVisible, setSavedToastVisible] = useState(false);

  useEffect(() => {
    const entry = checkins[activeCheckinDate];
    setMood(entry?.mood ?? 3);
    setEnergy(entry?.energy ?? 3);
    setSleepHours(entry?.sleepHours ?? 7);
    setNote(entry?.note ?? '');
    setSavedToastVisible(false);
  }, [activeCheckinDate, checkins]);

  const handleSaveCheckin = () => {
    if (!isCheckinEditable) return;
    actions.saveDailyCheckin?.(activeCheckinDate, {
      mood,
      energy,
      sleepHours,
      note: note.trim() ? note.trim().slice(0, MAX_CHECKIN_NOTE_LENGTH) : undefined,
    });
    haptics.complete();
    setSavedToastVisible(true);
  };

  const checkinInsights = useMemo(
    () => computeCheckinInsights(checkins, todayKey),
    [checkins, todayKey]
  );

  const selectedDayLabel =
    activeCheckinDate === todayKey
      ? 'Today'
      : activeCheckinDate === yesterdayKey
      ? 'Yesterday'
      : activeCheckinDate;

  return (
    <div
      data-testid="water-checkin-section"
      className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 w-full min-w-0 min-h-[260px]"
    >
      {/* CARD 1: WATER GLASS TRACKER */}
      <SoftCard
        tone="default"
        padding="none"
        data-testid="water-tracker-card"
        className="rounded-[20px] p-3.5 sm:p-4 space-y-3 min-w-0 border border-sky-200/70 dark:border-sky-900/50 bg-white dark:bg-zinc-950"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Droplets className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Water Glass
              </h4>
              <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate tabular-nums">
                {glassesLogged * mlPerGlass} / {dailyGoal * mlPerGlass} ml · {fillPercent}%
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isGoalReached && (
              <CompletionPop triggeredKey={goalPopKey || 1}>
                <span
                  data-testid="water-goal-reached"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Goal reached</span>
                </span>
              </CompletionPop>
            )}
            <button
              type="button"
              data-testid="water-settings-toggle"
              aria-expanded={isWaterSettingsOpen}
              aria-label="Water settings"
              onClick={() => setIsWaterSettingsOpen(prev => !prev)}
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 transition cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* SVG Trapezoid Water Glass + Controls */}
        <div className="flex items-center gap-4">
          <div className="relative shrink-0 flex items-center justify-center">
            <svg
              data-testid="water-glass-svg"
              width="80"
              height="110"
              viewBox="0 0 80 110"
              role="img"
              aria-label={`Water glass ${glassesLogged} of ${dailyGoal} glasses (${fillPercent}%)`}
              className="overflow-visible select-none"
            >
              <defs>
                <clipPath id={clipPathId}>
                  <path d="M8 8H72L64 102H16Z" />
                </clipPath>
              </defs>

              {/* Soft inner backdrop inside trapezoid */}
              <g clipPath={`url(#${clipPathId})`}>
                <rect
                  x="0"
                  y="0"
                  width="80"
                  height="110"
                  className="fill-sky-50/70 dark:fill-sky-950/25"
                />
                {/* Water fill translated on Y axis only (compositor-friendly) */}
                <g
                  data-testid="water-fill-layer"
                  style={{
                    transform: `translateY(${100 - fillPercent}%)`,
                    transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  <g className={isWaving ? 'water-glass-wave--active' : undefined}>
                    <path
                      d="M0 6 Q16 1 32 6 T64 6 T96 6 V112 H0 Z"
                      fill={isGoalReached ? '#10b981' : '#0ea5e9'}
                      fillOpacity="0.82"
                    />
                  </g>
                </g>
              </g>

              {/* Glass Outline */}
              <path
                d="M8 8H72L64 102H16Z"
                fill="none"
                stroke={isGoalReached ? '#10b981' : '#38bdf8'}
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              {/* Subtle glass highlight */}
              <line
                x1="16"
                y1="16"
                x2="21"
                y2="92"
                stroke="white"
                strokeOpacity="0.45"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>

          <div className="flex-1 min-w-0 space-y-2.5">
            <div>
              <div
                data-testid="water-count-label"
                className="text-2xl font-black text-slate-900 dark:text-white tabular-nums leading-tight"
              >
                {glassesLogged} / {dailyGoal}{' '}
                <span className="text-xs font-bold text-slate-500 dark:text-zinc-400">
                  glasses
                </span>
              </div>
              <div className="flex items-center gap-3 mt-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                <span data-testid="water-streak">{waterSummary7d.streakDays} day streak</span>
                <span>·</span>
                <span data-testid="water-7d-avg">Avg {waterSummary7d.averageGlasses}/day</span>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                data-testid="water-add-glass"
                onClick={handleAddGlass}
                className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-[0.97] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+1 glass</span>
              </button>
              <button
                type="button"
                data-testid="water-undo-glass"
                disabled={glassesLogged <= 0}
                onClick={handleUndoGlass}
                aria-label="Undo last glass"
                className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 transition ${
                  glassesLogged > 0
                    ? 'border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer active:scale-[0.97]'
                    : 'border-slate-100 dark:border-zinc-800 text-slate-300 dark:text-zinc-700 cursor-not-allowed'
                }`}
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            </div>
          </div>
        </div>

        {/* Water Settings Panel (Presence Hold on unmount) */}
        <Presence show={isWaterSettingsOpen} preset="fadeRise" path="panel:water-settings">
          <div
            data-testid="water-settings-panel"
            className="p-3 rounded-2xl bg-slate-50/80 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700 dark:text-zinc-200">
                Daily goal (glasses)
              </span>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Decrease daily glass goal"
                  onClick={() =>
                    actions.updateWaterSettings?.({ dailyGoal: Math.max(1, dailyGoal - 1) })
                  }
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center font-bold cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {dailyGoal}
                </span>
                <button
                  type="button"
                  aria-label="Increase daily glass goal"
                  onClick={() =>
                    actions.updateWaterSettings?.({ dailyGoal: Math.min(24, dailyGoal + 1) })
                  }
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-bold text-slate-700 dark:text-zinc-200">
                Reminder interval
              </span>
              <div className="flex items-center gap-1">
                {INTERVAL_PRESETS.map(mins => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => actions.updateWaterSettings?.({ intervalMinutes: mins })}
                    className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl font-bold tabular-nums transition cursor-pointer ${
                      waterSettings.intervalMinutes === mins
                        ? 'bg-sky-600 text-white'
                        : 'bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 block">
                  Start time
                </span>
                <input
                  type="time"
                  aria-label="Water reminder start time"
                  value={waterSettings.startTime}
                  onChange={e => actions.updateWaterSettings?.({ startTime: e.target.value })}
                  className="w-full min-h-[44px] px-2.5 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white font-semibold"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 block">
                  End time
                </span>
                <input
                  type="time"
                  aria-label="Water reminder end time"
                  value={waterSettings.endTime}
                  onChange={e => actions.updateWaterSettings?.({ endTime: e.target.value })}
                  className="w-full min-h-[44px] px-2.5 rounded-xl bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white font-semibold"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="font-bold text-slate-700 dark:text-zinc-200">
                Water reminders (max 12/day)
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={waterSettings.reminderEnabled}
                data-testid="water-reminder-toggle"
                onClick={() =>
                  actions.updateWaterSettings?.({
                    reminderEnabled: !waterSettings.reminderEnabled,
                  })
                }
                className={`min-h-[44px] min-w-[44px] px-3 rounded-xl font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  waterSettings.reminderEnabled
                    ? 'bg-sky-600 text-white'
                    : 'bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700'
                }`}
              >
                {waterSettings.reminderEnabled ? (
                  <Bell className="w-3.5 h-3.5" />
                ) : (
                  <BellOff className="w-3.5 h-3.5" />
                )}
                <span>{waterSettings.reminderEnabled ? 'On' : 'Off'}</span>
              </button>
            </div>
          </div>
        </Presence>

        {/* 7-Day Water Bar Strip (scaleY compositor bars) */}
        <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80">
          <div className="grid grid-cols-7 gap-1.5 items-end">
            {waterSummary7d.days.map(day => (
              <div key={day.date} className="flex flex-col items-center gap-1">
                <div className="w-full h-10 rounded-lg bg-slate-100 dark:bg-zinc-900 flex items-end overflow-hidden p-0.5">
                  <div
                    data-testid="water-7d-bar"
                    title={`${day.shortDay}: ${day.glasses}/${dailyGoal}`}
                    style={{
                      transform: `scaleY(${Math.max(0.08, day.ratio)})`,
                      transformOrigin: 'bottom',
                    }}
                    className={`w-full h-full rounded-md transition-transform duration-300 ${
                      day.reachedGoal
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : 'bg-sky-500/80 dark:bg-sky-400/80'
                    }`}
                  />
                </div>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                  {day.shortDay}
                </span>
              </div>
            ))}
          </div>
        </div>
      </SoftCard>

      {/* CARD 2: DAILY MOOD / ENERGY / SLEEP CHECK-IN */}
      <SoftCard
        tone="default"
        padding="none"
        data-testid="daily-checkin-card"
        className="rounded-[20px] p-3.5 sm:p-4 space-y-3 min-w-0 border border-indigo-200/70 dark:border-indigo-900/50 bg-white dark:bg-zinc-950"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Smile className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                Daily Check-In
              </h4>
              <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate">
                {selectedDayLabel} · {isCheckinEditable ? 'Mood, energy & sleep' : 'Read-only archive'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="checkin-day-yesterday"
              onClick={() => setActiveCheckinDate(yesterdayKey)}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                activeCheckinDate === yesterdayKey
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
              }`}
            >
              Yesterday
            </button>
            <button
              type="button"
              data-testid="checkin-day-today"
              onClick={() => setActiveCheckinDate(todayKey)}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                activeCheckinDate === todayKey
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
              }`}
            >
              Today
            </button>
          </div>
        </div>

        {!isCheckinEditable && (
          <div
            data-testid="checkin-readonly-notice"
            className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
          >
            Past check-ins are read-only (only today and yesterday can be edited).
          </div>
        )}

        {/* Mood 1-5 */}
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Mood
          </span>
          <div className="grid grid-cols-5 gap-1">
            {MOOD_OPTIONS.map(opt => {
              const selected = mood === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!isCheckinEditable}
                  aria-pressed={selected}
                  data-testid={`checkin-mood-${opt.value}`}
                  onClick={() => setMood(opt.value)}
                  className={`min-h-[44px] min-w-[44px] px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center transition ${
                    selected
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
                  } ${!isCheckinEditable ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <span className="tabular-nums leading-none">{opt.value}</span>
                  <span className="text-[9.5px] font-semibold truncate max-w-full mt-0.5">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Energy 1-5 */}
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            Energy
          </span>
          <div className="grid grid-cols-5 gap-1">
            {ENERGY_OPTIONS.map(opt => {
              const selected = energy === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!isCheckinEditable}
                  aria-pressed={selected}
                  data-testid={`checkin-energy-${opt.value}`}
                  onClick={() => setEnergy(opt.value)}
                  className={`min-h-[44px] min-w-[44px] px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center transition ${
                    selected
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
                  } ${!isCheckinEditable ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <span className="tabular-nums leading-none">{opt.value}</span>
                  <span className="text-[9.5px] font-semibold truncate max-w-full mt-0.5">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sleep 4-9h in 0.5h steps + Note */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Moon className="w-4 h-4 text-violet-500 shrink-0" />
            <span className="text-xs font-bold text-slate-700 dark:text-zinc-200">Sleep</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="checkin-sleep-minus"
              aria-label="Decrease sleep hours"
              disabled={!isCheckinEditable || sleepHours <= 4}
              onClick={() => setSleepHours(prev => sanitizeSleepHours(prev - 0.5))}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span
              data-testid="checkin-sleep-value"
              className="min-w-[48px] text-center text-sm font-black tabular-nums text-slate-900 dark:text-white"
            >
              {sleepHours}h
            </span>
            <button
              type="button"
              data-testid="checkin-sleep-plus"
              aria-label="Increase sleep hours"
              disabled={!isCheckinEditable || sleepHours >= 9}
              onClick={() => setSleepHours(prev => sanitizeSleepHours(prev + 0.5))}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
            <label htmlFor="checkin-note-input">Note (optional)</label>
            <span className="tabular-nums">
              {note.length}/{MAX_CHECKIN_NOTE_LENGTH}
            </span>
          </div>
          <textarea
            id="checkin-note-input"
            data-testid="checkin-note-input"
            rows={2}
            disabled={!isCheckinEditable}
            maxLength={MAX_CHECKIN_NOTE_LENGTH}
            value={note}
            onChange={e => setNote(e.target.value.slice(0, MAX_CHECKIN_NOTE_LENGTH))}
            placeholder="Optional short note about your day"
            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-800 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none disabled:opacity-60"
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={checkinSettings.reminderEnabled}
              data-testid="checkin-reminder-toggle"
              onClick={() =>
                actions.updateCheckinSettings?.({
                  reminderEnabled: !checkinSettings.reminderEnabled,
                })
              }
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                checkinSettings.reminderEnabled
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
              }`}
            >
              {checkinSettings.reminderEnabled ? (
                <Bell className="w-3.5 h-3.5" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
              <span>Evening reminder</span>
            </button>
            <input
              type="time"
              aria-label="Evening check-in reminder time"
              value={checkinSettings.reminderTime}
              onChange={e => actions.updateCheckinSettings?.({ reminderTime: e.target.value })}
              className="min-h-[44px] px-2 rounded-xl bg-slate-100 dark:bg-zinc-900 text-[11px] font-bold text-slate-700 dark:text-zinc-200"
            />
          </div>

          <button
            type="button"
            data-testid="checkin-save-btn"
            disabled={!isCheckinEditable}
            onClick={handleSaveCheckin}
            className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.97] text-white text-xs font-extrabold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {savedToastVisible ? 'Saved' : 'Save check-in'}
          </button>
        </div>

        {/* 7d Averages & 14d Sleep scaleY Strip (Zero Medical Claims) */}
        <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 space-y-2">
          {!checkinInsights.hasEnoughData ? (
            <p
              data-testid="checkin-insufficient-data"
              className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400"
            >
              {checkinInsights.emptyMessage}
            </p>
          ) : (
            <div
              data-testid="checkin-averages-row"
              className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-zinc-300 tabular-nums flex-wrap"
            >
              <span>7d Mood: {checkinInsights.moodAvg7d ?? '—'}/5</span>
              <span>7d Energy: {checkinInsights.energyAvg7d ?? '—'}/5</span>
              <span>7d Sleep: {checkinInsights.sleepAvg7d ?? '—'}h</span>
            </div>
          )}

          <div className="grid grid-cols-14 gap-1 items-end">
            {checkinInsights.sleepStrip14d.map(day => (
              <div
                key={day.date}
                className="h-6 rounded-sm bg-slate-100 dark:bg-zinc-900 flex items-end overflow-hidden"
              >
                <div
                  data-testid="sleep-14d-bar"
                  title={
                    day.sleepHours !== null ? `${day.date}: ${day.sleepHours}h` : `${day.date}: —`
                  }
                  style={{
                    transform: `scaleY(${day.sleepHours !== null ? day.ratio : 0.08})`,
                    transformOrigin: 'bottom',
                  }}
                  className={`w-full h-full rounded-sm ${
                    day.sleepHours !== null
                      ? 'bg-violet-500/85 dark:bg-violet-400/85'
                      : 'bg-slate-200 dark:bg-zinc-800'
                  }`}
                />
              </div>
            ))}
          </div>
        </div>
      </SoftCard>
    </div>
  );
});

export default WaterCheckinSection;
