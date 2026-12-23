export const FOCUS_UI_CONSTANTS = {
  SIDEBAR_ROW_HEIGHT: 48,
  SIDEBAR_ROW_RADIUS: 16,
  SIDEBAR_RING_DIAMETER: 28,
  SIDEBAR_RING_RADIUS: 12,
  SIDEBAR_RING_STROKE: 4,
  SIDEBAR_PRESET_WIDTH: 42,
  SIDEBAR_PRESET_HEIGHT: 28,
  PILL_HEIGHT: 48,
  PILL_RADIUS: 24,
  PILL_MAX_WIDTH: 320,
  PILL_VIEWPORT_MARGIN: 24,
  PILL_POS_STORAGE_KEY: 'jivanos_focus_pill_pos',
  FOCUS_PAGE_MAX_WIDTH: 420,
  FOCUS_PAGE_PADDING: 20,
  FOCUS_TOGGLE_WIDTH: 160,
  FOCUS_TOGGLE_HEIGHT: 28,
  FOCUS_RING_DIAMETER: 128,
  FOCUS_RING_RADIUS: 64,
  FOCUS_RING_STROKE: 10,
  FOCUS_CONTROL_ROW_HEIGHT: 28,
  FOCUS_PRIMARY_BTN_WIDTH: 200,
  FOCUS_PRIMARY_BTN_HEIGHT: 44,
  FOCUS_ACTION_BTN_SIZE: 44,
  FOCUS_PRESETS_WORK: [15, 25, 45, 60] as const,
  FOCUS_PRESETS_BREAK: [5, 10, 15, 20] as const,
  MIN_HIT_TARGET_PX: 40,
} as const;

export const FOCUS_UI_SAMPLE_TASK_A = {
  id: 'task_n12_a',
  title: 'Write product specification',
} as const;

export const FOCUS_UI_SAMPLE_TASK_B = {
  id: 'task_n12_b',
  title: 'Prepare design review deck',
} as const;

export const FOCUS_UI_SAMPLE_HABIT = {
  id: 'habit_n12_a',
  name: 'Evening breathwork',
  timerMinutes: 12,
} as const;

export const FOCUS_UI_SAMPLE_GOAL = {
  id: 'goal_n12_a',
  title: 'Ship JivanOS v2',
} as const;
