// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckinMap, CheckinSettings, ScheduleItem, WaterEntriesMap, WaterSettings } from '../../types';
import {
  DEFAULT_CHECKIN_SETTINGS,
  DEFAULT_WATER_SETTINGS,
  MAX_CHECKIN_NOTE_LENGTH,
  MAX_WATER_REMINDERS_PER_DAY,
  canEditCheckinDate,
  computeCheckinInsights,
  computeWater7DaySummary,
  computeWaterFillPercent,
  generateWaterAndCheckinReminders,
  getLocalDateKey,
  msUntilNextLocalMidnight,
  sanitizeCheckinNote,
  sanitizeSleepHours,
  shiftLocalDateKey,
} from '../../utils/healthPack';
import {
  buildEventClashesByDate,
  findClashesForCandidate,
  getSuggestedNextFreeSlot,
} from '../../utils/eventClash';
import { mergeSyncPayloads } from '../../utils/joplinSyncEngine';
import { validateBackupPayload } from '../../utils/localBackupEngine';
import { clearSafetyLog, getSafetyLog } from '../../utils/appSafety';
import { getMotionDiagnosticRecords } from '../../ui/motionDiagnostics';
import { getCategoryWebActions } from '../../utils/notifications';

const TODAY = '2026-12-19';
const YESTERDAY = '2026-12-18';
const TWO_DAYS_AGO = '2026-12-17';

const mockStateListeners = new Set<() => void>();
const notifyMockState = () => {
  mockStateListeners.forEach(fn => fn());
};

let mockAppState: Record<string, any> = {};
const mockAppActions: Record<string, any> = {
  addWaterGlass: vi.fn((glasses = 1, dateKey = TODAY) => {
    const prev = mockAppState.waterEntries?.[dateKey]?.glasses || 0;
    mockAppState.waterEntries = {
      ...(mockAppState.waterEntries || {}),
      [dateKey]: {
        date: dateKey,
        glasses: prev + glasses,
        updatedAt: Date.now(),
      },
    };
    notifyMockState();
  }),
  undoLastWaterGlass: vi.fn((dateKey = TODAY) => {
    const prev = mockAppState.waterEntries?.[dateKey]?.glasses || 0;
    mockAppState.waterEntries = {
      ...(mockAppState.waterEntries || {}),
      [dateKey]: {
        date: dateKey,
        glasses: Math.max(0, prev - 1),
        updatedAt: Date.now(),
      },
    };
    notifyMockState();
  }),
  updateWaterSettings: vi.fn((patch: Partial<WaterSettings>) => {
    mockAppState.waterSettings = {
      ...(mockAppState.waterSettings || DEFAULT_WATER_SETTINGS),
      ...patch,
      updatedAt: Date.now(),
    };
    notifyMockState();
  }),
  saveDailyCheckin: vi.fn((dateKey: string, payload: any) => {
    mockAppState.checkins = {
      ...(mockAppState.checkins || {}),
      [dateKey]: {
        date: dateKey,
        mood: payload.mood,
        energy: payload.energy,
        sleepHours: payload.sleepHours,
        ...(payload.note ? { note: payload.note } : {}),
        updatedAt: Date.now(),
      },
    };
    notifyMockState();
  }),
  updateCheckinSettings: vi.fn((patch: Partial<CheckinSettings>) => {
    mockAppState.checkinSettings = {
      ...(mockAppState.checkinSettings || DEFAULT_CHECKIN_SETTINGS),
      ...patch,
      updatedAt: Date.now(),
    };
    notifyMockState();
  }),
  toggleHabitDay: vi.fn(),
  addHabit: vi.fn(),
  updateHabit: vi.fn(),
  deleteHabit: vi.fn(),
  updateHabitCounter: vi.fn(),
  updateHabitSubSteps: vi.fn(),
  addWater: vi.fn(),
  setSelectedDate: vi.fn(),
  openEntitiesModal: vi.fn(),
  pushNotification: vi.fn(),
  deleteScheduleItem: vi.fn(),
  updateScheduleItem: vi.fn(),
  addScheduleItem: vi.fn(),
  updateTask: vi.fn(),
  updateHabitInContext: vi.fn(),
  setScheduleStartHour: vi.fn(),
  setScheduleEndHour: vi.fn(),
  addEarlierScheduleHour: vi.fn(),
  removeEarlierScheduleHour: vi.fn(),
  addLaterScheduleHour: vi.fn(),
  removeLaterScheduleHour: vi.fn(),
  setScheduleTimingPreset: vi.fn(),
  autoScheduleTasksForDate: vi.fn(),
  soundEngine: {
    playWaterDropNotification: vi.fn(),
    playClick: vi.fn(),
    playSuccessChime: vi.fn(),
  },
};

vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext'
  );
  return {
    ...actual,
    useAppSelector: (selector: (s: Record<string, any>) => any) => {
      const [, setTick] = React.useState(0);
      React.useEffect(() => {
        const listener = () => setTick(t => t + 1);
        mockStateListeners.add(listener);
        return () => {
          mockStateListeners.delete(listener);
        };
      }, []);
      return selector(mockAppState);
    },
    useAppActions: () => mockAppActions,
    useApp: () => ({ ...mockAppState, ...mockAppActions }),
  };
});

vi.mock('../../context/FocusSessionContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/FocusSessionContext')>(
    '../../context/FocusSessionContext'
  );
  return {
    ...actual,
    useFocusSession: () => ({
      session: {
        itemType: null,
        itemId: null,
        title: '',
        mode: 'focus',
        status: 'idle',
        durationSec: 1500,
        remainingSec: 1500,
        endAt: null,
        startedAt: null,
        elapsedSec: 0,
      },
      pausedByItem: {},
      settings: { focusMinutes: 25, breakMinutes: 5 },
      pendingTarget: null,
      openFocus: vi.fn(),
      selectFocusTarget: vi.fn(),
      clearPendingFocusTarget: vi.fn(),
      start: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      reset: vi.fn(),
      switchMode: vi.fn(),
      setDuration: vi.fn(),
      finish: vi.fn(),
      stop: vi.fn(),
      stopForItem: vi.fn(),
      setItem: vi.fn(),
      getRemainingForItem: vi.fn(() => null),
    }),
  };
});

import { WaterCheckinSection } from '../../components/habits/WaterCheckinSection';
import { HabitTracker } from '../../components/habits/HabitTracker';
import { ScheduleEventListRow } from '../../components/tasks/TaskListRows';
import { HourlyScheduleView } from '../../components/schedule/HourlyScheduleView';
import { VisualTimeBlockingGrid } from '../../components/planner/VisualTimeBlockingGrid';
import { TaskForm } from '../../components/tasks/TaskForm';

function resetState(overrides: Partial<Record<string, any>> = {}) {
  mockAppState = {
    habits: [],
    tasks: [],
    scheduleItems: [],
    goals: [],
    tags: [],
    todoLists: [],
    listGroups: [],
    theme: 'light',
    selectedDate: TODAY,
    currentLocalDate: TODAY,
    hydration: { targetMl: 2000, todayLogs: [] },
    waterEntries: {} as WaterEntriesMap,
    waterSettings: { ...DEFAULT_WATER_SETTINGS },
    checkins: {} as CheckinMap,
    checkinSettings: { ...DEFAULT_CHECKIN_SETTINGS },
    scheduleStartHour: 8,
    scheduleEndHour: 20,
    ...overrides,
  };
}

describe('HOTFIX N+33 — PART B: Health Pack (Water Glass, Check-In, Event Clash, Sync & Privacy)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    localStorage.clear();
    clearSafetyLog();
    vi.clearAllMocks();
    resetState();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('B1 — Water Glass Tracker', () => {
    it('renders SVG trapezoid clip, translateY water level, 1.2s wave only while active, and >=44px controls', () => {
      const vibrateSpy = vi.fn();
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value: vibrateSpy,
      });

      resetState({
        waterSettings: { ...DEFAULT_WATER_SETTINGS, dailyGoal: 2 },
      });

      act(() => {
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });

      const clipPath = container.querySelector('clipPath path');
      expect(clipPath?.getAttribute('d')).toBe('M8 8H72L64 102H16Z');

      const fillLayer = container.querySelector('[data-testid="water-fill-layer"]') as HTMLElement;
      expect(fillLayer.style.transform).toContain('translateY(100%)');
      expect(container.querySelector('.water-glass-wave--active')).toBeNull();

      const addBtn = container.querySelector('[data-testid="water-add-glass"]') as HTMLButtonElement;
      const undoBtn = container.querySelector('[data-testid="water-undo-glass"]') as HTMLButtonElement;
      const settingsBtn = container.querySelector('[data-testid="water-settings-toggle"]') as HTMLButtonElement;

      for (const btn of [addBtn, undoBtn, settingsBtn]) {
        expect(btn.className).toContain('min-h-[44px]');
        expect(btn.className).toContain('min-w-[44px]');
      }

      // Tap +1 glass -> 1/2 (50%), wave active for 1.2s then stops
      act(() => {
        addBtn.click();
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });
      expect(container.querySelector('[data-testid="water-count-label"]')?.textContent).toContain('1 / 2');
      expect((container.querySelector('[data-testid="water-fill-layer"]') as HTMLElement).style.transform).toContain(
        'translateY(50%)'
      );
      expect(container.querySelector('.water-glass-wave--active')).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(1250);
      });
      expect(container.querySelector('.water-glass-wave--active')).toBeNull();
      vibrateSpy.mockClear();

      // Tap +1 glass -> 2/2 (Goal reached + vibrate(10))
      act(() => {
        addBtn.click();
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });
      expect(container.querySelector('[data-testid="water-goal-reached"]')?.textContent).toContain(
        'Goal reached'
      );
      expect(vibrateSpy).toHaveBeenCalledWith(10);

      // Undo back to 1/2
      act(() => {
        undoBtn.click();
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });
      expect(container.querySelector('[data-testid="water-count-label"]')?.textContent).toContain('1 / 2');
    });

    it('renders 7-day scaleY bars, streak, avg, and lazily mounts inside HabitTracker with min-h-[260px] CLS=0', async () => {
      const entries: WaterEntriesMap = {};
      for (let i = 0; i < 7; i++) {
        const d = shiftLocalDateKey(TODAY, -i);
        entries[d] = { date: d, glasses: i < 3 ? 8 : 4, updatedAt: 100 };
      }
      const summary = computeWater7DaySummary(entries, DEFAULT_WATER_SETTINGS, TODAY);
      expect(summary.streakDays).toBe(3);
      expect(summary.days.length).toBe(7);
      expect(computeWaterFillPercent(4, 8)).toBe(50);

      resetState({ waterEntries: entries });
      await act(async () => {
        root.render(<HabitTracker />);
        await vi.advanceTimersByTimeAsync(20);
      });

      const slot = container.querySelector('[data-testid="habits-health-pack-slot"]');
      expect(slot?.className).toContain('min-h-[260px]');

      const section = container.querySelector('[data-testid="water-checkin-section"]');
      expect(section).toBeTruthy();
      const bars = container.querySelectorAll('[data-testid="water-7d-bar"]');
      expect(bars.length).toBe(7);
      expect((bars[0] as HTMLElement).style.transform).toContain('scaleY(');
      expect(container.querySelector('[data-testid="water-streak"]')?.textContent).toContain('3 day streak');
    });

    it('caps water reminders <= 12/day, skips remaining slots once goal reached, and exposes Drink 1 glass action', () => {
      const now = new Date(2026, 11, 19, 7, 0, 0, 0);
      const denseSettings: WaterSettings = {
        dailyGoal: 8,
        intervalMinutes: 30,
        startTime: '08:00',
        endTime: '22:00',
        reminderEnabled: true,
        mlPerGlass: 250,
      };
      const beforeGoal = generateWaterAndCheckinReminders({
        now,
        waterEntries: { [TODAY]: { date: TODAY, glasses: 3, updatedAt: 1 } },
        waterSettings: denseSettings,
        horizonDays: 1,
      });
      expect(beforeGoal.length).toBeLessThanOrEqual(MAX_WATER_REMINDERS_PER_DAY);
      expect(beforeGoal.length).toBe(12);
      expect(beforeGoal[0].title).toContain('Time for water');

      const afterGoal = generateWaterAndCheckinReminders({
        now,
        waterEntries: { [TODAY]: { date: TODAY, glasses: 8, updatedAt: 2 } },
        waterSettings: denseSettings,
        horizonDays: 1,
      });
      expect(afterGoal.length).toBe(0);

      const webActions = getCategoryWebActions('water');
      expect(webActions.some(a => a.action === 'drink' && a.title.includes('Drink 1 glass'))).toBe(
        true
      );
    });
  });

  describe('B2 — Mood / Energy / Sleep Check-In', () => {
    it('allows editing Today/Yesterday only, enforces 4-9h 0.5h sleep, 280-char note, and <3 days Not enough data yet', () => {
      expect(canEditCheckinDate(TODAY, TODAY)).toBe(true);
      expect(canEditCheckinDate(YESTERDAY, TODAY)).toBe(true);
      expect(canEditCheckinDate(TWO_DAYS_AGO, TODAY)).toBe(false);

      expect(sanitizeSleepHours(3.2)).toBe(4);
      expect(sanitizeSleepHours(7.3)).toBe(7.5);
      expect(sanitizeSleepHours(10.5)).toBe(9);
      expect(sanitizeCheckinNote(`  ${'x'.repeat(350)}  `)?.length).toBe(MAX_CHECKIN_NOTE_LENGTH);

      act(() => {
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });

      // < 3 days shows "Not enough data yet" with zero medical claims
      const emptyMsg = container.querySelector('[data-testid="checkin-insufficient-data"]');
      expect(emptyMsg?.textContent).toBe('Not enough data yet');
      expect(container.textContent).not.toMatch(/diagnos|disorder|insomnia|depress|clinic/i);

      // Select Mood 5 (Bright), Energy 4 (Good), Sleep +0.5h -> 7.5h, Save
      const mood5 = container.querySelector('[data-testid="checkin-mood-5"]') as HTMLButtonElement;
      const energy4 = container.querySelector('[data-testid="checkin-energy-4"]') as HTMLButtonElement;
      const sleepPlus = container.querySelector('[data-testid="checkin-sleep-plus"]') as HTMLButtonElement;
      const noteEl = container.querySelector('[data-testid="checkin-note-input"]') as HTMLTextAreaElement;
      const saveBtn = container.querySelector('[data-testid="checkin-save-btn"]') as HTMLButtonElement;

      for (const btn of [mood5, energy4, sleepPlus, saveBtn]) {
        expect(btn.className).toContain('min-h-[44px]');
      }

      act(() => {
        mood5.click();
        energy4.click();
        sleepPlus.click();
      });
      expect(container.querySelector('[data-testid="checkin-sleep-value"]')?.textContent).toBe('7.5h');
      expect(mood5.getAttribute('aria-pressed')).toBe('true');

      act(() => {
        saveBtn.click();
      });
      expect(mockAppActions.saveDailyCheckin).toHaveBeenCalledWith(TODAY, {
        mood: 5,
        energy: 4,
        sleepHours: 7.5,
        note: undefined,
      });

      // Day -2 is read-only
      act(() => {
        root.render(<WaterCheckinSection selectedDateStr={TWO_DAYS_AGO} />);
      });
      expect(container.querySelector('[data-testid="checkin-readonly-notice"]')).toBeTruthy();
      expect((container.querySelector('[data-testid="checkin-save-btn"]') as HTMLButtonElement).disabled).toBe(
        true
      );
      expect(noteEl.disabled).toBe(true);
    });

    it('renders 7d averages and 14d scaleY bars once >= 3 days exist, and evening reminder default OFF', () => {
      const checkins: CheckinMap = {
        [TODAY]: { date: TODAY, mood: 4, energy: 4, sleepHours: 8, updatedAt: 3 },
        [YESTERDAY]: { date: YESTERDAY, mood: 3, energy: 3, sleepHours: 7, updatedAt: 2 },
        [TWO_DAYS_AGO]: { date: TWO_DAYS_AGO, mood: 5, energy: 5, sleepHours: 7.5, updatedAt: 1 },
      };
      const insights = computeCheckinInsights(checkins, TODAY);
      expect(insights.hasEnoughData).toBe(true);
      expect(insights.moodAvg7d).toBe(4);
      expect(insights.sleepStrip14d.length).toBe(14);

      resetState({ checkins });
      act(() => {
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });
      expect(container.querySelector('[data-testid="checkin-averages-row"]')?.textContent).toContain(
        '7d Mood: 4/5'
      );
      expect(container.querySelectorAll('[data-testid="sleep-14d-bar"]').length).toBe(14);

      // Default check-in reminder OFF -> 0 reminders; ON -> 21:00 reminder
      const offReminders = generateWaterAndCheckinReminders({
        now: new Date(2026, 11, 19, 10, 0, 0, 0),
        checkinSettings: DEFAULT_CHECKIN_SETTINGS,
        horizonDays: 1,
      });
      expect(offReminders.length).toBe(0);

      const onReminders = generateWaterAndCheckinReminders({
        now: new Date(2026, 11, 19, 10, 0, 0, 0),
        checkinSettings: { reminderEnabled: true, reminderTime: '21:00' },
        horizonDays: 1,
      });
      expect(onReminders.length).toBe(1);
      expect(onReminders[0].scheduledTime).toBe('21:00');
      expect(onReminders[0].title).toContain('Evening check-in');
    });
  });

  describe('B3 — Event Clash Warnings', () => {
    const baseItems: ScheduleItem[] = [
      {
        id: 'ev_morning',
        title: 'Standup',
        date: TODAY,
        startTime: '10:00',
        endTime: '11:00',
        category: 'work',
        completed: false,
      },
      {
        id: 'ev_touching',
        title: 'Code Review',
        date: TODAY,
        startTime: '11:00',
        endTime: '12:00',
        category: 'work',
        completed: false,
      },
      {
        id: 'ev_overlap',
        title: 'Doctor Call',
        date: TODAY,
        startTime: '10:30',
        endTime: '11:30',
        category: 'health',
        completed: false,
      },
      {
        id: 'ev_allday',
        title: 'Holiday',
        date: TODAY,
        startTime: '00:00',
        endTime: '23:59',
        isAllDay: true,
        category: 'personal',
        completed: false,
      },
      {
        id: 'ev_archived',
        title: 'Archived Old Meeting',
        date: TODAY,
        startTime: '10:15',
        endTime: '10:45',
        archived: true,
        category: 'work',
        completed: false,
      } as any,
      {
        id: 'ev_overnight',
        title: 'Night Deployment',
        date: TODAY,
        startTime: '23:00',
        endTime: '02:00',
        category: 'work',
        completed: false,
      },
      {
        id: 'ev_nextday_early',
        title: 'Late Maintenance',
        date: '2026-12-20',
        startTime: '01:00',
        endTime: '01:30',
        category: 'work',
        completed: false,
      },
      {
        id: 'ev_recurring',
        title: 'Daily Stretch',
        date: YESTERDAY,
        startTime: '11:15',
        endTime: '11:45',
        repeatType: 'daily',
        category: 'health',
        completed: false,
      },
    ];

    it('ignores touching endpoints/all-day/archived, detects midnight-spanning & recurring overlaps', () => {
      const clashes = buildEventClashesByDate(baseItems, [TODAY, '2026-12-20']);
      const todayMap = clashes.get(TODAY)!;
      const nextDayMap = clashes.get('2026-12-20')!;

      // Standup (10:00-11:00) overlaps ONLY Doctor Call (10:30-11:30), NOT Code Review (11:00-12:00), Holiday (all-day), or Archived
      const standupClashes = todayMap.get('ev_morning') || [];
      expect(standupClashes.map(c => c.otherId)).toEqual(['ev_overlap']);
      expect(standupClashes[0].message).toBe('Overlaps with Doctor Call (10:30–11:30)');

      // Code Review (11:00-12:00) overlaps Doctor Call & recurring Daily Stretch (11:15-11:45)
      const reviewClashIds = (todayMap.get('ev_touching') || []).map(c => c.otherId);
      expect(reviewClashIds).toContain('ev_overlap');
      expect(reviewClashIds).toContain('ev_recurring');
      expect(reviewClashIds).not.toContain('ev_morning');

      // Overnight event clashes across midnight into 2026-12-20 with Late Maintenance
      expect(nextDayMap.get('ev_nextday_early')?.[0]?.otherId).toBe('ev_overnight');
      expect(nextDayMap.get('ev_overnight')?.[0]?.otherId).toBe('ev_nextday_early');

      // Candidate lookup & next free slot helper
      const candidateClashes = findClashesForCandidate(
        { date: TODAY, startTime: '10:15', endTime: '10:45' },
        baseItems
      );
      expect(candidateClashes.length).toBeGreaterThanOrEqual(2);
      const nextFree = getSuggestedNextFreeSlot('10:15', '10:45', candidateClashes);
      expect(nextFree).toEqual({ startStr: '11:30', endStr: '12:00' });
    });

    it('renders non-blocking clash warnings in ScheduleEventListRow, HourlyScheduleView, and VisualTimeBlockingGrid', () => {
      const clashMap = buildEventClashesByDate(baseItems, [TODAY]).get(TODAY)!;
      resetState({ scheduleItems: baseItems });

      act(() => {
        root.render(
          <div>
            <ScheduleEventListRow
              sched={baseItems[0]}
              todayStr={TODAY}
              groupRadiusClass="rounded-[20px]"
              isExpanded={false}
              isCompletingSched={false}
              isFadingSched={false}
              isAnimating={false}
              isCelebrating={false}
              celebrationKey={0}
              clashWarning={clashMap.get('ev_morning')?.[0]?.message}
              onOpenEditEvent={vi.fn()}
              onToggleScheduleWithAnim={vi.fn()}
              onToggleExpand={vi.fn()}
              onDeleteScheduleItem={vi.fn()}
            />
            <HourlyScheduleView
              selectedDate={TODAY}
              items={baseItems.filter(i => i.date === TODAY)}
              clashesByItemId={clashMap}
              onAddAtHour={vi.fn()}
              onEditItem={vi.fn()}
            />
            <VisualTimeBlockingGrid
              selectedDate={TODAY}
              items={baseItems.filter(i => i.date === TODAY)}
              clashesByItemId={clashMap}
              onAddAtTime={vi.fn()}
              onEditItem={vi.fn()}
            />
          </div>
        );
      });

      expect(container.querySelector('[data-testid="event-clash-badge"]')?.textContent).toBe(
        'Overlaps with Doctor Call (10:30–11:30)'
      );
      expect(container.querySelector('[data-testid="hourly-clash-warning"]')?.textContent).toContain(
        'Overlaps with'
      );
      expect(container.querySelector('[data-testid="timeline-clash-warning"]')?.textContent).toContain(
        'Overlaps with'
      );
    });

    it('shows non-blocking clash warning in TaskForm and still allows saving overlapping event', () => {
      resetState({ scheduleItems: baseItems });
      const onSubmitEvent = vi.fn();

      act(() => {
        root.render(
          <TaskForm
            initialMode="event"
            initialEvent={{
              title: 'Focus Block',
              date: TODAY,
              startTime: '10:15',
              endTime: '10:45',
              category: 'work',
              completed: false,
            }}
            onSubmit={vi.fn()}
            onSubmitEvent={onSubmitEvent}
            onClose={vi.fn()}
          />
        );
      });

      const warning = container.querySelector('[data-testid="event-clash-warning"]');
      expect(warning?.textContent).toContain('Overlaps with');

      const saveBtn = Array.from(container.querySelectorAll('button')).find(btn =>
        /^(save|update|create)$/i.test((btn.textContent || '').trim())
      ) as HTMLButtonElement | undefined;
      expect(saveBtn).toBeTruthy();
      expect(saveBtn!.disabled).toBe(false);
      act(() => {
        saveBtn!.click();
      });
      expect(onSubmitEvent).toHaveBeenCalledTimes(1);
    });
  });

  describe('B4 — Midnight Rollover, Sync/Export, & Zero PII Leak', () => {
    it('handles DST-safe New Year & leap-year date transitions and midnight timer calculation', () => {
      expect(shiftLocalDateKey('2026-12-31', 1)).toBe('2027-01-01');
      expect(shiftLocalDateKey('2027-01-01', -1)).toBe('2026-12-31');
      expect(shiftLocalDateKey('2028-02-28', 1)).toBe('2028-02-29');
      expect(shiftLocalDateKey('2028-02-29', 1)).toBe('2028-03-01');

      const nyeNearMidnight = new Date(2026, 11, 31, 23, 59, 30, 0);
      expect(getLocalDateKey(nyeNearMidnight)).toBe('2026-12-31');
      const ms = msUntilNextLocalMidnight(nyeNearMidnight);
      expect(ms).toBeGreaterThanOrEqual(30_000);
      expect(ms).toBeLessThanOrEqual(31_000);
    });

    it('validates backup export/import and merges waterEntries/checkins by updatedAt + tombstones', () => {
      const payload = JSON.stringify({
        version: 2,
        tasks: [],
        habits: [],
        bills: [],
        waterEntries: {
          [TODAY]: { date: TODAY, glasses: 5, updatedAt: 200 },
        },
        waterSettings: { ...DEFAULT_WATER_SETTINGS, dailyGoal: 10 },
        checkins: {
          [TODAY]: { date: TODAY, mood: 4, energy: 4, sleepHours: 8, note: 'Good walk', updatedAt: 200 },
        },
        checkinSettings: { reminderEnabled: true, reminderTime: '20:30' },
      });

      const validation = validateBackupPayload(payload);
      expect(validation.valid).toBe(true);
      expect(
        validateBackupPayload(
          JSON.stringify({ tasks: [], habits: [], bills: [], waterEntries: [] })
        ).valid
      ).toBe(false);

      const merged = mergeSyncPayloads(
        {
          waterEntries: {
            [TODAY]: { date: TODAY, glasses: 3, updatedAt: 100 },
            [YESTERDAY]: { date: YESTERDAY, glasses: 8, updatedAt: 500 },
          },
          checkins: {
            [TODAY]: { date: TODAY, mood: 2, energy: 2, sleepHours: 6, updatedAt: 100 },
            [TWO_DAYS_AGO]: { date: TWO_DAYS_AGO, mood: 5, energy: 5, sleepHours: 8, updatedAt: 500 },
          },
          deletedIds: [`checkin:${TWO_DAYS_AGO}`],
        } as any,
        {
          waterEntries: {
            [TODAY]: { date: TODAY, glasses: 6, updatedAt: 250 },
          },
          checkins: {
            [TODAY]: { date: TODAY, mood: 5, energy: 4, sleepHours: 8, updatedAt: 250 },
          },
        } as any
      );

      expect((merged.waterEntries as WaterEntriesMap)[TODAY].glasses).toBe(6);
      expect((merged.waterEntries as WaterEntriesMap)[YESTERDAY].glasses).toBe(8);
      expect((merged.checkins as CheckinMap)[TODAY].mood).toBe(5);
      expect((merged.checkins as CheckinMap)[TWO_DAYS_AGO]).toBeUndefined();
    });

    it('never leaks check-in note or mood text into console, safety logs, notifications, or diagnostics', () => {
      const SENSITIVE_NOTE = 'PRIVATE_CONFIDENTIAL_MOOD_NOTE_9911';
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      act(() => {
        root.render(<WaterCheckinSection selectedDateStr={TODAY} />);
      });

      const noteEl = container.querySelector('[data-testid="checkin-note-input"]') as HTMLTextAreaElement;
      const saveBtn = container.querySelector('[data-testid="checkin-save-btn"]') as HTMLButtonElement;

      // Update textarea value natively for React controlled input
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      )?.set;
      act(() => {
        nativeSetter?.call(noteEl, SENSITIVE_NOTE);
        noteEl.dispatchEvent(new Event('input', { bubbles: true }));
      });
      act(() => {
        saveBtn.click();
      });

      expect(mockAppActions.saveDailyCheckin).toHaveBeenCalledTimes(1);
      expect(mockAppState.checkins[TODAY]?.note).toBe(SENSITIVE_NOTE);

      const reminders = generateWaterAndCheckinReminders({
        now: new Date(2026, 11, 19, 10, 0, 0, 0),
        waterEntries: mockAppState.waterEntries,
        waterSettings: { ...DEFAULT_WATER_SETTINGS, reminderEnabled: true },
        checkinSettings: { reminderEnabled: true, reminderTime: '21:00' },
      });

      const serializedReminders = JSON.stringify(reminders);
      const serializedSafety = JSON.stringify(getSafetyLog());
      const serializedDiag = JSON.stringify(getMotionDiagnosticRecords());
      const serializedLogs = JSON.stringify([
        consoleSpy.mock.calls,
        warnSpy.mock.calls,
        errorSpy.mock.calls,
      ]);

      expect(serializedReminders).not.toContain(SENSITIVE_NOTE);
      expect(serializedSafety).not.toContain(SENSITIVE_NOTE);
      expect(serializedDiag).not.toContain(SENSITIVE_NOTE);
      expect(serializedLogs).not.toContain(SENSITIVE_NOTE);
      // Reminder body/title also never include mood label like "Bright"/"Heavy"
      expect(serializedReminders).not.toMatch(/\b(Heavy|Bright)\b/);
    });
  });
});
