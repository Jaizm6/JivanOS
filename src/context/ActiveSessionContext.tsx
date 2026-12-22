import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import {
  DEFAULT_FOCUS_MINUTES,
  FocusSessionContext,
} from './FocusSessionContext';

export type ActiveSessionType = 'task' | 'habit' | null;
export type ActiveTimerMode = 'focus' | 'stopwatch' | null;

export interface ActiveSessionState {
  activeId: string | null;
  type: ActiveSessionType;
  title: string;
  timerMode: ActiveTimerMode;
  isRunning: boolean;
  timeRemaining: number; // For focus (seconds)
  timeElapsed: number; // For stopwatch (seconds)
  initialDuration: number;
}

interface ActiveSessionContextType {
  session: ActiveSessionState;
  sessions: ActiveSessionState[];
  activeSessionIndex: number;
  setActiveSessionIndex: (index: number) => void;
  isPiPVisible: boolean;
  setPiPVisible: (visible: boolean) => void;
  startSession: (
    id: string,
    type: ActiveSessionType,
    title: string,
    timerMode: ActiveTimerMode,
    duration?: number
  ) => void;
  pauseSession: (targetId?: string) => void;
  resumeSession: (targetId?: string) => void;
  stopSession: (targetId?: string) => void;
  updateTime: (updater: (prev: ActiveSessionState) => ActiveSessionState) => void;
  nextSession: () => void;
  prevSession: () => void;
}

const ActiveSessionContext = createContext<ActiveSessionContextType | undefined>(undefined);

const defaultEmptySession: ActiveSessionState = {
  activeId: null,
  type: null,
  title: '',
  timerMode: null,
  isRunning: false,
  timeRemaining: DEFAULT_FOCUS_MINUTES * 60,
  timeElapsed: 0,
  initialDuration: DEFAULT_FOCUS_MINUTES * 60,
};

// TODO(N+12): remove — compatibility wrapper over FocusSessionContext
export const ActiveSessionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const focus = useContext(FocusSessionContext);
  const [pipHidden, setPipHidden] = useState(false);

  const hasActive = Boolean(
    focus && (focus.session.status === 'running' || (focus.session.itemType && focus.session.itemId))
  );

  useEffect(() => {
    if (focus?.session.status === 'running') {
      setPipHidden(false);
    }
  }, [focus?.session.status, focus?.session.itemType, focus?.session.itemId]);

  // TODO(N+12): remove — derived single-session array from FocusSessionContext
  const session = useMemo<ActiveSessionState>(() => {
    if (!focus) return defaultEmptySession;
    const s = focus.session;
    const type: ActiveSessionType =
      s.itemType === 'habit' ? 'habit' : s.itemType === 'task' ? 'task' : null;
    return {
      activeId: s.itemId,
      type,
      title: s.title || (s.mode === 'break' ? 'Break' : 'Focus Session'),
      timerMode: 'focus',
      isRunning: s.status === 'running',
      timeRemaining: s.remainingSec,
      timeElapsed: Math.round(s.elapsedSec),
      initialDuration: s.durationSec,
    };
  }, [focus]);

  // TODO(N+12): remove
  const sessions = useMemo<ActiveSessionState[]>(
    () => (hasActive ? [session] : []),
    [hasActive, session]
  );

  // TODO(N+12): remove
  const startSession = useCallback(
    (
      id: string,
      type: ActiveSessionType,
      title: string,
      _timerMode: ActiveTimerMode,
      duration?: number
    ) => {
      if (!focus) return;
      setPipHidden(false);
      const minutes =
        typeof duration === 'number' && Number.isFinite(duration)
          ? Math.round(duration / 60)
          : undefined;
      focus.start(
        {
          itemType: type === 'habit' ? 'habit' : 'task',
          itemId: id,
          title,
        },
        minutes
      );
    },
    [focus]
  );

  // TODO(N+12): remove
  const pauseSession = useCallback(
    (_targetId?: string) => {
      focus?.pause();
    },
    [focus]
  );

  // TODO(N+12): remove
  const resumeSession = useCallback(
    (_targetId?: string) => {
      focus?.resume();
    },
    [focus]
  );

  // TODO(N+12): remove
  const stopSession = useCallback(
    (targetId?: string) => {
      if (!focus) return;
      if (targetId && focus.session.itemId === targetId && focus.session.itemType) {
        focus.stop({ itemType: focus.session.itemType, itemId: targetId });
      } else {
        focus.stop();
      }
      setPipHidden(true);
    },
    [focus]
  );

  // TODO(N+12): remove
  const updateTime = useCallback((_updater: (prev: ActiveSessionState) => ActiveSessionState) => {
    // Timestamp-driven ticking lives exclusively in FocusSessionContext.
  }, []);

  // TODO(N+12): remove
  const setActiveSessionIndex = useCallback((_index: number) => {}, []);

  // TODO(N+12): remove
  const nextSession = useCallback(() => {}, []);

  // TODO(N+12): remove
  const prevSession = useCallback(() => {}, []);

  // TODO(N+12): remove
  const setPiPVisible = useCallback((visible: boolean) => {
    setPipHidden(!visible);
  }, []);

  const contextValue = useMemo<ActiveSessionContextType>(
    () => ({
      session,
      sessions,
      activeSessionIndex: 0,
      setActiveSessionIndex,
      isPiPVisible: hasActive && !pipHidden,
      setPiPVisible,
      startSession,
      pauseSession,
      resumeSession,
      stopSession,
      updateTime,
      nextSession,
      prevSession,
    }),
    [
      session,
      sessions,
      hasActive,
      pipHidden,
      setActiveSessionIndex,
      setPiPVisible,
      startSession,
      pauseSession,
      resumeSession,
      stopSession,
      updateTime,
      nextSession,
      prevSession,
    ]
  );

  return (
    <ActiveSessionContext.Provider value={contextValue}>
      {children}
    </ActiveSessionContext.Provider>
  );
};

// TODO(N+12): remove
export const useActiveSession = () => {
  const context = useContext(ActiveSessionContext);
  if (!context) {
    throw new Error('useActiveSession must be used within an ActiveSessionProvider');
  }
  return context;
};
