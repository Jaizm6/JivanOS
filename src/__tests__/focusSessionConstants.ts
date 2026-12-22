export const FROZEN_BASE_TIME = new Date('2026-12-22T10:00:00.000Z').getTime();

export const EXPECTED_DEFAULT_FOCUS_MINUTES = 25;
export const EXPECTED_DEFAULT_BREAK_MINUTES = 5;
export const EXPECTED_MIN_MINUTES = 1;
export const EXPECTED_MAX_MINUTES = 180;
export const EXPECTED_DEBOUNCE_MS = 1500;

export const FOCUS_STORAGE_KEY = 'jivanos_focus_session';
export const POMODORO_LOGS_STORAGE_KEY = 'jivanos_state_v1_pomodoro_logs';
export const TASK_TIMERS_STORAGE_KEY = 'jivanos_state_v1_task_timers';
export const LEGACY_ACTIVE_SESSIONS_KEY = 'jivanos_active_sessions';
export const LEGACY_ACTIVE_SESSION_KEY = 'jivanos_active_session';

export const SAMPLE_TASK_A = {
  id: 'focus_task_a',
  title: 'Write architecture spec',
};

export const SAMPLE_TASK_B = {
  id: 'focus_task_b',
  title: 'Review pull requests',
};

export const SAMPLE_HABIT = {
  id: 'focus_habit_1',
  name: 'Morning Meditation',
};

export const SAMPLE_GOAL = {
  id: 'focus_goal_1',
  title: 'Launch beta release',
};
