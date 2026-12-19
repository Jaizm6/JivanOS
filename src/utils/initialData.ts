import {
  AppLockConfig,
  DashboardWidgetConfig,
  HydrationState,
  ListGroup,
  TodoList,
  UserProfile,
} from '../types';

export const DEFAULT_AVATAR_PHOTO = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23059669"/><stop offset="50%" stop-color="%2310b981"/><stop offset="100%" stop-color="%23047857"/></linearGradient><linearGradient id="face" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23fed7aa"/><stop offset="100%" stop-color="%23fbb05b"/></linearGradient></defs><circle cx="64" cy="64" r="64" fill="url(%23bg)"/><circle cx="64" cy="50" r="23" fill="url(%23face)"/><path d="M44 42 C46 29 54 23 64 23 C74 23 82 29 84 42 C82 34 75 30 64 30 C53 30 46 34 44 42 Z" fill="%231e293b"/><circle cx="56" cy="49" r="2.8" fill="%231e293b"/><circle cx="72" cy="49" r="2.8" fill="%231e293b"/><path d="M58 59 Q64 64 70 59" stroke="%23b45309" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M30 110 C34 85 49 78 64 78 C79 78 94 85 98 110 Z" fill="%23ffffff" fill-opacity="0.95"/></svg>`;

export const initialProfile: UserProfile = {
  id: 'usr_guest',
  identifier: '',
  name: 'Guest',
  nickname: '',
  dateOfBirth: '',
  heightCm: undefined,
  weightKg: undefined,
  gender: 'unspecified',
  preferredCurrency: 'INR',
  avatarPhoto: '',
  bio: '',
  type: 'email',
  twoFactorEnabled: false,
  isPasscodeProtected: false,
  lastSyncedAt: '',
  updatedAt: '',
};

export const initialAppLock: AppLockConfig = {
  isEnabled: false,
  lockType: 'passcode',
  passcode: '',
  biometricAvailable: false,
  biometricEnabled: false,
  autoLockDelayMinutes: 5,
  isLocked: false,
};

export const defaultWidgets: DashboardWidgetConfig[] = [
  { id: 'sync_status', title: 'Cloud & Device Sync Status', enabled: true, order: 0, size: 'full' },
  { id: 'daily_summary', title: 'Daily Overview', enabled: true, order: 1, size: 'full' },
  { id: 'habit_streaks', title: 'HabitTick Daily Streaks', enabled: true, order: 2, size: 'medium' },
  { id: 'meds_today', title: "Today's Medication Schedule", enabled: true, order: 3, size: 'medium' },
  { id: 'upcoming_bills', title: 'Upcoming Bills & Dues', enabled: true, order: 4, size: 'small' },
  { id: 'urgent_tasks', title: 'Priority Tasks (Todoist Mode)', enabled: true, order: 5, size: 'medium' },
  { id: 'active_goals', title: 'Active Goals & Milestones', enabled: true, order: 6, size: 'small' },
  { id: 'hydration', title: 'Hydration Tracker', enabled: true, order: 7, size: 'small' },
  { id: 'focus_timer', title: 'Super Productivity Focus Timer', enabled: true, order: 8, size: 'small' },
  { id: 'analytics_snapshot', title: 'Weekly Health & Task Velocity', enabled: true, order: 9, size: 'full' },
  { id: 'quote_stats', title: 'Wisdom Library Stats', enabled: true, order: 10, size: 'small' },
];

export const SEED_BASELINE_ISO = '2026-01-01T00:00:00.000Z';

export const initialListGroups: ListGroup[] = [
  { id: 'group_work', name: 'Work', order: 1 },
  { id: 'group_personal', name: 'Personal & Home', order: 2 },
  { id: 'group_health', name: 'Health & Sports', order: 3 },
  { id: 'group_travel', name: 'Traveling & Leisure', order: 4 },
  { id: 'group_backlog', name: 'Backlog & Someday', order: 5 },
];

export const initialTodoLists: TodoList[] = [
  {
    id: 'list_inbox',
    name: 'Inbox (GTD)',
    groupId: 'group_personal',
    color: '#3b82f6',
    icon: '📥',
    isDefaultInbox: true,
    order: 0,
  },
  {
    id: 'list_work',
    name: 'Work Tasks',
    groupId: 'group_work',
    color: '#6366f1',
    icon: '💼',
    order: 1,
  },
  {
    id: 'list_business',
    name: 'Business Strategy',
    groupId: 'group_work',
    color: '#8b5cf6',
    icon: '📈',
    order: 2,
  },
  {
    id: 'list_research',
    name: 'Research & Tech',
    groupId: 'group_work',
    color: '#06b6d4',
    icon: '🔬',
    order: 3,
  },
  {
    id: 'list_home',
    name: 'Home & Errands',
    groupId: 'group_personal',
    color: '#f59e0b',
    icon: '🏡',
    order: 4,
  },
  {
    id: 'list_shopping',
    name: 'Shopping List',
    groupId: 'group_personal',
    color: '#10b981',
    icon: '🛒',
    order: 5,
  },
  {
    id: 'list_bills',
    name: 'Bills & Subscriptions',
    groupId: 'group_personal',
    color: '#14b8a6',
    icon: '💳',
    order: 6,
  },
  {
    id: 'list_gym',
    name: 'Gym & Fitness',
    groupId: 'group_health',
    color: '#f43f5e',
    icon: '🏋️',
    order: 7,
  },
  {
    id: 'list_sports',
    name: 'Sports & Outdoor',
    groupId: 'group_health',
    color: '#84cc16',
    icon: '⚽',
    order: 8,
  },
  {
    id: 'list_places',
    name: 'Places to Visit',
    groupId: 'group_travel',
    color: '#0ea5e9',
    icon: '🗺️',
    order: 9,
  },
  {
    id: 'list_travel_prep',
    name: 'Travel Preparation',
    groupId: 'group_travel',
    color: '#ec4899',
    icon: '✈️',
    order: 10,
  },
  {
    id: 'list_someday',
    name: 'Someday / Maybe',
    groupId: 'group_backlog',
    color: '#64748b',
    icon: '💭',
    excludeFromAll: true,
    order: 11,
  },
];

export const initialHydration: HydrationState = {
  targetMl: 3000,
  preferredUnit: 'ml',
  todayLogs: [],
  reminderIntervalHours: 2,
  reminderEnabled: true,
  adaptiveRemindersEnabled: true,
};
