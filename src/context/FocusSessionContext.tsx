import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { AppNotification, PomodoroSession } from '../types';
import { soundEngine } from '../utils/audio';
import { buildNotificationPayload, NotificationPayloadV1 } from '../utils/notificationDeepLink';

export const FOCUS_SESSION_STORAGE_KEY = 'jivanos_focus_session';
export const DEFAULT_FOCUS_MINUTES = 25;
export const DEFAULT_BREAK_MINUTES = 5;
export const FOCUS_MIN_MINUTES = 1;
export const FOCUS_MAX_MINUTES = 180;
export const FOCUS_PERSIST_DEBOUNCE_MS = 1500;
export const FOCUS_MIN_LOG_ELAPSED_SEC = 30;
export const FOCUS_PRESETS_WORK = [15, 25, 45, 60] as const;
export const FOCUS_PRESETS_BREAK = [5, 10, 15, 20] as const;

export type FocusItemType = 'task' | 'habit' | 'goal' | null;
export type FocusMode = 'focus' | 'break';
export type FocusStatus = 'idle' | 'running' | 'paused';

export interface FocusItemRef {
  itemType: Exclude<FocusItemType, null>;
  itemId: string;
  title?: string;
}

export interface FocusTargetRef {
  itemType: FocusItemType;
  itemId: string | null;
  title?: string;
}

export interface FocusSession {
  itemType: FocusItemType;
  itemId: string | null;
  title: string;
  mode: FocusMode;
  status: FocusStatus;
  durationSec: number;
  remainingSec: number;
  endAt: number | null;
  startedAt: number | null;
  elapsedSec: number;
}

export interface PausedItemProgress {
  mode: FocusMode;
  durationSec: number;
  remainingSec: number;
  elapsedSec: number;
}

export interface FocusSessionSettings {
  focusMinutes: number;
  breakMinutes: number;
}

interface PersistedFocusState {
  session: FocusSession;
  pausedByItem: Record<string, PausedItemProgress>;
  settings: FocusSessionSettings;
}

export interface FocusSessionCallbacks {
  onIncrementTaskPomodoro?: (taskId: string) => void;
  onAddLog?: (entry: PomodoroSession) => void;
  onNotify?: (
    title: string,
    body: string,
    category: AppNotification['category'],
    options?: {
      entityId?: string;
      source?: AppNotification['source'];
      payload?: NotificationPayloadV1;
    }
  ) => void;
  resolveItemTitle?: (
    itemType: Exclude<FocusItemType, null>,
    itemId: string
  ) => string | undefined;
  onOpenFocus?: () => void;
}

export interface FocusSessionContextType {
  session: FocusSession;
  pausedByItem: Record<string, PausedItemProgress>;
  settings: FocusSessionSettings;
  pendingTarget: FocusTargetRef | null;
  openFocus: (itemType?: FocusItemType, itemId?: string | null, title?: string) => void;
  selectFocusTarget: (target: FocusTargetRef | null) => void;
  clearPendingFocusTarget: () => void;
  start: (item?: FocusItemRef | null, minutes?: number) => void;
  pause: () => void;
  resume: () => void;
  reset: (options?: { restart?: boolean; clearItem?: boolean }) => void;
  switchMode: (mode: FocusMode) => void;
  setDuration: (minutes: number, mode?: FocusMode) => void;
  finish: () => void;
  stop: (target?: FocusItemRef) => void;
  stopForItem: (itemType: Exclude<FocusItemType, null>, itemId: string) => void;
  setItem: (item: FocusItemRef | null) => void;
  getRemainingForItem: (
    itemType: Exclude<FocusItemType, null>,
    itemId: string
  ) => number | null;
}

export function clampFocusMinutes(minutes: number): number {
  const safe = Number.isFinite(minutes) ? minutes : DEFAULT_FOCUS_MINUTES;
  return Math.max(FOCUS_MIN_MINUTES, Math.min(FOCUS_MAX_MINUTES, Math.round(safe)));
}

export function makeFocusItemKey(
  itemType: Exclude<FocusItemType, null>,
  itemId: string
): string {
  return `${itemType}:${itemId}`;
}

export function getConfiguredDurationSec(
  mode: FocusMode,
  settings: FocusSessionSettings
): number {
  const mins = mode === 'break' ? settings.breakMinutes : settings.focusMinutes;
  return clampFocusMinutes(mins) * 60;
}

export function resolveHabitFocusMinutes(
  habit: { timerMinutes?: number; durationMinutes?: number },
  configuredDefaultMinutes: number
): number {
  const saved = habit.timerMinutes || habit.durationMinutes;
  if (typeof saved === 'number' && Number.isFinite(saved) && saved > 0) {
    return clampFocusMinutes(saved);
  }
  return clampFocusMinutes(configuredDefaultMinutes);
}

export function computeRemainingSec(session: FocusSession, nowMs: number): number {
  if (session.status === 'running' && session.endAt !== null) {
    return Math.max(0, Math.ceil((session.endAt - nowMs) / 1000));
  }
  return Math.max(0, session.remainingSec);
}

function computeElapsedSec(session: FocusSession, nowMs: number): number {
  if (session.status === 'running' && session.startedAt !== null) {
    return Math.max(0, session.elapsedSec + Math.max(0, (nowMs - session.startedAt) / 1000));
  }
  return Math.max(0, session.elapsedSec);
}

function createDefaultSettings(): FocusSessionSettings {
  return {
    focusMinutes: DEFAULT_FOCUS_MINUTES,
    breakMinutes: DEFAULT_BREAK_MINUTES,
  };
}

function createIdleSession(
  mode: FocusMode = 'focus',
  settings: FocusSessionSettings = createDefaultSettings()
): FocusSession {
  const durationSec = getConfiguredDurationSec(mode, settings);
  return {
    itemType: null,
    itemId: null,
    title: '',
    mode,
    status: 'idle',
    durationSec,
    remainingSec: durationSec,
    endAt: null,
    startedAt: null,
    elapsedSec: 0,
  };
}

function loadInitialFocusState(): {
  state: PersistedFocusState;
  expiredRunningSession: FocusSession | null;
} {
  const defaultSettings = createDefaultSettings();
  const fallback: PersistedFocusState = {
    session: createIdleSession('focus', defaultSettings),
    pausedByItem: {},
    settings: defaultSettings,
  };

  if (typeof window === 'undefined') {
    return { state: fallback, expiredRunningSession: null };
  }

  try {
    const raw = localStorage.getItem(FOCUS_SESSION_STORAGE_KEY);
    if (!raw) {
      return { state: fallback, expiredRunningSession: null };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedFocusState>;
    const rawSettings = parsed?.settings;
    const settings: FocusSessionSettings = {
      focusMinutes:
        typeof rawSettings?.focusMinutes === 'number'
          ? clampFocusMinutes(rawSettings.focusMinutes)
          : DEFAULT_FOCUS_MINUTES,
      breakMinutes:
        typeof rawSettings?.breakMinutes === 'number'
          ? clampFocusMinutes(rawSettings.breakMinutes)
          : DEFAULT_BREAK_MINUTES,
    };

    const rawPaused = parsed?.pausedByItem;
    const pausedByItem: Record<string, PausedItemProgress> = {};
    if (rawPaused && typeof rawPaused === 'object') {
      for (const [key, entry] of Object.entries(rawPaused)) {
        if (
          entry &&
          typeof entry === 'object' &&
          (entry.mode === 'focus' || entry.mode === 'break') &&
          typeof entry.durationSec === 'number' &&
          typeof entry.remainingSec === 'number'
        ) {
          pausedByItem[key] = {
            mode: entry.mode,
            durationSec: Math.max(60, Math.round(entry.durationSec)),
            remainingSec: Math.max(0, Math.round(entry.remainingSec)),
            elapsedSec: typeof entry.elapsedSec === 'number' ? Math.max(0, entry.elapsedSec) : 0,
          };
        }
      }
    }

    const s = parsed?.session;
    if (!s || typeof s !== 'object') {
      return {
        state: { session: createIdleSession('focus', settings), pausedByItem, settings },
        expiredRunningSession: null,
      };
    }

    const mode: FocusMode = s.mode === 'break' ? 'break' : 'focus';
    const status: FocusStatus =
      s.status === 'running' || s.status === 'paused' ? s.status : 'idle';
    const itemType: FocusItemType =
      s.itemType === 'task' || s.itemType === 'habit' || s.itemType === 'goal'
        ? s.itemType
        : null;
    const itemId = itemType && typeof s.itemId === 'string' ? s.itemId : null;
    const title = typeof s.title === 'string' ? s.title : '';
    const durationSec =
      typeof s.durationSec === 'number' && s.durationSec > 0
        ? Math.round(s.durationSec)
        : getConfiguredDurationSec(mode, settings);
    const elapsedSec =
      typeof s.elapsedSec === 'number' && s.elapsedSec >= 0 ? s.elapsedSec : 0;
    const now = Date.now();

    if (status === 'running' && typeof s.endAt === 'number' && Number.isFinite(s.endAt)) {
      const runningSession: FocusSession = {
        itemType,
        itemId,
        title,
        mode,
        status: 'running',
        durationSec,
        remainingSec: Math.max(0, Math.ceil((s.endAt - now) / 1000)),
        endAt: s.endAt,
        startedAt: typeof s.startedAt === 'number' ? s.startedAt : now,
        elapsedSec,
      };

      if (s.endAt <= now) {
        return {
          state: { session: runningSession, pausedByItem, settings },
          expiredRunningSession: runningSession,
        };
      }

      return {
        state: { session: runningSession, pausedByItem, settings },
        expiredRunningSession: null,
      };
    }

    const remainingSec =
      typeof s.remainingSec === 'number' && s.remainingSec >= 0
        ? Math.round(s.remainingSec)
        : durationSec;

    return {
      state: {
        session: {
          itemType,
          itemId,
          title,
          mode,
          status: status === 'running' ? 'paused' : status,
          durationSec,
          remainingSec,
          endAt: null,
          startedAt: null,
          elapsedSec,
        },
        pausedByItem,
        settings,
      },
      expiredRunningSession: null,
    };
  } catch {
    return { state: fallback, expiredRunningSession: null };
  }
}

function writeFocusState(state: PersistedFocusState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(FOCUS_SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function useFocusSessionStore(
  callbacks: FocusSessionCallbacks
): FocusSessionContextType {
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const initialRef = useRef<{
    state: PersistedFocusState;
    expiredRunningSession: FocusSession | null;
  } | null>(null);
  if (initialRef.current === null) {
    initialRef.current = loadInitialFocusState();
  }

  const [state, setState] = useState<PersistedFocusState>(initialRef.current.state);
  const stateRef = useRef<PersistedFocusState>(state);
  stateRef.current = state;

  const [tick, setTick] = useState(0);
  const [pendingTarget, setPendingTarget] = useState<FocusTargetRef | null>(null);
  const completedEndAtRef = useRef<number | null>(null);
  const hydratedExpiredHandledRef = useRef(false);
  const persistTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitState = useCallback((next: PersistedFocusState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const buildLogEntry = useCallback(
    (session: FocusSession, durationMinutes: number, nowMs: number): PomodoroSession => {
      const resolvedTitle =
        session.title ||
        (session.itemType && session.itemId
          ? callbacksRef.current.resolveItemTitle?.(session.itemType, session.itemId)
          : undefined) ||
        (session.mode === 'break' ? 'Break' : 'Free Focus Block');

      return {
        id: `pomo_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        taskId: session.itemType === 'task' && session.itemId ? session.itemId : undefined,
        taskTitle: resolvedTitle,
        itemType: session.itemType,
        itemId: session.itemId,
        durationMinutes,
        mode: session.mode === 'break' ? 'break' : 'work',
        completedAt: new Date(nowMs).toISOString(),
      };
    },
    []
  );

  // Single completion code path (used by 00:00 auto-complete, reload catch-up, and manual finish)
  const completeSessionOnce = useCallback(
    (
      targetSession: FocusSession,
      options: { playSound: boolean; notify: boolean; useElapsed: boolean; nowMs?: number }
    ) => {
      const nowMs = options.nowMs ?? Date.now();
      const current = stateRef.current;

      const rawDurationSec = options.useElapsed
        ? computeElapsedSec(targetSession, nowMs)
        : targetSession.durationSec;
      const shouldLog = options.useElapsed
        ? rawDurationSec >= FOCUS_MIN_LOG_ELAPSED_SEC
        : rawDurationSec > 0;

      const nextPaused = { ...current.pausedByItem };
      if (targetSession.itemType && targetSession.itemId) {
        delete nextPaused[makeFocusItemKey(targetSession.itemType, targetSession.itemId)];
      }

      if (!shouldLog) {
        const resetSec = getConfiguredDurationSec(targetSession.mode, current.settings);
        completedEndAtRef.current = null;
        commitState({
          ...current,
          pausedByItem: nextPaused,
          session: {
            ...targetSession,
            status: 'idle',
            durationSec: resetSec,
            remainingSec: resetSec,
            endAt: null,
            startedAt: null,
            elapsedSec: 0,
          },
        });
        return;
      }

      const durationMinutes = Math.max(1, Math.round(rawDurationSec / 60));
      const nextMode: FocusMode = targetSession.mode === 'focus' ? 'break' : 'focus';
      const nextDurationSec = getConfiguredDurationSec(nextMode, current.settings);

      const entry = buildLogEntry(targetSession, durationMinutes, nowMs);
      callbacksRef.current.onAddLog?.(entry);

      if (
        targetSession.mode === 'focus' &&
        targetSession.itemType === 'task' &&
        targetSession.itemId
      ) {
        callbacksRef.current.onIncrementTaskPomodoro?.(targetSession.itemId);
      }

      if (options.playSound) {
        try {
          soundEngine.playTimerComplete();
        } catch {}
      }

      if (options.notify) {
        const isFocus = targetSession.mode === 'focus';
        const focusId = targetSession.itemId || 'active';
        callbacksRef.current.onNotify?.(
          isFocus ? 'Focus complete' : 'Break over',
          isFocus
            ? `${durationMinutes}m focus session logged.`
            : `${durationMinutes}m break logged.`,
          'focus',
          {
            entityId: focusId,
            source: 'focus',
            payload: buildNotificationPayload({ type: 'focus', id: focusId }),
          }
        );
      }

      commitState({
        ...current,
        pausedByItem: nextPaused,
        session: {
          ...targetSession,
          mode: nextMode,
          status: 'idle',
          durationSec: nextDurationSec,
          remainingSec: nextDurationSec,
          endAt: null,
          startedAt: null,
          elapsedSec: 0,
        },
      });
    },
    [buildLogEntry, commitState]
  );

  // Handle reload where a persisted running session's endAt already passed (complete ONCE, NO sound)
  useEffect(() => {
    const expired = initialRef.current?.expiredRunningSession;
    if (!expired || hydratedExpiredHandledRef.current) return;
    hydratedExpiredHandledRef.current = true;
    completedEndAtRef.current = expired.endAt;
    completeSessionOnce(expired, {
      playSound: false,
      notify: true,
      useElapsed: false,
    });
  }, [completeSessionOnce]);

  // Debounced persistence (1500ms) + synchronous pagehide flush
  useEffect(() => {
    if (persistTimeoutRef.current) {
      clearTimeout(persistTimeoutRef.current);
    }
    persistTimeoutRef.current = setTimeout(() => {
      persistTimeoutRef.current = null;
      writeFocusState(stateRef.current);
    }, FOCUS_PERSIST_DEBOUNCE_MS);

    return () => {
      if (persistTimeoutRef.current) {
        clearTimeout(persistTimeoutRef.current);
        persistTimeoutRef.current = null;
      }
    };
  }, [state]);

  useEffect(() => {
    const handlePageHide = () => {
      if (persistTimeoutRef.current) {
        clearTimeout(persistTimeoutRef.current);
        persistTimeoutRef.current = null;
      }
      writeFocusState(stateRef.current);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, []);

  // Drift-free ticking: 1s interval + visibilitychange + window focus
  useEffect(() => {
    if (state.session.status !== 'running') return;

    const syncFromClock = () => {
      const current = stateRef.current;
      const s = current.session;
      if (s.status !== 'running' || s.endAt === null) return;
      const now = Date.now();
      const remaining = computeRemainingSec(s, now);
      if (remaining <= 0) {
        if (completedEndAtRef.current === s.endAt) return;
        completedEndAtRef.current = s.endAt;
        completeSessionOnce(s, {
          playSound: true,
          notify: true,
          useElapsed: false,
          nowMs: now,
        });
        return;
      }
      setTick(t => t + 1);
    };

    const interval = setInterval(syncFromClock, 1000);
    document.addEventListener('visibilitychange', syncFromClock);
    window.addEventListener('focus', syncFromClock);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', syncFromClock);
      window.removeEventListener('focus', syncFromClock);
    };
  }, [state.session.status, state.session.endAt, completeSessionOnce]);

  const start = useCallback(
    (item?: FocusItemRef | null, minutes?: number) => {
      const now = Date.now();
      const current = stateRef.current;
      const prev = current.session;
      const nextPaused = { ...current.pausedByItem };

      // Case 1: no item passed (start/resume current session or start free focus)
      if (!item) {
        if (prev.status === 'running') {
          return;
        }
        if (prev.status === 'paused' && prev.remainingSec > 0) {
          const endAt = now + prev.remainingSec * 1000;
          completedEndAtRef.current = null;
          if (prev.itemType && prev.itemId) {
            delete nextPaused[makeFocusItemKey(prev.itemType, prev.itemId)];
          }
          setPendingTarget(null);
          commitState({
            ...current,
            pausedByItem: nextPaused,
            session: {
              ...prev,
              status: 'running',
              startedAt: now,
              endAt,
            },
          });
          try {
            soundEngine?.playClick?.();
          } catch {}
          return;
        }

        const durationSec =
          minutes !== undefined
            ? clampFocusMinutes(minutes) * 60
            : prev.durationSec > 0
            ? prev.durationSec
            : getConfiguredDurationSec(prev.mode, current.settings);
        const endAt = now + durationSec * 1000;
        completedEndAtRef.current = null;
        setPendingTarget(null);
        commitState({
          ...current,
          pausedByItem: nextPaused,
          session: {
            itemType: null,
            itemId: null,
            title: '',
            mode: prev.mode,
            status: 'running',
            durationSec,
            remainingSec: durationSec,
            startedAt: now,
            endAt,
            elapsedSec: 0,
          },
        });
        try {
          soundEngine?.playClick?.();
        } catch {}
        return;
      }

      // Case 2: same item as currently loaded
      const isSameItem = prev.itemType === item.itemType && prev.itemId === item.itemId;
      if (isSameItem) {
        if (prev.status === 'running') {
          return;
        }
        const resolvedTitle =
          item.title ||
          prev.title ||
          callbacksRef.current.resolveItemTitle?.(item.itemType, item.itemId) ||
          '';

        if (prev.status === 'paused' && prev.remainingSec > 0) {
          const endAt = now + prev.remainingSec * 1000;
          completedEndAtRef.current = null;
          delete nextPaused[makeFocusItemKey(item.itemType, item.itemId)];
          commitState({
            ...current,
            pausedByItem: nextPaused,
            session: {
              ...prev,
              title: resolvedTitle,
              status: 'running',
              startedAt: now,
              endAt,
            },
          });
          try {
            soundEngine?.playClick?.();
          } catch {}
          return;
        }

        const durationSec =
          minutes !== undefined
            ? clampFocusMinutes(minutes) * 60
            : getConfiguredDurationSec(prev.mode, current.settings);
        const endAt = now + durationSec * 1000;
        completedEndAtRef.current = null;
        commitState({
          ...current,
          pausedByItem: nextPaused,
          session: {
            itemType: item.itemType,
            itemId: item.itemId,
            title: resolvedTitle,
            mode: prev.mode,
            status: 'running',
            durationSec,
            remainingSec: durationSec,
            startedAt: now,
            endAt,
            elapsedSec: 0,
          },
        });
        try {
          soundEngine?.playClick?.();
        } catch {}
        const focusId = item.itemId || 'active';
        callbacksRef.current.onNotify?.(
          'Focus started',
          resolvedTitle || 'Focus session started.',
          'focus',
          {
            entityId: focusId,
            source: 'focus',
            payload: buildNotificationPayload({ type: 'focus', id: focusId }),
          }
        );
        return;
      }

      // Case 3: switching to a different item — pause & store previous item's progress first
      if (prev.itemType && prev.itemId && (prev.status === 'running' || prev.status === 'paused')) {
        const prevRemaining = computeRemainingSec(prev, now);
        const prevElapsed = computeElapsedSec(prev, now);
        if (prevRemaining > 0) {
          nextPaused[makeFocusItemKey(prev.itemType, prev.itemId)] = {
            mode: prev.mode,
            durationSec: prev.durationSec,
            remainingSec: prevRemaining,
            elapsedSec: prevElapsed,
          };
        }
      }

      const newKey = makeFocusItemKey(item.itemType, item.itemId);
      const saved = nextPaused[newKey];
      delete nextPaused[newKey];

      const resolvedTitle =
        item.title ||
        callbacksRef.current.resolveItemTitle?.(item.itemType, item.itemId) ||
        '';

      const useSaved = Boolean(saved && saved.remainingSec > 0);
      const nextMode: FocusMode = useSaved ? saved!.mode : 'focus';
      const nextDurationSec = useSaved
        ? saved!.durationSec
        : minutes !== undefined
        ? clampFocusMinutes(minutes) * 60
        : getConfiguredDurationSec(nextMode, current.settings);
      const nextRemainingSec = useSaved ? saved!.remainingSec : nextDurationSec;
      const nextElapsedSec = useSaved ? saved!.elapsedSec : 0;
      const endAt = now + nextRemainingSec * 1000;
      completedEndAtRef.current = null;

      setPendingTarget(null);
      commitState({
        ...current,
        pausedByItem: nextPaused,
        session: {
          itemType: item.itemType,
          itemId: item.itemId,
          title: resolvedTitle,
          mode: nextMode,
          status: 'running',
          durationSec: nextDurationSec,
          remainingSec: nextRemainingSec,
          startedAt: now,
          endAt,
          elapsedSec: nextElapsedSec,
        },
      });
      try {
        soundEngine?.playClick?.();
      } catch {}
      const focusId = item.itemId || 'active';
      callbacksRef.current.onNotify?.(
        'Focus started',
        resolvedTitle || 'Focus session started.',
        'focus',
        {
          entityId: focusId,
          source: 'focus',
          payload: buildNotificationPayload({ type: 'focus', id: focusId }),
        }
      );
    },
    [commitState]
  );

  const pause = useCallback(() => {
    const current = stateRef.current;
    const prev = current.session;
    if (prev.status !== 'running') {
      return;
    }
    const now = Date.now();
    const remainingSec = computeRemainingSec(prev, now);
    const elapsedSec = computeElapsedSec(prev, now);
    const nextPaused = { ...current.pausedByItem };
    if (prev.itemType && prev.itemId && remainingSec > 0) {
      nextPaused[makeFocusItemKey(prev.itemType, prev.itemId)] = {
        mode: prev.mode,
        durationSec: prev.durationSec,
        remainingSec,
        elapsedSec,
      };
    }
    completedEndAtRef.current = null;
    commitState({
      ...current,
      pausedByItem: nextPaused,
      session: {
        ...prev,
        status: 'paused',
        remainingSec,
        endAt: null,
        startedAt: null,
        elapsedSec,
      },
    });
  }, [commitState]);

  const resume = useCallback(() => {
    const current = stateRef.current;
    const prev = current.session;
    if (prev.status !== 'paused' || prev.remainingSec <= 0) {
      return;
    }
    const now = Date.now();
    const nextPaused = { ...current.pausedByItem };
    if (prev.itemType && prev.itemId) {
      delete nextPaused[makeFocusItemKey(prev.itemType, prev.itemId)];
    }
    completedEndAtRef.current = null;
    commitState({
      ...current,
      pausedByItem: nextPaused,
      session: {
        ...prev,
        status: 'running',
        startedAt: now,
        endAt: now + prev.remainingSec * 1000,
      },
    });
    try {
      soundEngine?.playClick?.();
    } catch {}
  }, [commitState]);

  const reset = useCallback(
    (options?: { restart?: boolean; clearItem?: boolean }) => {
      const current = stateRef.current;
      const prev = current.session;
      const nextPaused = { ...current.pausedByItem };
      if (prev.itemType && prev.itemId) {
        delete nextPaused[makeFocusItemKey(prev.itemType, prev.itemId)];
      }
      const durationSec = getConfiguredDurationSec(prev.mode, current.settings);
      const keepItem = !options?.clearItem;
      const willRun = options?.restart === true;
      const now = Date.now();
      completedEndAtRef.current = null;

      commitState({
        ...current,
        pausedByItem: nextPaused,
        session: {
          itemType: keepItem ? prev.itemType : null,
          itemId: keepItem ? prev.itemId : null,
          title: keepItem ? prev.title : '',
          mode: prev.mode,
          status: willRun ? 'running' : 'idle',
          durationSec,
          remainingSec: durationSec,
          endAt: willRun ? now + durationSec * 1000 : null,
          startedAt: willRun ? now : null,
          elapsedSec: 0,
        },
      });
      try {
        soundEngine?.playClick?.();
      } catch {}
    },
    [commitState]
  );

  const switchMode = useCallback(
    (mode: FocusMode) => {
      const current = stateRef.current;
      const prev = current.session;
      const durationSec = getConfiguredDurationSec(mode, current.settings);
      completedEndAtRef.current = null;
      commitState({
        ...current,
        session: {
          ...prev,
          mode,
          status: 'idle',
          durationSec,
          remainingSec: durationSec,
          endAt: null,
          startedAt: null,
          elapsedSec: 0,
        },
      });
    },
    [commitState]
  );

  const setDuration = useCallback(
    (minutes: number, mode?: FocusMode) => {
      const current = stateRef.current;
      const prev = current.session;
      const isPausedAtFull =
        prev.status === 'paused' && prev.remainingSec === prev.durationSec;
      const targetMode: FocusMode = mode ?? prev.mode;
      const canEditActiveSession =
        targetMode === prev.mode && (prev.status === 'idle' || isPausedAtFull);

      if (targetMode === prev.mode && !canEditActiveSession) {
        return;
      }

      const clampedMinutes = clampFocusMinutes(minutes);
      const durationSec = clampedMinutes * 60;
      const nextSettings: FocusSessionSettings =
        targetMode === 'break'
          ? { ...current.settings, breakMinutes: clampedMinutes }
          : { ...current.settings, focusMinutes: clampedMinutes };

      commitState({
        ...current,
        settings: nextSettings,
        session: canEditActiveSession
          ? {
              ...prev,
              durationSec,
              remainingSec: durationSec,
            }
          : prev,
      });
    },
    [commitState]
  );

  const finish = useCallback(() => {
    const current = stateRef.current;
    const s = current.session;
    completedEndAtRef.current = s.endAt;
    completeSessionOnce(s, {
      playSound: true,
      notify: true,
      useElapsed: true,
    });
  }, [completeSessionOnce]);

  const stopInternal = useCallback(
    (target?: FocusItemRef, silent?: boolean) => {
      const current = stateRef.current;
      const prev = current.session;
      const nextPaused = { ...current.pausedByItem };

      if (target) {
        const key = makeFocusItemKey(target.itemType, target.itemId);
        const hadStored = Object.prototype.hasOwnProperty.call(nextPaused, key);
        delete nextPaused[key];
        const isActive = prev.itemType === target.itemType && prev.itemId === target.itemId;
        if (!isActive && !hadStored) {
          return;
        }
        if (isActive) {
          completedEndAtRef.current = null;
          commitState({
            ...current,
            pausedByItem: nextPaused,
            session: createIdleSession(prev.mode, current.settings),
          });
        } else {
          commitState({
            ...current,
            pausedByItem: nextPaused,
          });
        }
      } else {
        if (prev.itemType && prev.itemId) {
          delete nextPaused[makeFocusItemKey(prev.itemType, prev.itemId)];
        }
        completedEndAtRef.current = null;
        commitState({
          ...current,
          pausedByItem: nextPaused,
          session: createIdleSession(prev.mode, current.settings),
        });
      }

      if (!silent) {
        try {
          soundEngine?.playClick?.();
        } catch {}
      }
    },
    [commitState]
  );

  const stop = useCallback(
    (target?: FocusItemRef) => {
      stopInternal(target, false);
    },
    [stopInternal]
  );

  const stopForItem = useCallback(
    (itemType: Exclude<FocusItemType, null>, itemId: string) => {
      setPendingTarget(prev =>
        prev && prev.itemType === itemType && prev.itemId === itemId ? null : prev
      );
      stopInternal({ itemType, itemId }, true);
    },
    [stopInternal]
  );

  const openFocus = useCallback(
    (itemType?: FocusItemType, itemId?: string | null, title?: string) => {
      const current = stateRef.current.session;
      if (itemType && itemId) {
        const isSameActive = current.itemType === itemType && current.itemId === itemId;
        if (isSameActive) {
          setPendingTarget(null);
        } else {
          const resolvedTitle =
            title ||
            callbacksRef.current.resolveItemTitle?.(itemType, itemId) ||
            '';
          setPendingTarget({ itemType, itemId, title: resolvedTitle });
        }
      } else {
        setPendingTarget(null);
      }
      callbacksRef.current.onOpenFocus?.();
    },
    []
  );

  const selectFocusTarget = useCallback((target: FocusTargetRef | null) => {
    const current = stateRef.current.session;
    if (!target || !target.itemType || !target.itemId) {
      if (current.status === 'running' && (current.itemType || current.itemId)) {
        setPendingTarget({ itemType: null, itemId: null, title: 'Free focus' });
      } else {
        setPendingTarget(null);
        if (current.itemType !== null || current.itemId !== null) {
          commitState({
            ...stateRef.current,
            session: {
              ...current,
              itemType: null,
              itemId: null,
              title: '',
            },
          });
        }
      }
      return;
    }
    if (current.itemType === target.itemType && current.itemId === target.itemId) {
      setPendingTarget(null);
      return;
    }
    const resolvedTitle =
      target.title ||
      callbacksRef.current.resolveItemTitle?.(target.itemType, target.itemId) ||
      '';
    setPendingTarget({
      itemType: target.itemType,
      itemId: target.itemId,
      title: resolvedTitle,
    });
  }, [commitState]);

  const clearPendingFocusTarget = useCallback(() => {
    setPendingTarget(null);
  }, []);

  const setItem = useCallback(
    (item: FocusItemRef | null) => {
      if (!item) {
        const current = stateRef.current;
        commitState({
          ...current,
          session: {
            ...current.session,
            itemType: null,
            itemId: null,
            title: '',
          },
        });
        return;
      }
      const prev = stateRef.current.session;
      if (prev.itemType === item.itemType && prev.itemId === item.itemId) {
        return;
      }
      start(item);
    },
    [commitState, start]
  );

  const getRemainingForItem = useCallback(
    (itemType: Exclude<FocusItemType, null>, itemId: string): number | null => {
      const current = stateRef.current;
      const prev = current.session;
      if (prev.itemType === itemType && prev.itemId === itemId) {
        return computeRemainingSec(prev, Date.now());
      }
      const saved = current.pausedByItem[makeFocusItemKey(itemType, itemId)];
      return saved ? saved.remainingSec : null;
    },
    []
  );

  const liveSession = useMemo<FocusSession>(() => {
    if (state.session.status === 'running' && state.session.endAt !== null) {
      return {
        ...state.session,
        remainingSec: computeRemainingSec(state.session, Date.now()),
      };
    }
    return state.session;
  }, [state.session, tick]);

  return useMemo<FocusSessionContextType>(
    () => ({
      session: liveSession,
      pausedByItem: state.pausedByItem,
      settings: state.settings,
      pendingTarget,
      openFocus,
      selectFocusTarget,
      clearPendingFocusTarget,
      start,
      pause,
      resume,
      reset,
      switchMode,
      setDuration,
      finish,
      stop,
      stopForItem,
      setItem,
      getRemainingForItem,
    }),
    [
      liveSession,
      state.pausedByItem,
      state.settings,
      pendingTarget,
      openFocus,
      selectFocusTarget,
      clearPendingFocusTarget,
      start,
      pause,
      resume,
      reset,
      switchMode,
      setDuration,
      finish,
      stop,
      stopForItem,
      setItem,
      getRemainingForItem,
    ]
  );
}

export const FocusSessionContext = createContext<FocusSessionContextType | undefined>(
  undefined
);

export interface FocusSessionProviderProps extends FocusSessionCallbacks {
  children: ReactNode;
}

export const FocusSessionProvider: React.FC<FocusSessionProviderProps> = ({
  children,
  onIncrementTaskPomodoro,
  onAddLog,
  onNotify,
  resolveItemTitle,
}) => {
  const store = useFocusSessionStore({
    onIncrementTaskPomodoro,
    onAddLog,
    onNotify,
    resolveItemTitle,
  });

  return (
    <FocusSessionContext.Provider value={store}>
      {children}
    </FocusSessionContext.Provider>
  );
};

export const useFocusSession = (): FocusSessionContextType => {
  const context = useContext(FocusSessionContext);
  if (!context) {
    throw new Error('useFocusSession must be used within a FocusSessionProvider');
  }
  return context;
};
