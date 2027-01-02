import React, { createContext, useContext, useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef, useSyncExternalStore, ReactNode } from 'react';
import {
  clearStorageWriteFailure,
  isKeyWriteBlocked,
  reportStorageWriteFailure,
} from '../utils/appSafety';
import { centralScheduler } from '../utils/centralScheduler';
import { closingRegistry } from '../ui/closingRegistry';
import { recordDevSaveMetric } from '../utils/devPerfMetrics';
import { loadSessionSnapshot, saveSessionSnapshot, scheduleIdleTask } from '../utils/sessionRestore';
import {
  WRITE_BEHIND_DEBOUNCE_MS,
  WRITE_BEHIND_MAX_WAIT_MS,
  checkRemoteRevisionConflict,
  extractDataKeyFromRevisionKey,
  isRevisionKey,
  mergeCollectionById,
  readStoredRevision,
  writeStoredRevision,
} from '../utils/writeBehindPersistence';
import {
  AccentTone,
  ActionableItem,
  ActiveTab,
  AIMessage,
  AlarmHistoryItem,
  AppLockConfig,
  AppLogoId,
  AppNotification,
  AppTag,
  AppTheme,
  Bill,
  CheckinMap,
  CheckinScale,
  CheckinSettings,
  DailyCheckin,
  DashboardWidgetConfig,
  DoseLog,
  EisenhowerQuadrant,
  Goal,
  Habit,
  HabitStep,
  HydrationState,
  InboxItem,
  JoplinSyncSettings,
  ListGroup,
  Medication,
  OpenSourceCloudConfig,
  PomodoroSession,
  Priority,
  Routine,
  RoutineItem,
  ScheduleItem,
  SyncDriveConfig,
  SyncDriveId,
  TaskItem,
  TaskStatus,
  ThemeStyle,
  TodoList,
  TrashBinItem,
  TrashItemType,
  UserProfile,
  WaterEntriesMap,
  WaterSettings,
  WorkflowStage,
} from '../types';
import {
  canEditCheckinDate,
  CHECKIN_SETTINGS_STORAGE_KEY,
  CHECKINS_STORAGE_KEY,
  DEFAULT_CHECKIN_SETTINGS,
  DEFAULT_WATER_SETTINGS,
  getLocalDateKey,
  msUntilNextLocalMidnight,
  sanitizeCheckinNote,
  sanitizeCheckinSettings,
  sanitizeCheckins,
  sanitizeScaleValue,
  sanitizeSleepHours,
  sanitizeWaterEntries,
  sanitizeWaterSettings,
  WATER_ENTRIES_STORAGE_KEY,
  WATER_SETTINGS_STORAGE_KEY,
} from '../utils/healthPack';
import {
  DEFAULT_QUOTE_CATEGORIES,
  getLoadedCuratedQuotes,
  isCuratedQuotesLoaded,
  loadCuratedQuotes,
  QuoteCategory,
  QuoteItem,
} from '../data/quotes';
import {
  applyQuoteSyncData,
  buildQuotesFromStorage,
  buildQuoteSyncData,
  canonicalizeQuoteSyncData,
  ensureQuoteMetaMigrated,
  isProhibitedQuote,
  loadQuoteMeta,
  loadStoredQuoteCategories,
  mergeQuoteSyncData,
  QUOTE_DELETED_KEY,
  QUOTE_EDITED_KEY,
  QUOTE_FAVORITES_KEY,
  readDeletedQuoteIdsFromStorage,
  saveQuoteMeta,
  saveStoredQuoteCategories,
} from '../utils/quoteSync';
import {
  BackStackSnapshot,
  consumeBackHandler,
  getBackStackSnapshot,
  subscribeBackStack,
} from '../utils/backNavigation';
import { contentHashSync, loadQuoteWasm } from '../utils/quoteWasm';
import { isCustomQuote } from '../utils/quoteText';
import { triggerMojsBurst } from '../utils/visualEffects';
import { EXTRA_PALETTE_KEYS } from '../components/quotes/quoteColors';
import {
  defaultWidgets,
  initialAppLock,
  initialHydration,
  initialListGroups,
  initialProfile,
  initialTodoLists,
} from '../utils/initialData';
import {
  hydrateBillsFromStorage,
  hydrateDoseLogsFromStorage,
  hydrateGoalsFromStorage,
  hydrateHabitsFromStorage,
  hydrateHydrationFromStorage,
  hydrateInboxItemsFromStorage,
  hydrateMedicationsFromStorage,
  hydratePinnedSidebarItemIdFromStorage,
  hydrateRoutinesFromStorage,
  hydrateScheduleItemsFromStorage,
  hydrateTasksFromStorage,
} from '../utils/appHydration';
import { recordHydrationDailyTotal } from '../utils/hydrationHistory';
import {
  hasConfiguredPin,
  isRealBiometricSupported,
  mergeThrottleIntoAppLock,
  persistAppLockConfig,
  sanitizeAppLockForBackup,
  shouldLockAfterBackground,
  stripPlaintextPin,
  verifyAndMigratePin,
} from '../utils/appLockSecurity';
import { hashPin } from '../utils/crypto';
import { notificationService, ScheduledSystemReminder } from '../utils/notifications';
import { soundEngine } from '../utils/audio';
import { haptics } from '../utils/haptics';
import { isScheduleItemOnDate } from '../utils/scheduleRecurrence';
import { formatLocalDateStr, generateUpcomingReminders } from '../utils/reminderScheduler';
import { isHabitScheduledForDate, isRoutineItemDueOnDate } from '../utils/habitSchedule';
import {
  isMedicationActiveOnDate,
  isMedicationDueOnDate,
  isMedicationRegularFrequencyDueOnDate,
} from '../utils/medicationSchedule';
import {
  collectMissedRemindersLast12Hours,
  findPastDueRecurringTasks,
  loadShownMissedReminderIds,
  persistShownMissedReminderIds,
} from '../utils/missedReminders';
import {
  autoSync as scheduleGoogleDriveAutoSync,
  backupToDrive,
  cachePayloadForBackgroundSync,
  getConnectedDriveAccount,
  getStoredDriveSyncMeta,
  silentReAuthGoogleDrive,
} from '../utils/googleDriveSync';
import {
  autoSync as scheduleDropboxAutoSync,
  backupToDropbox,
  cacheDropboxPayloadForBackgroundSync,
  connectDropbox,
  getStoredDropboxSyncMeta,
  silentReAuthDropbox,
} from '../utils/dropboxSync';
import { calculateHabitStreak, formatLocalDate } from '../utils/date';
import {
  NOTIFICATION_ACTION_EVENT,
  NOTIFICATION_OPEN_EVENT,
  NotificationPayloadV1,
  NotificationRouteTarget,
  buildNotificationPayload,
  buildNotificationTapKey,
  createDeepLinkDetail,
  hasDirtyForms,
  parseDeepLinkUrl,
  parseNotificationPayload,
  publishDeepLinkDetail,
  resolveNotificationTarget,
  shouldHandleNotificationTap,
} from '../utils/notificationDeepLink';
import {
  EXTERNAL_CREATE_SETTLED_EVENT,
  isExternalCreateActive,
} from '../utils/externalCreateUrl';
import {
  applyChecklistTick,
  buildChecklistNotificationContent,
  buildChecklistSnapshotKey,
  checkStaleChecklistAction,
  getPlatformMaxActions,
  isChecklistActionName,
  resolveItemChecklist,
} from '../utils/notificationChecklist';
import {
  deleteChecklistSnapshot,
  flushChecklistOutbox,
  getChecklistSnapshot,
  hasAppliedChecklistOp,
  markChecklistOpApplied,
  saveChecklistSnapshot,
} from '../utils/notificationChecklistOutbox';
import {
  NATIVE_CHECKLIST_ACTION_EVENT,
  drainNativeOutboxSorted,
  getCombinedAppliedOpIds,
  getNotificationChecklistBridge,
  validateNativeOutboxEntry,
  type NativeChecklistOutboxEntry,
} from '../utils/notificationChecklistBridge';
import {
  applyAppLogoFavicon,
  getSavedAppLogo,
  isValidAppLogoId,
  setSavedAppLogo,
} from '../utils/appLogos';
import { AppLogoProvider } from '../components/common/JivanLogo';
import {
  GoogleProfileUser,
  clearInMemoryGDriveToken,
  connectGoogleDriveWithGIS,
  getInMemoryGDriveToken,
  getInMemoryGoogleProfileUser,
  isTauriDesktop,
  setInMemoryGDriveToken,
  signInWithGoogleProfileGIS,
  signOutGoogleProfileGIS,
  silentReAuthGoogleProfileTauri,
} from '../lib/googleAuth';
import {
  DEFAULT_JOPLIN_SYNC_SETTINGS,
  normalizeJoplinPrimaryTarget,
  mergeSyncPayloads,
  executeDriveSync,
  pickLocalSyncDirectory,
  testDriveConnection,
  fetchServerOAuthDefaults,
} from '../utils/joplinSyncEngine';
import {
  exportLocalBackup,
  listLocalSnapshots,
  saveRotatingAutoSnapshot,
  validateBackupPayload,
} from '../utils/localBackupEngine';
import { showAndroidToast } from '../components/common/AndroidToast';
import { setActiveSyncPassphrase } from '../utils/googleDriveSync';

import {
  FocusSessionContext,
  useFocusSessionStore,
} from './FocusSessionContext';

export interface AppContextType {
  theme: AppTheme;
  setTheme: (t: AppTheme) => void;
  themeStyle: ThemeStyle;
  setThemeStyle: (s: ThemeStyle) => void;
  accentTone: AccentTone;
  setAccentTone: (tone: AccentTone) => void;
  appLogo: AppLogoId;
  setAppLogo: (logo: AppLogoId) => void;
  activeTab: ActiveTab;
  setActiveTab: (t: ActiveTab) => void;
  tabHistory: ActiveTab[];
  canGoBack: boolean;
  showNavbarBackButton: boolean;
  goBack: () => boolean;
  navigationDirection: 'forward' | 'back';
  selectedDate: string;
  setSelectedDate: (dateStr: string) => void;

  // Inbox & Universal Capture
  inboxItems: InboxItem[];
  deletedIds: string[];
  trashBin: TrashBinItem[];
  restoreFromTrash: (binId: string) => boolean;
  permanentlyDeleteFromTrash: (binId: string) => void;
  emptyTrashBin: () => void;
  addInboxItem: (item: Omit<InboxItem, 'id' | 'createdAt'>) => void;
  updateInboxItem: (id: string, updates: Partial<InboxItem>) => void;
  deleteInboxItem: (id: string) => void;
  toggleInboxItemComplete: (id: string) => void;
  convertInboxItemToTask: (id: string, taskUpdates?: Partial<TaskItem>) => void;

  // Profile & Auth
  profile: UserProfile;
  setProfile: (p: UserProfile) => void;
  isLoggedIn: boolean;
  googleUser: GoogleProfileUser | null;
  authError: string | null;
  clearAuthError: () => void;
  loginWithGoogle: () => Promise<boolean>;
  logout: () => void;

  // Medications
  medications: Medication[];
  doseLogs: DoseLog[];
  addMedication: (med: Omit<Medication, 'id'>) => void;
  updateMedication: (med: Medication) => void;
  deleteMedication: (id: string) => void;
  deleteDoseLog: (id: string) => void;
  logDose: (medicationId: string, scheduledTime: string, status: 'taken' | 'skipped' | 'snoozed') => void;
  unlogDose: (medicationId: string, scheduledTime: string, dateStr?: string) => void;
  refillPills: (medicationId: string, quantity: number) => void;

  // Hydration & Health Pack
  currentLocalDate: string;
  hydration: HydrationState;
  waterEntries: WaterEntriesMap;
  waterSettings: WaterSettings;
  checkins: CheckinMap;
  checkinSettings: CheckinSettings;
  addWater: (amount: number, unit?: string) => void;
  addWaterGlass: (delta?: number, dateKey?: string) => void;
  undoLastWaterGlass: (dateKey?: string) => void;
  updateWaterSettings: (patch: Partial<WaterSettings>) => void;
  saveDailyCheckin: (
    dateKey: string,
    input: { mood: CheckinScale; energy: CheckinScale; sleepHours: number; note?: string }
  ) => boolean;
  updateCheckinSettings: (patch: Partial<CheckinSettings>) => void;
  deleteHydrationLog: (id: string) => void;
  setHydrationTarget: (targetMl: number, preferredUnit?: string) => void;
  setHydrationPreferredUnit: (unit: string) => void;
  setHydrationIntakePerClick: (amountMl: number) => void;
  toggleWaterReminder: (enabled: boolean, intervalHours?: number) => void;
  toggleAdaptiveWaterReminder: (enabled: boolean) => void;
  flushStorageWritesNow: () => void;
  reloadStateFromLocalStorage: () => void;
  sendAdaptiveHydrationNotification: (force?: boolean) => {
    title: string;
    message: string;
    pace: 'ahead' | 'on_track' | 'behind' | 'goal_reached';
    deficitMl: number;
    progressPct: number;
  } | null;

  // Tasks (List, Kanban Workflow, Lists & Eisenhower Matrix modes)
  tasks: TaskItem[];
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>;
  listGroups: ListGroup[];
  todoLists: TodoList[];
  selectedListId: string;
  setSelectedListId: (id: string) => void;
  addListGroup: (group: Omit<ListGroup, 'id'>) => void;
  updateListGroup: (group: ListGroup) => void;
  deleteListGroup: (id: string) => void;
  addTodoList: (list: Omit<TodoList, 'id'>) => void;
  updateTodoList: (list: TodoList) => void;
  deleteTodoList: (id: string) => void;
  addTask: (task: Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'>) => TaskItem;
  batchAddTasks: (tasks: Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'>[]) => void;
  updateTask: (task: TaskItem) => void;
  deleteTask: (id: string) => void;
  toggleTask: (id: string, options?: { skipUndoSnackbar?: boolean; skipSound?: boolean }) => void;
  toggleStarTask: (taskId: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  setTaskStatus: (taskId: string, status: TaskStatus) => void;
  setTaskQuadrant: (taskId: string, quadrant: EisenhowerQuadrant) => void;

  // Schedule & Time-Blocking
  scheduleItems: ScheduleItem[];
  setScheduleItems: React.Dispatch<React.SetStateAction<ScheduleItem[]>>;
  scheduleStartHour: number;
  setScheduleStartHour: (hour: number) => void;
  scheduleEndHour: number;
  setScheduleEndHour: (hour: number) => void;
  addEarlierScheduleHour: () => void;
  removeEarlierScheduleHour: () => void;
  addLaterScheduleHour: () => void;
  removeLaterScheduleHour: () => void;
  setScheduleTimingPreset: (preset: 'standard' | 'workday' | 'early' | 'night' | 'full' | '24h') => void;
  addScheduleItem: (item: Omit<ScheduleItem, 'id' | 'createdAt'>) => void;
  updateScheduleItem: (item: ScheduleItem) => void;
  deleteScheduleItem: (id: string) => void;
  toggleScheduleItem: (id: string) => void;
  autoScheduleTasksForDate: (date: string) => void;

  // Goals
  goals: Goal[];
  addGoal: (goal: Omit<Goal, 'id' | 'createdAt'>) => Goal;
  updateGoal: (goal: Goal) => void;
  deleteGoal: (id: string) => void;
  toggleGoalMilestone: (goalId: string, milestoneId: string) => void;
  linkTaskToGoal: (taskId: string, goalId?: string) => void;

  // Tags Repository & Management
  tags: AppTag[];
  addTag: (name: string, color?: string, description?: string) => void;
  updateTag: (oldName: string, newName: string, color?: string, description?: string) => void;
  deleteTag: (name: string) => void;

  // Central Management Hub for Goals & Tags
  isEntitiesModalOpen: boolean;
  setIsEntitiesModalOpen: (open: boolean) => void;
  entitiesModalDefaultTab: 'goals' | 'tags';
  openEntitiesModal: (tab?: 'goals' | 'tags') => void;

  // Bills & Subscriptions
  bills: Bill[];
  currency: string;
  currencySymbol: string;
  setCurrency: (c: string) => void;
  formatCurrency: (amount: number) => string;
  resetBillsToIndianDefaults: () => void;
  addBill: (bill: Omit<Bill, 'id' | 'paymentHistory'>) => void;
  updateBill: (bill: Bill) => void;
  deleteBill: (id: string) => void;
  markBillPaid: (id: string, amount?: number) => void;
  unmarkBillPaid: (id: string) => void;

  // Habits (HabitTick inspired)
  habits: Habit[];
  toggleHabitDay: (habitId: string, dateStr: string, options?: { skipUndoSnackbar?: boolean; skipSound?: boolean }) => void;
  addHabit: (habit: Omit<Habit, 'id' | 'currentStreak' | 'bestStreak' | 'completionHistory' | 'createdAt'>) => Habit;
  updateHabit: (habit: Habit) => void;
  deleteHabit: (id: string) => void;
  updateHabitCounter: (habitId: string, delta: number) => void;
  updateHabitSubSteps: (habitId: string, subSteps: HabitStep[], dateStr: string) => void;

  // Routines (Morning, Evening, Self-Care)
  routines: Routine[];
  toggleRoutineItem: (routineId: string, itemId: string, dateStr?: string, options?: { skipSound?: boolean }) => void;
  addRoutineItem: (routineId: string, item: Omit<RoutineItem, 'id'>) => void;
  updateRoutineItem: (routineId: string, item: RoutineItem) => void;
  deleteRoutineItem: (routineId: string, itemId: string) => void;
  addRoutine: (routine: Omit<Routine, 'id' | 'items'>) => Routine;
  updateRoutine: (routine: Routine) => void;
  deleteRoutine: (routineId: string) => void;
  reorderRoutineItems: (routineId: string, draggedId: string, targetId: string) => void;
  updateRoutineItemSubSteps: (routineId: string, itemId: string, subSteps: HabitStep[], dateStr: string) => void;

  // Quotes Repository
  quotes: QuoteItem[];
  deletedQuoteIds: string[];
  addQuote: (quote: Omit<QuoteItem, 'id'>) => void;
  addQuotes: (items: Omit<QuoteItem, 'id'>[]) => QuoteItem[];
  updateQuote: (quote: QuoteItem) => void;
  deleteQuote: (id: string) => void;
  resetQuotesToDefault: () => void;
  favoriteQuoteIds: string[];
  toggleFavoriteQuote: (id: string) => void;
  isQuoteFavorited: (id: string) => boolean;
  quoteCategories: QuoteCategory[];
  quoteCategoriesRaw: QuoteCategory[];
  addQuoteCategory: (name: string, color?: string) => QuoteCategory;
  updateQuoteCategory: (id: string, patch: { name?: string; color?: string }) => void;
  deleteQuoteCategory: (id: string) => void;
  resetQuoteCategoriesToDefault: () => void;
  getCategoryForQuote: (quote: Pick<QuoteItem, 'category'>) => QuoteCategory;

  // Task Workflow Stages (Customizable Kanban columns)
  workflowStages: WorkflowStage[];
  setWorkflowStages: React.Dispatch<React.SetStateAction<WorkflowStage[]>>;
  addWorkflowStage: (stage: Omit<WorkflowStage, 'id'> & { id?: string }) => void;
  updateWorkflowStage: (stage: WorkflowStage) => void;
  deleteWorkflowStage: (id: string) => void;

  // Pomodoro Logs & Task Pomodoro Counts
  pomodoroLogs: PomodoroSession[];
  deletePomodoroLog: (id: string) => void;
  resetPomodoroLogs: () => void;
  incrementTaskPomodoro: (taskId: string) => void;
  decrementTaskPomodoro: (taskId: string) => void;

  // E2E Encryption
  masterPassphrase: string | null;
  setMasterPassphrase: (pass: string | null) => void;

  // Full App Lock (PIN only unless a native biometric plugin is present)
  appLock: AppLockConfig;
  updateAppLock: (cfg: Partial<AppLockConfig>) => Promise<void>;
  lockAppNow: () => void;
  unlockApp: (passcode?: string) => Promise<boolean>;

  // AI Assistant Chat & Item Generation
  isAIChatOpen: boolean;
  setIsAIChatOpen: (open: boolean) => void;
  aiMessages: AIMessage[];
  isAILoading: boolean;
  sendAIMessage: (text: string) => Promise<void>;
  applyActionableItem: (action: ActionableItem) => void;
  applyMultipleActionableItems: (actions: ActionableItem[]) => void;
  clearAIChat: () => void;
  verifyAIApiKey: (
    provider: string,
    customApiKey: string,
    selectedModel: string,
    baseUrl?: string
  ) => Promise<{ success: boolean; message: string; latencyMs?: number; error?: string }>;

  // Dashboard Widgets
  widgets: DashboardWidgetConfig[];
  toggleWidget: (id: string) => void;
  reorderWidgets: (newWidgets: DashboardWidgetConfig[]) => void;
  resetWidgets: () => void;
  pinnedSidebarItemId: string;
  setPinnedSidebarItemId: (id: string) => void;

  // Notifications
  notifications: AppNotification[];
  notificationHistory: AppNotification[];
  alarmHistory: AlarmHistoryItem[];
  unreadNotificationsCount: number;
  pushNotification: (
    title: string,
    body: string,
    category: AppNotification['category'],
    options?: {
      sound?: 'pill' | 'water' | 'task' | 'alarm' | 'drop' | 'drip';
      taskId?: string;
      entityId?: string;
      scheduledTime?: string;
      occurrenceDate?: string;
      subtaskId?: string;
      payload?: NotificationPayloadV1;
      source?: AppNotification['source'];
      vibrate?: boolean;
      silent?: boolean;
      skipSound?: boolean;
      notificationStyle?: import('../types').NotificationDisplayStyle;
    }
  ) => void;
  navigateFromNotification: (
    rawPayload: unknown,
    options?: {
      bypassDirtyGuard?: boolean;
      bypassDedupe?: boolean;
      closeDrawers?: boolean;
      markReadId?: string;
      clearTag?: string;
    }
  ) => boolean;
  pendingDeepLinkConfirm: { title: string; target: NotificationRouteTarget } | null;
  confirmPendingDeepLink: () => void;
  cancelPendingDeepLink: () => void;
  markNotificationRead: (id: string) => void;
  dismissNotification: (id: string) => void;
  clearAllNotifications: () => void;
  clearNotificationHistory: () => void;
  recordAlarmHistory: (item: Omit<AlarmHistoryItem, 'id' | 'triggeredAt'>) => void;
  clearAlarmHistory: () => void;

  // Sync & Cloud Backup
  syncEmail: string;
  savedSyncEmails: string[];
  setSyncEmail: (email: string) => void;
  addSyncEmail: (email: string) => void;
  removeSyncEmail: (email: string) => void;
  openSourceCloudConfig: OpenSourceCloudConfig;
  updateOpenSourceCloudConfig: (cfg: Partial<OpenSourceCloudConfig>) => void;
  joplinSyncSettings: JoplinSyncSettings;
  updateJoplinSyncSettings: (cfg: Partial<JoplinSyncSettings>) => void;
  updateDriveConfig: (driveId: SyncDriveId, cfg: Partial<SyncDriveConfig>) => void;
  syncDriveNow: (driveId?: SyncDriveId, options?: { isBackupSnapshot?: boolean }) => Promise<{ success: boolean; message: string }>;
  checkDriveConfiguration: (driveId: SyncDriveId) => Promise<{ success: boolean; message: string }>;
  pickLocalFolderForSync: () => Promise<{ success: boolean; folderName?: string; error?: string }>;
  connectDriveOAuth: (driveId: 'gdrive' | 'dropbox', clientId?: string) => Promise<{ success: boolean; error?: string }>;
  isGDriveConnected: boolean;
  setGDriveManualToken: (token: string) => void;
  disconnectGDrive: () => void;
  isOnline: boolean;
  offlinePendingQueue: any[];
  retryOfflineQueue: () => Promise<void>;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  lastSyncTime: string | null;
  syncWithCloud: () => Promise<void>;
  restoreCloudBackup: (version?: number) => Promise<boolean>;
  exportEncryptedJSON: () => string;
  downloadLocalBackupFile: () => void;
  importBackupJSON: (jsonStr: string) => boolean;
  replaceAllAppDataFromBackup: (jsonStr: string) => boolean;

  // Modals UI
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (o: boolean) => void;
  isBackupModalOpen: boolean;
  setIsBackupModalOpen: (o: boolean) => void;
  isWidgetModalOpen: boolean;
  setIsWidgetModalOpen: (o: boolean) => void;
  isNotificationDrawerOpen: boolean;
  setIsNotificationDrawerOpen: (o: boolean) => void;
  isInstallModalOpen: boolean;
  setIsInstallModalOpen: (o: boolean) => void;

  // Sidebar Layout State
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;

  // Audio Engine & Legacy Aliases
  soundEngine: typeof soundEngine;
  haptics: typeof haptics;
  lockApp: () => void;
  syncState: {
    status: 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
    lastSyncTime: string;
    pendingChanges: number;
  };
  triggerManualSync: () => Promise<void>;
  userProfile: UserProfile;
  updateUserProfile: (p: Partial<UserProfile>) => void;
  configureAppLock: (cfg: Partial<AppLockConfig>) => Promise<void>;

  // Global Undo Snackbar
  undoSnackbar: UndoSnackbarData | null;
  showUndoSnackbar: (data: Omit<UndoSnackbarData, 'id' | 'timestamp'>) => void;
  hideUndoSnackbar: () => void;
  triggerUndo: () => void;

  // Projects (derived from Goals)
  projects: { id: string; name: string; color: string; goalId?: string }[];
  addProject: (name: string, color?: string) => void;
}

export interface UndoSnackbarData {
  id: string;
  type: 'task' | 'habit' | 'schedule';
  targetId: string;
  title: string;
  subtitle?: string;
  dateStr?: string;
  timestamp: number;
  onUndo: () => void;
}

type AppActionKey =
  | 'setTheme' | 'setThemeStyle' | 'setAccentTone' | 'setAppLogo' | 'setActiveTab' | 'goBack' | 'setSelectedDate'
  | 'restoreFromTrash' | 'permanentlyDeleteFromTrash' | 'emptyTrashBin'
  | 'addInboxItem' | 'updateInboxItem' | 'deleteInboxItem' | 'toggleInboxItemComplete' | 'convertInboxItemToTask'
  | 'setProfile' | 'clearAuthError' | 'loginWithGoogle' | 'logout'
  | 'addMedication' | 'updateMedication' | 'deleteMedication' | 'deleteDoseLog' | 'logDose' | 'unlogDose' | 'refillPills'
  | 'addWater' | 'addWaterGlass' | 'undoLastWaterGlass' | 'updateWaterSettings' | 'saveDailyCheckin' | 'updateCheckinSettings'
  | 'deleteHydrationLog' | 'setHydrationTarget' | 'setHydrationPreferredUnit' | 'setHydrationIntakePerClick'
  | 'toggleWaterReminder' | 'toggleAdaptiveWaterReminder' | 'flushStorageWritesNow' | 'reloadStateFromLocalStorage'
  | 'sendAdaptiveHydrationNotification'
  | 'setTasks' | 'setSelectedListId' | 'addListGroup' | 'updateListGroup' | 'deleteListGroup'
  | 'addTodoList' | 'updateTodoList' | 'deleteTodoList'
  | 'addTask' | 'batchAddTasks' | 'updateTask' | 'deleteTask' | 'toggleTask' | 'toggleStarTask' | 'toggleSubtask' | 'setTaskStatus' | 'setTaskQuadrant'
  | 'setScheduleStartHour' | 'setScheduleEndHour' | 'addEarlierScheduleHour' | 'removeEarlierScheduleHour' | 'addLaterScheduleHour' | 'removeLaterScheduleHour' | 'setScheduleTimingPreset'
  | 'setScheduleItems' | 'addScheduleItem' | 'updateScheduleItem' | 'deleteScheduleItem' | 'toggleScheduleItem' | 'autoScheduleTasksForDate'
  | 'addGoal' | 'updateGoal' | 'deleteGoal' | 'toggleGoalMilestone' | 'linkTaskToGoal' | 'addProject'
  | 'addTag' | 'updateTag' | 'deleteTag' | 'setIsEntitiesModalOpen' | 'openEntitiesModal'
  | 'setCurrency' | 'formatCurrency' | 'resetBillsToIndianDefaults' | 'addBill' | 'updateBill' | 'deleteBill' | 'markBillPaid' | 'unmarkBillPaid'
  | 'toggleHabitDay' | 'addHabit' | 'updateHabit' | 'deleteHabit' | 'updateHabitCounter' | 'updateHabitSubSteps'
  | 'toggleRoutineItem' | 'addRoutineItem' | 'updateRoutineItem' | 'deleteRoutineItem' | 'addRoutine' | 'updateRoutine' | 'deleteRoutine' | 'reorderRoutineItems' | 'updateRoutineItemSubSteps'
  | 'addQuote' | 'addQuotes' | 'updateQuote' | 'deleteQuote' | 'resetQuotesToDefault' | 'toggleFavoriteQuote' | 'isQuoteFavorited'
  | 'addQuoteCategory' | 'updateQuoteCategory' | 'deleteQuoteCategory' | 'resetQuoteCategoriesToDefault' | 'getCategoryForQuote'
  | 'setWorkflowStages' | 'addWorkflowStage' | 'updateWorkflowStage' | 'deleteWorkflowStage'
  | 'deletePomodoroLog' | 'resetPomodoroLogs' | 'incrementTaskPomodoro' | 'decrementTaskPomodoro'
  | 'setMasterPassphrase' | 'updateAppLock' | 'lockAppNow' | 'unlockApp'
  | 'setIsAIChatOpen' | 'sendAIMessage' | 'applyActionableItem' | 'applyMultipleActionableItems' | 'clearAIChat' | 'verifyAIApiKey'
  | 'toggleWidget' | 'reorderWidgets' | 'resetWidgets' | 'setPinnedSidebarItemId'
  | 'pushNotification' | 'navigateFromNotification' | 'confirmPendingDeepLink' | 'cancelPendingDeepLink' | 'markNotificationRead' | 'dismissNotification' | 'clearAllNotifications' | 'clearNotificationHistory' | 'recordAlarmHistory' | 'clearAlarmHistory'
  | 'setSyncEmail' | 'addSyncEmail' | 'removeSyncEmail' | 'updateOpenSourceCloudConfig' | 'updateJoplinSyncSettings' | 'updateDriveConfig'
  | 'syncDriveNow' | 'checkDriveConfiguration' | 'pickLocalFolderForSync' | 'connectDriveOAuth' | 'setGDriveManualToken' | 'disconnectGDrive'
  | 'retryOfflineQueue' | 'syncWithCloud' | 'restoreCloudBackup' | 'exportEncryptedJSON' | 'downloadLocalBackupFile' | 'importBackupJSON' | 'replaceAllAppDataFromBackup'
  | 'setIsAuthModalOpen' | 'setIsBackupModalOpen' | 'setIsWidgetModalOpen' | 'setIsNotificationDrawerOpen' | 'setIsInstallModalOpen'
  | 'setIsSidebarCollapsed' | 'toggleSidebar'
  | 'soundEngine' | 'haptics' | 'lockApp' | 'triggerManualSync' | 'updateUserProfile' | 'configureAppLock'
  | 'showUndoSnackbar' | 'hideUndoSnackbar' | 'triggerUndo';

export type AppActions = Pick<AppContextType, AppActionKey>;

interface AppStore {
  getSnapshot: () => AppContextType;
  subscribe: (listener: () => void) => () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);
const AppActionsContext = createContext<AppActions | undefined>(undefined);
const AppStoreContext = createContext<AppStore | undefined>(undefined);

export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const keysA = Object.keys(recA);
  const keysB = Object.keys(recB);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(recB, key) || !Object.is(recA[key], recB[key])) {
      return false;
    }
  }
  return true;
}

const LOCAL_STORAGE_KEY = 'jivanos_state_v1';

interface IdleWorkHandle {
  id: number;
  isRic: boolean;
}

const scheduleIdleWork = (fn: () => void, timeoutMs = 1000): IdleWorkHandle => {
  if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
    const id = (window as any).requestIdleCallback(fn, { timeout: timeoutMs });
    return { id, isRic: true };
  }
  const id = setTimeout(fn, 0) as unknown as number;
  return { id, isRic: false };
};

const cancelIdleWork = (handle: IdleWorkHandle | undefined) => {
  if (!handle) return;
  if (handle.isRic && typeof window !== 'undefined' && typeof (window as any).cancelIdleCallback === 'function') {
    (window as any).cancelIdleCallback(handle.id);
  } else {
    clearTimeout(handle.id as unknown as ReturnType<typeof setTimeout>);
  }
};

export const buildReminderSyncHash = (upcoming: ScheduledSystemReminder[], dateKey: string): string => {
  if (upcoming.length === 0) return `${dateKey}|0`;
  const parts = new Array<string>(upcoming.length + 2);
  parts[0] = dateKey;
  parts[1] = String(upcoming.length);
  for (let i = 0; i < upcoming.length; i++) {
    const r = upcoming[i];
    parts[i + 2] = `${r.id}\x1f${r.entityId || ''}\x1f${r.targetTs}\x1f${r.scheduledTime || ''}\x1f${r.category}\x1f${r.isAlarm ? 1 : 0}\x1f${r.notificationStyle || ''}\x1f${r.sound || ''}\x1f${r.title}\x1f${r.body}`;
  }
  return parts.join('\x1e');
};

const initializedStorageKeys = new Set<string>();
const pendingStorageTimers: Record<string, ReturnType<typeof setTimeout>> = {};
const pendingStorageMaxWaitTimers: Record<string, ReturnType<typeof setTimeout>> = {};
const pendingStorageIdleHandles: Record<string, IdleWorkHandle> = {};
const pendingStorageValues: Record<string, unknown> = {};
const lastSerializedByKey: Record<string, string> = {};
const lastPersistedRefByKey: Record<string, unknown> = {};
const knownLocalRevisionByKey: Record<string, number> = {};

const commitStorageWrite = (key: string, value: unknown) => {
  if (isKeyWriteBlocked(key)) {
    return;
  }
  if (lastPersistedRefByKey[key] === value && key in lastSerializedByKey) {
    return;
  }
  const t0 =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  try {
    const knownRev = knownLocalRevisionByKey[key] ?? 0;
    const revCheck = checkRemoteRevisionConflict(key, knownRev);
    let valueToWrite = value;
    let nextRev = knownRev + 1;

    if (revCheck.conflict) {
      nextRev = revCheck.remoteRevision + 1;
      try {
        const remoteRaw = localStorage.getItem(key);
        if (remoteRaw) {
          const remoteParsed = JSON.parse(remoteRaw);
          if (Array.isArray(value) && Array.isArray(remoteParsed)) {
            valueToWrite = mergeCollectionById(value, remoteParsed).merged;
          }
        }
      } catch {
        // If remote cannot be parsed, keep local value rather than losing in-memory edits
      }
    }

    const serialized = JSON.stringify(valueToWrite);
    if (!revCheck.conflict && lastSerializedByKey[key] === serialized) {
      lastPersistedRefByKey[key] = value;
      return;
    }
    localStorage.setItem(key, serialized);
    writeStoredRevision(key, nextRev);
    knownLocalRevisionByKey[key] = nextRev;
    lastSerializedByKey[key] = serialized;
    lastPersistedRefByKey[key] = value;
    clearStorageWriteFailure(key);
    const elapsed =
      (typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()) - t0;
    recordDevSaveMetric(elapsed, serialized.length);
  } catch (err) {
    pendingStorageValues[key] = value;
    reportStorageWriteFailure(key, err);
  }
};

export const __resetStorageWriteCacheForTest = () => {
  for (const k of Object.keys(pendingStorageTimers)) {
    clearTimeout(pendingStorageTimers[k]);
    delete pendingStorageTimers[k];
  }
  for (const k of Object.keys(pendingStorageMaxWaitTimers)) {
    clearTimeout(pendingStorageMaxWaitTimers[k]);
    delete pendingStorageMaxWaitTimers[k];
  }
  for (const k of Object.keys(pendingStorageIdleHandles)) {
    cancelIdleWork(pendingStorageIdleHandles[k]);
    delete pendingStorageIdleHandles[k];
  }
  for (const k of Object.keys(pendingStorageValues)) delete pendingStorageValues[k];
  for (const k of Object.keys(lastSerializedByKey)) delete lastSerializedByKey[k];
  for (const k of Object.keys(lastPersistedRefByKey)) delete lastPersistedRefByKey[k];
  for (const k of Object.keys(knownLocalRevisionByKey)) delete knownLocalRevisionByKey[k];
  initializedStorageKeys.clear();
};

const clearKeyTimers = (key: string) => {
  if (pendingStorageTimers[key]) {
    clearTimeout(pendingStorageTimers[key]);
    delete pendingStorageTimers[key];
  }
  if (pendingStorageMaxWaitTimers[key]) {
    clearTimeout(pendingStorageMaxWaitTimers[key]);
    delete pendingStorageMaxWaitTimers[key];
  }
  if (pendingStorageIdleHandles[key]) {
    cancelIdleWork(pendingStorageIdleHandles[key]);
    delete pendingStorageIdleHandles[key];
  }
};

const flushSingleKey = (key: string, immediate = false) => {
  if (!immediate && closingRegistry.isAnyClosing()) {
    closingRegistry.queue(
      () => {
        flushSingleKey(key, true);
      },
      { key: `storage:${key}`, path: 'storage:flush' }
    );
    return;
  }
  clearKeyTimers(key);
  if (key in pendingStorageValues) {
    const value = pendingStorageValues[key];
    delete pendingStorageValues[key];
    commitStorageWrite(key, value);
  }
};

export const flushPendingStorageWrites = () => {
  const keys = new Set<string>([
    ...Object.keys(pendingStorageTimers),
    ...Object.keys(pendingStorageMaxWaitTimers),
    ...Object.keys(pendingStorageIdleHandles),
    ...Object.keys(pendingStorageValues),
  ]);
  for (const key of keys) {
    flushSingleKey(key, true);
  }
};

let storageFlushListenersBound = false;
const bindStorageFlushListeners = () => {
  if (storageFlushListenersBound || typeof window === 'undefined') return;
  storageFlushListenersBound = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPendingStorageWrites();
      }
    });
  }
  window.addEventListener('pagehide', flushPendingStorageWrites);
  window.addEventListener('storage', (event: StorageEvent) => {
    if (!event.key) return;
    if (isRevisionKey(event.key)) {
      const dataKey = extractDataKeyFromRevisionKey(event.key);
      if (dataKey) {
        delete lastSerializedByKey[dataKey];
        delete lastPersistedRefByKey[dataKey];
      }
      return;
    }
    if (event.key in lastSerializedByKey) {
      delete lastSerializedByKey[event.key];
      delete lastPersistedRefByKey[event.key];
    }
  });
  const capApp = (window as any)?.Capacitor?.Plugins?.App;
  if (capApp && typeof capApp.addListener === 'function') {
    try {
      const maybePromise = capApp.addListener('pause', () => {
        flushPendingStorageWrites();
      });
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {}
  }
};

export const scheduleStorageWrite = (key: string, value: unknown) => {
  // Skip redundant write on initial mount since state was just hydrated from localStorage
  if (!initializedStorageKeys.has(key)) {
    initializedStorageKeys.add(key);
    lastPersistedRefByKey[key] = value;
    knownLocalRevisionByKey[key] = readStoredRevision(key);
    return;
  }
  // Skip queuing/serialization when reference is unchanged and no write is pending
  if (!(key in pendingStorageValues) && lastPersistedRefByKey[key] === value) {
    return;
  }
  bindStorageFlushListeners();
  pendingStorageValues[key] = value;
  if (pendingStorageTimers[key]) {
    clearTimeout(pendingStorageTimers[key]);
    delete pendingStorageTimers[key];
  }
  if (pendingStorageIdleHandles[key]) {
    cancelIdleWork(pendingStorageIdleHandles[key]);
    delete pendingStorageIdleHandles[key];
  }
  // Max-wait ceiling ensures continuous typing/editing still commits within ~2s (deferred during active animations)
  if (!pendingStorageMaxWaitTimers[key]) {
    pendingStorageMaxWaitTimers[key] = setTimeout(() => {
      centralScheduler.deferDuringInteraction(() => {
        flushSingleKey(key);
      });
    }, WRITE_BEHIND_MAX_WAIT_MS);
  }
  pendingStorageTimers[key] = setTimeout(() => {
    delete pendingStorageTimers[key];
    if (!(key in pendingStorageValues)) return;
    pendingStorageIdleHandles[key] = scheduleIdleWork(() => {
      delete pendingStorageIdleHandles[key];
      if (!(key in pendingStorageValues)) return;
      centralScheduler.deferDuringInteraction(() => {
        if (closingRegistry.isAnyClosing()) {
          flushSingleKey(key, false);
          return;
        }
        if (pendingStorageMaxWaitTimers[key]) {
          clearTimeout(pendingStorageMaxWaitTimers[key]);
          delete pendingStorageMaxWaitTimers[key];
        }
        if (!(key in pendingStorageValues)) return;
        const latest = pendingStorageValues[key];
        delete pendingStorageValues[key];
        commitStorageWrite(key, latest);
      });
    }, 1000);
  }, WRITE_BEHIND_DEBOUNCE_MS);
};

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  useEffect(() => {
    return () => {
      flushPendingStorageWrites();
      for (const k of Object.keys(lastSerializedByKey)) delete lastSerializedByKey[k];
      for (const k of Object.keys(lastPersistedRefByKey)) delete lastPersistedRefByKey[k];
      initializedStorageKeys.clear();
    };
  }, []);
  const lastNotifRef = useRef<Record<string, number>>({});
  // Theme state
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('jivanos_theme');
        if (saved === 'dark' || saved === 'light') return saved;
      }
    } catch {}
    return 'light';
  });

  const [themeStyle, setThemeStyleState] = useState<ThemeStyle>(() => {
    return 'bento';
  });

  const [accentTone, setAccentToneState] = useState<AccentTone>(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('jivanos_accent_tone') as AccentTone;
        if (['indigo', 'emerald', 'violet', 'rose', 'amber', 'cyan'].includes(saved)) return saved;
      }
    } catch {}
    return 'indigo';
  });

  const [appLogo, setAppLogoState] = useState<AppLogoId>(() => getSavedAppLogo());

  const applyThemeMode = (currentTheme: AppTheme) => {
    try {
      if (typeof document === 'undefined') return;
      const metaThemeColor = document.querySelector('meta[name="theme-color"]');
      if (currentTheme === 'dark') {
        document.documentElement.classList.add('dark');
        document.body.classList.add('dark');
        document.documentElement.setAttribute('data-theme', 'dark');
        document.body.setAttribute('data-theme', 'dark');
        if (metaThemeColor) metaThemeColor.setAttribute('content', '#000000');
      } else {
        document.documentElement.classList.remove('dark');
        document.body.classList.remove('dark');
        document.documentElement.setAttribute('data-theme', 'light');
        document.body.setAttribute('data-theme', 'light');
        if (metaThemeColor) metaThemeColor.setAttribute('content', '#f0f4f9');
      }
    } catch {}
  };

  const applyThemeStyle = (currentStyle: ThemeStyle) => {
    try {
      if (typeof document === 'undefined') return;
      document.documentElement.classList.remove('theme-glass', 'theme-pastel', 'theme-bento', 'theme-neumorphic', 'theme-claymorphic', 'theme-standard', 'theme-sea-glass');
      document.body.classList.remove('theme-glass', 'theme-pastel', 'theme-bento', 'theme-neumorphic', 'theme-claymorphic', 'theme-standard', 'theme-sea-glass');
      document.documentElement.classList.add(`theme-${currentStyle}`);
      document.body.classList.add(`theme-${currentStyle}`);
    } catch {}
  };

  const applyAccentTone = (tone: AccentTone) => {
    try {
      if (typeof document === 'undefined') return;
      document.documentElement.setAttribute('data-accent', tone);
      document.body.setAttribute('data-accent', tone);
    } catch {}
  };

  const setTheme = (newTheme: AppTheme) => {
    applyThemeMode(newTheme);
    setThemeState(newTheme);
    try {
      localStorage.setItem('jivanos_theme', newTheme);
    } catch {}
  };

  const setThemeStyle = (newStyle: ThemeStyle) => {
    setThemeStyleState(newStyle);
    try {
      localStorage.setItem('jivanos_theme_style', newStyle);
    } catch {}
    applyThemeStyle(newStyle);
  };

  const setAccentTone = (tone: AccentTone) => {
    setAccentToneState(tone);
    try {
      localStorage.setItem('jivanos_accent_tone', tone);
    } catch {}
    applyAccentTone(tone);
  };

  const setAppLogo = (logo: AppLogoId) => {
    const safeLogo: AppLogoId = isValidAppLogoId(logo) ? logo : 'midnight';
    setAppLogoState(safeLogo);
    setSavedAppLogo(safeLogo);
  };

  useEffect(() => {
    applyThemeMode(theme);
  }, [theme]);

  useEffect(() => {
    applyThemeStyle(themeStyle);
  }, [themeStyle]);

  useEffect(() => {
    applyAccentTone(accentTone);
  }, [accentTone]);

  useEffect(() => {
    applyAppLogoFavicon(appLogo);
  }, [appLogo]);

  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    const saved = loadSessionSnapshot().lastTab;
    const validTabs: ActiveTab[] = [
      'tasks', 'planner', 'calendar', 'timeline', 'schedule',
      'medications', 'habits', 'goals', 'bills', 'quotes',
      'tags', 'analytics', 'settings', 'focus',
    ];
    return saved && validTabs.includes(saved as ActiveTab) ? (saved as ActiveTab) : 'tasks';
  });
  const [navigationDirection, setNavigationDirection] = useState<'forward' | 'back'>('forward');
  const [tabHistory, setTabHistory] = useState<ActiveTab[]>([]);
  const activeTabRef = useRef<ActiveTab>(activeTab);
  activeTabRef.current = activeTab;
  const tabHistoryRef = useRef<ActiveTab[]>(tabHistory);
  tabHistoryRef.current = tabHistory;

  const setActiveTab = useCallback((nextTab: ActiveTab) => {
    const current = activeTabRef.current;
    if (nextTab === current) return;
    setNavigationDirection('forward');
    if (nextTab === 'tasks') {
      tabHistoryRef.current = [];
      setTabHistory([]);
    } else {
      setTabHistory((prev) => {
        const next = prev[prev.length - 1] === current ? prev : [...prev, current];
        const trimmed = next.length > 20 ? next.slice(next.length - 20) : next;
        tabHistoryRef.current = trimmed;
        return trimmed;
      });
    }
    activeTabRef.current = nextTab;
    setActiveTabState(nextTab);
    saveSessionSnapshot({ lastTab: nextTab });
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(() => formatLocalDate(new Date()));

  // Online / Offline tracking
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [offlinePendingQueue, setOfflinePendingQueue] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_offline_queue`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const hasMountedOfflineQueueRef = useRef(false);
  const syncDriveNowRef = useRef<
    (
      specificDriveId?: SyncDriveId,
      options?: { isBackupSnapshot?: boolean }
    ) => Promise<{ success: boolean; message: string }>
  >(async () => ({ success: false, message: 'No sync target configured' }));
  const hasConfiguredSyncTargetRef = useRef(false);

  useEffect(() => {
    if (!hasMountedOfflineQueueRef.current) {
      hasMountedOfflineQueueRef.current = true;
      return;
    }
    try {
      localStorage.setItem(`${LOCAL_STORAGE_KEY}_offline_queue`, JSON.stringify(offlinePendingQueue));
    } catch {}
  }, [offlinePendingQueue]);

  const retryOfflineQueue = async () => {
    if (!isOnline) {
      pushNotification('Still Offline', 'Please check your internet connection before retrying.', 'system');
      return;
    }
    try {
      const res = await syncDriveNow();
      if (res.success) {
        setOfflinePendingQueue([]);
        pushNotification('Queue Synchronized', 'All pending offline operations have been successfully synchronized to cloud.', 'task');
      } else {
        pushNotification('Sync Not Configured', res.message || 'No sync target configured', 'system');
      }
    } catch (err: any) {
      setSyncStatus('error');
      pushNotification('Sync Failed', err?.message || 'Could not synchronize offline queue.', 'system');
    }
  };

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (!hasConfiguredSyncTargetRef.current) {
        return;
      }
      pushNotification('Connection Restored', 'App is back online. Auto-syncing pending queue...', 'system');
      try {
        const res = await syncDriveNowRef.current();
        if (res.success) {
          setOfflinePendingQueue([]);
        }
      } catch {}
    };
    const handleOffline = () => {
      setIsOnline(false);
      pushNotification('Offline Mode Active', 'All tasks, logs, and notes are cached locally.', 'system');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Core Data States with LocalStorage Persistence (Local-First by Default, Zero Shipped Personal Data)
  const [profile, setProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_profile`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.updatedAt) {
          return initialProfile;
        }
        return {
          ...initialProfile,
          ...parsed,
          name: parsed.name || 'Guest',
          nickname: parsed.nickname || '',
          identifier: parsed.identifier || '',
          email: parsed.email || parsed.identifier || '',
          dateOfBirth: parsed.dateOfBirth || '',
          gender: parsed.gender || 'unspecified',
          preferredCurrency: parsed.preferredCurrency || 'INR',
          avatarPhoto: parsed.avatarPhoto || '',
          bio: parsed.bio || '',
          updatedAt: parsed.updatedAt,
        };
      }
      return initialProfile;
    } catch {
      return initialProfile;
    }
  });

  const [currency, setCurrencyState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_currency`);
      return saved || profile.preferredCurrency || 'INR';
    } catch {
      return 'INR';
    }
  });

  const currencySymbol =
    currency === 'USD' ? '$' :
    currency === 'EUR' ? '€' :
    currency === 'GBP' ? '£' :
    currency === 'AED' ? 'AED ' :
    currency === 'CAD' ? 'C$' :
    currency === 'AUD' ? 'A$' :
    currency === 'JPY' ? '¥' : '₹';

  const setCurrency = (c: string) => {
    setCurrencyState(c);
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_currency`, c);
    setProfile(p => ({ ...p, preferredCurrency: c as any }));
  };

  const formatCurrency = (amt: number) => {
    try {
      if (currency === 'INR') {
        return `₹${Number(amt).toLocaleString('en-IN')}`;
      }
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency,
        maximumFractionDigits: 0,
      }).format(amt);
    } catch {
      return `${currencySymbol}${Number(amt).toLocaleString()}`;
    }
  };

  const [medications, setMedications] = useState<Medication[]>(() =>
    hydrateMedicationsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [doseLogs, setDoseLogs] = useState<DoseLog[]>(() =>
    hydrateDoseLogsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [currentLocalDate, setCurrentLocalDate] = useState<string>(() => getLocalDateKey());
  const currentLocalDateRef = useRef<string>(currentLocalDate);
  currentLocalDateRef.current = currentLocalDate;

  const [hydration, setHydration] = useState<HydrationState>(() =>
    hydrateHydrationFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [waterEntries, setWaterEntries] = useState<WaterEntriesMap>(() => {
    try {
      const saved = localStorage.getItem(WATER_ENTRIES_STORAGE_KEY);
      return saved ? sanitizeWaterEntries(JSON.parse(saved)) : {};
    } catch {
      return {};
    }
  });

  const [waterSettings, setWaterSettings] = useState<WaterSettings>(() => {
    try {
      const saved = localStorage.getItem(WATER_SETTINGS_STORAGE_KEY);
      return saved ? sanitizeWaterSettings(JSON.parse(saved)) : { ...DEFAULT_WATER_SETTINGS };
    } catch {
      return { ...DEFAULT_WATER_SETTINGS };
    }
  });

  const [checkins, setCheckins] = useState<CheckinMap>(() => {
    try {
      const saved = localStorage.getItem(CHECKINS_STORAGE_KEY);
      return saved ? sanitizeCheckins(JSON.parse(saved)) : {};
    } catch {
      return {};
    }
  });

  const [checkinSettings, setCheckinSettings] = useState<CheckinSettings>(() => {
    try {
      const saved = localStorage.getItem(CHECKIN_SETTINGS_STORAGE_KEY);
      return saved ? sanitizeCheckinSettings(JSON.parse(saved)) : { ...DEFAULT_CHECKIN_SETTINGS };
    } catch {
      return { ...DEFAULT_CHECKIN_SETTINGS };
    }
  });

  const addWaterGlassRef = useRef<(delta?: number, dateKey?: string) => void>(() => {});

  const [inboxItems, setInboxItems] = useState<InboxItem[]>(() =>
    hydrateInboxItemsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [tasks, setTasks] = useState<TaskItem[]>(() =>
    hydrateTasksFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [listGroups, setListGroups] = useState<ListGroup[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_list_groups`);
      if (!saved) return initialListGroups;
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : initialListGroups;
    } catch {
      return initialListGroups;
    }
  });

  const [todoLists, setTodoLists] = useState<TodoList[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_todo_lists`);
      if (!saved) return initialTodoLists;
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : initialTodoLists;
    } catch {
      return initialTodoLists;
    }
  });

  const [selectedListId, setSelectedListId] = useState<string>('all');

  const [scheduleItems, setScheduleItems] = useState<ScheduleItem[]>(() =>
    hydrateScheduleItemsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [scheduleStartHour, setScheduleStartHourState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_schedule_start_hour`);
      if (saved !== null) {
        const num = parseInt(saved, 10);
        if (!isNaN(num) && num >= 0 && num <= 23) return num;
      }
    } catch {}
    return 6; // default 06:00 AM
  });

  const [scheduleEndHour, setScheduleEndHourState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_schedule_end_hour`);
      if (saved !== null) {
        const num = parseInt(saved, 10);
        if (!isNaN(num) && num >= 0 && num <= 23) return num;
      }
    } catch {}
    return 22; // default 10:00 PM (22:00)
  });

  const setScheduleStartHour = (hour: number) => {
    const clamped = Math.max(0, Math.min(hour, scheduleEndHour - 1));
    setScheduleStartHourState(clamped);
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_start_hour`, String(clamped));
  };

  const setScheduleEndHour = (hour: number) => {
    const clamped = Math.min(23, Math.max(hour, scheduleStartHour + 1));
    setScheduleEndHourState(clamped);
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_end_hour`, String(clamped));
  };

  const addEarlierScheduleHour = () => {
    if (scheduleStartHour > 0) {
      setScheduleStartHour(scheduleStartHour - 1);
      soundEngine.playSuccessChime();
    }
  };

  const removeEarlierScheduleHour = () => {
    if (scheduleStartHour < scheduleEndHour - 1) {
      setScheduleStartHour(scheduleStartHour + 1);
    }
  };

  const addLaterScheduleHour = () => {
    if (scheduleEndHour < 23) {
      setScheduleEndHour(scheduleEndHour + 1);
      soundEngine.playSuccessChime();
    }
  };

  const removeLaterScheduleHour = () => {
    if (scheduleEndHour > scheduleStartHour + 1) {
      setScheduleEndHour(scheduleEndHour - 1);
    }
  };

  const setScheduleTimingPreset = (preset: 'standard' | 'workday' | 'early' | 'night' | 'full' | '24h') => {
    let start = 6;
    let end = 22;
    if (preset === 'workday') {
      start = 8;
      end = 20;
    } else if (preset === 'early') {
      start = 5;
      end = 21;
    } else if (preset === 'night') {
      start = 9;
      end = 23;
    } else if (preset === 'full') {
      start = 5;
      end = 23;
    } else if (preset === '24h') {
      start = 0;
      end = 23;
    }
    setScheduleStartHourState(start);
    setScheduleEndHourState(end);
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_start_hour`, String(start));
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_end_hour`, String(end));
    soundEngine.playSuccessChime();
  };

  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_schedule`, scheduleItems);
  }, [scheduleItems]);

  const [goals, setGoals] = useState<Goal[]>(() =>
    hydrateGoalsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [tags, setTags] = useState<AppTag[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_tags`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(Boolean);
      }
      return [
        { id: 'tag-work', name: 'work', color: '#3b82f6', description: 'Professional & engineering tasks' },
        { id: 'tag-personal', name: 'personal', color: '#10b981', description: 'Personal & lifestyle goals' },
        { id: 'tag-health', name: 'health', color: '#f43f5e', description: 'Wellness, meds & hydration' },
        { id: 'tag-finance', name: 'finance', color: '#f59e0b', description: 'Investments, bills & budgeting' },
        { id: 'tag-learning', name: 'learning', color: '#8b5cf6', description: 'Reading, skills, and education' },
        { id: 'tag-errands', name: 'errands', color: '#06b6d4', description: 'Quick errands & chores' },
        { id: 'tag-deepwork', name: 'deepwork', color: '#6366f1', description: 'Uninterrupted deep focus sprint' },
        { id: 'tag-mindset', name: 'mindset', color: '#e11d48', description: 'Journaling, CBT & reflection' },
      ];
    } catch {
      return [
        { id: 'tag-work', name: 'work', color: '#3b82f6' },
        { id: 'tag-personal', name: 'personal', color: '#10b981' },
        { id: 'tag-health', name: 'health', color: '#f43f5e' },
        { id: 'tag-finance', name: 'finance', color: '#f59e0b' },
      ];
    }
  });

  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_tags`, tags);
  }, [tags]);

  const [isEntitiesModalOpen, setIsEntitiesModalOpen] = useState(false);
  const [entitiesModalDefaultTab, setEntitiesModalDefaultTab] = useState<'goals' | 'tags'>('goals');

  const openEntitiesModal = useCallback((tab?: 'goals' | 'tags') => {
    haptics.toggle();
    if (tab) setEntitiesModalDefaultTab(tab);
    setActiveTab('tags');
    setIsEntitiesModalOpen(false);
  }, []);

  const [bills, setBills] = useState<Bill[]>(() =>
    hydrateBillsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const resetBillsToIndianDefaults = () => {
    setBills(prev => {
      const updated = prev.map(b => (b.currency ? b : { ...b, currency: '₹' }));
      try {
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_bills`, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setCurrency('INR');
    soundEngine.playSuccessChime();
    pushNotification('Currency Updated', 'Currency set to Indian Rupee (₹) and empty bill currencies filled.', 'bills');
  };

  const [appLock, setAppLock] = useState<AppLockConfig>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_applock`);
      if (!saved) return initialAppLock;
      const parsed = JSON.parse(saved);
      const base =
        parsed && typeof parsed === 'object' ? { ...initialAppLock, ...parsed } : initialAppLock;
      const withThrottle = mergeThrottleIntoAppLock(base);
      const bioSupported = isRealBiometricSupported();
      const normalized: AppLockConfig = {
        ...withThrottle,
        biometricAvailable: bioSupported ? Boolean(withThrottle.biometricAvailable) : false,
        biometricEnabled: bioSupported ? Boolean(withThrottle.biometricEnabled) : false,
        lockType: bioSupported ? withThrottle.lockType : 'passcode',
      };
      // Enforce lock on cold start when enabled with a configured PIN so killing the app cannot bypass lock
      if (normalized.isEnabled && hasConfiguredPin(normalized)) {
        return { ...normalized, isLocked: true };
      }
      return { ...normalized, isLocked: false };
    } catch {
      return initialAppLock;
    }
  });
  const appLockRef = useRef(appLock);
  appLockRef.current = appLock;
  const appBackgroundedAtRef = useRef<number | null>(null);

  const [habits, setHabits] = useState<Habit[]>(() =>
    hydrateHabitsFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  const [routines, setRoutines] = useState<Routine[]>(() =>
    hydrateRoutinesFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  // Pure helper: converts any Routine entries into first-class Habits tagged with the routine name
  // and registers matching AppTags with their signature colors (deduplicated & lossless).
  const mergeRoutinesIntoHabitsAndTags = useCallback(
    (
      baseHabits: Habit[],
      baseTags: AppTag[],
      sourceRoutines: Routine[]
    ): { mergedHabits: Habit[]; mergedTags: AppTag[]; didMerge: boolean } => {
      if (!Array.isArray(sourceRoutines) || sourceRoutines.length === 0) {
        return { mergedHabits: baseHabits, mergedTags: baseTags, didMerge: false };
      }

      const todayKey = formatLocalDate();
      const nextHabits: Habit[] = baseHabits.map(h => ({ ...h, tags: [...(h.tags || [])] }));
      const nextTags: AppTag[] = [...baseTags];

      const getRoutineColor = (r: Routine): string => {
        if (r.color) return r.color;
        const lower = (r.name || '').toLowerCase();
        if (r.timeOfDay === 'morning' || lower.includes('morning')) return '#f59e0b';
        if (r.timeOfDay === 'evening' || lower.includes('evening')) return '#6366f1';
        if (lower.includes('sunday') || lower.includes('self-care') || lower.includes('self care')) {
          return '#ec4899';
        }
        return '#14b8a6';
      };

      let maxOrder = nextHabits.reduce((max, h, idx) => Math.max(max, h.order ?? idx), -1);
      let didMerge = false;

      sourceRoutines.forEach(routine => {
        const tagName = (routine.name || '').trim();
        if (!tagName) return;
        const tagKey = tagName.toLowerCase();
        const routineColor = getRoutineColor(routine);

        // Ensure routine exists as a first-class AppTag
        if (!nextTags.some(t => (t.name || '').trim().toLowerCase() === tagKey)) {
          nextTags.push({
            id: `tag-routine-${tagKey.replace(/[^a-z0-9]+/g, '-')}`,
            name: tagName,
            color: routineColor,
            description: `${tagName} habits`,
            createdAt: new Date().toISOString(),
          });
          didMerge = true;
        }

        const timeOfDay: Habit['targetTimeOfDay'] =
          routine.timeOfDay === 'morning'
            ? 'morning'
            : routine.timeOfDay === 'afternoon'
            ? 'afternoon'
            : routine.timeOfDay === 'evening'
            ? 'evening'
            : 'anytime';

        (routine.items || []).forEach(item => {
          const itemTitle = (item.title || '').trim();
          if (!itemTitle) return;
          const itemTitleLower = itemTitle.toLowerCase();

          const itemHistory: Record<string, boolean> =
            item.completionHistory && Object.keys(item.completionHistory).length > 0
              ? { ...item.completionHistory }
              : item.completed
              ? { [todayKey]: true }
              : {};

          const existingIdx = nextHabits.findIndex(
            h =>
              h.id === item.id ||
              (h.name || '').trim().toLowerCase() === itemTitleLower
          );

          if (existingIdx >= 0) {
            const existing = nextHabits[existingIdx];
            const existingTags = existing.tags || [];
            const hasTag = existingTags.some(t => t.trim().toLowerCase() === tagKey);
            const mergedHistory = { ...itemHistory, ...(existing.completionHistory || {}) };
            const { currentStreak, bestStreak } = calculateHabitStreak(mergedHistory);
            nextHabits[existingIdx] = {
              ...existing,
              tags: hasTag ? existingTags : [tagName, ...existingTags],
              reminderTime: existing.reminderTime || item.scheduledTime || item.reminderTime,
              durationMinutes: existing.durationMinutes ?? item.durationMinutes,
              timerMinutes: existing.timerMinutes ?? item.timerMinutes ?? item.durationMinutes,
              completionHistory: mergedHistory,
              currentStreak: Math.max(existing.currentStreak || 0, currentStreak),
              bestStreak: Math.max(existing.bestStreak || 0, bestStreak),
            };
            didMerge = true;
          } else {
            maxOrder += 1;
            const { currentStreak, bestStreak } = calculateHabitStreak(itemHistory);
            const itemTags = [
              tagName,
              ...(item.tags || []).filter(t => t.trim().toLowerCase() !== tagKey),
            ];
            const derivedType: Habit['habitType'] =
              item.habitType || (item.durationMinutes || item.timerMinutes ? 'timer' : 'boolean');

            nextHabits.push({
              id: item.id || `hab_routine_${Date.now()}_${maxOrder}`,
              name: itemTitle,
              icon: item.icon || routine.icon || '✨',
              category: 'routine',
              frequency: item.frequency || 'daily',
              targetDaysPerWeek: item.customDays?.length || 7,
              targetTimeOfDay: timeOfDay,
              reminderTime: item.scheduledTime || item.reminderTime,
              reminderType: item.reminderType || (item.scheduledTime ? 'notification' : 'none'),
              timerMinutes: item.timerMinutes ?? item.durationMinutes,
              durationMinutes: item.durationMinutes ?? item.timerMinutes,
              currentStreak: item.currentStreak ?? currentStreak,
              bestStreak: item.bestStreak ?? bestStreak,
              completionHistory: itemHistory,
              color: item.color || routineColor,
              accentColor: item.accentColor || item.color || routineColor,
              fontColor: item.fontColor,
              isBold: item.isBold,
              cardTheme: item.cardTheme,
              notes: item.notes,
              archived: item.archived,
              archivedAt: item.archivedAt,
              createdAt: todayKey,
              tags: itemTags,
              habitType: derivedType,
              targetCount: item.targetCount,
              counterValue: item.counterValue,
              unit: item.unit,
              incrementStep: item.incrementStep,
              subSteps: item.subSteps,
              customDays: item.customDays,
              order: maxOrder,
            });
            didMerge = true;
          }
        });
      });

      return { mergedHabits: nextHabits, mergedTags: nextTags, didMerge };
    },
    []
  );

  // One-time idempotent migration: unify all Routines into tagged Habits on the main Habits page
  useEffect(() => {
    try {
      if (localStorage.getItem(`${LOCAL_STORAGE_KEY}_routines_merged_to_habits_v1`) === 'true') {
        return;
      }
      if (routines.length > 0) {
        const { mergedHabits, mergedTags, didMerge } = mergeRoutinesIntoHabitsAndTags(
          habits,
          tags,
          routines
        );
        if (didMerge) {
          setHabits(mergedHabits);
          setTags(mergedTags);
        }
        setRoutines([]);
      }
      localStorage.setItem(`${LOCAL_STORAGE_KEY}_routines_merged_to_habits_v1`, 'true');
    } catch {}
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [widgets, setWidgets] = useState<DashboardWidgetConfig[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_widgets`);
      if (saved) {
        const raw = JSON.parse(saved);
        const parsed: DashboardWidgetConfig[] = Array.isArray(raw) ? raw.filter(Boolean) : [];
        if (parsed.length === 0) return defaultWidgets;
        const existingIds = new Set(parsed.map(w => w.id));
        const missing = defaultWidgets.filter(dw => !existingIds.has(dw.id));
        if (missing.length > 0) {
          // Prepend missing high-priority widgets (like sync_status) or append
          return [...missing, ...parsed].map((w, idx) => ({ ...w, order: idx }));
        }
        return parsed;
      }
      return defaultWidgets;
    } catch {
      return defaultWidgets;
    }
  });

  const [pinnedSidebarItemId, setPinnedSidebarItemId] = useState<string>(() =>
    hydratePinnedSidebarItemIdFromStorage(localStorage, LOCAL_STORAGE_KEY)
  );

  useEffect(() => {
    try {
      localStorage.setItem(`${LOCAL_STORAGE_KEY}_pinned_sidebar_item`, pinnedSidebarItemId);
    } catch {}
  }, [pinnedSidebarItemId]);

  // Notifications: Welcome notification only shown once during initial setup, not every time!
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const hasSeen = localStorage.getItem('jivanos_welcome_shown');
      if (!hasSeen) {
        localStorage.setItem('jivanos_welcome_shown', 'true');
        return [
          {
            id: 'notif_welcome',
            title: 'Welcome to Jivan',
            body: 'Unified personal log: habits, tasks, medications, and bill reminders are ready.',
            category: 'system',
            timestamp: new Date().toISOString(),
            read: false,
          },
        ];
      }
      return [];
    } catch {
      return [];
    }
  });

  const [notificationHistory, setNotificationHistory] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_notif_history`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter(Boolean);
      }
      return [
        {
          id: 'notif_hist_welcome',
          title: 'Welcome to Jivan',
          body: 'System initialized with local encryption and full offline capabilities.',
          category: 'system',
          timestamp: new Date().toISOString(),
          read: true,
        },
      ];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_notif_history`, notificationHistory);
  }, [notificationHistory]);

  const [alarmHistory, setAlarmHistory] = useState<AlarmHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_alarm_history`);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_alarm_history`, alarmHistory);
  }, [alarmHistory]);

  // AI Assistant Chat State
  const [isAIChatOpen, setIsAIChatOpen] = useState(false);
  const [isAILoading, setIsAILoading] = useState(false);
  const [aiMessages, setAiMessages] = useState<AIMessage[]>([
    {
      id: 'ai_msg_intro',
      sender: 'assistant',
      text: "Hi! I'm Jivan AI. Ask me to create tasks, habits, bill reminders, or plan your day.",
      timestamp: new Date().toISOString(),
    },
  ]);

  // E2E Encryption state
  const [masterPassphrase, setMasterPassphrase] = useState<string | null>(null);

  // Sync state & Selected Account Email (empty until user explicitly logs in or sets sync email)
  const [syncEmail, setSyncEmailState] = useState<string>(() => {
    try {
      const hasExplicitAuth = localStorage.getItem('jivanos_user_explicit_login') === 'true';
      if (!hasExplicitAuth) return '';
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_sync_email`);
      return saved || profile?.identifier || '';
    } catch {
      return '';
    }
  });

  const [savedSyncEmails, setSavedSyncEmails] = useState<string[]>(() => {
    try {
      const hasExplicitAuth = localStorage.getItem('jivanos_user_explicit_login') === 'true';
      if (!hasExplicitAuth) return [];
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_saved_sync_emails`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });

  // Deleted item tombstones for conflict-free Joplin sync merges
  const [deletedIds, setDeletedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_deleted_ids`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-500);
        }
        if (parsed && typeof parsed === 'object') {
          return Object.values(parsed)
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
            .slice(-500);
        }
      }
    } catch {}
    return [];
  });

  const recordDeletedId = useCallback((id: string) => {
    if (!id) return;
    setDeletedIds(prev => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id].slice(-500);
      try {
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_deleted_ids`, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const removeDeletedId = useCallback((id: string) => {
    if (!id) return;
    setDeletedIds(prev => {
      if (!prev.includes(id)) return prev;
      const next = prev.filter(item => item !== id);
      try {
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_deleted_ids`, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // 30-day Recycle Bin (automatically vanishes after 30 days)
  const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
  const TRASH_BIN_STORAGE_KEY = `${LOCAL_STORAGE_KEY}_trash_bin`;

  const pruneExpiredTrashItems = useCallback((items: TrashBinItem[]): TrashBinItem[] => {
    const nowMs = Date.now();
    return items.filter(item => {
      if (!item || typeof item !== 'object' || !item.id || !item.itemId) return false;
      const expMs = Date.parse(item.expiresAt);
      if (Number.isFinite(expMs) && expMs <= nowMs) return false;
      return true;
    });
  }, []);

  const [trashBin, setTrashBin] = useState<TrashBinItem[]>(() => {
    try {
      const saved = localStorage.getItem(TRASH_BIN_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const nowMs = Date.now();
          const active = parsed.filter(
            (item: any): item is TrashBinItem =>
              Boolean(item && typeof item === 'object' && item.id && item.itemId) &&
              (!Number.isFinite(Date.parse(item.expiresAt)) || Date.parse(item.expiresAt) > nowMs)
          );
          if (active.length !== parsed.length) {
            localStorage.setItem(TRASH_BIN_STORAGE_KEY, JSON.stringify(active));
          }
          return active;
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(TRASH_BIN_STORAGE_KEY, JSON.stringify(trashBin));
    } catch {}
  }, [trashBin, TRASH_BIN_STORAGE_KEY]);

  // Periodically purge any items that crossed the 30-day retention window
  useEffect(() => {
    const purge = () => {
      setTrashBin(prev => {
        const next = pruneExpiredTrashItems(prev);
        return next.length === prev.length ? prev : next;
      });
    };
    return centralScheduler.scheduleInterval('trash_bin_hourly_purge', purge, 60 * 60 * 1000);
  }, [pruneExpiredTrashItems]);

  const moveToTrashBin = useCallback(
    (type: TrashItemType, payload: any, title: string, subtitle?: string) => {
      if (!payload || typeof payload !== 'object') return;
      const itemId = String(payload.id || `${type}_${Date.now()}`);
      const nowMs = Date.now();
      const deletedAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + TRASH_RETENTION_MS).toISOString();
      const entry: TrashBinItem = {
        id: `bin_${type}_${itemId}_${nowMs}`,
        itemId,
        type,
        title: (title || 'Untitled item').trim(),
        subtitle,
        deletedAt,
        expiresAt,
        payload,
      };
      setTrashBin(prev => [entry, ...pruneExpiredTrashItems(prev).filter(i => i.itemId !== itemId)].slice(0, 300));
    },
    [TRASH_RETENTION_MS, pruneExpiredTrashItems]
  );

  const permanentlyDeleteFromTrash = useCallback((binId: string) => {
    setTrashBin(prev => prev.filter(item => item.id !== binId));
  }, []);

  const emptyTrashBin = useCallback(() => {
    setTrashBin([]);
  }, []);

  // Strip any Google Workspace OAuth access tokens (must remain memory-only) and legacy Firebase fields before persisting
  const sanitizeJoplinSettingsForStorage = useCallback((settings: JoplinSyncSettings): JoplinSyncSettings => {
    const cleanTarget = normalizeJoplinPrimaryTarget(settings.primaryTarget);
    const rawDrives = { ...(settings.drives || {}) } as Record<string, any>;
    delete rawDrives.firebase;
    const gdriveCfg = rawDrives.gdrive;
    if (gdriveCfg) {
      rawDrives.gdrive = {
        ...gdriveCfg,
        accessToken: '',
        clientId:
          gdriveCfg.clientId &&
          gdriveCfg.clientId.includes('keejp4ga2s286scae8aq90a6vv532mfn')
            ? ''
            : gdriveCfg.clientId || '',
      };
    }
    return {
      ...settings,
      primaryTarget: cleanTarget,
      drives: rawDrives as JoplinSyncSettings['drives'],
    };
  }, []);

  // Joplin-Style Multi-Drive Sync & Auto-Backup Configuration
  const [isGDriveConnected, setIsGDriveConnected] = useState<boolean>(() => Boolean(getInMemoryGDriveToken()));
  const [joplinSyncSettings, setJoplinSyncSettings] = useState<JoplinSyncSettings>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_joplin_sync_settings`);
      if (saved) {
        const parsed = JSON.parse(saved);
        const merged: JoplinSyncSettings = {
          ...DEFAULT_JOPLIN_SYNC_SETTINGS,
          ...parsed,
          primaryTarget: normalizeJoplinPrimaryTarget(parsed.primaryTarget),
          drives: {
            ...DEFAULT_JOPLIN_SYNC_SETTINGS.drives,
            ...(parsed.drives || {}),
          },
        };
        delete (merged.drives as Record<string, any>).firebase;
        if (merged.drives.gdrive) {
          merged.drives.gdrive = {
            ...merged.drives.gdrive,
            accessToken: '',
            clientId:
              merged.drives.gdrive.clientId &&
              merged.drives.gdrive.clientId.includes('keejp4ga2s286scae8aq90a6vv532mfn')
                ? ''
                : merged.drives.gdrive.clientId || '',
          };
        }
        return merged;
      }
    } catch {}
    return DEFAULT_JOPLIN_SYNC_SETTINGS;
  });

  const updateJoplinSyncSettings = useCallback((cfg: Partial<JoplinSyncSettings>) => {
    setJoplinSyncSettings(prev => {
      const next: JoplinSyncSettings = {
        ...prev,
        ...cfg,
        drives: cfg.drives ? { ...prev.drives, ...cfg.drives } : prev.drives,
      };
      try {
        localStorage.setItem(
          `${LOCAL_STORAGE_KEY}_joplin_sync_settings`,
          JSON.stringify(sanitizeJoplinSettingsForStorage(next))
        );
      } catch {}
      return next;
    });
  }, [sanitizeJoplinSettingsForStorage]);

  const updateDriveConfig = useCallback((driveId: SyncDriveId, cfg: Partial<SyncDriveConfig>) => {
    setJoplinSyncSettings(prev => {
      const currentDrive = prev.drives[driveId] || DEFAULT_JOPLIN_SYNC_SETTINGS.drives[driveId];
      const next: JoplinSyncSettings = {
        ...prev,
        drives: {
          ...prev.drives,
          [driveId]: {
            ...currentDrive,
            ...cfg,
            ...(driveId === 'gdrive' ? { accessToken: '' } : {}),
          },
        },
      };
      try {
        localStorage.setItem(
          `${LOCAL_STORAGE_KEY}_joplin_sync_settings`,
          JSON.stringify(sanitizeJoplinSettingsForStorage(next))
        );
      } catch {}
      return next;
    });
  }, [sanitizeJoplinSettingsForStorage]);

  // Open Source Cloud Configuration (Nextcloud / WebDAV / MinIO S3)
  const [openSourceCloudConfig, setOpenSourceCloudConfig] = useState<OpenSourceCloudConfig>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_opensource_cloud`);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {}
    return {
      provider: 'nextcloud',
      enabled: false,
      serverUrl: '',
      username: '',
      authSecret: '',
      remotePath: '/JivanOS',
      s3Bucket: '',
      s3Region: '',
    };
  });

  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'offline' | 'error'>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
  );
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);

  // Direct Google OAuth Profile State (decoupled from Google Drive sync)
  const [googleUser, setGoogleUser] = useState<GoogleProfileUser | null>(() =>
    getInMemoryGoogleProfileUser()
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const clearAuthError = useCallback(() => setAuthError(null), []);
  const joplinSyncSettingsRef = useRef<JoplinSyncSettings>(joplinSyncSettings);
  useEffect(() => {
    joplinSyncSettingsRef.current = joplinSyncSettings;
  }, [joplinSyncSettings]);

  // Keep Google Drive E2EE passphrase in sync with active settings
  useEffect(() => {
    setActiveSyncPassphrase(
      Boolean(joplinSyncSettings.e2eeEnabled),
      joplinSyncSettings.e2eePassphrase
    );
  }, [joplinSyncSettings.e2eeEnabled, joplinSyncSettings.e2eePassphrase]);

  // Hydrate default OAuth Client IDs from server configuration if not overridden locally
  useEffect(() => {
    fetchServerOAuthDefaults().then((defaults) => {
      setJoplinSyncSettings(prev => {
        let changed = false;
        const nextDrives = { ...prev.drives };
        if (defaults.gdriveClientId && !nextDrives.gdrive?.clientId) {
          nextDrives.gdrive = { ...nextDrives.gdrive, clientId: defaults.gdriveClientId };
          changed = true;
        }
        // Scrub any legacy manual Dropbox keys/tokens from localStorage (Dropbox uses hardcoded PKCE)
        if (nextDrives.dropbox?.clientId || nextDrives.dropbox?.accessToken) {
          nextDrives.dropbox = { ...nextDrives.dropbox, clientId: '', accessToken: '' };
          changed = true;
        }
        return changed ? { ...prev, drives: nextDrives } : prev;
      });
    }).catch(() => {});
  }, []);

  const importBackupJSONRef = useRef<(jsonStr: string) => boolean>(() => false);
  const compilePayloadRef = useRef<() => string>(() => '{}');
  const isApplyingRemoteSyncRef = useRef(false);
  const isApplyingLocalRestoreRef = useRef(false);
  const isInitialMountRef = useRef(true);
  const isAutoSnapshotMountRef = useRef(true);
  const lastSyncedPayloadHashRef = useRef<string>('');
  const lastAutoSnapshotHashRef = useRef<string>('');

  // Modals state
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isWidgetModalOpen, setIsWidgetModalOpen] = useState(false);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);

  // Global Undo Snackbar State (3-second revertable notification)
  const [undoSnackbar, setUndoSnackbar] = useState<UndoSnackbarData | null>(null);

  const showUndoSnackbar = useCallback((data: Omit<UndoSnackbarData, 'id' | 'timestamp'>) => {
    setUndoSnackbar({
      ...data,
      id: `undo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: Date.now(),
    });
  }, []);

  const hideUndoSnackbar = useCallback(() => {
    setUndoSnackbar(null);
  }, []);

  const triggerUndo = useCallback(() => {
    if (undoSnackbar) {
      try {
        soundEngine.playSuccessChime();
        haptics.toggle();
      } catch {}
      const undoAction = undoSnackbar.onUndo;
      setUndoSnackbar(null);
      if (typeof undoAction === 'function') {
        undoAction();
      }
    }
  }, [undoSnackbar]);

  // Sidebar / Namida Left Drawer Layout State (true = drawer closed, false = drawer open)
  const [isSidebarCollapsed, setIsSidebarCollapsedState] = useState<boolean>(true);

  const setIsSidebarCollapsed = useCallback((collapsed: boolean) => {
    setIsSidebarCollapsedState(collapsed);
  }, []);

  const toggleSidebar = useCallback(() => {
    setIsSidebarCollapsedState(prev => !prev);
  }, []);

  // Pomodoro Session Logs (deletable and resettable; no default seed entries)
  const [pomodoroLogs, setPomodoroLogs] = useState<PomodoroSession[]>(() => {
    try {
      const saved = localStorage.getItem(`${LOCAL_STORAGE_KEY}_pomodoro_logs`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_pomodoro_logs`, pomodoroLogs);
  }, [pomodoroLogs]);

  const deletePomodoroLog = (id: string) => {
    setPomodoroLogs(prev => prev.filter(l => l.id !== id));
  };

  const resetPomodoroLogs = () => {
    setPomodoroLogs([]);
    setTasks(prev => prev.map(t => ({ ...t, completedPomodoros: 0 })));
    soundEngine.playSuccessChime();
    pushNotification('Pomodoro Logs Reset', 'All Pomodoro session logs have been cleared.', 'task');
  };

  // Save to LocalStorage whenever state changes (debounced off main animation thread)
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_profile`, profile);
  }, [profile]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_meds`, medications);
  }, [medications]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_doselogs`, doseLogs);
  }, [doseLogs]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_hydration`, hydration);
    const totalTodayMl = Math.max(
      0,
      Math.round((hydration.todayLogs || []).reduce((acc, curr) => acc + (curr?.amountMl || 0), 0))
    );
    recordHydrationDailyTotal(formatLocalDate(), totalTodayMl);
  }, [hydration]);
  useEffect(() => {
    scheduleStorageWrite(WATER_ENTRIES_STORAGE_KEY, waterEntries);
  }, [waterEntries]);
  useEffect(() => {
    scheduleStorageWrite(WATER_SETTINGS_STORAGE_KEY, waterSettings);
  }, [waterSettings]);
  useEffect(() => {
    scheduleStorageWrite(CHECKINS_STORAGE_KEY, checkins);
  }, [checkins]);
  useEffect(() => {
    scheduleStorageWrite(CHECKIN_SETTINGS_STORAGE_KEY, checkinSettings);
  }, [checkinSettings]);

  // DST-safe midnight rollover (timer + visibilitychange)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const syncLocalDay = () => {
      const nextDateKey = getLocalDateKey(new Date());
      if (nextDateKey !== currentLocalDateRef.current) {
        currentLocalDateRef.current = nextDateKey;
        setCurrentLocalDate(nextDateKey);
        runReminderSyncRef.current({ force: true });
      }
    };

    const scheduleNextMidnightTick = () => {
      if (midnightTimer) {
        clearTimeout(midnightTimer);
        midnightTimer = null;
      }
      if (cancelled) return;
      const delayMs = msUntilNextLocalMidnight(new Date());
      midnightTimer = setTimeout(() => {
        syncLocalDay();
        scheduleNextMidnightTick();
      }, delayMs);
    };

    scheduleNextMidnightTick();
    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncLocalDay();
        scheduleNextMidnightTick();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      cancelled = true;
      if (midnightTimer) clearTimeout(midnightTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, []);

  // Bi-directional synchronization for Water habits and Hydration state
  useEffect(() => {
    const totalTodayMl = Math.max(0, (hydration.todayLogs || []).reduce((acc, curr) => acc + (curr.amountMl || 0), 0));
    const targetMl = hydration.targetMl || 3000;
    const isGoalMet = totalTodayMl >= targetMl;
    const todayStr = new Date().toISOString().split('T')[0];

    setHabits(prev => {
      let hasChanges = false;
      const next = prev.map(h => {
        const isWater = Boolean(h.syncHydration) ||
          h.name.toLowerCase().includes('water') ||
          h.name.toLowerCase().includes('hydration') ||
          h.id === 'hab_1';

        if (!isWater) return h;

        const hUnit = (h.unit || hydration.preferredUnit || 'ml').toLowerCase();
        const isLitre = ['l', 'litre', 'litres'].includes(hUnit);
        const isGlasses = ['glasses', 'glass', 'gl'].includes(hUnit);

        const counterVal = isLitre 
          ? Math.max(0, Math.round((totalTodayMl / 1000) * 100) / 100)
          : isGlasses
            ? Math.max(0, Math.round(totalTodayMl / 250))
            : Math.max(0, Math.round(totalTodayMl));

        const targetVal = isLitre
          ? Math.round((targetMl / 1000) * 10) / 10
          : isGlasses
            ? Math.max(1, Math.round(targetMl / 250))
            : targetMl;

        const wasMet = !!h.completionHistory?.[todayStr];
        if (
          h.counterValue === counterVal &&
          h.targetCount === targetVal &&
          wasMet === isGoalMet &&
          h.syncHydration === true
        ) {
          return h;
        }

        hasChanges = true;
        return {
          ...h,
          counterValue: counterVal,
          targetCount: targetVal,
          syncHydration: true,
          completionHistory: {
            ...(h.completionHistory || {}),
            [todayStr]: isGoalMet,
          },
        };
      });

      return hasChanges ? next : prev;
    });
  }, [hydration]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_inbox`, inboxItems);
  }, [inboxItems]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_tasks`, tasks);
  }, [tasks]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_list_groups`, listGroups);
  }, [listGroups]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_todo_lists`, todoLists);
  }, [todoLists]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_goals`, goals);
  }, [goals]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_bills`, bills);
  }, [bills]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_applock`, stripPlaintextPin(appLock));
  }, [appLock]);

  // Lock on background / resume after configured delay (no content flash on instant/resume lock)
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleBackground = () => {
      const current = appLockRef.current;
      if (!current.isEnabled || !hasConfiguredPin(current)) return;
      appBackgroundedAtRef.current = Date.now();
      if (current.requireOnResume || (current.autoLockDelayMinutes ?? 5) === 0) {
        const lockedNext: AppLockConfig = {
          ...stripPlaintextPin(current),
          isLocked: true,
          lastBackgroundAt: appBackgroundedAtRef.current,
        };
        appLockRef.current = lockedNext;
        setAppLock(lockedNext);
        persistAppLockConfig(lockedNext, localStorage, `${LOCAL_STORAGE_KEY}_applock`);
      }
    };

    const handleForeground = () => {
      const current = appLockRef.current;
      if (!current.isEnabled || !hasConfiguredPin(current)) {
        appBackgroundedAtRef.current = null;
        return;
      }
      if (shouldLockAfterBackground(current, appBackgroundedAtRef.current, Date.now())) {
        const lockedNext: AppLockConfig = {
          ...stripPlaintextPin(current),
          isLocked: true,
          lastBackgroundAt: undefined,
        };
        appLockRef.current = lockedNext;
        setAppLock(lockedNext);
        persistAppLockConfig(lockedNext, localStorage, `${LOCAL_STORAGE_KEY}_applock`);
      }
      appBackgroundedAtRef.current = null;
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        handleBackground();
      } else {
        handleForeground();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    let removeCapListener: (() => void) | null = null;
    const capApp = (window as unknown as {
      Capacitor?: { Plugins?: { App?: { addListener?: (ev: string, cb: (s: { isActive?: boolean }) => void) => unknown } } };
    })?.Capacitor?.Plugins?.App;
    if (capApp && typeof capApp.addListener === 'function') {
      try {
        const maybe = capApp.addListener('appStateChange', (state: { isActive?: boolean }) => {
          if (state?.isActive === false) {
            handleBackground();
          } else if (state?.isActive === true) {
            handleForeground();
          }
        });
        if (maybe && typeof (maybe as Promise<{ remove?: () => void }>).then === 'function') {
          (maybe as Promise<{ remove?: () => void }>)
            .then(handle => {
              removeCapListener = () => handle?.remove?.();
            })
            .catch(() => {});
        } else if (maybe && typeof (maybe as { remove?: () => void }).remove === 'function') {
          removeCapListener = () => (maybe as { remove?: () => void }).remove?.();
        }
      } catch {
        // Ignore if Capacitor App plugin is unavailable
      }
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      removeCapListener?.();
    };
  }, []);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_habits`, habits);
  }, [habits]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_routines`, routines);
  }, [routines]);
  useEffect(() => {
    scheduleStorageWrite(`${LOCAL_STORAGE_KEY}_widgets`, widgets);
  }, [widgets]);

  // Push in-app notification helper
  const pushNotification = useCallback(
    (
      title: string,
      body: string,
      category: AppNotification['category'],
      options?: {
        sound?: 'pill' | 'water' | 'task' | 'alarm' | 'drop' | 'drip';
        taskId?: string;
        entityId?: string;
        scheduledTime?: string;
        occurrenceDate?: string;
        subtaskId?: string;
        payload?: NotificationPayloadV1;
        source?: AppNotification['source'];
        vibrate?: boolean;
        silent?: boolean;
        skipSound?: boolean;
        notificationStyle?: import('../types').NotificationDisplayStyle;
      }
    ) => {
      // Rapid deduplication check: ignore duplicate toast within 2 seconds
      const now = Date.now();
      const dedupKey = `${title}__${body}`;
      if (lastNotifRef.current[dedupKey] && now - lastNotifRef.current[dedupKey] < 2000) {
        return;
      }
      lastNotifRef.current[dedupKey] = now;

      const resolvedEntityId = options?.entityId || options?.taskId;
      const resolvedPayload =
        options?.payload ||
        buildNotificationPayload({
          type: options?.source || category,
          id: resolvedEntityId,
          occurrenceDate: options?.occurrenceDate,
          scheduledTime: options?.scheduledTime,
          subtaskId: options?.subtaskId,
        });
      const newNotif: AppNotification = {
        id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title,
        body,
        category,
        timestamp: new Date().toISOString(),
        scheduledTime: options?.scheduledTime,
        occurrenceDate: resolvedPayload.occurrenceDate,
        read: Boolean(options?.silent),
        taskId: options?.taskId,
        entityId: resolvedEntityId,
        source: options?.source,
        payload: resolvedPayload,
      };
      setNotificationHistory(prev => [newNotif, ...prev.slice(0, 100)]);

      if (options?.silent) return;

      setNotifications(prev => [newNotif, ...prev.slice(0, 40)]);

      // Trigger sound and native alert (default to gentle task chime, never alarm!)
      const soundType =
        options?.sound ||
        (category === 'medication' ? 'pill' : category === 'water' ? 'water' : 'task');
      notificationService.notify(title, {
        body,
        sound: soundType,
        taskId: options?.taskId,
        entityId: resolvedEntityId,
        scheduledTime: options?.scheduledTime,
        occurrenceDate: resolvedPayload.occurrenceDate,
        subtaskId: resolvedPayload.subtaskId,
        payload: resolvedPayload,
        category: options?.source || category,
        tag: resolvedEntityId ? `${options?.source || category}_${resolvedEntityId}` : undefined,
        vibrate: options?.vibrate,
        skipSound: options?.skipSound,
        notificationStyle: options?.notificationStyle,
      });
    },
    []
  );

  // Unified Focus Session Store (single source of truth for task, habit, goal & free focus timers)
  const tasksLookupRef = useRef(tasks);
  tasksLookupRef.current = tasks;
  const habitsLookupRef = useRef(habits);
  habitsLookupRef.current = habits;
  const goalsLookupRef = useRef(goals);
  goalsLookupRef.current = goals;

  const focusSession = useFocusSessionStore({
    onIncrementTaskPomodoro: useCallback((taskId: string) => {
      setTasks(currTasks =>
        currTasks.map(t =>
          t.id === taskId
            ? { ...t, completedPomodoros: (t.completedPomodoros || 0) + 1 }
            : t
        )
      );
    }, []),
    onAddLog: useCallback((entry: PomodoroSession) => {
      setPomodoroLogs(prev => [entry, ...prev]);
    }, []),
    onNotify: pushNotification,
    resolveItemTitle: useCallback((itemType, itemId) => {
      if (itemType === 'task') {
        return tasksLookupRef.current.find(t => t.id === itemId)?.title;
      }
      if (itemType === 'habit') {
        return habitsLookupRef.current.find(h => h.id === itemId)?.name;
      }
      if (itemType === 'goal') {
        return goalsLookupRef.current.find(g => g.id === itemId)?.title;
      }
      return undefined;
    }, []),
    onOpenFocus: useCallback(() => {
      setIsSidebarCollapsed(true);
      setActiveTab('focus');
    }, [setActiveTab, setIsSidebarCollapsed]),
  });

  // Helper to parse any date format (YYYY-MM-DD, DD/MM/YYYY, ISO) and HH:mm to milliseconds
  const parseDateTimeToTimestamp = (dateStr?: string, timeStr: string = '00:00'): number | null => {
    if (!dateStr) return null;
    let year = 0;
    let month = 0;
    let day = 0;

    const trimmed = dateStr.trim();
    if (/^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{4}$/.test(trimmed)) {
      // DD/MM/YYYY
      const parts = trimmed.split(/[\/\-\.]/).map(Number);
      day = parts[0];
      month = parts[1];
      year = parts[2];
    } else if (/^\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2}/.test(trimmed)) {
      // YYYY-MM-DD
      const parts = trimmed.split(/[\/\-\.T]/).map(Number);
      year = parts[0];
      month = parts[1];
      day = parts[2];
    } else {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) {
        year = d.getFullYear();
        month = d.getMonth() + 1;
        day = d.getDate();
      } else {
        return null;
      }
    }

    const [hStr, mStr] = (timeStr || '00:00').split(':');
    const hours = parseInt(hStr, 10) || 0;
    const minutes = parseInt(mStr, 10) || 0;

    const target = new Date(year, month - 1, day, hours, minutes, 0, 0);
    const ts = target.getTime();
    return isNaN(ts) ? null : ts;
  };

  const remindedScheduleKeysRef = useRef<Set<string>>(new Set());
  const remindedTaskKeysRef = useRef<Set<string>>(new Set());
  const reminderStateRef = useRef<{
    medications: Medication[];
    doseLogs: DoseLog[];
    tasks: TaskItem[];
    scheduleItems: ScheduleItem[];
    habits: Habit[];
    routines: Routine[];
    bills: Bill[];
    goals: Goal[];
    quotes: QuoteItem[];
  }>({
    medications,
    doseLogs,
    tasks,
    scheduleItems,
    habits,
    routines,
    bills,
    goals,
    quotes: [],
  });

  useEffect(() => {
    reminderStateRef.current = {
      ...reminderStateRef.current,
      medications,
      doseLogs,
      tasks,
      scheduleItems,
      habits,
      routines,
      bills,
      goals,
    };
  }, [medications, doseLogs, tasks, scheduleItems, habits, routines, bills, goals]);

  const checklistHandlersRef = useRef<{
    toggleSubtask: (taskId: string, subtaskId: string) => void;
    updateHabitSubSteps: (habitId: string, subSteps: HabitStep[], dateStr: string) => void;
    updateRoutineItemSubSteps: (routineId: string, itemId: string, subSteps: HabitStep[], dateStr: string) => void;
    toggleGoalMilestone: (goalId: string, milestoneId: string) => void;
    logDose: (medicationId: string, scheduledTime: string, status: 'taken' | 'skipped' | 'snoozed', options?: { occurrenceDate?: string; silent?: boolean }) => void;
  } | null>(null);

  useEffect(() => {
    notificationService.registerChecklistDataProvider(() => ({
      tasks: reminderStateRef.current.tasks,
      scheduleItems: reminderStateRef.current.scheduleItems,
      habits: reminderStateRef.current.habits,
      routines: reminderStateRef.current.routines,
      medications: reminderStateRef.current.medications,
      doseLogs: reminderStateRef.current.doseLogs,
      bills: reminderStateRef.current.bills,
      goals: reminderStateRef.current.goals,
      quotes: reminderStateRef.current.quotes,
    }));
    return () => {
      notificationService.registerChecklistDataProvider(null);
    };
  }, []);

  const [pendingDeepLinkConfirm, setPendingDeepLinkConfirm] = useState<{
    title: string;
    target: NotificationRouteTarget;
  } | null>(null);

  const executeResolvedDeepLink = useCallback(
    (target: NotificationRouteTarget, closeDrawers = true) => {
      if (closeDrawers) {
        setIsNotificationDrawerOpen(false);
        setIsAIChatOpen(false);
        setIsSidebarCollapsed(true);
      }

      if (target.occurrenceDate && (target.tab === 'planner' || target.tab === 'habits')) {
        setSelectedDate(target.occurrenceDate);
      }

      setActiveTab(target.tab);

      if (target.toastMessage) {
        showAndroidToast(target.toastMessage, 2800, 'default');
      }

      if (target.status !== 'missing') {
        const detail = createDeepLinkDetail(target);
        publishDeepLinkDetail(detail);
        // Dispatch legacy jump events for components that still listen to them
        if (target.itemType === 'task' && target.itemId) {
          window.dispatchEvent(
            new CustomEvent('jivanos-jump-task', { detail: { id: target.itemId, taskId: target.itemId } })
          );
        } else if (target.itemType === 'habit' && target.itemId) {
          window.dispatchEvent(
            new CustomEvent('jivanos-jump-habit', { detail: { id: target.itemId } })
          );
        } else if (target.itemType === 'goal' && target.itemId) {
          window.dispatchEvent(
            new CustomEvent('jivanos-jump-goal', { detail: { id: target.itemId } })
          );
        }
      }
    },
    [setActiveTab, setIsAIChatOpen, setIsNotificationDrawerOpen, setIsSidebarCollapsed, setSelectedDate]
  );

  const navigateFromNotification = useCallback(
    (
      rawPayload: unknown,
      options?: {
        bypassDirtyGuard?: boolean;
        bypassDedupe?: boolean;
        closeDrawers?: boolean;
        markReadId?: string;
        clearTag?: string;
      }
    ): boolean => {
      const parsed = parseNotificationPayload(rawPayload);
      if (!parsed) return false;

      if (!options?.bypassDedupe && !shouldHandleNotificationTap(buildNotificationTapKey(parsed))) {
        return false;
      }

      if (options?.clearTag) {
        void notificationService.clearNotificationByTag(options.clearTag);
      }

      if (options?.markReadId) {
        setNotifications(prev =>
          prev.map(n => (n.id === options.markReadId ? { ...n, read: true } : n))
        );
      }

      const curr = reminderStateRef.current;
      const target = resolveNotificationTarget(parsed, {
        tasks: curr.tasks,
        scheduleItems: curr.scheduleItems,
        habits: curr.habits,
        routines: curr.routines,
        medications: curr.medications,
        bills: curr.bills,
        goals: curr.goals,
        quotes: curr.quotes,
      });
      if (!target) return false;

      if (!options?.bypassDirtyGuard && hasDirtyForms()) {
        setPendingDeepLinkConfirm({
          title: 'You have unsaved changes. Leave this form to open the notification?',
          target,
        });
        return true;
      }

      executeResolvedDeepLink(target, options?.closeDrawers !== false);
      return true;
    },
    [executeResolvedDeepLink]
  );

  const confirmPendingDeepLink = useCallback(() => {
    setPendingDeepLinkConfirm(prev => {
      if (prev) {
        executeResolvedDeepLink(prev.target, true);
      }
      return null;
    });
  }, [executeResolvedDeepLink]);

  const cancelPendingDeepLink = useCallback(() => {
    setPendingDeepLinkConfirm(null);
  }, []);

  // Run catch-up for missed reminders in the last 12h (never re-firing OS/in-app alarms)
  // and log any past-due recurring tasks on open without mutating task due dates.
  const runOpenCatchUpCheck = useCallback(() => {
    const curr = reminderStateRef.current;
    const shownSet = loadShownMissedReminderIds();
    const {
      missedNotifications,
      newShownIds,
      suppressedScheduleKeys,
      suppressedTaskKeys,
    } = collectMissedRemindersLast12Hours({
      tasks: curr.tasks,
      medications: curr.medications,
      doseLogs: curr.doseLogs,
      habits: curr.habits,
      routines: curr.routines,
      scheduleItems: curr.scheduleItems,
      bills: curr.bills,
      alreadyShownIds: shownSet,
    });

    suppressedScheduleKeys.forEach(k => remindedScheduleKeysRef.current.add(k));
    suppressedTaskKeys.forEach(k => remindedTaskKeysRef.current.add(k));

    if (newShownIds.length > 0) {
      newShownIds.forEach(id => shownSet.add(id));
      persistShownMissedReminderIds(shownSet);
    }

    if (missedNotifications.length > 0) {
      setNotificationHistory(prev => {
        const existingIds = new Set(prev.map(n => n.id));
        const fresh = missedNotifications.filter(n => !existingIds.has(n.id));
        return fresh.length > 0 ? [...fresh, ...prev].slice(0, 120) : prev;
      });
      setNotifications(prev => {
        const existingIds = new Set(prev.map(n => n.id));
        const fresh = missedNotifications.filter(n => !existingIds.has(n.id));
        return fresh.length > 0 ? [...fresh, ...prev].slice(0, 60) : prev;
      });
    }
  }, []);

  useEffect(() => {
    runOpenCatchUpCheck();
    const overdue = findPastDueRecurringTasks(reminderStateRef.current.tasks);
    if (overdue.count > 0) {
      console.info('[JivanOS Reminders] Past-due recurring tasks kept overdue on open', {
        count: overdue.count,
        taskIds: overdue.taskIds,
      });
    }
  }, [runOpenCatchUpCheck]);

  // Periodic Reminder / Scheduler Engine (Reads from ref to avoid re-running on every task/habit edit)
  useEffect(() => {
    const checkReminders = () => {
      const {
        medications: currMeds,
        doseLogs: currLogs,
        tasks: currTasks,
        scheduleItems: currSchedule,
        habits: currHabits,
        routines: currRoutines,
        bills: currBills,
      } = reminderStateRef.current;

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const localTodayStr = `${year}-${month}-${day}`;
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${currentHours}:${currentMinutes}`;
      const nowTs = now.getTime();

      const resolveTimingOffsetMs = (timing?: string): number => {
        switch (timing) {
          case '5m':
          case '5_min_before':
            return 5 * 60 * 1000;
          case '10m':
          case '10_min_before':
            return 10 * 60 * 1000;
          case '15m':
          case '15_min_before':
            return 15 * 60 * 1000;
          case '30m':
          case '30_min_before':
            return 30 * 60 * 1000;
          case '1h':
          case '1_hour_before':
            return 60 * 60 * 1000;
          case '2h':
          case '2_hours_before':
            return 2 * 60 * 60 * 1000;
          case '1d':
          case '1_day_before':
            return 24 * 60 * 60 * 1000;
          default:
            return 0;
        }
      };

      // 1. Check medication schedules and specific custom date-time alerts (shared due rules + 30m catch-up window)
      currMeds.forEach(med => {
        if (!isMedicationActiveOnDate(med, localTodayStr)) return;
        if (med.reminderType === 'none') return;
        if (!isMedicationDueOnDate(med, localTodayStr)) return;
        const medMode: 'alarm' | 'notification' = med.reminderType === 'alarm' ? 'alarm' : 'notification';

        if (isMedicationRegularFrequencyDueOnDate(med, localTodayStr)) {
          med.schedules.forEach(sched => {
            if (sched.reminderType === 'none') return;
            const schedMode: 'alarm' | 'notification' =
              (sched.reminderType || med.reminderType) === 'alarm' ? 'alarm' : 'notification';
            const schedTs = parseDateTimeToTimestamp(localTodayStr, sched.time);
            const diffMs = schedTs !== null ? nowTs - schedTs : -1;
            if (sched.time === currentTimeStr || (diffMs >= 0 && diffMs <= 30 * 60 * 1000)) {
              const alreadyLogged = currLogs.some(
                log =>
                  log.medicationId === med.id &&
                  log.scheduledTime === sched.time &&
                  log.loggedAt.startsWith(localTodayStr) &&
                  (log.status === 'taken' || log.status === 'skipped')
              );
              if (!alreadyLogged) {
                const medReminderKey = `med_${med.id}_${localTodayStr}_${sched.time}`;
                if (remindedScheduleKeysRef.current.has(medReminderKey)) return;
                remindedScheduleKeysRef.current.add(medReminderKey);

                const subtitle = `Scheduled for ${sched.label || sched.time} (${med.dosage})${med.instructions ? `. ${med.instructions}` : ''}`;
                const medNotifStyle = sched.notificationStyle || med.notificationStyle;
                window.dispatchEvent(
                  new CustomEvent('jivanos_trigger_alarm', {
                    detail: {
                      id: `${schedMode}-med-${med.id}-${sched.time}-${Date.now()}`,
                      source: 'medication',
                      title: med.name,
                      subtitle,
                      dueTime: sched.time,
                      scheduledTime: sched.time,
                      occurrenceDate: localTodayStr,
                      listIcon: '💊',
                      listLabel: 'Medications',
                      reminderType: schedMode,
                      notificationStyle: medNotifStyle,
                      rawId: med.id,
                      payload: buildNotificationPayload({
                        type: 'medication',
                        id: med.id,
                        occurrenceDate: localTodayStr,
                        scheduledTime: sched.time,
                      }),
                    },
                  })
                );

                if (schedMode === 'alarm') {
                  notificationService.notify(`🚨 Medication Due: ${med.name}`, {
                    body: subtitle,
                    sound: 'alarm',
                    category: 'medication',
                    entityId: med.id,
                    scheduledTime: sched.time,
                    occurrenceDate: localTodayStr,
                    tag: `alarm_med_${med.id}_${sched.time}`,
                    isAlarm: true,
                    notificationStyle: medNotifStyle,
                    skipSound: true,
                  });
                } else {
                  pushNotification(
                    `💊 Medication Due: ${med.name}`,
                    subtitle,
                    'medication',
                    {
                      sound: 'pill',
                      entityId: med.id,
                      scheduledTime: sched.time,
                      occurrenceDate: localTodayStr,
                      source: 'medication',
                      notificationStyle: medNotifStyle,
                      skipSound: true,
                    }
                  );
                }
              }
            }
          });
        }

        // Specific custom dates & times alerts (e.g., Nov 26, Nov 28, Nov 30 at 09:00)
        if (med.customDateTimes && med.customDateTimes.length > 0) {
          med.customDateTimes.forEach(cdt => {
            const cdtTs = parseDateTimeToTimestamp(cdt.date, cdt.time);
            const diffMs = cdtTs !== null ? nowTs - cdtTs : -1;
            if (cdt.date === localTodayStr && (cdt.time === currentTimeStr || (diffMs >= 0 && diffMs <= 30 * 60 * 1000))) {
              const alreadyLogged = currLogs.some(
                log =>
                  log.medicationId === med.id &&
                  log.scheduledTime === cdt.time &&
                  log.loggedAt.startsWith(cdt.date) &&
                  (log.status === 'taken' || log.status === 'skipped')
              );
              if (alreadyLogged) return;
              const medCustomKey = `med_custom_${med.id}_${cdt.date}_${cdt.time}_${cdt.id}`;
              if (remindedScheduleKeysRef.current.has(medCustomKey)) return;
              remindedScheduleKeysRef.current.add(medCustomKey);

              const subtitle = `${cdt.date} @ ${cdt.time} (${med.dosage})${med.instructions ? `. ${med.instructions}` : ''}`;
              window.dispatchEvent(
                new CustomEvent('jivanos_trigger_alarm', {
                  detail: {
                    id: `${medMode}-med-custom-${med.id}-${Date.now()}`,
                    source: 'medication',
                    title: med.name,
                    subtitle,
                    dueTime: cdt.time,
                    scheduledTime: cdt.time,
                    occurrenceDate: cdt.date,
                    listIcon: '💊',
                    listLabel: 'Medications',
                    reminderType: medMode,
                    notificationStyle: med.notificationStyle,
                    rawId: med.id,
                    payload: buildNotificationPayload({
                      type: 'medication',
                      id: med.id,
                      occurrenceDate: cdt.date,
                      scheduledTime: cdt.time,
                    }),
                  },
                })
              );

              if (medMode === 'alarm') {
                notificationService.notify(`🚨 Scheduled Medication: ${med.name}`, {
                  body: subtitle,
                  sound: 'alarm',
                  category: 'medication',
                  entityId: med.id,
                  scheduledTime: cdt.time,
                  occurrenceDate: cdt.date,
                  tag: `alarm_med_custom_${med.id}_${cdt.id}`,
                  isAlarm: true,
                  notificationStyle: med.notificationStyle,
                  skipSound: true,
                });
              } else {
                pushNotification(
                  `💊 Scheduled Medication: ${med.name}`,
                  subtitle,
                  'medication',
                  {
                    sound: 'pill',
                    entityId: med.id,
                    scheduledTime: cdt.time,
                    occurrenceDate: cdt.date,
                    source: 'medication',
                    notificationStyle: med.notificationStyle,
                    skipSound: true,
                  }
                );
              }
            }
          });
        }
      });

      // 2. Check task reminders and multi-alert triggers
      currTasks.forEach(task => {
        if (task.completed || task.archived || task.status === 'archived') return;

        // Backward-compatible safeguard: tasks with an explicit dueTime (!isAllDay) or alerts
        // default to 'notification' unless explicitly muted with reminderTiming === 'none'
        const hasTimedSchedule = Boolean(task.dueDate && task.dueTime && !task.isAllDay);
        const hasExplicitAlerts = Boolean(
          (task.alerts && task.alerts.length > 0) ||
          (task.dateSchedules && task.dateSchedules.some(ds => ds.alerts && ds.alerts.length > 0))
        );
        const effectiveReminderType: 'alarm' | 'notification' | 'none' =
          task.reminderType === 'alarm'
            ? 'alarm'
            : task.reminderType === 'notification'
              ? 'notification'
              : (task.reminderTiming as string) === 'none'
                ? 'none'
                : hasTimedSchedule || hasExplicitAlerts
                  ? 'notification'
                  : 'none';

        if (effectiveReminderType === 'none') return;

        // Check if task has an explicit 'on_time' alert in alerts array to prevent duplicate triggers
        const hasOnTimeAlert = Boolean(task.alerts && task.alerts.some(a => a.type === 'on_time'));
        const taskIsRecurring = Boolean(
          (task.recurring && task.recurring !== 'none') ||
          (task.repeatType && task.repeatType !== 'none')
        );

        // Exact due time reminder (fires only if not already handled by on_time multi-alert)
        if (!hasOnTimeAlert && task.dueDate && task.dueTime) {
          const taskDueTs = parseDateTimeToTimestamp(task.dueDate, task.dueTime);
          if (taskDueTs !== null) {
            const reminderKey = `task_due_${task.id}_${task.dueDate}_${task.dueTime}`;
            const diffMs = nowTs - taskDueTs;

            if (
              diffMs >= 0 &&
              diffMs <= 30 * 60 * 1000 &&
              !remindedTaskKeysRef.current.has(reminderKey)
            ) {
              remindedTaskKeysRef.current.add(reminderKey);
              const subtitle = `Due at ${task.dueTime} • ${task.category || task.project || 'Personal'}${task.location ? ` @ ${task.location}` : ''}`;

              window.dispatchEvent(
                new CustomEvent('jivanos_trigger_alarm', {
                  detail: {
                    id: `${effectiveReminderType}-task-${task.id}-${task.dueTime}-${Date.now()}`,
                    source: 'task',
                    title: task.title,
                    subtitle,
                    dueTime: task.dueTime,
                    listLabel: task.project || task.category || 'Tasks',
                    isRecurring: taskIsRecurring,
                    reminderType: effectiveReminderType,
                    notificationStyle: task.notificationStyle,
                    rawId: task.id,
                    occurrenceDate: task.dueDate,
                    payload: buildNotificationPayload({
                      type: 'task',
                      id: task.id,
                      occurrenceDate: task.dueDate,
                      scheduledTime: task.dueTime,
                    }),
                  },
                })
              );

              if (effectiveReminderType === 'alarm') {
                notificationService.notify(`🚨 Task Alert: ${task.title}`, {
                  body: subtitle,
                  sound: 'alarm',
                  category: 'task',
                  taskId: task.id,
                  entityId: task.id,
                  scheduledTime: task.dueTime,
                  occurrenceDate: task.dueDate,
                  tag: `alarm_task_${task.id}`,
                  isAlarm: true,
                  notificationStyle: task.notificationStyle,
                  skipSound: true,
                });
              } else {
                pushNotification(
                  `⏰ Task Due: ${task.title}`,
                  subtitle,
                  'task',
                  {
                    sound: 'drop',
                    taskId: task.id,
                    entityId: task.id,
                    scheduledTime: task.dueTime,
                    occurrenceDate: task.dueDate,
                    source: 'task',
                    notificationStyle: task.notificationStyle,
                    skipSound: true,
                  }
                );
              }
            }
          }
        }

        // Multi-alert checks (on_time, 5m, 10m, 15m, 30m, 1h, 2h, 1d, custom)
        if (task.alerts && task.alerts.length > 0 && task.dueDate) {
          const baseTime = task.dueTime || '09:00';
          const taskDueTs = parseDateTimeToTimestamp(task.dueDate, baseTime);

          if (taskDueTs !== null) {
            task.alerts.forEach(alert => {
              const alertKey = `task_alert_${task.id}_${alert.id || alert.type}_${alert.date || task.dueDate}_${alert.time || baseTime}`;
              if (alert.triggered || remindedTaskKeysRef.current.has(alertKey)) return;

              let alertTargetTs = taskDueTs;
              const offsetMs = resolveTimingOffsetMs(alert.type);
              if (alert.type === 'on_time') alertTargetTs = taskDueTs;
              else if (offsetMs > 0) alertTargetTs = taskDueTs - offsetMs;
              else if (alert.time) {
                const targetD = alert.date || task.dueDate;
                const directTs = parseDateTimeToTimestamp(targetD, alert.time);
                if (directTs !== null) alertTargetTs = directTs;
              } else if (alert.type === 'custom' && alert.customDateTime) {
                const customTs = new Date(alert.customDateTime).getTime();
                if (!isNaN(customTs)) alertTargetTs = customTs;
              }

              // Fire if alert time has arrived and is within last 30 minutes
              const alertDiffMs = nowTs - alertTargetTs;
              if (alertDiffMs >= 0 && alertDiffMs <= 30 * 60 * 1000) {
                remindedTaskKeysRef.current.add(alertKey);

                const finalReminderType = (alert as any).reminderType || effectiveReminderType || 'notification';
                const finalNotifStyle = alert.notificationStyle || task.notificationStyle;
                const subtitle = `${alert.label || 'Task reminder'} • Due at ${alert.time || task.dueTime || 'today'}${task.location ? ` @ ${task.location}` : ''}`;

                if (finalReminderType === 'alarm' || finalReminderType === 'notification') {
                  window.dispatchEvent(
                    new CustomEvent('jivanos_trigger_alarm', {
                      detail: {
                        id: `${finalReminderType}-task-alert-${task.id}-${alert.id || alert.type}-${Date.now()}`,
                        source: 'task',
                        title: task.title,
                        subtitle,
                        dueTime: alert.time || task.dueTime,
                        listLabel: task.project || task.category || 'Tasks',
                        isRecurring: taskIsRecurring,
                        reminderType: finalReminderType,
                        notificationStyle: finalNotifStyle,
                        rawId: task.id,
                        occurrenceDate: alert.date || task.dueDate,
                        payload: buildNotificationPayload({
                          type: 'task',
                          id: task.id,
                          occurrenceDate: alert.date || task.dueDate,
                          scheduledTime: alert.time || task.dueTime,
                        }),
                      },
                    })
                  );
                }

                if (finalReminderType === 'alarm') {
                  notificationService.notify(`🚨 Task Alert: ${task.title}`, {
                    body: subtitle,
                    sound: 'alarm',
                    category: 'task',
                    taskId: task.id,
                    entityId: task.id,
                    scheduledTime: alert.time || task.dueTime,
                    occurrenceDate: alert.date || task.dueDate,
                    tag: `alarm_task_alert_${task.id}_${alert.id || alert.type}`,
                    isAlarm: true,
                    notificationStyle: finalNotifStyle,
                    skipSound: true,
                  });
                } else if (finalReminderType === 'notification') {
                  pushNotification(
                    `🔔 Reminder: ${task.title}`,
                    subtitle,
                    'task',
                    {
                      sound: 'drop',
                      taskId: task.id,
                      entityId: task.id,
                      scheduledTime: alert.time || task.dueTime,
                      occurrenceDate: alert.date || task.dueDate,
                      source: 'task',
                      notificationStyle: finalNotifStyle,
                      skipSound: true,
                    }
                  );
                } else if (finalReminderType === 'silent') {
                  pushNotification(
                    `🔕 Silent Reminder: ${task.title}`,
                    subtitle,
                    'task',
                    {
                      silent: true,
                      taskId: task.id,
                      entityId: task.id,
                      occurrenceDate: alert.date || task.dueDate,
                      source: 'task',
                    }
                  );
                }
              }
            });
          }
        }

        // Also check task.dateSchedules for per-date reminders
        if (task.dateSchedules && task.dateSchedules.length > 0) {
          task.dateSchedules.forEach(ds => {
            if (ds.alerts && ds.alerts.length > 0 && ds.date) {
              ds.alerts.forEach(alert => {
                const alertTime = alert.time || ds.dueTime || task.dueTime || '09:00';
                const alertKey = `task_ds_alert_${task.id}_${alert.id || alertTime}_${ds.date}`;
                if (alert.triggered || remindedTaskKeysRef.current.has(alertKey)) return;

                let targetTs = parseDateTimeToTimestamp(ds.date, alertTime);
                if (targetTs !== null && alert.type !== 'custom') {
                  targetTs -= resolveTimingOffsetMs(alert.type);
                }
                if (targetTs !== null) {
                  const alertDiffMs = nowTs - targetTs;
                  if (alertDiffMs >= 0 && alertDiffMs <= 30 * 60 * 1000) {
                    remindedTaskKeysRef.current.add(alertKey);
                    const finalReminderType = (alert as any).reminderType || effectiveReminderType || 'notification';
                    const finalNotifStyle = alert.notificationStyle || task.notificationStyle;
                    const subtitle = `${alert.label || 'Task reminder'} • Scheduled for ${ds.date} at ${alertTime}`;

                    window.dispatchEvent(
                      new CustomEvent('jivanos_trigger_alarm', {
                        detail: {
                          id: `${finalReminderType}-task-schedule-${task.id}-${ds.date}-${alert.id || alertTime}`,
                          source: 'task',
                          title: task.title,
                          subtitle,
                          dueTime: alertTime,
                          listLabel: task.project || task.category || 'Tasks',
                          isRecurring: taskIsRecurring,
                          reminderType: finalReminderType === 'alarm' ? 'alarm' : 'notification',
                          notificationStyle: finalNotifStyle,
                          rawId: task.id,
                          occurrenceDate: ds.date,
                          payload: buildNotificationPayload({
                            type: 'task',
                            id: task.id,
                            occurrenceDate: ds.date,
                            scheduledTime: alertTime,
                          }),
                        },
                      })
                    );

                    if (finalReminderType === 'alarm') {
                      notificationService.notify(`🚨 Task Alert: ${task.title}`, {
                        body: subtitle,
                        sound: 'alarm',
                        category: 'task',
                        taskId: task.id,
                        entityId: task.id,
                        scheduledTime: alertTime,
                        occurrenceDate: ds.date,
                        tag: `alarm_task_ds_${task.id}_${ds.date}`,
                        isAlarm: true,
                        notificationStyle: finalNotifStyle,
                        skipSound: true,
                      });
                    } else {
                      pushNotification(
                        `🔔 Reminder: ${task.title}`,
                        subtitle,
                        'task',
                        {
                          sound: 'drop',
                          taskId: task.id,
                          entityId: task.id,
                          scheduledTime: alertTime,
                          occurrenceDate: ds.date,
                          source: 'task',
                          notificationStyle: finalNotifStyle,
                          skipSound: true,
                        }
                      );
                    }
                  }
                }
              });
            }
          });
        }
      });

      // 3. Check Timeline / Schedule Reminders & Alarms (supporting one-time & recurrence + all offset formats)
      currSchedule.forEach(item => {
        if (item.completed) return;
        if (!isScheduleItemOnDate(item, localTodayStr)) return;

        const baseTime = item.startTime || '09:00';
        const itemTs = parseDateTimeToTimestamp(localTodayStr, baseTime);
        if (itemTs === null) return;

        const timing = item.reminderTiming || 'on_time';
        if (timing === 'none') return;
        if (item.reminderType === 'none') return;
        const schedMode: 'alarm' | 'notification' = item.reminderType === 'alarm' ? 'alarm' : 'notification';

        const targetTs = itemTs - resolveTimingOffsetMs(timing);
        const reminderKey = `sched_${item.id}_${localTodayStr}_${item.startTime}_${timing}`;
        const diffMs = nowTs - targetTs;

        if (diffMs >= 0 && diffMs <= 30 * 60 * 1000 && !remindedScheduleKeysRef.current.has(reminderKey)) {
          remindedScheduleKeysRef.current.add(reminderKey);
          const subtitle = `${item.startTime} - ${item.endTime} • ${item.category || 'Timeline'}${item.location ? ` @ ${item.location}` : ''}`;

          window.dispatchEvent(
            new CustomEvent('jivanos_trigger_alarm', {
              detail: {
                id: `${schedMode}-sched-${item.id}-${Date.now()}`,
                source: 'schedule',
                title: item.title,
                subtitle,
                dueTime: item.startTime,
                listIcon: '📅',
                listLabel: item.category || 'Timeline',
                isRecurring: Boolean(item.repeatType && item.repeatType !== 'none'),
                reminderType: schedMode,
                notificationStyle: item.notificationStyle,
                rawId: item.id,
                occurrenceDate: localTodayStr,
                payload: buildNotificationPayload({
                  type: 'schedule',
                  id: item.id,
                  occurrenceDate: localTodayStr,
                  scheduledTime: item.startTime,
                }),
              },
            })
          );

          if (schedMode === 'alarm') {
            notificationService.notify(`⏰ Timeline Alarm: ${item.title}`, {
              body: subtitle,
              sound: 'alarm',
              category: 'schedule',
              entityId: item.id,
              scheduledTime: item.startTime,
              occurrenceDate: localTodayStr,
              tag: `alarm_sched_${item.id}`,
              isAlarm: true,
              notificationStyle: item.notificationStyle,
              skipSound: true,
            });
          } else {
            pushNotification(
              `🔔 Task Reminder: ${item.title}`,
              subtitle,
              'task',
              {
                sound: 'task',
                entityId: item.id,
                scheduledTime: item.startTime,
                occurrenceDate: localTodayStr,
                source: 'schedule',
                notificationStyle: item.notificationStyle,
                skipSound: true,
              }
            );
          }
        }
      });

      // 4. Check Habits & Routines Reminders (shared due rules with 30m catch-up window)
      const habitIdSet = new Set<string>();
      currHabits.forEach(habit => {
        habitIdSet.add(habit.id);
        if (habit.archived) return;
        if (!habit.reminderType || habit.reminderType === 'none') return;
        if (habit.completionHistory?.[localTodayStr]) return;
        if (!isHabitScheduledForDate(habit, localTodayStr)) return;

        const habitTimes: string[] = [];
        if (habit.reminderTime) habitTimes.push(habit.reminderTime);
        if (Array.isArray(habit.reminderTimes)) {
          habit.reminderTimes.forEach(t => {
            if (t && !habitTimes.includes(t)) habitTimes.push(t);
          });
        }
        if (habit.customDateTimes && habit.customDateTimes.length > 0) {
          habit.customDateTimes.forEach(cdt => {
            if (cdt.date === localTodayStr && cdt.time && !habitTimes.includes(cdt.time)) {
              habitTimes.push(cdt.time);
            }
          });
        }

        habitTimes.forEach(timeStr => {
          const habitTs = parseDateTimeToTimestamp(localTodayStr, timeStr);
          const diffMs = habitTs !== null ? nowTs - habitTs : -1;
          const habitReminderKey = `habit_${habit.id}_${localTodayStr}_${timeStr}`;
          if ((currentTimeStr === timeStr || (diffMs >= 0 && diffMs <= 30 * 60 * 1000)) && !remindedScheduleKeysRef.current.has(habitReminderKey)) {
            remindedScheduleKeysRef.current.add(habitReminderKey);
            const habitMode: 'alarm' | 'notification' = habit.reminderType === 'alarm' ? 'alarm' : 'notification';
            const subtitle = `Scheduled at ${timeStr} • Keep your ${habit.currentStreak || 0}d streak going!`;

            window.dispatchEvent(
              new CustomEvent('jivanos_trigger_alarm', {
                detail: {
                  id: `${habitMode}-habit-${habit.id}-${Date.now()}`,
                  source: 'habit',
                  title: habit.name,
                  subtitle,
                  dueTime: timeStr,
                  listIcon: habit.icon || '🔥',
                  listLabel: 'Habits',
                  isRecurring: true,
                  reminderType: habitMode,
                  notificationStyle: habit.notificationStyle,
                  rawId: habit.id,
                  occurrenceDate: localTodayStr,
                  payload: buildNotificationPayload({
                    type: 'habit',
                    id: habit.id,
                    occurrenceDate: localTodayStr,
                    scheduledTime: timeStr,
                  }),
                },
              })
            );

            if (habitMode === 'alarm') {
              notificationService.notify(`⏰ Habit Alarm: ${habit.name}`, {
                body: subtitle,
                sound: 'alarm',
                category: 'habit',
                entityId: habit.id,
                scheduledTime: timeStr,
                occurrenceDate: localTodayStr,
                tag: `alarm_habit_${habit.id}`,
                isAlarm: true,
                notificationStyle: habit.notificationStyle,
                skipSound: true,
              });
            } else {
              pushNotification(
                `🔔 Habit Reminder: ${habit.name}`,
                subtitle,
                'habit',
                {
                  sound: 'water',
                  entityId: habit.id,
                  scheduledTime: timeStr,
                  occurrenceDate: localTodayStr,
                  source: 'habit',
                  notificationStyle: habit.notificationStyle,
                  skipSound: true,
                }
              );
            }
          }
        });
      });

      currRoutines.forEach(routine => {
        (routine.items || []).forEach(item => {
          if (habitIdSet.has(item.id)) return;
          if (item.archived || !item.reminderType || item.reminderType === 'none') return;
          const isDoneToday =
            Boolean(item.completionHistory?.[localTodayStr]) ||
            (!item.completionHistory && Boolean(item.completed));
          if (isDoneToday) return;
          if (!isRoutineItemDueOnDate(item, localTodayStr)) return;
          const rTime = item.reminderTime || item.scheduledTime;
          if (!rTime) return;

          const rTs = parseDateTimeToTimestamp(localTodayStr, rTime);
          const diffMs = rTs !== null ? nowTs - rTs : -1;
          const routineKey = `routine_${item.id}_${localTodayStr}_${rTime}`;
          if ((currentTimeStr === rTime || (diffMs >= 0 && diffMs <= 30 * 60 * 1000)) && !remindedScheduleKeysRef.current.has(routineKey)) {
            remindedScheduleKeysRef.current.add(routineKey);
            const rMode: 'alarm' | 'notification' = item.reminderType === 'alarm' ? 'alarm' : 'notification';
            const subtitle = `${routine.name} • Scheduled at ${rTime}`;

            window.dispatchEvent(
              new CustomEvent('jivanos_trigger_alarm', {
                detail: {
                  id: `${rMode}-routine-${item.id}-${Date.now()}`,
                  source: 'habit',
                  title: item.title,
                  subtitle,
                  dueTime: rTime,
                  listIcon: item.icon || '🔥',
                  listLabel: routine.name,
                  isRecurring: true,
                  reminderType: rMode,
                  notificationStyle: item.notificationStyle,
                  rawId: item.id,
                  occurrenceDate: localTodayStr,
                  payload: buildNotificationPayload({
                    type: 'habit',
                    id: item.id,
                    occurrenceDate: localTodayStr,
                    scheduledTime: rTime,
                  }),
                },
              })
            );

            if (rMode === 'alarm') {
              notificationService.notify(`⏰ Routine Alarm: ${item.title}`, {
                body: subtitle,
                sound: 'alarm',
                category: 'habit',
                entityId: item.id,
                scheduledTime: rTime,
                occurrenceDate: localTodayStr,
                tag: `alarm_routine_${item.id}`,
                isAlarm: true,
                notificationStyle: item.notificationStyle,
                skipSound: true,
              });
            } else {
              pushNotification(
                `🔔 Routine Reminder: ${item.title}`,
                subtitle,
                'habit',
                {
                  sound: 'water',
                  entityId: item.id,
                  scheduledTime: rTime,
                  occurrenceDate: localTodayStr,
                  source: 'habit',
                  notificationStyle: item.notificationStyle,
                  skipSound: true,
                }
              );
            }
          }
        });
      });

      // 5. Check Bill reminders
      currBills.forEach(bill => {
        if (bill.status === 'paid' || bill.isPaid || bill.archived) return;
        if (!bill.reminderType || bill.reminderType === 'none') return;
        const dueDateObj = new Date(bill.dueDate);
        if (isNaN(dueDateObj.getTime())) return;

        // Calculate reminder date
        const reminderDateObj = new Date(dueDateObj);
        reminderDateObj.setDate(dueDateObj.getDate() - (bill.reminderDaysBefore || 0));
        const reminderDateStr = `${reminderDateObj.getFullYear()}-${String(reminderDateObj.getMonth() + 1).padStart(2, '0')}-${String(reminderDateObj.getDate()).padStart(2, '0')}`;

        const billTs = parseDateTimeToTimestamp(reminderDateStr, '09:00');
        const diffMs = billTs !== null ? nowTs - billTs : -1;
        if (localTodayStr === reminderDateStr && (currentTimeStr === '09:00' || (diffMs >= 0 && diffMs <= 30 * 60 * 1000))) {
          const billReminderKey = `bill_${bill.id}_${localTodayStr}`;
          if (!remindedScheduleKeysRef.current.has(billReminderKey)) {
            remindedScheduleKeysRef.current.add(billReminderKey);
            const billMode: 'alarm' | 'notification' = bill.reminderType === 'alarm' ? 'alarm' : 'notification';
            const subtitle = `Due on ${bill.dueDate} • Amount: ₹${bill.amount}`;

            window.dispatchEvent(
              new CustomEvent('jivanos_trigger_alarm', {
                detail: {
                  id: `${billMode}-bill-${bill.id}-${Date.now()}`,
                  source: 'bill',
                  title: bill.title,
                  subtitle,
                  dueTime: '09:00',
                  listIcon: '💳',
                  listLabel: 'Bills',
                  isRecurring: bill.recurring !== 'one_time',
                  reminderType: billMode,
                  notificationStyle: bill.notificationStyle,
                  rawId: bill.id,
                  occurrenceDate: bill.dueDate.slice(0, 10),
                  payload: buildNotificationPayload({
                    type: 'bill',
                    id: bill.id,
                    occurrenceDate: bill.dueDate,
                    scheduledTime: '09:00',
                  }),
                },
              })
            );

            if (billMode === 'alarm') {
              notificationService.notify(`🚨 Bill Alarm: ${bill.title}`, {
                body: subtitle,
                sound: 'alarm',
                category: 'bill',
                entityId: bill.id,
                scheduledTime: '09:00',
                occurrenceDate: bill.dueDate.slice(0, 10),
                tag: `alarm_bill_${bill.id}`,
                isAlarm: true,
                notificationStyle: bill.notificationStyle,
                skipSound: true,
              });
            } else {
              pushNotification(
                `🔔 Bill Reminder: ${bill.title}`,
                subtitle,
                'bill',
                {
                  sound: 'task',
                  entityId: bill.id,
                  scheduledTime: '09:00',
                  occurrenceDate: bill.dueDate.slice(0, 10),
                  source: 'bill',
                  notificationStyle: bill.notificationStyle,
                  skipSound: true,
                }
              );
            }
          }
        }
      });
    };

    // Listen for custom in-app push notifications (e.g. from Test button)
    const handlePushToast = (e: Event) => {
      const ce = e as CustomEvent<{ title: string; body: string; category?: AppNotification['category']; sound?: any }>;
      if (ce.detail) {
        pushNotification(ce.detail.title, ce.detail.body, ce.detail.category || 'task', { sound: ce.detail.sound || 'task' });
      }
    };
    window.addEventListener('jivanos_push_toast', handlePushToast);

    // Defer first reminder scan slightly so initial boot renders without main-thread contention
    const initialReminderTimer = setTimeout(checkReminders, 1500);

    // Background Web Worker ticker (every 10s, unthrottled in background tabs)
    const unsubscribeWorker = notificationService.subscribeTick(checkReminders);

    // Also re-check immediately when tab gains focus or screen turns on
    const handleVisibilityOrFocus = () => {
      soundEngine.resume();
      runOpenCatchUpCheck();
      checkReminders();
    };
    window.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearTimeout(initialReminderTimer);
      unsubscribeWorker();
      window.removeEventListener('jivanos_push_toast', handlePushToast);
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [pushNotification]);

  // Handle Action button clicks from Service Worker, Capacitor, and in-app notifications
  useEffect(() => {
    const snoozeTaskByMinutes = (tId: string, minutes: number) => {
      const targetDate = new Date(Date.now() + minutes * 60 * 1000);
      const hh = String(targetDate.getHours()).padStart(2, '0');
      const mm = String(targetDate.getMinutes()).padStart(2, '0');
      const nextDueTime = `${hh}:${mm}`;
      const nextDueDate = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
      Array.from(remindedTaskKeysRef.current).forEach(k => {
        if (k.includes(tId)) remindedTaskKeysRef.current.delete(k);
      });
      setTasks(prev =>
        prev.map(t =>
          t.id === tId
            ? {
                ...t,
                dueDate: nextDueDate,
                dueTime: nextDueTime,
                isAllDay: false,
                reminderType: t.reminderType === 'alarm' ? 'alarm' : 'notification',
                lastDueRemindedAt: undefined,
                alerts: (t.alerts || []).map(a => ({ ...a, triggered: false })),
                updatedAt: new Date().toISOString(),
              }
            : t
        )
      );
      showAndroidToast(`Snoozed for ${minutes}m (${nextDueTime})`, 2400, 'default');
    };

    const handleSnooze = (e: Event) => {
      const customEvent = e as CustomEvent<{ taskId: string; minutes?: number }>;
      const tId = customEvent.detail?.taskId;
      if (!tId) return;
      snoozeTaskByMinutes(tId, customEvent.detail?.minutes || 5);
    };

    const handleComplete = (e: Event) => {
      const customEvent = e as CustomEvent<{ taskId: string }>;
      const tId = customEvent.detail?.taskId;
      if (!tId) return;
      setTasks(prev =>
        prev.map(t => {
          if (t.id !== tId) return t;
          const nextCompleted = true;
          return {
            ...t,
            completed: nextCompleted,
            status: 'done',
            completedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        })
      );
      showAndroidToast('Task marked done', 2200, 'success');
    };

    const handleUnifiedNotificationOpen = (e: Event) => {
      const ce = e as CustomEvent<{
        payload?: unknown;
        entityId?: string;
        taskId?: string;
        category?: string;
        scheduledTime?: string;
        occurrenceDate?: string;
        subtaskId?: string;
        tag?: string;
      }>;
      const detail = ce.detail;
      if (!detail) return;
      const payload =
        parseNotificationPayload(detail.payload) ||
        parseNotificationPayload(detail);
      if (!payload) return;
      navigateFromNotification(payload, {
        clearTag: detail.tag,
      });
    };

    const handleUnifiedNotificationAction = (e: Event) => {
      const ce = e as CustomEvent<{
        action: string;
        payload?: unknown;
        entityId?: string;
        taskId?: string;
        category?: string;
        scheduledTime?: string;
        occurrenceDate?: string;
        subItemId?: string;
        opId?: string;
        tag?: string;
      }>;
      const detail = ce.detail;
      if (!detail?.action) return;
      const action = detail.action;
      if (action === 'open' || action === 'tap') {
        handleUnifiedNotificationOpen(e);
        return;
      }

      const parsed =
        parseNotificationPayload(detail.payload) ||
        parseNotificationPayload(detail);
      const entityId = parsed?.id || detail.entityId || detail.taskId || '';
      const category = (parsed?.type || detail.category || 'task').toLowerCase();
      const scheduledTime = parsed?.scheduledTime || detail.scheduledTime;
      const occurrenceDate = parsed?.occurrenceDate || detail.occurrenceDate;

      if (isChecklistActionName(action) && parsed && entityId) {
        void (async () => {
          if (detail.opId && (await hasAppliedChecklistOp(detail.opId))) return;
          const liveData = reminderStateRef.current;
          const checklist = resolveItemChecklist(parsed, liveData);
          const stale = checkStaleChecklistAction(
            { action: action === 'tick_item' ? 'tick_item' : 'tick_next', subItemId: detail.subItemId },
            checklist
          );
          if (stale.skip || !checklist) {
            if (detail.opId) await markChecklistOpApplied(detail.opId);
            return;
          }
          const tickResult = applyChecklistTick(
            checklist.rows,
            checklist.autoCompleteRule,
            action === 'tick_item' ? detail.subItemId : undefined
          );
          if (!tickResult.changed || !tickResult.tickedRowId) {
            if (detail.opId) await markChecklistOpApplied(detail.opId);
            return;
          }

          const handlers = checklistHandlersRef.current;
          const targetDate = occurrenceDate || checklist.occurrenceDate || formatLocalDate();
          if (handlers) {
            if (checklist.itemType === 'task') {
              handlers.toggleSubtask(checklist.itemId, tickResult.tickedRowId);
            } else if (checklist.itemType === 'habit') {
              const nextSteps: HabitStep[] = tickResult.nextRows.map(r => ({
                id: r.id,
                text: r.text,
                completed: r.completed,
              }));
              if (checklist.isRoutineItem && checklist.routineId) {
                handlers.updateRoutineItemSubSteps(checklist.routineId, checklist.itemId, nextSteps, targetDate);
              } else {
                handlers.updateHabitSubSteps(checklist.itemId, nextSteps, targetDate);
              }
            } else if (checklist.itemType === 'goal') {
              handlers.toggleGoalMilestone(checklist.itemId, tickResult.tickedRowId);
            } else if (checklist.itemType === 'medication') {
              handlers.logDose(checklist.itemId, tickResult.tickedRowId, 'taken', {
                occurrenceDate: targetDate,
                silent: true,
              });
            }
          }

          if (detail.opId) await markChecklistOpApplied(detail.opId);

          const snapKey = buildChecklistSnapshotKey(parsed.type, parsed.id, parsed.occurrenceDate);
          const snap = await getChecklistSnapshot(snapKey);
          const notifTag = detail.tag || snap?.tag || `${parsed.type}_${parsed.id}`;

          if (tickResult.shouldDismissNotification) {
            await notificationService.clearNotificationByTag(notifTag);
            await deleteChecklistSnapshot(snapKey);
          } else {
            const title = snap?.title || 'Reminder';
            const baseBody = snap?.baseBody || '';
            const updatedChecklist = { ...checklist, rows: tickResult.nextRows };
            const content = buildChecklistNotificationContent({
              title,
              baseBody,
              checklist: updatedChecklist,
              maxActions: getPlatformMaxActions(),
              category: parsed.type,
            });
            await saveChecklistSnapshot({
              key: snapKey,
              title,
              baseBody,
              tag: notifTag,
              category: parsed.type,
              itemId: parsed.id,
              occurrenceDate: parsed.occurrenceDate,
              scheduledTime: parsed.scheduledTime,
              autoCompleteRule: checklist.autoCompleteRule,
              parentUpdatedAt: new Date().toISOString(),
              isRoutineItem: checklist.isRoutineItem,
              routineId: checklist.routineId,
              rows: tickResult.nextRows,
              updatedAt: Date.now(),
            });
            await notificationService.updateNotificationInPlace({
              tag: notifTag,
              title,
              content,
              payload: buildNotificationPayload({
                type: parsed.type,
                id: parsed.id,
                occurrenceDate: parsed.occurrenceDate,
                scheduledTime: parsed.scheduledTime,
              }),
              category: parsed.type,
              occurrenceDate: parsed.occurrenceDate,
              scheduledTime: parsed.scheduledTime,
            });
          }
        })();
        return;
      }

      if (detail.tag) {
        void notificationService.clearNotificationByTag(detail.tag);
      }
      if ((action === 'done' || action === 'taken' || action === 'complete') && parsed?.id) {
        void deleteChecklistSnapshot(
          buildChecklistSnapshotKey(parsed.type, parsed.id, parsed.occurrenceDate)
        );
      }

      const now = new Date();
      const localTodayStr = occurrenceDate || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const fallbackTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      if (action.startsWith('snooze')) {
        const parsedMins = parseInt(action.replace(/[^0-9]/g, ''), 10) || 5;
        if (category === 'task' && entityId) {
          snoozeTaskByMinutes(entityId, parsedMins);
        } else if (category === 'medication' && entityId) {
          const med = reminderStateRef.current.medications.find(m => m.id === entityId);
          if (med) {
            const snoozeLog: DoseLog = {
              id: `log_${Date.now()}`,
              medicationId: entityId,
              medicationName: med.name,
              scheduledTime: scheduledTime || fallbackTime,
              loggedAt: now.toISOString(),
              status: 'snoozed',
              updatedAt: now.toISOString(),
            };
            setDoseLogs(prev => [snoozeLog, ...prev]);
          }
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('jivanos_trigger_alarm', {
                detail: {
                  id: `snooze-med-${entityId}-${Date.now()}`,
                  source: 'medication',
                  title: med?.name || 'Medication Reminder',
                  subtitle: `Snoozed dose (${med?.dosage || ''})`,
                  dueTime: scheduledTime || fallbackTime,
                  scheduledTime: scheduledTime || fallbackTime,
                  occurrenceDate: localTodayStr,
                  reminderType: med?.reminderType === 'alarm' ? 'alarm' : 'notification',
                  rawId: entityId,
                  payload: buildNotificationPayload({
                    type: 'medication',
                    id: entityId,
                    occurrenceDate: localTodayStr,
                    scheduledTime: scheduledTime || fallbackTime,
                  }),
                },
              })
            );
          }, parsedMins * 60 * 1000);
          showAndroidToast(`Medication snoozed ${parsedMins}m`, 2400, 'default');
        } else {
          setTimeout(() => {
            const safeSource = (['task', 'medication', 'bill', 'habit', 'schedule', 'water', 'quote'].includes(category) ? category : 'task') as any;
            window.dispatchEvent(
              new CustomEvent('jivanos_trigger_alarm', {
                detail: {
                  id: `snooze-${category}-${entityId || Date.now()}-${Date.now()}`,
                  source: safeSource,
                  title: 'Snoozed Reminder',
                  subtitle: `Resurfaced after ${parsedMins}m snooze`,
                  dueTime: scheduledTime || fallbackTime,
                  occurrenceDate: localTodayStr,
                  reminderType: 'notification',
                  rawId: entityId || undefined,
                  payload: buildNotificationPayload({
                    type: safeSource,
                    id: entityId,
                    occurrenceDate: localTodayStr,
                    scheduledTime: scheduledTime || fallbackTime,
                  }),
                },
              })
            );
          }, parsedMins * 60 * 1000);
          showAndroidToast(`Snoozed for ${parsedMins}m`, 2400, 'default');
        }
        return;
      }

      if (action === 'complete' || action === 'done' || action === 'taken' || action === 'paid' || action === 'drink' || action === 'drink_glass') {
        if (category === 'medication' && entityId) {
          const med = reminderStateRef.current.medications.find(m => m.id === entityId);
          if (med) {
            const nowIso = now.toISOString();
            const loggedIso = occurrenceDate ? `${occurrenceDate}T${nowIso.slice(11)}` : nowIso;
            setDoseLogs(prev => [
              {
                id: `log_${Date.now()}`,
                medicationId: entityId,
                medicationName: med.name,
                scheduledTime: scheduledTime || fallbackTime,
                loggedAt: loggedIso,
                status: 'taken',
                updatedAt: nowIso,
              },
              ...prev,
            ]);
            setMedications(prev =>
              prev.map(m =>
                m.id === entityId
                  ? { ...m, remainingPills: Math.max(0, m.remainingPills - 1), updatedAt: nowIso }
                  : m
              )
            );
            showAndroidToast(`${med.name} logged as taken`, 2400, 'success');
          } else {
            showAndroidToast('That item is no longer available', 2400, 'default');
          }
        } else if (category === 'habit' && entityId) {
          const habitExists = reminderStateRef.current.habits.some(h => h.id === entityId);
          if (habitExists) {
            setHabits(prev =>
              prev.map(h => {
                if (h.id !== entityId) return h;
                return {
                  ...h,
                  completionHistory: { ...(h.completionHistory || {}), [localTodayStr]: true },
                  updatedAt: now.toISOString(),
                };
              })
            );
            showAndroidToast('Habit marked done', 2200, 'success');
          } else {
            // Check routine items
            let foundRoutine = false;
            for (const r of reminderStateRef.current.routines) {
              if ((r.items || []).some(it => it.id === entityId)) {
                foundRoutine = true;
                break;
              }
            }
            if (foundRoutine) {
              setRoutines(prev =>
                prev.map(r => ({
                  ...r,
                  items: (r.items || []).map(it =>
                    it.id === entityId
                      ? {
                          ...it,
                          completed: true,
                          completionHistory: { ...(it.completionHistory || {}), [localTodayStr]: true },
                        }
                      : it
                  ),
                }))
              );
              showAndroidToast('Habit marked done', 2200, 'success');
            } else {
              showAndroidToast('That item is no longer available', 2400, 'default');
            }
          }
        } else if ((category === 'bill' || category === 'bills') && entityId) {
          const billExists = reminderStateRef.current.bills.some(b => b.id === entityId);
          if (billExists) {
            setBills(prev =>
              prev.map(b =>
                b.id === entityId
                  ? { ...b, isPaid: true, status: 'paid', paidDate: localTodayStr, updatedAt: now.toISOString() }
                  : b
              )
            );
            showAndroidToast('Bill marked paid', 2200, 'success');
          } else {
            showAndroidToast('That item is no longer available', 2400, 'default');
          }
        } else if (category === 'schedule' && entityId) {
          const schedExists = reminderStateRef.current.scheduleItems.some(s => s.id === entityId);
          if (schedExists) {
            setScheduleItems(prev =>
              prev.map(s => (s.id === entityId ? { ...s, completed: true, updatedAt: now.toISOString() } : s))
            );
            showAndroidToast('Timeline task marked done', 2200, 'success');
          } else {
            showAndroidToast('That item is no longer available', 2400, 'default');
          }
        } else if (category === 'water') {
          addWaterGlassRef.current(1, localTodayStr);
          showAndroidToast('+1 glass water logged', 2200, 'success');
        } else if (entityId) {
          const taskExists = reminderStateRef.current.tasks.some(t => t.id === entityId);
          if (taskExists) {
            handleComplete(new CustomEvent('jivanos_complete_task', { detail: { taskId: entityId } }));
          } else {
            showAndroidToast('That item is no longer available', 2400, 'default');
          }
        }
        return;
      }

      if (action === 'skip') {
        if (category === 'medication' && entityId) {
          const med = reminderStateRef.current.medications.find(m => m.id === entityId);
          if (med) {
            const nowIso = now.toISOString();
            const loggedIso = occurrenceDate ? `${occurrenceDate}T${nowIso.slice(11)}` : nowIso;
            setDoseLogs(prev => [
              {
                id: `log_${Date.now()}`,
                medicationId: entityId,
                medicationName: med.name,
                scheduledTime: scheduledTime || fallbackTime,
                loggedAt: loggedIso,
                status: 'skipped',
                updatedAt: nowIso,
              },
              ...prev,
            ]);
            showAndroidToast(`${med.name} dose skipped`, 2200, 'default');
          }
        } else if (category === 'task' && entityId) {
          const tomorrow = new Date(now);
          tomorrow.setDate(tomorrow.getDate() + 1);
          const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
          setTasks(prev =>
            prev.map(t =>
              t.id === entityId
                ? { ...t, dueDate: tomorrowStr, lastDueRemindedAt: undefined, updatedAt: now.toISOString() }
                : t
            )
          );
          showAndroidToast('Task skipped to tomorrow', 2200, 'default');
        } else {
          showAndroidToast('Reminder skipped', 2000, 'default');
        }
      }
    };

    window.addEventListener('jivanos_snooze_task', handleSnooze);
    window.addEventListener('jivanos_complete_task', handleComplete);
    window.addEventListener(NOTIFICATION_OPEN_EVENT, handleUnifiedNotificationOpen);
    window.addEventListener(NOTIFICATION_ACTION_EVENT, handleUnifiedNotificationAction);

    // Handle cold-start & runtime deep links / notification actions launched from OS tray / URL
    // (?open=task:ID&date=YYYY-MM-DD, ?open=source:<encodedKey>, or legacy ?notifAction=...)
    let deferredDeepLinkPayload: ReturnType<typeof parseDeepLinkUrl> = null;
    const stripDeepLinkQueryParams = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        ['open', 'date', 'occurrenceDate', 'subtask', 'subtaskId', 'time', 'notifAction', 'action', 'taskId', 'entityId', 'category', 'source', 'scheduledTime'].forEach(k => params.delete(k));
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      } catch {}
    };

    const dispatchParsedDeepLink = (payload: NonNullable<ReturnType<typeof parseDeepLinkUrl>>) => {
      if (payload.action && payload.action !== 'open' && payload.action !== 'tap') {
        handleUnifiedNotificationAction(
          new CustomEvent(NOTIFICATION_ACTION_EVENT, {
            detail: {
              action: payload.action,
              payload,
              entityId: payload.id,
              taskId: payload.type === 'task' ? payload.id : undefined,
              category: payload.type,
              scheduledTime: payload.scheduledTime,
              occurrenceDate: payload.occurrenceDate,
            },
          })
        );
      } else {
        navigateFromNotification(payload, { bypassDirtyGuard: true });
      }
    };

    const processDeepLinkFromUrl = (urlOrSearch: string, stripFromLocation: boolean) => {
      try {
        const parsed = parseDeepLinkUrl(urlOrSearch);
        if (!parsed) return;
        const hasCreate =
          isExternalCreateActive() ||
          (() => {
            try {
              const rawSearch = urlOrSearch.includes('://') || urlOrSearch.startsWith('/')
                ? new URL(urlOrSearch, 'https://jivanos.local').search
                : urlOrSearch;
              return new URLSearchParams(rawSearch.startsWith('?') ? rawSearch : `?${rawSearch}`).has('create');
            } catch {
              return urlOrSearch.includes('create=');
            }
          })();
        if (hasCreate) {
          deferredDeepLinkPayload = parsed;
          if (stripFromLocation) stripDeepLinkQueryParams();
          return;
        }
        dispatchParsedDeepLink(parsed);
        if (stripFromLocation) stripDeepLinkQueryParams();
      } catch {}
    };

    processDeepLinkFromUrl(window.location.search, true);

    const handleExternalCreateSettled = () => {
      if (!deferredDeepLinkPayload) return;
      const pending = deferredDeepLinkPayload;
      deferredDeepLinkPayload = null;
      dispatchParsedDeepLink(pending);
    };
    const handleDeepLinkLocationCheck = () => {
      if (window.location.search) {
        processDeepLinkFromUrl(window.location.search, true);
      }
    };
    const handleDeepLinkVisibilityChange = () => {
      if (document.visibilityState === 'visible' && window.location.search) {
        processDeepLinkFromUrl(window.location.search, true);
      }
    };

    window.addEventListener(EXTERNAL_CREATE_SETTLED_EVENT, handleExternalCreateSettled);
    window.addEventListener('pageshow', handleDeepLinkLocationCheck);
    window.addEventListener('popstate', handleDeepLinkLocationCheck);
    document.addEventListener('visibilitychange', handleDeepLinkVisibilityChange);

    // Optional runtime Capacitor App plugin hook for appUrlOpen (no new dependency added)
    let capDeepLinkDisposed = false;
    let removeCapDeepLinkListener: (() => void) | undefined;
    try {
      const capApp = (
        window as {
          Capacitor?: {
            Plugins?: {
              App?: {
                addListener?: (
                  ev: 'appUrlOpen',
                  cb: (data: { url?: string }) => void
                ) => Promise<{ remove?: () => void }> | { remove?: () => void };
              };
            };
          };
        }
      ).Capacitor?.Plugins?.App;
      if (capApp && typeof capApp.addListener === 'function') {
        const res = capApp.addListener('appUrlOpen', data => {
          if (data?.url) processDeepLinkFromUrl(data.url, false);
        });
        if (res && typeof (res as Promise<{ remove?: () => void }>).then === 'function') {
          void (res as Promise<{ remove?: () => void }>).then(handle => {
            if (capDeepLinkDisposed) handle?.remove?.();
            else removeCapDeepLinkListener = handle?.remove;
          });
        } else if (res && typeof (res as { remove?: () => void }).remove === 'function') {
          removeCapDeepLinkListener = (res as { remove?: () => void }).remove;
        }
      }
    } catch {}

    const flushPendingChecklistOutbox = () => {
      const handlers = checklistHandlersRef.current;
      if (!handlers) return;
      const baselineSnapshot = {
        tasks: reminderStateRef.current.tasks,
        scheduleItems: reminderStateRef.current.scheduleItems,
        habits: reminderStateRef.current.habits,
        routines: reminderStateRef.current.routines,
        medications: reminderStateRef.current.medications,
        doseLogs: reminderStateRef.current.doseLogs,
        bills: reminderStateRef.current.bills,
        goals: reminderStateRef.current.goals,
        quotes: reminderStateRef.current.quotes,
      };
      // Track in-batch mutations so consecutive queued ticks against the same item don't self-conflict
      const workingRowsByKey = new Map<string, { rows: { id: string; text: string; completed: boolean }[]; expectedUpdatedAt?: string }>();

      void flushChecklistOutbox(entry => {
        if (entry.action === 'done' || entry.action === 'taken') {
          handleUnifiedNotificationAction(
            new CustomEvent(NOTIFICATION_ACTION_EVENT, {
              detail: {
                action: entry.action,
                payload: entry.payload,
                entityId: entry.payload.id,
                taskId: entry.payload.type === 'task' ? entry.payload.id : undefined,
                category: entry.payload.type,
                scheduledTime: entry.payload.scheduledTime,
                occurrenceDate: entry.payload.occurrenceDate,
                tag: entry.tag,
              },
            })
          );
          return;
        }

        const baseChecklist = resolveItemChecklist(entry.payload, baselineSnapshot);
        if (!baseChecklist) return;

        const batchKey = buildChecklistSnapshotKey(
          entry.payload.type,
          entry.payload.id,
          entry.payload.occurrenceDate
        );
        const working = workingRowsByKey.get(batchKey);
        const currentChecklist = working
          ? { ...baseChecklist, rows: working.rows, parentUpdatedAt: working.expectedUpdatedAt }
          : baseChecklist;

        const stale = checkStaleChecklistAction(entry, currentChecklist);
        if (stale.skip) return;

        const tickResult = applyChecklistTick(
          currentChecklist.rows,
          currentChecklist.autoCompleteRule,
          entry.action === 'tick_item' ? entry.subItemId : undefined
        );
        if (!tickResult.changed || !tickResult.tickedRowId) return;

        workingRowsByKey.set(batchKey, {
          rows: tickResult.nextRows,
          expectedUpdatedAt: entry.expectedUpdatedAt ?? baseChecklist.parentUpdatedAt,
        });

        const targetDate = entry.payload.occurrenceDate || baseChecklist.occurrenceDate || formatLocalDate();
        if (baseChecklist.itemType === 'task') {
          handlers.toggleSubtask(baseChecklist.itemId, tickResult.tickedRowId);
        } else if (baseChecklist.itemType === 'habit') {
          const nextSteps: HabitStep[] = tickResult.nextRows.map(r => ({
            id: r.id,
            text: r.text,
            completed: r.completed,
          }));
          if (baseChecklist.isRoutineItem && baseChecklist.routineId) {
            handlers.updateRoutineItemSubSteps(baseChecklist.routineId, baseChecklist.itemId, nextSteps, targetDate);
          } else {
            handlers.updateHabitSubSteps(baseChecklist.itemId, nextSteps, targetDate);
          }
        } else if (baseChecklist.itemType === 'goal') {
          handlers.toggleGoalMilestone(baseChecklist.itemId, tickResult.tickedRowId);
        } else if (baseChecklist.itemType === 'medication') {
          handlers.logDose(baseChecklist.itemId, tickResult.tickedRowId, 'taken', {
            occurrenceDate: targetDate,
            silent: true,
          });
        }

        if (tickResult.shouldDismissNotification) {
          if (entry.tag) void notificationService.clearNotificationByTag(entry.tag);
          void deleteChecklistSnapshot(batchKey);
        }
      });

      const bridge = getNotificationChecklistBridge();
      if (bridge.platform === 'native') {
        void (async () => {
          const appliedIds = await getCombinedAppliedOpIds();
          const nativeEntries = await drainNativeOutboxSorted(bridge, appliedIds);
          if (nativeEntries.length === 0) return;

          const processedIds: string[] = [];
          const touchedByKey = new Map<string, {
            entry: NativeChecklistOutboxEntry;
            rows: { id: string; text: string; completed: boolean }[];
            autoCompleteRule: 'none' | 'any' | 'all';
            title: string;
            baseBody: string;
            parentUpdatedAt: number;
            shouldDismiss: boolean;
          }>();

          const applySingleNativeEntry = (entry: NativeChecklistOutboxEntry) => {
            const payload = buildNotificationPayload({
              type: entry.type,
              id: entry.itemId,
              occurrenceDate: entry.occurrenceDate || undefined,
              action: entry.action,
            });
            if (entry.action === 'open_more' || entry.action === 'add_amount') {
              navigateFromNotification(payload);
              return;
            }
            if (entry.action === 'done') {
              handleUnifiedNotificationAction(
                new CustomEvent(NOTIFICATION_ACTION_EVENT, {
                  detail: {
                    action: entry.type === 'medication' ? 'taken' : 'done',
                    payload,
                    entityId: payload.id,
                    taskId: payload.type === 'task' ? payload.id : undefined,
                    category: payload.type,
                    occurrenceDate: payload.occurrenceDate,
                  },
                })
              );
              return;
            }
            if (entry.action === 'snooze') return;

            const baseChecklist = resolveItemChecklist(payload, baselineSnapshot);
            if (!baseChecklist) return;

            // Skip stale action if parent was modified strictly after notification snapshot
            if (entry.parentUpdatedAt > 0 && baseChecklist.parentUpdatedAt) {
              const parentTs = Date.parse(baseChecklist.parentUpdatedAt);
              if (Number.isFinite(parentTs) && parentTs > entry.parentUpdatedAt) {
                return;
              }
            }

            const batchKey = buildChecklistSnapshotKey(
              payload.type,
              payload.id,
              payload.occurrenceDate
            );
            const working = workingRowsByKey.get(batchKey);
            const currentRows = working ? working.rows : baseChecklist.rows;
            const targetRow = currentRows.find(r => r.id === entry.rowId);
            if (!targetRow) return;

            const desiredChecked =
              typeof entry.targetChecked === 'boolean' ? entry.targetChecked : !targetRow.completed;
            const nextRows = currentRows.map(r =>
              r.id === entry.rowId ? { ...r, completed: desiredChecked } : r
            );
            workingRowsByKey.set(batchKey, { rows: nextRows });

            const targetDate = payload.occurrenceDate || baseChecklist.occurrenceDate || formatLocalDate();
            if (baseChecklist.itemType === 'task' && targetRow.completed !== desiredChecked) {
              handlers.toggleSubtask(baseChecklist.itemId, entry.rowId);
            } else if (baseChecklist.itemType === 'habit') {
              const nextSteps: HabitStep[] = nextRows.map(r => ({
                id: r.id,
                text: r.text,
                completed: r.completed,
              }));
              if (baseChecklist.isRoutineItem && baseChecklist.routineId) {
                handlers.updateRoutineItemSubSteps(baseChecklist.routineId, baseChecklist.itemId, nextSteps, targetDate);
              } else {
                handlers.updateHabitSubSteps(baseChecklist.itemId, nextSteps, targetDate);
              }
            } else if (baseChecklist.itemType === 'goal' && targetRow.completed !== desiredChecked) {
              handlers.toggleGoalMilestone(baseChecklist.itemId, entry.rowId);
            } else if (baseChecklist.itemType === 'medication' && desiredChecked) {
              handlers.logDose(baseChecklist.itemId, entry.rowId, 'taken', {
                occurrenceDate: targetDate,
                silent: true,
              });
            }

            const checkedCount = nextRows.filter(r => r.completed).length;
            const allChecked = nextRows.length > 0 && checkedCount === nextRows.length;
            const rule: 'none' | 'any' | 'all' =
              baseChecklist.autoCompleteRule === 'all'
                ? 'all'
                : baseChecklist.autoCompleteRule === 'any'
                  ? 'any'
                  : 'none';
            const shouldDismiss =
              rule === 'all' ? allChecked : rule === 'any' ? checkedCount > 0 : false;

            const resolvedTitle =
              baseChecklist.itemType === 'task'
                ? baselineSnapshot.tasks.find(t => t.id === baseChecklist.itemId)?.title
                : baseChecklist.itemType === 'habit'
                  ? baseChecklist.isRoutineItem && baseChecklist.routineId
                    ? baselineSnapshot.routines
                        .find(rt => rt.id === baseChecklist.routineId)
                        ?.items.find(it => it.id === baseChecklist.itemId)?.title
                    : baselineSnapshot.habits.find(h => h.id === baseChecklist.itemId)?.name
                  : baseChecklist.itemType === 'goal'
                    ? baselineSnapshot.goals.find(g => g.id === baseChecklist.itemId)?.title
                    : baseChecklist.itemType === 'medication'
                      ? baselineSnapshot.medications.find(m => m.id === baseChecklist.itemId)?.name
                      : undefined;

            touchedByKey.set(batchKey, {
              entry,
              rows: nextRows,
              autoCompleteRule: rule,
              title: resolvedTitle || 'JivanOS Reminder',
              baseBody: '',
              parentUpdatedAt: baseChecklist.parentUpdatedAt ? Date.parse(baseChecklist.parentUpdatedAt) || 0 : 0,
              shouldDismiss,
            });
          };

          for (const entry of nativeEntries) {
            if (appliedIds.has(entry.id)) continue;
            try {
              applySingleNativeEntry(entry);
            } catch {
              // Skip failing entry safely so remaining queue drains cleanly
            }
            appliedIds.add(entry.id);
            processedIds.push(entry.id);
          }

          if (processedIds.length > 0) {
            await bridge.markApplied(processedIds);
          }

          // Rebuild or dismiss native notifications from fresh post-drain state
          for (const [, info] of touchedByKey) {
            const key = `${info.entry.type}_${info.entry.itemId}_${info.entry.occurrenceDate}`;
            let hash = 0;
            for (let i = 0; i < key.length; i++) {
              hash = (hash << 5) - hash + key.charCodeAt(i);
            }
            const notifId = Math.max(1, Math.abs(hash) % 2000000000);
            const tag = `jivanos_checklist_${notifId}`;
            if (info.shouldDismiss) {
              await bridge.dismissChecklistNotification({
                id: notifId,
                tag,
                category: info.entry.type,
                entityId: info.entry.itemId,
                occurrenceDate: info.entry.occurrenceDate,
              });
            } else {
              await bridge.updateChecklistNotification({
                id: notifId,
                tag,
                title: info.title,
                body: info.baseBody,
                category: info.entry.type,
                entityId: info.entry.itemId,
                occurrenceDate: info.entry.occurrenceDate,
                autoCompleteRule: info.autoCompleteRule,
                parentUpdatedAt: info.parentUpdatedAt,
                hasAddAmount: info.entry.type === 'medication',
                snoozeMinutes: info.entry.snoozeMinutes,
                checklistRows: info.rows.map(r => ({
                  id: r.id,
                  label: r.text,
                  checked: r.completed,
                })),
              });
            }
          }
        })();
      }
    };

    const handleLiveNativeChecklistAction = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      const entry = validateNativeOutboxEntry(detail);
      if (!entry) return;
      void (async () => {
        const appliedIds = await getCombinedAppliedOpIds();
        if (appliedIds.has(entry.id)) return;
        const handlers = checklistHandlersRef.current;
        if (!handlers) return;
        const snapshot = {
          tasks: reminderStateRef.current.tasks,
          scheduleItems: reminderStateRef.current.scheduleItems,
          habits: reminderStateRef.current.habits,
          routines: reminderStateRef.current.routines,
          medications: reminderStateRef.current.medications,
          doseLogs: reminderStateRef.current.doseLogs,
          bills: reminderStateRef.current.bills,
          goals: reminderStateRef.current.goals,
          quotes: reminderStateRef.current.quotes,
        };
        const payload = buildNotificationPayload({
          type: entry.type,
          id: entry.itemId,
          occurrenceDate: entry.occurrenceDate || undefined,
          action: entry.action,
        });
        if (entry.action === 'done') {
          handleUnifiedNotificationAction(
            new CustomEvent(NOTIFICATION_ACTION_EVENT, {
              detail: {
                action: entry.type === 'medication' ? 'taken' : 'done',
                payload,
                entityId: payload.id,
                taskId: payload.type === 'task' ? payload.id : undefined,
                category: payload.type,
                occurrenceDate: payload.occurrenceDate,
              },
            })
          );
        } else if (entry.action === 'toggle_row') {
          const baseChecklist = resolveItemChecklist(payload, snapshot);
          if (baseChecklist) {
            const targetRow = baseChecklist.rows.find(r => r.id === entry.rowId);
            if (targetRow) {
              const desiredChecked =
                typeof entry.targetChecked === 'boolean' ? entry.targetChecked : !targetRow.completed;
              const targetDate = payload.occurrenceDate || baseChecklist.occurrenceDate || formatLocalDate();
              if (baseChecklist.itemType === 'task' && targetRow.completed !== desiredChecked) {
                handlers.toggleSubtask(baseChecklist.itemId, entry.rowId);
              } else if (baseChecklist.itemType === 'habit') {
                const nextSteps: HabitStep[] = baseChecklist.rows.map(r => ({
                  id: r.id,
                  text: r.text,
                  completed: r.id === entry.rowId ? desiredChecked : r.completed,
                }));
                if (baseChecklist.isRoutineItem && baseChecklist.routineId) {
                  handlers.updateRoutineItemSubSteps(baseChecklist.routineId, baseChecklist.itemId, nextSteps, targetDate);
                } else {
                  handlers.updateHabitSubSteps(baseChecklist.itemId, nextSteps, targetDate);
                }
              } else if (baseChecklist.itemType === 'goal' && targetRow.completed !== desiredChecked) {
                handlers.toggleGoalMilestone(baseChecklist.itemId, entry.rowId);
              } else if (baseChecklist.itemType === 'medication' && desiredChecked) {
                handlers.logDose(baseChecklist.itemId, entry.rowId, 'taken', {
                  occurrenceDate: targetDate,
                  silent: true,
                });
              }
            }
          }
        }
        await markChecklistOpApplied(entry.id);
        const bridge = getNotificationChecklistBridge();
        if (bridge.platform === 'native') {
          await bridge.markApplied([entry.id]);
        }
      })();
    };

    const handleChecklistResume = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        flushPendingChecklistOutbox();
      }
    };
    flushPendingChecklistOutbox();
    window.addEventListener('focus', handleChecklistResume);
    window.addEventListener(NATIVE_CHECKLIST_ACTION_EVENT, handleLiveNativeChecklistAction);
    document.addEventListener('visibilitychange', handleChecklistResume);

    return () => {
      window.removeEventListener('jivanos_snooze_task', handleSnooze);
      window.removeEventListener('jivanos_complete_task', handleComplete);
      window.removeEventListener(NOTIFICATION_OPEN_EVENT, handleUnifiedNotificationOpen);
      window.removeEventListener(NOTIFICATION_ACTION_EVENT, handleUnifiedNotificationAction);
      window.removeEventListener('focus', handleChecklistResume);
      window.removeEventListener(NATIVE_CHECKLIST_ACTION_EVENT, handleLiveNativeChecklistAction);
      document.removeEventListener('visibilitychange', handleChecklistResume);
      window.removeEventListener(EXTERNAL_CREATE_SETTLED_EVENT, handleExternalCreateSettled);
      window.removeEventListener('pageshow', handleDeepLinkLocationCheck);
      window.removeEventListener('popstate', handleDeepLinkLocationCheck);
      document.removeEventListener('visibilitychange', handleDeepLinkVisibilityChange);
      capDeepLinkDisposed = true;
      try {
        removeCapDeepLinkListener?.();
      } catch {}
    };
  }, [navigateFromNotification, pushNotification]);

  // Synchronize upcoming due tasks/habits/meds/routines/schedule/bills with native Android AlarmManager & exact Web timers
  const runReminderSyncRef = useRef<(options?: { force?: boolean }) => void>(() => {});
  const lastReminderSyncHashRef = useRef<string | null>(null);

  useEffect(() => {
    let idleHandle: IdleWorkHandle | undefined;
    let cancelled = false;

    const runReminderSync = (options?: { force?: boolean }) => {
      if (cancelled && !options?.force) return;
      const upcoming = generateUpcomingReminders({
        tasks,
        medications,
        doseLogs,
        habits,
        routines,
        scheduleItems,
        bills,
        waterEntries,
        waterSettings,
        checkinSettings,
      });
      const dateKey = formatLocalDateStr(new Date());
      const hash = buildReminderSyncHash(upcoming, dateKey);
      if (!options?.force && hash === lastReminderSyncHashRef.current) {
        return;
      }
      lastReminderSyncHashRef.current = hash;
      notificationService.syncScheduledReminders(upcoming);
    };

    runReminderSyncRef.current = runReminderSync;
    const syncTimer = setTimeout(() => {
      idleHandle = scheduleIdleWork(() => {
        idleHandle = undefined;
        runReminderSync();
      }, 1000);
    }, 1000);

    return () => {
      cancelled = true;
      clearTimeout(syncTimer);
      cancelIdleWork(idleHandle);
    };
  }, [tasks, medications, doseLogs, habits, routines, scheduleItems, bills, waterEntries, waterSettings, checkinSettings, currentLocalDate]);

  // Coalesced resume sync: register listeners ONCE and debounce visibility/resume/appStateChange into a single sync
  useEffect(() => {
    let resumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleCoalescedResumeSync = () => {
      if (resumeDebounceTimer) {
        clearTimeout(resumeDebounceTimer);
      }
      resumeDebounceTimer = setTimeout(() => {
        resumeDebounceTimer = null;
        runReminderSyncRef.current({ force: true });
      }, 400);
    };

    const handleVisibilityResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        scheduleCoalescedResumeSync();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityResume);
    }

    let removeCapResume: (() => void) | null = null;
    try {
      const capApp = (window as any)?.Capacitor?.Plugins?.App;
      if (capApp && typeof capApp.addListener === 'function') {
        const resumeHandle = capApp.addListener('resume', () => {
          scheduleCoalescedResumeSync();
        });
        const stateHandle = capApp.addListener('appStateChange', (state: { isActive?: boolean }) => {
          if (state?.isActive) {
            scheduleCoalescedResumeSync();
          }
        });
        removeCapResume = () => {
          Promise.resolve(resumeHandle).then(h => h?.remove?.()).catch(() => {});
          Promise.resolve(stateHandle).then(h => h?.remove?.()).catch(() => {});
        };
      }
    } catch {
      // Non-Capacitor runtime
    }

    return () => {
      if (resumeDebounceTimer) {
        clearTimeout(resumeDebounceTimer);
        resumeDebounceTimer = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityResume);
      }
      if (removeCapResume) removeCapResume();
    };
  }, []);

  // Auth Methods
  const loginWithGoogle = async (): Promise<boolean> => {
    setAuthError(null);
    try {
      const user = await signInWithGoogleProfileGIS();
      if (user) {
        setGoogleUser(user);
        localStorage.setItem('jivanos_user_explicit_login', 'true');
        const emailLower = (user.email || '').toLowerCase();
        if (emailLower) {
          setSyncEmailState(emailLower);
          setSavedSyncEmails(prev => (prev.includes(emailLower) ? prev : [...prev, emailLower]));
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_sync_email`, emailLower);
        }
        setProfile(prev => ({
          ...prev,
          id: user.uid,
          identifier: emailLower || prev.identifier,
          email: emailLower || prev.email,
          name:
            prev.name && prev.name !== 'Guest'
              ? prev.name
              : user.displayName || (emailLower ? emailLower.split('@')[0] : 'User'),
          avatarPhoto: prev.avatarPhoto || user.photoURL || '',
          type: 'email',
          updatedAt: prev.updatedAt || new Date().toISOString(),
        }));
        pushNotification(
          'Google Profile Connected',
          `Signed in as ${user.displayName || user.email}.`,
          'system'
        );
        soundEngine.playSuccessChime();
        return true;
      }
      return false;
    } catch (e: any) {
      const msg = e?.message || 'Google sign-in could not be completed.';
      console.error('Google login error:', e);
      setAuthError(msg);
      pushNotification('Sign-In Notice', msg, 'system');
      return false;
    }
  };

  const logout = () => {
    try {
      localStorage.removeItem('jivanos_user_explicit_login');
      localStorage.removeItem(`${LOCAL_STORAGE_KEY}_sync_email`);
      localStorage.removeItem(`${LOCAL_STORAGE_KEY}_profile`);
      signOutGoogleProfileGIS().catch(() => {});
    } catch {}
    setGoogleUser(null);
    setSyncEmailState('');
    setProfile(initialProfile);
    pushNotification('Logged Out', 'You have signed out of your profile.', 'system');
  };

  // Medication handlers
  const addMedication = (med: Omit<Medication, 'id'>) => {
    const nowIso = new Date().toISOString();
    const newMed: Medication = {
      ...med,
      id: `med_${Date.now()}`,
      updatedAt: nowIso,
    };
    setMedications(prev => [newMed, ...prev]);
    pushNotification(`Medication Added`, `${newMed.name} added to schedule.`, 'medication');
  };

  const updateMedication = (med: Medication) => {
    const existing = medications.find(m => m.id === med.id);
    if (existing && !existing.archived && med.archived) {
      haptics.warning();
    }
    const nowIso = new Date().toISOString();
    Array.from(remindedScheduleKeysRef.current).forEach(k => {
      if (k.includes(med.id)) remindedScheduleKeysRef.current.delete(k);
    });
    setMedications(prev =>
      prev.map(m => (m.id === med.id ? { ...med, updatedAt: nowIso } : m))
    );
  };

  const deleteMedication = (id: string) => {
    const existing = medications.find(m => m.id === id);
    if (existing) {
      moveToTrashBin('medication', existing, existing.name, existing.dosage);
    }
    haptics.warning();
    recordDeletedId(id);
    setMedications(prev => prev.filter(m => m.id !== id));
  };

  const logDose = (
    medicationId: string,
    scheduledTime: string,
    status: 'taken' | 'skipped' | 'snoozed',
    options?: { occurrenceDate?: string; silent?: boolean }
  ) => {
    const targetMed = medications.find(m => m.id === medicationId);
    if (!targetMed) return;

    const nowIso = new Date().toISOString();
    const loggedIso = options?.occurrenceDate
      ? `${options.occurrenceDate}T${nowIso.slice(11)}`
      : nowIso;
    const newLog: DoseLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      medicationId,
      medicationName: targetMed.name,
      scheduledTime,
      loggedAt: loggedIso,
      status,
      updatedAt: nowIso,
    };
    setDoseLogs(prev => [newLog, ...prev]);

    if (status === 'taken') {
      if (!options?.silent) haptics.success();
      // Reduce pill count
      setMedications(prev =>
        prev.map(m =>
          m.id === medicationId
            ? { ...m, remainingPills: Math.max(0, m.remainingPills - 1), updatedAt: nowIso }
            : m
        )
      );
      if (!options?.silent) {
        soundEngine.playSuccessChime();
        triggerMojsBurst({ variant: 'med' });
        pushNotification(
          'Dose Logged',
          `Logged ${targetMed.name} as taken. (${Math.max(0, targetMed.remainingPills - 1)} pills remaining)`,
          'medication'
        );
      }
    } else if (status === 'skipped') {
      if (!options?.silent) haptics.select();
    } else if (status === 'snoozed') {
      if (!options?.silent) haptics.tap();
    }
  };

  const unlogDose = (medicationId: string, scheduledTime: string, dateStr?: string) => {
    const targetMed = medications.find(m => m.id === medicationId);
    if (!targetMed) return;
    const targetDate = dateStr || new Date().toISOString().split('T')[0];

    const idsToRemove = new Set<string>();
    let takenRemovedCount = 0;

    if (scheduledTime === 'ALL_TODAY') {
      doseLogs.forEach(log => {
        if (log.medicationId === medicationId && log.loggedAt.startsWith(targetDate)) {
          idsToRemove.add(log.id);
          if (log.status === 'taken') takenRemovedCount += 1;
        }
      });
    } else if (scheduledTime === 'PRN') {
      const latestLog = doseLogs.find(
        log => log.medicationId === medicationId && log.loggedAt.startsWith(targetDate)
      );
      if (latestLog) {
        idsToRemove.add(latestLog.id);
        if (latestLog.status === 'taken') takenRemovedCount = 1;
      }
    } else {
      doseLogs.forEach(log => {
        if (
          log.medicationId === medicationId &&
          log.scheduledTime === scheduledTime &&
          log.loggedAt.startsWith(targetDate)
        ) {
          idsToRemove.add(log.id);
          if (log.status === 'taken') takenRemovedCount += 1;
        }
      });
    }

    if (idsToRemove.size === 0) return;

    idsToRemove.forEach(removedId => recordDeletedId(removedId));
    setDoseLogs(prev => prev.filter(log => !idsToRemove.has(log.id)));

    if (takenRemovedCount > 0) {
      const nowIso = new Date().toISOString();
      setMedications(prev =>
        prev.map(m =>
          m.id === medicationId
            ? { ...m, remainingPills: m.remainingPills + takenRemovedCount, updatedAt: nowIso }
            : m
        )
      );
    }

    soundEngine.playClick();
    pushNotification(
      'Dose Unticked',
      `Reverted ${targetMed.name}${takenRemovedCount > 0 ? ` (+${takenRemovedCount} pill${takenRemovedCount > 1 ? 's' : ''} restored)` : ''}.`,
      'medication'
    );
  };

  const deleteDoseLog = (id: string) => {
    recordDeletedId(id);
    setDoseLogs(prev => prev.filter(log => log.id !== id));
  };

  const refillPills = (medicationId: string, quantity: number) => {
    const nowIso = new Date().toISOString();
    setMedications(prev =>
      prev.map(m =>
        m.id === medicationId
          ? {
              ...m,
              remainingPills: m.remainingPills + quantity,
              totalPills: m.totalPills + quantity,
              updatedAt: nowIso,
            }
          : m
      )
    );
    soundEngine.playSuccessChime();
    pushNotification('Pill Stock Refilled', `Added ${quantity} units to inventory.`, 'medication');
  };

  // Hydration Handlers
  const addWater = (amount: number, unit: string = 'ml') => {
    const u = unit.toLowerCase().trim();
    let amountMl = amount;
    if (u === 'litre' || u === 'litres' || u === 'l') {
      amountMl = amount * 1000;
    } else if (u === 'glass' || u === 'glasses' || u === 'gl') {
      amountMl = amount * 250;
    } else if (u === 'cup' || u === 'cups') {
      amountMl = amount * 250;
    } else if (u === 'kg' || u === 'kilogram' || u === 'kilograms') {
      amountMl = amount * 1000;
    } else if (u === 'oz' || u === 'ounce' || u === 'ounces' || u === 'fl oz') {
      amountMl = amount * 29.5735;
    } else {
      amountMl = amount; // ml
    }
    amountMl = Math.round(amountMl);

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    setHydration(prev => {
      const currentTotal = Math.max(0, (prev.todayLogs || []).reduce((acc, curr) => acc + (curr.amountMl || 0), 0));

      // Prevent going below 0!
      if (amountMl < 0 && currentTotal <= 0) {
        return prev;
      }

      let effectiveAmountMl = amountMl;
      if (amountMl < 0 && currentTotal + amountMl < 0) {
        effectiveAmountMl = -currentTotal;
      }

      if (effectiveAmountMl === 0) {
        return prev;
      }

      if (effectiveAmountMl > 0) {
        triggerMojsBurst({ variant: 'water' });
      }

      const newLog = {
        id: `hyd_${Date.now()}`,
        amount: Math.round(effectiveAmountMl),
        unit,
        amountMl: Math.round(effectiveAmountMl),
        timestamp: timeStr,
      };

      const updatedLogs = [...prev.todayLogs, newLog];
      const totalToday = Math.max(0, updatedLogs.reduce((acc, curr) => acc + (curr.amountMl || 0), 0));
      const isGoalMet = totalToday >= prev.targetMl;

      const todayStr = formatLocalDate();
      setHabits(habitsPrev =>
        habitsPrev.map(h => {
          const isWaterHabit =
            Boolean(h.syncHydration) ||
            h.id === 'hab_1' ||
            h.name.toLowerCase().includes('water') ||
            h.name.toLowerCase().includes('hydration');
          if (isWaterHabit) {
            const history = h.completionHistory || {};
            const hUnit = (h.unit || prev.preferredUnit || 'ml').toLowerCase();
            const isLitre = hUnit === 'l' || hUnit === 'litre' || hUnit === 'litres';
            const isGlasses = hUnit === 'glasses' || hUnit === 'glass' || hUnit === 'gl';
            const counterVal = isLitre
              ? Math.max(0, Math.round((totalToday / 1000) * 100) / 100)
              : isGlasses
                ? Math.max(0, Math.round(totalToday / 250))
                : Math.max(0, totalToday);
            const nextHistory = {
              ...history,
              [todayStr]: isGoalMet,
            };
            const { currentStreak, bestStreak } = calculateHabitStreak(nextHistory);

            return {
              ...h,
              counterValue: counterVal,
              completionHistory: nextHistory,
              currentStreak,
              bestStreak: Math.max(h.bestStreak || 0, bestStreak),
            };
          }
          return h;
        })
      );

      return {
        ...prev,
        todayLogs: updatedLogs,
      };
    });

    if (amountMl > 0) {
      soundEngine.playWaterChime();
      const totalToday = Math.max(0, hydration.todayLogs.reduce((acc, curr) => acc + (curr.amountMl || 0), 0) + amountMl);
      if (totalToday >= hydration.targetMl && totalToday - amountMl < hydration.targetMl) {
        pushNotification('Daily Goal Reached! 🎉', `You reached your ${hydration.targetMl}ml water target!`, 'water');
      }
    } else {
      soundEngine.playSuccessChime();
    }
  };

  const deleteHydrationLog = (id: string) => {
    recordDeletedId(id);
    setHydration(prev => ({
      ...prev,
      todayLogs: (prev.todayLogs || []).filter(log => log.id !== id),
    }));
  };

  const setHydrationTarget = (targetMl: number, preferredUnit?: string) => {
    const validTargetMl = Math.max(250, Math.round(targetMl));
    const effectiveUnit = (preferredUnit || 'ml').toLowerCase();
    const isLitre = ['l', 'litre', 'litres'].includes(effectiveUnit);
    const isGlasses = ['glasses', 'glass', 'gl'].includes(effectiveUnit);
    const standardUnit = isLitre ? 'litres' : isGlasses ? 'glasses' : 'ml';

    setHydration(prev => ({
      ...prev,
      targetMl: validTargetMl,
      preferredUnit: preferredUnit || prev.preferredUnit || standardUnit,
    }));

    // Keep water habits in sync with target and unit
    setHabits(prev =>
      prev.map(h => {
        const isWater = h.syncHydration && (h.name.toLowerCase().includes('water') || h.name.toLowerCase().includes('hydration') || (h.unit && ['ml', 'l', 'litre', 'litres', 'glasses', 'gl'].some(u => h.unit?.toLowerCase().includes(u))));
        if (isWater) {
          return {
            ...h,
            unit: standardUnit,
            targetCount: isLitre 
              ? Math.round((validTargetMl / 1000) * 10) / 10 
              : isGlasses 
                ? Math.max(1, Math.round(validTargetMl / 250)) 
                : validTargetMl,
            incrementStep: isLitre ? 0.25 : isGlasses ? 1 : 250,
          };
        }
        return h;
      })
    );
  };

  const setHydrationPreferredUnit = (preferredUnit: string) => {
    const u = preferredUnit.toLowerCase();
    const isLitre = ['l', 'litre', 'litres'].includes(u);
    const isGlasses = ['glasses', 'glass', 'gl'].includes(u);
    const standardUnit = isLitre ? 'litres' : isGlasses ? 'glasses' : 'ml';
    setHydration(prev => ({
      ...prev,
      preferredUnit: standardUnit,
    }));
    setHabits(prev =>
      prev.map(h => {
        const isWater = h.syncHydration && (h.name.toLowerCase().includes('water') || h.name.toLowerCase().includes('hydration') || (h.unit && ['ml', 'l', 'litre', 'litres', 'glasses', 'gl'].some(u => h.unit?.toLowerCase().includes(u))));
        if (isWater) {
          const targetMl = hydration.targetMl || 3000;
          return {
            ...h,
            unit: standardUnit,
            targetCount: isLitre 
              ? Math.round((targetMl / 1000) * 10) / 10 
              : isGlasses 
                ? Math.max(1, Math.round(targetMl / 250)) 
                : targetMl,
            incrementStep: isLitre ? 0.25 : isGlasses ? 1 : 250,
          };
        }
        return h;
      })
    );
  };

  const setHydrationIntakePerClick = (amountMl: number) => {
    const validAmount = Math.max(50, Math.round(amountMl));
    setHydration(prev => ({
      ...prev,
      intakePerClick: validAmount,
    }));
  };

  const toggleWaterReminder = (enabled: boolean, intervalHours: number = 2) => {
    setHydration(prev => ({
      ...prev,
      reminderEnabled: enabled,
      reminderIntervalHours: intervalHours,
    }));
  };

  const toggleAdaptiveWaterReminder = (enabled: boolean) => {
    setHydration(prev => ({
      ...prev,
      adaptiveRemindersEnabled: enabled,
    }));
  };

  const addWaterGlass = useCallback((delta = 1, dateKey?: string) => {
    const targetDate = dateKey || currentLocalDateRef.current || getLocalDateKey();
    const todayKey = getLocalDateKey();
    const step = Math.round(delta);
    if (!step) return;
    const now = Date.now();
    const mlStep = step * (waterSettings.mlPerGlass || 250);

    setWaterEntries(prev => {
      const current = prev[targetDate]?.glasses || 0;
      const nextGlasses = Math.max(0, Math.min(64, current + step));
      return {
        ...prev,
        [targetDate]: {
          date: targetDate,
          glasses: nextGlasses,
          updatedAt: now,
        },
      };
    });

    if (targetDate === todayKey) {
      addWater(mlStep, 'ml');
    }
  }, [addWater, waterSettings.mlPerGlass]);

  addWaterGlassRef.current = addWaterGlass;

  const undoLastWaterGlass = useCallback((dateKey?: string) => {
    const todayKey = currentLocalDateRef.current || getLocalDateKey();
    const targetDate = dateKey || todayKey;
    const currentGlasses = waterEntries[targetDate]?.glasses || 0;
    if (currentGlasses <= 0) return;
    addWaterGlass(-1, targetDate);
  }, [addWaterGlass, waterEntries]);

  const updateWaterSettings = useCallback((patch: Partial<WaterSettings>) => {
    setWaterSettings(prev => {
      const merged = sanitizeWaterSettings({
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      });
      return merged;
    });
  }, []);

  const saveDailyCheckin = useCallback(
    (
      dateKey: string,
      input: { mood: CheckinScale; energy: CheckinScale; sleepHours: number; note?: string }
    ): boolean => {
      const todayKey = currentLocalDateRef.current || getLocalDateKey();
      if (!canEditCheckinDate(dateKey, todayKey)) {
        return false;
      }
      const cleanNote = sanitizeCheckinNote(input.note);
      const nextEntry: DailyCheckin = {
        date: dateKey,
        mood: sanitizeScaleValue(input.mood, 3),
        energy: sanitizeScaleValue(input.energy, 3),
        sleepHours: sanitizeSleepHours(input.sleepHours, 7),
        ...(cleanNote ? { note: cleanNote } : {}),
        updatedAt: Date.now(),
      };
      setCheckins(prev => ({
        ...prev,
        [dateKey]: nextEntry,
      }));
      return true;
    },
    []
  );

  const updateCheckinSettings = useCallback((patch: Partial<CheckinSettings>) => {
    setCheckinSettings(prev =>
      sanitizeCheckinSettings({
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      })
    );
  }, []);

  const sendAdaptiveHydrationNotification = useCallback((force: boolean = false) => {
    const now = new Date();
    const currentHour = now.getHours() + now.getMinutes() / 60;
    
    // Active window: 07:30 to 22:00
    const wakeHour = 7.5;
    const sleepHour = 22.0;

    const targetMl = hydration.targetMl || 3000;
    const currentTotalMl = Math.max(0, (hydration.todayLogs || []).reduce((acc, c) => acc + (c.amountMl || 0), 0));
    const progressPct = Math.round((currentTotalMl / targetMl) * 100);
    const remainingMl = Math.max(0, targetMl - currentTotalMl);

    const isLitre = (hydration.preferredUnit || '').toLowerCase().includes('l');
    const formatVol = (ml: number) => {
      if (isLitre) {
        return `${(ml / 1000).toFixed(1).replace(/\.0$/, '')}L`;
      }
      return `${Math.round(ml)}ml`;
    };

    const targetDisplay = formatVol(targetMl);
    const currentDisplay = formatVol(currentTotalMl);
    const remainingDisplay = formatVol(remainingMl);

    // Calculate time elapsed in active window (0 to 1)
    let dayFraction = 0;
    if (currentHour <= wakeHour) {
      dayFraction = 0.05;
    } else if (currentHour >= sleepHour) {
      dayFraction = 1.0;
    } else {
      dayFraction = (currentHour - wakeHour) / (sleepHour - wakeHour);
    }

    const expectedMl = Math.round(targetMl * dayFraction);
    const deficitMl = expectedMl - currentTotalMl;

    let pace: 'ahead' | 'on_track' | 'behind' | 'goal_reached' = 'on_track';
    let title = '';
    let message = '';

    if (progressPct >= 100) {
      pace = 'goal_reached';
      title = 'Hydration Goal Achieved! 🎉';
      message = `Incredible job! You've completed your daily target of ${targetDisplay} (${currentDisplay} logged). Stay refreshed!`;
    } else if (progressPct >= 80) {
      pace = 'on_track';
      title = 'Hydration: Final Stretch! 💧';
      message = `You're at ${progressPct}%! Only ${remainingDisplay} remaining to reach your ${targetDisplay} daily target.`;
    } else if (deficitMl > 350) {
      pace = 'behind';
      title = 'Hydration Nudge: Falling Behind Pace 💧';
      message = `You're at ${progressPct}% (${currentDisplay} / ${targetDisplay}), approximately ${formatVol(deficitMl)} behind your ideal pace for ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Drink a glass now!`;
    } else if (deficitMl > 100) {
      pace = 'behind';
      title = 'Hydration Check-in 🥛';
      message = `Midday pace reminder: You're at ${progressPct}% of your ${targetDisplay} target. Take a quick sip to stay on track.`;
    } else {
      pace = deficitMl < -250 ? 'ahead' : 'on_track';
      title = 'Hydration Pace: On Track! 💧';
      message = `Great rhythm! You've logged ${currentDisplay} (${progressPct}% of ${targetDisplay}). Keep up the healthy habit!`;
    }

    // Check last drink time
    const lastLog = hydration.todayLogs && hydration.todayLogs.length > 0 
      ? hydration.todayLogs[hydration.todayLogs.length - 1] 
      : null;

    if (lastLog && lastLog.timestamp && progressPct < 100) {
      const [h, m] = lastLog.timestamp.split(':').map(Number);
      if (!isNaN(h) && !isNaN(m)) {
        const lastLogHour = h + m / 60;
        const hoursSince = currentHour - lastLogHour;
        if (hoursSince >= 2.5) {
          title = `Hydration Reminder: ${hoursSince.toFixed(1)}h Since Last Drink 💧`;
          message = `It's been over ${hoursSince.toFixed(1)} hours since you logged water. You're currently at ${currentDisplay} (${progressPct}%). Time to grab a glass!`;
        }
      }
    }

    if (!force) {
      // Sleep window protection
      if (currentHour < wakeHour || currentHour > sleepHour) {
        return null;
      }
      const isEnabled = hydration.reminderEnabled || hydration.adaptiveRemindersEnabled;
      if (!isEnabled) {
        return null;
      }
    }

    window.dispatchEvent(
      new CustomEvent('jivanos_trigger_alarm', {
        detail: {
          id: `notif-water-${Date.now()}`,
          source: 'water',
          title,
          subtitle: message,
          dueTime: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          listIcon: '💧',
          listLabel: 'Hydration',
          reminderType: 'notification',
        },
      })
    );
    pushNotification(title, message, 'water', { source: 'water', skipSound: true });
    soundEngine.playWaterDrip();

    setHydration(prev => ({
      ...prev,
      lastAdaptiveReminderTime: now.toISOString(),
    }));

    return { title, message, pace, deficitMl, progressPct };
  }, [hydration, pushNotification]);

  // Adaptive Hydration Notification Loop
  useEffect(() => {
    const isEnabled = hydration.reminderEnabled || hydration.adaptiveRemindersEnabled;
    if (!isEnabled) return;

    const interval = setInterval(() => {
      const now = new Date();
      const lastStr = hydration.lastAdaptiveReminderTime;
      const lastTime = lastStr ? new Date(lastStr).getTime() : 0;
      const nowTime = now.getTime();

      const currentTotalMl = Math.max(0, (hydration.todayLogs || []).reduce((acc, c) => acc + (c.amountMl || 0), 0));
      const targetMl = hydration.targetMl || 3000;
      if (currentTotalMl >= targetMl) return;

      const currentHour = now.getHours() + now.getMinutes() / 60;
      if (currentHour < 7.5 || currentHour > 22) return; // sleep window

      const dayFraction = (currentHour - 7.5) / 14.5;
      const expectedMl = targetMl * dayFraction;
      const isBehind = expectedMl - currentTotalMl > 300;

      const intervalMinutes = isBehind ? 90 : (hydration.reminderIntervalHours || 2) * 60;
      const elapsedMinutes = (nowTime - lastTime) / (1000 * 60);

      if (elapsedMinutes >= intervalMinutes) {
        sendAdaptiveHydrationNotification(false);
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [hydration, sendAdaptiveHydrationNotification]);

  // List Groups & Todo Lists Handlers
  const addListGroup = (group: Omit<ListGroup, 'id'>) => {
    const newG: ListGroup = {
      ...group,
      id: `group_${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setListGroups(prev => [...prev, newG]);
    soundEngine.playSuccessChime();
    pushNotification('Group Created', `"${newG.name}" list group created.`, 'task');
  };

  const updateListGroup = (group: ListGroup) => {
    const nowIso = new Date().toISOString();
    setListGroups(prev =>
      prev.map(g => (g.id === group.id ? { ...group, updatedAt: nowIso } : g))
    );
  };

  const deleteListGroup = (id: string) => {
    const existing = listGroups.find(g => g.id === id);
    if (existing) {
      moveToTrashBin('list_group', existing, existing.name);
    }
    recordDeletedId(id);
    setListGroups(prev => prev.filter(g => g.id !== id));
  };

  const addTodoList = (list: Omit<TodoList, 'id'>) => {
    const nowIso = new Date().toISOString();
    const newL: TodoList = {
      ...list,
      id: `list_${Date.now()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setTodoLists(prev => [...prev, newL]);
    soundEngine.playSuccessChime();
    pushNotification('List Created', `"${newL.name}" created.`, 'task');
  };

  const updateTodoList = (list: TodoList) => {
    const nowIso = new Date().toISOString();
    setTodoLists(prev =>
      prev.map(l => (l.id === list.id ? { ...list, updatedAt: nowIso } : l))
    );
  };

  const deleteTodoList = (id: string) => {
    const existing = todoLists.find(l => l.id === id);
    if (existing) {
      moveToTrashBin('list', existing, existing.name);
    }
    recordDeletedId(id);
    setTodoLists(prev => prev.filter(l => l.id !== id));
    if (selectedListId === id) setSelectedListId('all');
  };

  // Helper for next recurring date
  const computeNextRecurringDate = (
    currentDateStr: string,
    recurring: TaskItem['recurring']
  ): string => {
    const base = currentDateStr ? new Date(currentDateStr) : new Date();
    const d = isNaN(base.getTime()) ? new Date() : new Date(base);

    if (recurring === 'daily') {
      d.setDate(d.getDate() + 1);
    } else if (recurring === 'weekdays') {
      do {
        d.setDate(d.getDate() + 1);
      } while (d.getDay() === 0 || d.getDay() === 6);
    } else if (recurring === 'weekly') {
      d.setDate(d.getDate() + 7);
    } else if (recurring === 'biweekly') {
      d.setDate(d.getDate() + 14);
    } else if (recurring === 'monthly') {
      d.setMonth(d.getMonth() + 1);
    } else if (recurring === 'yearly') {
      d.setFullYear(d.getFullYear() + 1);
    }
    return d.toISOString().split('T')[0];
  };

  // Inbox Handlers
  const addInboxItem = (item: Omit<InboxItem, 'id' | 'createdAt'>) => {
    const nowIso = new Date().toISOString();
    const newItem: InboxItem = {
      ...item,
      id: `inbox_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setInboxItems(prev => [newItem, ...prev]);
    soundEngine.playSuccessChime();
    pushNotification('Captured to Inbox', `"${newItem.title}" added to your inbox.`, 'system');
  };

  const updateInboxItem = (id: string, updates: Partial<InboxItem>) => {
    const nowIso = new Date().toISOString();
    setInboxItems(prev =>
      prev.map(item => (item.id === id ? { ...item, ...updates, updatedAt: nowIso } : item))
    );
  };

  const deleteInboxItem = (id: string) => {
    const existing = inboxItems.find(item => item.id === id);
    if (existing) {
      moveToTrashBin('inbox', existing, existing.title, existing.contextTag);
    }
    recordDeletedId(id);
    setInboxItems(prev => prev.filter(item => item.id !== id));
  };

  const toggleInboxItemComplete = (id: string) => {
    const nowIso = new Date().toISOString();
    setInboxItems(prev =>
      prev.map(item => {
        if (item.id === id) {
          const willComplete = !item.isCompleted;
          if (willComplete) soundEngine.playWaterDropNotification();
          return { ...item, isCompleted: willComplete, updatedAt: nowIso };
        }
        return item;
      })
    );
  };

  const convertInboxItemToTask = (id: string, taskUpdates?: Partial<TaskItem>) => {
    const item = inboxItems.find(i => i.id === id);
    if (!item) return;

    addTask({
      title: item.title,
      notes: item.details || '',
      priority: item.priority === 'high' || (item.priority as string) === 'p1' ? 'high' : item.priority === 'medium' || (item.priority as string) === 'p2' ? 'medium' : 'low',
      dueDate: item.dueDate || new Date().toISOString().split('T')[0],
      dueTime: '12:00',
      project: 'Inbox Captures',
      projectId: 'proj_personal',
      listId: 'list_inbox',
      quadrant: item.priority === 'high' || (item.priority as string) === 'p1' ? 'urgent_important' : item.priority === 'medium' || (item.priority as string) === 'p2' ? 'not_urgent_important' : 'urgent_not_important',
      status: 'todo',
      completed: false,
      estimatedPomodoros: 1,
      recurring: 'none',
      subtasks: [],
      tags: item.contextTag ? [item.contextTag] : ['inbox'],
      ...taskUpdates,
    });

    updateInboxItem(id, { isCompleted: true, convertedTo: 'task' });
    pushNotification('Converted to Task', `"${item.title}" triaged into your Task list.`, 'task');
  };

  // Task Handlers
  const addTask = (taskData: Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'>) => {
    const defaultCat = taskData.category || (taskData.project ? taskData.project.toLowerCase() : 'personal');
    const hasTimedReminder = Boolean(
      (taskData.dueTime && !taskData.isAllDay) || (taskData.alerts && taskData.alerts.length > 0)
    );
    const resolvedReminderType: 'none' | 'notification' | 'alarm' =
      taskData.reminderType || (hasTimedReminder ? 'notification' : 'none');

    const newTask: TaskItem = {
      ...taskData,
      category: defaultCat,
      status: taskData.status || 'todo',
      quadrant: taskData.quadrant || 'urgent_important',
      id: `task_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString(),
      completedPomodoros: 0,
      listId: taskData.listId || (selectedListId !== 'all' && selectedListId !== 'inbox' && !['today', 'upcoming', 'starred', 'recurring', 'someday', 'completed'].includes(selectedListId) ? selectedListId : 'list_inbox'),
      recurring: taskData.recurring || 'none',
      reminderType: resolvedReminderType,
    };
    setTasks(prev => [newTask, ...prev]);
    if (newTask.reminderType && newTask.reminderType !== 'none') {
      notificationService.ensurePermissionSilentlyOnAction();
    }
    soundEngine.playSuccessChime();
    pushNotification('Task Created', `"${newTask.title}" added to ${newTask.category || newTask.project || 'Tasks'}.`, 'task', { sound: 'drop' });
    return newTask;
  };

  const batchAddTasks = (newTasks: Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'>[]) => {
    const created: TaskItem[] = newTasks.map((t, idx) => {
      const hasTimedReminder = Boolean((t.dueTime && !t.isAllDay) || (t.alerts && t.alerts.length > 0));
      return {
        ...t,
        category: t.category || (t.project ? t.project.toLowerCase() : 'personal'),
        id: `task_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString(),
        completedPomodoros: 0,
        status: t.status || 'todo',
        quadrant: t.quadrant || 'urgent_important',
        listId: t.listId || (selectedListId !== 'all' && !['today', 'upcoming', 'starred', 'recurring', 'someday', 'completed'].includes(selectedListId) ? selectedListId : 'list_inbox'),
        recurring: t.recurring || 'none',
        reminderType: t.reminderType || (hasTimedReminder ? 'notification' : 'none'),
      };
    });
    setTasks(prev => [...created, ...prev]);
    if (created.some(t => t.reminderType && t.reminderType !== 'none')) {
      notificationService.ensurePermissionSilentlyOnAction();
    }
    soundEngine.playSuccessChime();
    pushNotification('Tasks Added', `Added ${created.length} new tasks to your schedule.`, 'task', { sound: 'drop' });
  };

  const updateTask = (task: TaskItem) => {
    const existingTask = tasks.find(t => t.id === task.id);
    if (existingTask && !existingTask.archived && task.archived) {
      haptics.warning();
    }
    const nowIso = new Date().toISOString();
    Array.from(remindedTaskKeysRef.current).forEach(k => {
      if (k.includes(task.id)) remindedTaskKeysRef.current.delete(k);
    });
    Array.from(remindedScheduleKeysRef.current).forEach(k => {
      if (k.includes(task.id)) remindedScheduleKeysRef.current.delete(k);
    });
    setTasks(prev =>
      prev.map(t => {
        if (t.id !== task.id) return t;
        const prevDoneSubtasks = (t.subtasks || []).filter(st => st.completed).length;
        const nextDoneSubtasks = (task.subtasks || []).filter(st => st.completed).length;
        if (nextDoneSubtasks > prevDoneSubtasks) {
          triggerMojsBurst({ variant: 'subtask' });
        }
        const alertsChanged =
          JSON.stringify((t.alerts || []).map(a => ({ type: a.type, time: a.time, date: a.date }))) !==
          JSON.stringify((task.alerts || []).map(a => ({ type: a.type, time: a.time, date: a.date })));
        const dateSchedulesChanged =
          JSON.stringify(t.dateSchedules || []) !== JSON.stringify(task.dateSchedules || []);
        const timeOrDateChanged =
          t.dueTime !== task.dueTime ||
          t.dueDate !== task.dueDate ||
          t.reminderType !== task.reminderType ||
          t.reminderTiming !== task.reminderTiming ||
          t.notificationStyle !== task.notificationStyle ||
          alertsChanged ||
          dateSchedulesChanged;
        const hasTimedReminder = Boolean(
          (task.dueTime && !task.isAllDay) ||
          (task.alerts && task.alerts.length > 0) ||
          (task.dateSchedules && task.dateSchedules.some(ds => ds.dueTime || (ds.alerts && ds.alerts.length > 0)))
        );
        const resolvedReminderType =
          task.reminderType || (hasTimedReminder ? 'notification' : 'none');
        return {
          ...task,
          reminderType: resolvedReminderType,
          updatedAt: nowIso,
          lastDueRemindedAt: timeOrDateChanged ? undefined : task.lastDueRemindedAt,
          alerts: task.alerts
            ? task.alerts.map(a => (timeOrDateChanged ? { ...a, triggered: false } : a))
            : undefined,
          dateSchedules: task.dateSchedules
            ? task.dateSchedules.map(ds => ({
                ...ds,
                alerts: ds.alerts
                  ? ds.alerts.map(a => (timeOrDateChanged ? { ...a, triggered: false } : a))
                  : ds.alerts,
              }))
            : undefined,
        };
      })
    );
  };

  const deleteTask = (id: string) => {
    const existing = tasks.find(t => t.id === id);
    if (existing) {
      moveToTrashBin('task', existing, existing.title, existing.dueDate || existing.project);
    }
    focusSession.stopForItem('task', id);
    haptics.warning();
    recordDeletedId(id);
    setTasks(prev => prev.filter(t => t.id !== id));
  };

  const toggleStarTask = (taskId: string) => {
    const nowIso = new Date().toISOString();
    setTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, isStarred: !t.isStarred, updatedAt: nowIso } : t))
    );
  };

  const toggleTask = (id: string, options?: { skipUndoSnackbar?: boolean; skipSound?: boolean }) => {
    let completedTaskSnapshot: TaskItem | null = null;
    let wasCompleting = false;
    let recurringNextDate: string | null = null;

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const localTodayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;

    const foundBefore = tasksLookupRef.current.find(t => t.id === id);
    const isRecurringBefore = Boolean(foundBefore && foundBefore.recurring && foundBefore.recurring !== 'none');
    const isRecurringDoneTodayBefore = Boolean(
      foundBefore &&
        isRecurringBefore &&
        !foundBefore.completed &&
        (foundBefore.lastCompletedDate === localTodayStr ||
          foundBefore.completedAt?.startsWith(localTodayStr))
    );
    if (foundBefore && !foundBefore.completed && foundBefore.status !== 'done' && !isRecurringDoneTodayBefore) {
      wasCompleting = true;
      completedTaskSnapshot = { ...foundBefore };
    }

    setTasks(prev => {
      const found = prev.find(t => t.id === id);
      const isRecurringFound = Boolean(found && found.recurring && found.recurring !== 'none');
      const isRecurringDoneToday = Boolean(
        found &&
          isRecurringFound &&
          !found.completed &&
          (found.lastCompletedDate === localTodayStr || found.completedAt?.startsWith(localTodayStr))
      );

      if (found && !found.completed && found.status !== 'done' && !isRecurringDoneToday) {
        wasCompleting = true;
        completedTaskSnapshot = { ...found };
      }

      return prev.map(t => {
        if (t.id === id) {
          const isRecurring = Boolean(t.recurring && t.recurring !== 'none');
          const wasRecurringDoneToday = Boolean(
            isRecurring &&
              !t.completed &&
              (t.lastCompletedDate === localTodayStr || t.completedAt?.startsWith(localTodayStr))
          );

          // If a recurring task was already completed today, clicking again un-completes today's instance
          if (wasRecurringDoneToday) {
            return {
              ...t,
              dueDate: t.previousDueDate || t.dueDate,
              previousDueDate: undefined,
              completed: false,
              status: 'todo',
              completedAt: undefined,
              lastCompletedDate: undefined,
              streak: Math.max(0, (t.streak || 1) - 1),
              updatedAt: nowIso,
            };
          }

          const willComplete = !t.completed;
          if (willComplete) {
            triggerMojsBurst({ variant: 'task' });
          }
          if (willComplete && !options?.skipSound) {
            soundEngine.playWaterDropNotification();
          }

          const nextStreak = willComplete ? (t.streak || 0) + 1 : Math.max(0, (t.streak || 1) - 1);

          // If completing a recurring task, advance dueDate cleanly once for today and record completion metadata
          if (willComplete && isRecurring) {
            const nextDate = computeNextRecurringDate(t.dueDate || localTodayStr, t.recurring);
            recurringNextDate = nextDate;
            const resetAlerts = (t.alerts || []).map(a => ({ ...a, triggered: false }));

            // Log silently to history so no duplicate AutoDismissToast collides with UndoSnackbar
            if (Date.now() - (lastNotifRef.current[t.id] || 0) > 1000) {
              lastNotifRef.current[t.id] = Date.now();
              pushNotification(
                'Recurring Task Advanced',
                `"${t.title}" completed! Next reminder scheduled for ${nextDate}.`,
                'task',
                { vibrate: false, silent: true }
              );
            }
            return {
              ...t,
              previousDueDate: t.dueDate,
              dueDate: nextDate,
              completed: false,
              status: 'todo',
              completedAt: nowIso,
              lastCompletedDate: localTodayStr,
              alerts: resetAlerts,
              streak: nextStreak,
              updatedAt: nowIso,
            };
          }

          return {
            ...t,
            completed: willComplete,
            status: willComplete ? 'done' : 'todo',
            completedAt: willComplete ? nowIso : undefined,
            lastCompletedDate: willComplete ? localTodayStr : undefined,
            streak: nextStreak,
            updatedAt: nowIso,
          };
        }
        return t;
      });
    });

    if (wasCompleting) {
      focusSession.stopForItem('task', id);
    }
    if (wasCompleting && completedTaskSnapshot && !options?.skipUndoSnackbar) {
      const snapshot: TaskItem = completedTaskSnapshot;
      showUndoSnackbar({
        type: 'task',
        targetId: id,
        title: snapshot.title,
        subtitle: recurringNextDate ? `Recurring · Next: ${recurringNextDate}` : undefined,
        onUndo: () => {
          const undoIso = new Date().toISOString();
          setTasks(prev =>
            prev.map(t =>
              t.id === id
                ? {
                    ...t,
                    completed: false,
                    status: 'todo',
                    completedAt: snapshot.completedAt,
                    lastCompletedDate: snapshot.lastCompletedDate,
                    previousDueDate: snapshot.previousDueDate,
                    dueDate: snapshot.dueDate,
                    alerts: snapshot.alerts,
                    streak: snapshot.streak,
                    updatedAt: undoIso,
                  }
                : t
            )
          );
        },
      });
    }
  };

  const toggleSubtask = (taskId: string, subtaskId: string) => {
    const nowIso = new Date().toISOString();
    setTasks(prev =>
      prev.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            updatedAt: nowIso,
            subtasks: t.subtasks.map(s =>
              s.id === subtaskId ? { ...s, completed: !s.completed } : s
            ),
          };
        }
        return t;
      })
    );
  };

  const setTaskStatus = (taskId: string, status: TaskStatus) => {
    let completedTaskSnapshot: TaskItem | null = null;
    let wasCompleting = false;
    const nowIso = new Date().toISOString();

    setTasks(prev => {
      const found = prev.find(t => t.id === taskId);
      if (found && !found.completed && found.status !== 'done' && status === 'done') {
        wasCompleting = true;
        completedTaskSnapshot = { ...found };
      }
      return prev.map(t => {
        if (t.id === taskId) {
          const isDone = status === 'done';
          if (isDone && !t.completed) soundEngine.playWaterDropNotification();
          const nextStreak = isDone ? (t.streak || 0) + 1 : (t.completed ? Math.max(0, (t.streak || 1) - 1) : t.streak);
          return {
            ...t,
            status,
            completed: isDone,
            completedAt: isDone ? nowIso : undefined,
            streak: nextStreak,
            updatedAt: nowIso,
          };
        }
        return t;
      });
    });

    if (wasCompleting) {
      focusSession.stopForItem('task', taskId);
    }
    if (wasCompleting && completedTaskSnapshot) {
      const snapshot: TaskItem = completedTaskSnapshot;
      showUndoSnackbar({
        type: 'task',
        targetId: taskId,
        title: snapshot.title,
        onUndo: () => {
          const undoIso = new Date().toISOString();
          setTasks(prev =>
            prev.map(t =>
              t.id === taskId
                ? {
                    ...t,
                    completed: false,
                    status: 'todo',
                    completedAt: undefined,
                    dueDate: snapshot.dueDate,
                    alerts: snapshot.alerts,
                    streak: snapshot.streak,
                    updatedAt: undoIso,
                  }
                : t
            )
          );
        },
      });
    }
  };

  const setTaskQuadrant = (taskId: string, quadrant: EisenhowerQuadrant) => {
    const nowIso = new Date().toISOString();
    setTasks(prev => {
      const idx = prev.findIndex(t => t.id === taskId);
      if (idx === -1) return prev;
      const current = prev[idx];
      if (current.quadrant === quadrant) return prev;
      const next = prev.slice();
      next[idx] = { ...current, quadrant, updatedAt: nowIso };
      return next;
    });
  };

  // Schedule & Time-Blocking Handlers
  const addScheduleItem = (itemData: Omit<ScheduleItem, 'id' | 'createdAt'>) => {
    const nowIso = new Date().toISOString();
    const newItem: ScheduleItem = {
      ...itemData,
      id: `sched_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setScheduleItems(prev =>
      [...prev, newItem].sort((a, b) => a.startTime.localeCompare(b.startTime))
    );
    soundEngine.playSuccessChime();
    pushNotification('Task Scheduled', `"${newItem.title}" set for ${newItem.startTime}.`, 'calendar');
  };

  const updateScheduleItem = (item: ScheduleItem) => {
    const nowIso = new Date().toISOString();
    Array.from(remindedScheduleKeysRef.current).forEach(k => {
      if (k.includes(item.id)) remindedScheduleKeysRef.current.delete(k);
    });
    setScheduleItems(prev =>
      prev.map(s => (s.id === item.id ? { ...item, updatedAt: nowIso } : s)).sort((a, b) => a.startTime.localeCompare(b.startTime))
    );
  };

  const deleteScheduleItem = (id: string) => {
    const existing = scheduleItems.find(s => s.id === id);
    if (existing) {
      moveToTrashBin('schedule', existing, existing.title, `${existing.date} ${existing.startTime}`);
    }
    recordDeletedId(id);
    setScheduleItems(prev => prev.filter(s => s.id !== id));
  };

  const toggleScheduleItem = (id: string) => {
    const nowIso = new Date().toISOString();
    setScheduleItems(prev =>
      prev.map(s => {
        if (s.id === id) {
          const willComplete = !s.completed;
          if (willComplete) {
            soundEngine.playWaterDropNotification();
            triggerMojsBurst({ variant: 'task' });
          }
          // If linked to a task, keep task status in sync
          if (s.taskId) {
            setTasks(taskPrev =>
              taskPrev.map(t =>
                t.id === s.taskId
                  ? {
                      ...t,
                      completed: willComplete,
                      status: willComplete ? 'done' : 'todo',
                      completedAt: willComplete ? nowIso : undefined,
                      updatedAt: nowIso,
                    }
                  : t
              )
            );
          }
          return { ...s, completed: willComplete, updatedAt: nowIso };
        }
        return s;
      })
    );
  };

  const autoScheduleTasksForDate = (date: string) => {
    const existingSchedTaskIds = new Set(
      scheduleItems.filter(s => s.date === date && s.taskId).map(s => s.taskId)
    );
    const unscheduledTasks = tasks.filter(
      t => !t.completed && (!t.dueDate || t.dueDate <= date) && !existingSchedTaskIds.has(t.id)
    );

    if (unscheduledTasks.length === 0) {
      pushNotification('Schedule Current', 'All pending tasks for this date are already scheduled.', 'calendar');
      return;
    }

    const dateItems = scheduleItems.filter(s => s.date === date);
    const occupiedHours = new Set<string>();

    dateItems.forEach(s => {
      const [startH, startM] = (s.startTime || '09:00').split(':').map(Number);
      const [endH, endM] = (s.endTime || `${startH + 1}:00`).split(':').map(Number);
      const startMin = (isNaN(startH) ? 9 : startH) * 60 + (startM || 0);
      const endMin = (!isNaN(endH) ? endH : startH + 1) * 60 + (endM || 0);

      // Mark all hours intersected by this event as occupied
      for (let h = 0; h < 24; h++) {
        const hStart = h * 60;
        const hEnd = (h + 1) * 60;
        if (startMin < hEnd && endMin > hStart) {
          occupiedHours.add(String(h).padStart(2, '0'));
        }
      }
    });

    const candidateHours = ['08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'];
    const availableHours = candidateHours.filter(h => !occupiedHours.has(h));

    if (availableHours.length === 0) {
      pushNotification('Schedule Full', 'No open free-time slots available outside your big events on this date.', 'calendar');
      return;
    }

    const newBlocks: ScheduleItem[] = [];
    unscheduledTasks.slice(0, availableHours.length).forEach((task, idx) => {
      const startH = availableHours[idx];
      const endH = String(Number(startH) + 1).padStart(2, '0');
      const alignedNote = task.notes
        ? `${task.notes} • Aligned in free time (${startH}:00 – ${endH}:00)`
        : `Aligned in free time (${startH}:00 – ${endH}:00)`;

      newBlocks.push({
        id: `sched_auto_${Date.now()}_${idx}`,
        title: task.title,
        date: date,
        startTime: `${startH}:00`,
        endTime: `${endH}:00`,
        category: 'work',
        priority: task.priority || 'medium',
        completed: false,
        taskId: task.id,
        notes: alignedNote,
        createdAt: new Date().toISOString(),
      });
    });

    if (newBlocks.length > 0) {
      setScheduleItems(prev =>
        [...prev, ...newBlocks].sort((a, b) => a.startTime.localeCompare(b.startTime))
      );
      soundEngine.playSuccessChime();
      pushNotification(
        'Auto-Schedule Complete',
        `Successfully aligned ${newBlocks.length} task(s) into verified free time windows!`,
        'calendar'
      );
    }
  };

  // Goals Handlers
  const addGoal = (goal: Omit<Goal, 'id' | 'createdAt'>) => {
    const nowIso = new Date().toISOString();
    const newGoal: Goal = {
      ...goal,
      id: `goal_${Date.now()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setGoals(prev => [newGoal, ...prev]);
    soundEngine.playSuccessChime();
    pushNotification('Goal Created', `Goal "${newGoal.title}" is now active.`, 'goal', {
      entityId: newGoal.id,
      source: 'goal',
      payload: buildNotificationPayload({ type: 'goal', id: newGoal.id }),
    });
    return newGoal;
  };

  const updateGoal = (goal: Goal) => {
    const existingGoal = goals.find(g => g.id === goal.id);
    if (existingGoal && !existingGoal.archived && goal.archived) {
      haptics.warning();
    }
    const completedCount = goal.milestones.filter(m => m.completed).length;
    const totalCount = goal.milestones.length;
    const progress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : goal.progress;
    const updated = {
      ...goal,
      progress,
      status: progress === 100 ? ('completed' as const) : goal.status,
      updatedAt: new Date().toISOString(),
    };
    setGoals(prev => prev.map(g => (g.id === goal.id ? updated : g)));
    soundEngine.playSuccessChime();
    pushNotification('Goal Updated', `Goal "${goal.title}" updated successfully.`, 'goal', {
      entityId: goal.id,
      source: 'goal',
      payload: buildNotificationPayload({ type: 'goal', id: goal.id }),
    });
  };

  const linkTaskToGoal = (taskId: string, goalId?: string) => {
    const nowIso = new Date().toISOString();
    setTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, goalId: goalId || undefined, updatedAt: nowIso } : t))
    );
    const targetGoal = goals.find(g => g.id === goalId);
    if (targetGoal) {
      pushNotification('Task Linked', `Task linked to goal "${targetGoal.title}".`, 'task', {
        taskId,
        entityId: taskId,
        source: 'task',
        payload: buildNotificationPayload({ type: 'task', id: taskId }),
      });
    }
  };

  const deleteGoal = (id: string) => {
    const existing = goals.find(g => g.id === id);
    if (existing) {
      moveToTrashBin('goal', existing, existing.title, existing.targetDate);
    }
    focusSession.stopForItem('goal', id);
    haptics.warning();
    recordDeletedId(id);
    const nowIso = new Date().toISOString();
    setGoals(prev => prev.filter(g => g.id !== id));
    // Clear goal binding from affected tasks
    setTasks(prev =>
      prev.map(t => (t.goalId === id ? { ...t, goalId: undefined, updatedAt: nowIso } : t))
    );
    soundEngine.playClick();
    pushNotification('Goal Deleted', 'Life goal moved to Bin (kept 30 days).', 'goal', {
      entityId: id,
      source: 'goal',
    });
  };

  // Projects derived from Goals for unified task architecture
  const projects = useMemo(() => {
    return goals.map(g => ({
      id: g.id,
      name: g.title,
      color: g.color || '#3b82f6',
      goalId: g.id,
    }));
  }, [goals]);

  const addProject = useCallback((name: string, color?: string) => {
    addGoal({
      title: name,
      description: 'Project mapped to Goal',
      targetDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      progress: 0,
      status: 'on_track',
      milestones: [],
      color: color || '#3b82f6',
    });
  }, [goals, addGoal]);

  // Tags Handlers (Central Registry with task propagation)
  const addTag = useCallback((name: string, color?: string, description?: string) => {
    const trimmed = name.trim().toLowerCase().replace(/^#/, '');
    if (!trimmed) return;
    const nowIso = new Date().toISOString();
    setTags(prev => {
      if (prev.some(t => t.name.toLowerCase() === trimmed)) return prev;
      return [
        ...prev,
        {
          id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: trimmed,
          color: color || '#6366f1',
          description,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];
    });
    soundEngine.playSuccessChime();
    pushNotification('Tag Created', `Tag #${trimmed} added to tag registry.`, 'task');
  }, [pushNotification]);

  const updateTag = useCallback((oldName: string, newName: string, color?: string, description?: string) => {
    const oldTrimmed = oldName.trim().toLowerCase().replace(/^#/, '');
    const newTrimmed = newName.trim().toLowerCase().replace(/^#/, '');
    if (!oldTrimmed || !newTrimmed) return;
    const nowIso = new Date().toISOString();

    setTags(prev =>
      prev.map(t =>
        t.name.toLowerCase() === oldTrimmed
          ? {
              ...t,
              name: newTrimmed,
              color: color || t.color,
              description: description !== undefined ? description : t.description,
              updatedAt: nowIso,
            }
          : t
      )
    );

    // Synchronize renamed tag across all tasks
    setTasks(prev =>
      prev.map(task => {
        if (!task.tags || !task.tags.some(t => t.toLowerCase() === oldTrimmed)) return task;
        return {
          ...task,
          updatedAt: nowIso,
          tags: task.tags.map(t => (t.toLowerCase() === oldTrimmed ? newTrimmed : t)),
        };
      })
    );

    soundEngine.playSuccessChime();
    pushNotification('Tag Updated', `Tag #${oldTrimmed} updated to #${newTrimmed} across all tasks.`, 'task');
  }, [pushNotification]);

  const deleteTag = useCallback((name: string) => {
    const trimmed = name.trim().toLowerCase().replace(/^#/, '');
    if (!trimmed) return;
    const nowIso = new Date().toISOString();

    setTags(prev => {
      prev.forEach(t => {
        if (t.name.toLowerCase() === trimmed) {
          moveToTrashBin('tag', t, `#${t.name}`, t.description);
          recordDeletedId(t.id);
        }
      });
      return prev.filter(t => t.name.toLowerCase() !== trimmed);
    });

    // Remove deleted tag from all tasks
    setTasks(prev =>
      prev.map(task => {
        if (!task.tags || !task.tags.some(t => t.toLowerCase() === trimmed)) return task;
        return {
          ...task,
          updatedAt: nowIso,
          tags: task.tags.filter(t => t.toLowerCase() !== trimmed),
        };
      })
    );

    haptics.warning();
    soundEngine.playClick();
    pushNotification('Tag Deleted', `Tag #${trimmed} moved to Bin.`, 'task');
  }, [pushNotification, moveToTrashBin, recordDeletedId]);

  const toggleGoalMilestone = (goalId: string, milestoneId: string) => {
    const nowIso = new Date().toISOString();
    const targetGoal = goals.find(g => g.id === goalId);
    const targetMilestone = targetGoal?.milestones.find(m => m.id === milestoneId);
    if (targetMilestone && !targetMilestone.completed) {
      haptics.heavy();
    } else if (targetMilestone) {
      haptics.select();
    }
    setGoals(prev =>
      prev.map(g => {
        if (g.id === goalId) {
          const updatedMilestones = g.milestones.map(m =>
            m.id === milestoneId ? { ...m, completed: !m.completed } : m
          );
          const prevCompletedCount = g.milestones.filter(m => m.completed).length;
          const completedCount = updatedMilestones.filter(m => m.completed).length;
          const totalCount = updatedMilestones.length;
          const newProgress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : g.progress;
          if (completedCount > prevCompletedCount) {
            triggerMojsBurst({ variant: 'goal' });
          }
          if (newProgress === 100) {
            soundEngine.playWinStreak();
          } else {
            soundEngine.playSuccessChime();
          }
          return {
            ...g,
            milestones: updatedMilestones,
            progress: newProgress,
            updatedAt: nowIso,
            status:
              newProgress === 100
                ? 'completed'
                : g.status === 'completed'
                ? 'on_track'
                : g.status,
          };
        }
        return g;
      })
    );
  };

  // Bills & Subscriptions Handlers
  const addBill = (bill: Omit<Bill, 'id' | 'paymentHistory'>) => {
    const nowIso = new Date().toISOString();
    const newBill: Bill = {
      ...bill,
      id: `bill_${Date.now()}`,
      paymentHistory: [],
      updatedAt: nowIso,
    };
    setBills(prev => [newBill, ...prev]);
    soundEngine.playSuccessChime();
    pushNotification('Bill Reminder Added', `${newBill.title} due on ${newBill.dueDate}.`, 'bills');
  };

  const updateBill = (bill: Bill) => {
    const existingBill = bills.find(b => b.id === bill.id);
    if (existingBill && !existingBill.archived && bill.archived) {
      haptics.warning();
    }
    const nowIso = new Date().toISOString();
    Array.from(remindedScheduleKeysRef.current).forEach(k => {
      if (k.includes(bill.id)) remindedScheduleKeysRef.current.delete(k);
    });
    setBills(prev => prev.map(b => (b.id === bill.id ? { ...bill, updatedAt: nowIso } : b)));
  };

  const deleteBill = (id: string) => {
    const existing = bills.find(b => b.id === id);
    if (existing) {
      moveToTrashBin('bill', existing, existing.title, existing.dueDate);
    }
    haptics.warning();
    recordDeletedId(id);
    setBills(prev => prev.filter(b => b.id !== id));
  };

  const markBillPaid = (id: string, amount?: number) => {
    const nowIso = new Date().toISOString();
    haptics.success();
    setBills(prev =>
      prev.map(b => {
        if (b.id === id) {
          const paidAmount = amount !== undefined ? amount : b.amount;
          const historyEntry = {
            id: `pay_${Date.now()}`,
            amount: paidAmount,
            paidAt: nowIso.split('T')[0],
            note: 'Paid via JivanOS Bill Tracker',
          };
          soundEngine.playBillPaid();
          triggerMojsBurst({ variant: 'bill' });
          pushNotification('Bill Paid', `Recorded payment of $${paidAmount.toFixed(2)} for ${b.title}.`, 'bills');
          return {
            ...b,
            isPaid: true,
            paidDate: nowIso.split('T')[0],
            updatedAt: nowIso,
            paymentHistory: [historyEntry, ...(b.paymentHistory || [])],
          };
        }
        return b;
      })
    );
  };

  const unmarkBillPaid = (id: string) => {
    const targetBill = bills.find(b => b.id === id);
    if (!targetBill || !targetBill.isPaid) return;
    const nowIso = new Date().toISOString();
    setBills(prev =>
      prev.map(b => {
        if (b.id === id) {
          return {
            ...b,
            isPaid: false,
            paidDate: undefined,
            updatedAt: nowIso,
            paymentHistory: (b.paymentHistory || []).slice(1),
          };
        }
        return b;
      })
    );
    soundEngine.playClick();
    pushNotification('Bill Marked Unpaid', `${targetBill.title} reverted to pending.`, 'bills');
  };

  const incrementTaskPomodoro = (taskId: string) => {
    setTasks(curr =>
      curr.map(t => (t.id === taskId ? { ...t, completedPomodoros: (t.completedPomodoros || 0) + 1 } : t))
    );
    soundEngine.playSuccessChime();
  };

  const decrementTaskPomodoro = (taskId: string) => {
    setTasks(curr =>
      curr.map(t =>
        t.id === taskId ? { ...t, completedPomodoros: Math.max(0, (t.completedPomodoros || 0) - 1) } : t
      )
    );
  };

  // Habit Handlers
  const toggleHabitDay = (habitId: string, dateStr: string, options?: { skipUndoSnackbar?: boolean; skipSound?: boolean }) => {
    let completedHabitName: string | null = null;
    let wasCompleting = false;

    const targetHabit = habits.find(h => h.id === habitId);
    if (targetHabit) {
      const isWater = Boolean(targetHabit.syncHydration) ||
        targetHabit.name.toLowerCase().includes('water') ||
        targetHabit.name.toLowerCase().includes('hydration') ||
        targetHabit.id === 'hab_1';

      if (isWater) {
        const todayKey = formatLocalDate();
        if (dateStr === todayKey) {
          const totalToday = Math.max(0, (hydration.todayLogs || []).reduce((acc, c) => acc + (c.amountMl || 0), 0));
          const targetMl = hydration.targetMl || 3000;
          const isCurrentlyDone = !!targetHabit.completionHistory?.[dateStr] || totalToday >= targetMl;
          if (!isCurrentlyDone) {
            if (totalToday < targetMl) {
              addWater(targetMl - totalToday, 'ml');
              return;
            }
          } else {
            setHydration(prev => ({
              ...prev,
              todayLogs: [],
            }));
            setHabits(habitsPrev =>
              habitsPrev.map(h => {
                const isWaterHabit =
                  h.id === habitId ||
                  Boolean(h.syncHydration) ||
                  h.id === 'hab_1' ||
                  h.name.toLowerCase().includes('water') ||
                  h.name.toLowerCase().includes('hydration');
                if (!isWaterHabit) return h;
                const nextHistory = { ...(h.completionHistory || {}), [todayKey]: false };
                const { currentStreak, bestStreak } = calculateHabitStreak(nextHistory);
                return {
                  ...h,
                  counterValue: 0,
                  completionHistory: nextHistory,
                  currentStreak,
                  bestStreak: Math.max(h.bestStreak || 0, bestStreak),
                  updatedAt: new Date().toISOString(),
                };
              })
            );
            return;
          }
        }
      }
    }

    let updatedHabitHistory: Record<string, boolean> | null = null;
    let updatedStreaks = { currentStreak: 0, bestStreak: 0 };
    const todayKeyLocal = formatLocalDate();

    setHabits(prev => {
      const found = prev.find(h => h.id === habitId);
      if (found && !found.completionHistory[dateStr]) {
        wasCompleting = true;
        completedHabitName = found.name;
      }
      return prev.map(h => {
        if (h.id === habitId) {
          const currentVal = !!h.completionHistory[dateStr];
          const willComplete = !currentVal;

          const isWater = Boolean(h.syncHydration) || h.name.toLowerCase().includes('water') || h.name.toLowerCase().includes('hydration') || h.id === 'hab_1';
          // Prevent completion if target not met for non-water counter/measurement habits
          if (!isWater && willComplete && h.targetCount && h.targetCount > (h.counterValue || 0)) {
            return h;
          }

          const newHistory = { ...h.completionHistory, [dateStr]: willComplete };
          const streaks = calculateHabitStreak(newHistory);
          updatedHabitHistory = newHistory;
          updatedStreaks = streaks;
          if (willComplete) {
            triggerMojsBurst({ variant: isWater ? 'water' : 'habit' });
          }
          if (willComplete && !options?.skipSound) {
            if (isWater) {
              soundEngine.playWaterDrop();
            } else if (streaks.currentStreak > 1 && (streaks.currentStreak % 3 === 0 || streaks.currentStreak > (h.bestStreak || 0))) {
              soundEngine.playWinStreak();
            } else {
              soundEngine.playHabitComplete();
            }
          }
          return {
            ...h,
            completionHistory: newHistory,
            currentStreak: streaks.currentStreak,
            bestStreak: Math.max(h.bestStreak || 0, streaks.bestStreak),
            updatedAt: new Date().toISOString(),
          };
        }
        return h;
      });
    });

    // Mirror date-wise completion & streaks onto any linked routine items
    if (targetHabit) {
      const targetName = targetHabit.name.toLowerCase().trim();
      setRoutines(prev =>
        prev.map(r => {
          const hasMatch = r.items.some(
            i => i.id === habitId || i.title.toLowerCase().trim() === targetName
          );
          if (!hasMatch) return r;
          return {
            ...r,
            updatedAt: new Date().toISOString(),
            items: r.items.map(i => {
              if (i.id !== habitId && i.title.toLowerCase().trim() !== targetName) return i;
              const fallbackHistory = { ...(i.completionHistory || {}) };
              const nextHistory = updatedHabitHistory || {
                ...fallbackHistory,
                [dateStr]: !fallbackHistory[dateStr],
              };
              const computed = updatedHabitHistory ? updatedStreaks : calculateHabitStreak(nextHistory);
              return {
                ...i,
                completionHistory: nextHistory,
                completed: dateStr === todayKeyLocal ? Boolean(nextHistory[dateStr]) : i.completed,
                currentStreak: computed.currentStreak,
                bestStreak: Math.max(i.bestStreak || 0, computed.bestStreak),
                updatedAt: new Date().toISOString(),
              };
            }),
          };
        })
      );
    }
  };

  const addHabit = (habitData: Omit<Habit, 'id' | 'currentStreak' | 'bestStreak' | 'completionHistory' | 'createdAt'>) => {
    const isWater = Boolean(habitData.syncHydration) ||
      habitData.name.toLowerCase().includes('water') ||
      habitData.name.toLowerCase().includes('hydration');

    const nowIso = new Date().toISOString();
    const newHabit: Habit = {
      ...habitData,
      id: `hab_${Date.now()}`,
      syncHydration: isWater ? true : habitData.syncHydration,
      currentStreak: 0,
      bestStreak: 0,
      completionHistory: {},
      createdAt: nowIso.split('T')[0],
      updatedAt: nowIso,
      cardTheme: 'clean',
    };
    setHabits(prev => [...prev, newHabit]);
    soundEngine.playSuccessChime();
    pushNotification('Habit Added', `"${newHabit.name}" added to HabitTick streaks.`, 'habit');

    // Automatically sync into corresponding routine if tagged
    if (newHabit.tags && newHabit.tags.length > 0) {
      setRoutines(prev =>
        prev.map(r => {
          if (newHabit.tags!.some(t => t.toLowerCase() === r.name.toLowerCase())) {
            const alreadyExists = r.items.some(
              i => i.id === newHabit.id || i.title.toLowerCase().trim() === newHabit.name.toLowerCase().trim()
            );
            if (!alreadyExists) {
              const rItem: RoutineItem = {
                id: newHabit.id,
                title: newHabit.name,
                icon: newHabit.icon,
                scheduledTime: newHabit.reminderTime,
                durationMinutes: newHabit.durationMinutes || newHabit.timerMinutes,
                completed: false,
                fontColor: newHabit.fontColor,
                accentColor: newHabit.accentColor,
                color: newHabit.color || newHabit.accentColor,
                isBold: newHabit.isBold,
                cardTheme: 'clean' as const,
                tags: newHabit.tags,
                reminderTime: newHabit.reminderTime,
                timerMinutes: newHabit.timerMinutes,
                updatedAt: nowIso,
              };
              return { ...r, updatedAt: nowIso, items: [...r.items, rItem] };
            }
          }
          return r;
        })
      );
    }
    return newHabit;
  };

  const updateHabit = (habit: Habit) => {
    const existingHabit = habits.find(h => h.id === habit.id);
    if (existingHabit && !existingHabit.archived && habit.archived) {
      haptics.warning();
    }
    Array.from(remindedScheduleKeysRef.current).forEach(k => {
      if (k.includes(habit.id)) remindedScheduleKeysRef.current.delete(k);
    });
    const isWater = Boolean(habit.syncHydration) ||
      habit.name.toLowerCase().includes('water') ||
      habit.name.toLowerCase().includes('hydration') ||
      habit.id === 'hab_1';

    if (isWater) {
      const hUnit = (habit.unit || 'ml').toLowerCase();
      const isLitre = ['l', 'litre', 'litres'].includes(hUnit);
      const isGlasses = ['glasses', 'glass', 'gl'].includes(hUnit);

      const targetInMl = isLitre
        ? Math.round((habit.targetCount || 3) * 1000)
        : isGlasses
          ? Math.round((habit.targetCount || 12) * 250)
          : Math.round(habit.targetCount || 3000);

      const prefUnit = isLitre ? 'litres' : isGlasses ? 'glasses' : 'ml';

      setHydration(prev => ({
        ...prev,
        targetMl: targetInMl,
        preferredUnit: prefUnit,
      }));
    }

    const nowIso = new Date().toISOString();
    const cleanedHabit: Habit = {
      ...habit,
      cardTheme: 'clean',
      syncHydration: isWater ? true : habit.syncHydration,
      updatedAt: nowIso,
    };

    // 1. Update in habits list (or append if originating from routine items)
    setHabits(prev => {
      const exists = prev.some(h => h.id === habit.id);
      if (exists) {
        return prev.map(h => (h.id === habit.id ? cleanedHabit : h));
      }
      return [...prev, cleanedHabit];
    });

    // 2. Keep routines state and routine items in sync (including tags linking & archive status)
    setRoutines(prev =>
      prev.map(r => {
        const hasItem = r.items.some(
          i => i.id === habit.id || i.title.toLowerCase().trim() === habit.name.toLowerCase().trim()
        );
        const isTaggedToRoutine = Boolean(
          habit.tags?.some(t => t.toLowerCase().trim() === r.name.toLowerCase().trim())
        );

        if (hasItem) {
          const updatedItems = r.items.map(i => {
            if (i.id === habit.id || i.title.toLowerCase().trim() === habit.name.toLowerCase().trim()) {
              return {
                ...i,
                title: habit.name,
                icon: habit.icon || i.icon,
                scheduledTime: habit.reminderTime || i.scheduledTime,
                durationMinutes: habit.durationMinutes || habit.timerMinutes || i.durationMinutes,
                fontColor: habit.fontColor,
                accentColor: habit.accentColor,
                color: habit.color || habit.accentColor,
                isBold: habit.isBold,
                cardTheme: 'clean' as const,
                tags: habit.tags,
                reminderTime: habit.reminderTime,
                reminderType: habit.reminderType,
                timerMinutes: habit.timerMinutes,
                notes: habit.notes,
                subSteps: habit.subSteps,
                frequency: habit.frequency,
                customDays: habit.customDays,
                completionHistory: habit.completionHistory || i.completionHistory,
                currentStreak: habit.currentStreak,
                bestStreak: habit.bestStreak,
                archived: habit.archived,
                archivedAt: habit.archivedAt,
                updatedAt: nowIso,
              };
            }
            return i;
          });
          return { ...r, updatedAt: nowIso, items: updatedItems };
        }

        if (isTaggedToRoutine) {
          const linkedItem: RoutineItem = {
            id: habit.id,
            title: habit.name,
            icon: habit.icon,
            scheduledTime: habit.reminderTime,
            durationMinutes: habit.durationMinutes || habit.timerMinutes,
            completed: Boolean(habit.completionHistory?.[formatLocalDate()]),
            completionHistory: habit.completionHistory || {},
            currentStreak: habit.currentStreak,
            bestStreak: habit.bestStreak,
            fontColor: habit.fontColor,
            accentColor: habit.accentColor,
            color: habit.color || habit.accentColor,
            isBold: habit.isBold,
            cardTheme: 'clean' as const,
            tags: habit.tags,
            reminderTime: habit.reminderTime,
            reminderType: habit.reminderType,
            timerMinutes: habit.timerMinutes,
            notes: habit.notes,
            subSteps: habit.subSteps,
            frequency: habit.frequency,
            customDays: habit.customDays,
            archived: habit.archived,
            archivedAt: habit.archivedAt,
            updatedAt: nowIso,
          };
          return { ...r, updatedAt: nowIso, items: [...r.items, linkedItem] };
        }

        return r;
      })
    );
  };

  const updateHabitCounter = (habitId: string, delta: number) => {
    const targetHabit = habits.find(h => h.id === habitId);
    if (!targetHabit) return;

    const stepValue = Math.abs(delta) > 0 ? Math.abs(delta) : (targetHabit.incrementStep && targetHabit.incrementStep > 0 ? targetHabit.incrementStep : 1);
    const isLiquid = Boolean(targetHabit.syncHydration) ||
      targetHabit.name.toLowerCase().includes('water') ||
      targetHabit.name.toLowerCase().includes('hydration') ||
      targetHabit.id === 'hab_1';

    if (isLiquid) {
      const unitLower = (targetHabit.unit || 'ml').toLowerCase();
      const stepInMl = (unitLower === 'l' || unitLower === 'litre' || unitLower === 'litres')
        ? Math.round(stepValue * 1000)
        : (unitLower === 'glasses' || unitLower === 'glass' || unitLower === 'gl')
          ? Math.round(stepValue * 250)
          : Math.round(stepValue);
      addWater(delta > 0 ? stepInMl : -stepInMl, 'ml');
      return;
    }

    setHabits(prev =>
      prev.map(h => {
        if (h.id === habitId) {
          const change = delta > 0 ? stepValue : -stepValue;
          const newVal = Math.max(0, Math.round(((h.counterValue || 0) + change) * 100) / 100);
          soundEngine.playSuccessChime();

          // Mark as complete for today if target reached (or for quit habits, staying within limit)
          const isDone = h.habitType === 'quit'
            ? (h.targetCount !== undefined ? newVal <= h.targetCount : true)
            : (h.targetCount && h.targetCount > 0 ? newVal >= h.targetCount : false);
          const todayKey = formatLocalDate();
          const updatedHistory = { ...h.completionHistory, [todayKey]: isDone };
          const { currentStreak, bestStreak } = calculateHabitStreak(updatedHistory);

          return {
            ...h,
            counterValue: newVal,
            completionHistory: updatedHistory,
            currentStreak,
            bestStreak: Math.max(h.bestStreak || 0, bestStreak),
            updatedAt: new Date().toISOString(),
          };
        }
        return h;
      })
    );
  };

  const deleteHabit = (id: string) => {
    const existing = habits.find(h => h.id === id);
    if (existing) {
      moveToTrashBin('habit', existing, existing.name, existing.category);
    }
    focusSession.stopForItem('habit', id);
    haptics.warning();
    recordDeletedId(id);
    setHabits(prev => prev.filter(h => h.id !== id));
    setRoutines(prev =>
      prev.map(r => ({
        ...r,
        updatedAt: new Date().toISOString(),
        items: r.items.filter(i => i.id !== id && i.title.toLowerCase().trim() !== (existing?.name.toLowerCase().trim() || ''))
      }))
    );
  };

  const updateHabitSubSteps = (habitId: string, subSteps: HabitStep[], dateStr: string) => {
    setHabits(prev =>
      prev.map(h => {
        if (h.id === habitId) {
          let shouldComplete = false;
          if (h.doneWhen === 'any') {
            shouldComplete = subSteps.some(s => Boolean(s.completed));
          } else {
            shouldComplete = subSteps.length > 0 && subSteps.every(s => Boolean(s.completed));
          }
          const newHistory = { ...(h.completionHistory || {}), [dateStr]: shouldComplete };
          const { currentStreak, bestStreak } = calculateHabitStreak(newHistory);

          return {
            ...h,
            subSteps,
            completionHistory: newHistory,
            currentStreak,
            bestStreak: Math.max(h.bestStreak || 0, bestStreak),
            updatedAt: new Date().toISOString(),
          };
        }
        return h;
      })
    );
  };

  // Routine Handlers (Date-aware, streak-aware, synced with Habits)
  const toggleRoutineItem = (
    routineId: string,
    itemId: string,
    dateStr?: string,
    options?: { skipSound?: boolean }
  ) => {
    const targetDate = dateStr || formatLocalDate();
    const todayKeyLocal = formatLocalDate();
    let toggledTitle = '';
    let nextCompletedState = false;
    let nextHistorySnapshot: Record<string, boolean> | null = null;
    let computedStreaks = { currentStreak: 0, bestStreak: 0 };

    setRoutines(prev =>
      prev.map(r => {
        if (r.id === routineId) {
          const updatedItems = r.items.map(item => {
            if (item.id === itemId) {
              toggledTitle = item.title;
              const baseHistory: Record<string, boolean> = { ...(item.completionHistory || {}) };
              if (baseHistory[todayKeyLocal] === undefined && item.completed) {
                baseHistory[todayKeyLocal] = true;
              }
              const currentStatus = Boolean(baseHistory[targetDate]);
              nextCompletedState = !currentStatus;
              const newHistory = { ...baseHistory, [targetDate]: nextCompletedState };
              const streaks = calculateHabitStreak(newHistory);
              nextHistorySnapshot = newHistory;
              computedStreaks = streaks;
              if (nextCompletedState && !options?.skipSound) {
                soundEngine.playWaterDropNotification();
              }
              return {
                ...item,
                completionHistory: newHistory,
                completed: targetDate === todayKeyLocal ? nextCompletedState : item.completed,
                currentStreak: streaks.currentStreak,
                bestStreak: Math.max(item.bestStreak || 0, streaks.bestStreak),
              };
            }
            return item;
          });
          return { ...r, items: updatedItems };
        }
        return r;
      })
    );

    // Keep linked habit synchronized without double-toggling
    const linkedHabit = habits.find(
      h =>
        h.id === itemId ||
        (toggledTitle && h.name.toLowerCase().trim() === toggledTitle.toLowerCase().trim())
    );
    if (linkedHabit && nextHistorySnapshot) {
      setHabits(prev =>
        prev.map(h => {
          if (h.id !== linkedHabit.id) return h;
          const mergedHistory = {
            ...(h.completionHistory || {}),
            [targetDate]: nextCompletedState,
          };
          const streaks = calculateHabitStreak(mergedHistory);
          return {
            ...h,
            completionHistory: mergedHistory,
            currentStreak: streaks.currentStreak,
            bestStreak: Math.max(h.bestStreak || 0, streaks.bestStreak, computedStreaks.bestStreak),
          };
        })
      );
    }
  };

  const addRoutineItem = (routineId: string, itemData: Omit<RoutineItem, 'id'>) => {
    setRoutines(prev =>
      prev.map(r => {
        if (r.id === routineId) {
          const newItem: RoutineItem = {
            ...itemData,
            id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            completed: false,
            completionHistory: itemData.completionHistory || {},
            currentStreak: 0,
            bestStreak: 0,
          };
          soundEngine.playSuccessChime();
          return { ...r, items: [...r.items, newItem] };
        }
        return r;
      })
    );
  };

  const updateRoutineItem = (routineId: string, item: RoutineItem) => {
    const cleanItem: RoutineItem = { ...item, cardTheme: 'clean' };
    setRoutines(prev =>
      prev.map(r => {
        if (r.id === routineId) {
          const updatedItems = r.items.map(i => (i.id === item.id ? cleanItem : i));
          return { ...r, items: updatedItems };
        }
        return r;
      })
    );
    setHabits(prev =>
      prev.map(h => {
        if (h.id === item.id || h.name.toLowerCase().trim() === item.title.toLowerCase().trim()) {
          return {
            ...h,
            name: item.title,
            icon: item.icon || h.icon,
            fontColor: item.fontColor !== undefined ? item.fontColor : h.fontColor,
            accentColor: item.accentColor || h.accentColor,
            color: item.color || h.color,
            isBold: item.isBold !== undefined ? item.isBold : h.isBold,
            cardTheme: 'clean' as const,
            reminderTime: item.scheduledTime || h.reminderTime,
            durationMinutes: item.durationMinutes || h.durationMinutes,
            timerMinutes: item.durationMinutes || h.timerMinutes,
            notes: item.notes !== undefined ? item.notes : h.notes,
            subSteps: item.subSteps !== undefined ? item.subSteps : h.subSteps,
            archived: item.archived !== undefined ? item.archived : h.archived,
            archivedAt: item.archivedAt !== undefined ? item.archivedAt : h.archivedAt,
          };
        }
        return h;
      })
    );
  };

  const deleteRoutineItem = (routineId: string, itemId: string) => {
    recordDeletedId(itemId);
    const nowIso = new Date().toISOString();
    setRoutines(prev =>
      prev.map(r => {
        if (r.id === routineId) {
          return { ...r, items: r.items.filter(i => i.id !== itemId), updatedAt: nowIso };
        }
        return r;
      })
    );
  };

  const addRoutine = (routineData: Omit<Routine, 'id' | 'items'>): Routine => {
    const newRoutine: Routine = {
      ...routineData,
      id: `routine_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      items: [],
    };
    setRoutines(prev => [...prev, newRoutine]);
    soundEngine.playSuccessChime();
    pushNotification('Routine Created', `"${newRoutine.name}" added to Routines.`, 'habit');
    return newRoutine;
  };

  const updateRoutine = (routine: Routine) => {
    setRoutines(prev => prev.map(r => (r.id === routine.id ? routine : r)));
  };

  const deleteRoutine = (routineId: string) => {
    recordDeletedId(routineId);
    setRoutines(prev => prev.filter(r => r.id !== routineId));
  };

  const reorderRoutineItems = (routineId: string, draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    setRoutines(prev =>
      prev.map(r => {
        if (r.id !== routineId) return r;
        const idx1 = r.items.findIndex(i => i.id === draggedId);
        const idx2 = r.items.findIndex(i => i.id === targetId);
        if (idx1 === -1 || idx2 === -1) return r;
        const updated = [...r.items];
        const [moved] = updated.splice(idx1, 1);
        updated.splice(idx2, 0, moved);
        return { ...r, items: updated };
      })
    );
  };

  const updateRoutineItemSubSteps = (
    routineId: string,
    itemId: string,
    subSteps: HabitStep[],
    dateStr: string
  ) => {
    const shouldComplete = subSteps.length > 0 && subSteps.every(s => s.completed);
    const todayKeyLocal = formatLocalDate();
    let itemTitle = '';

    setRoutines(prev =>
      prev.map(r => {
        if (r.id !== routineId) return r;
        return {
          ...r,
          items: r.items.map(item => {
            if (item.id !== itemId) return item;
            itemTitle = item.title;
            const newHistory = { ...(item.completionHistory || {}), [dateStr]: shouldComplete };
            const streaks = calculateHabitStreak(newHistory);
            return {
              ...item,
              subSteps,
              completionHistory: newHistory,
              completed: dateStr === todayKeyLocal ? shouldComplete : item.completed,
              currentStreak: streaks.currentStreak,
              bestStreak: Math.max(item.bestStreak || 0, streaks.bestStreak),
            };
          }),
        };
      })
    );

    const linkedHabit = habits.find(
      h =>
        h.id === itemId ||
        (itemTitle && h.name.toLowerCase().trim() === itemTitle.toLowerCase().trim())
    );
    if (linkedHabit) {
      updateHabitSubSteps(linkedHabit.id, subSteps, dateStr);
    }
  };

  checklistHandlersRef.current = {
    toggleSubtask,
    updateHabitSubSteps,
    updateRoutineItemSubSteps,
    toggleGoalMilestone,
    logDose,
  };

  // Run one-time quote metadata timestamp migration on first mount
  useEffect(() => {
    ensureQuoteMetaMigrated();
  }, []);

  // Quotes Repository State & Handlers (starts with compact fallback, hydrates full 505 KB catalog on idle)
  const [quotes, setQuotes] = useState<QuoteItem[]>(() => {
    ensureQuoteMetaMigrated();
    return buildQuotesFromStorage();
  });

  useEffect(() => {
    if (isCuratedQuotesLoaded()) return;
    let cancelled = false;
    const cancelIdle = scheduleIdleTask(() => {
      loadCuratedQuotes()
        .then(loaded => {
          if (!cancelled) {
            setQuotes(buildQuotesFromStorage(loaded));
          }
        })
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, []);

  useEffect(() => {
    reminderStateRef.current.quotes = quotes;
  }, [quotes]);

  const [deletedQuoteIds, setDeletedQuoteIds] = useState<string[]>(() =>
    readDeletedQuoteIdsFromStorage()
  );

  // Editable Quote Categories (including deleted tombstones for future/current sync)
  const [quoteCategoriesRaw, setQuoteCategoriesRaw] = useState<QuoteCategory[]>(() =>
    loadStoredQuoteCategories()
  );

  useEffect(() => {
    saveStoredQuoteCategories(quoteCategoriesRaw);
  }, [quoteCategoriesRaw]);

  const quoteCategories = useMemo(
    () =>
      quoteCategoriesRaw
        .filter(c => !c.deletedAt)
        .sort((a, b) => a.order - b.order),
    [quoteCategoriesRaw]
  );

  const quoteCategoryById = useMemo(() => {
    const map = new Map<string, QuoteCategory>();
    for (const c of quoteCategories) {
      map.set(c.id, c);
    }
    return map;
  }, [quoteCategories]);

  const wisdomCategory = useMemo(
    () =>
      quoteCategoryById.get('wisdom') ||
      quoteCategories[0] ||
      DEFAULT_QUOTE_CATEGORIES[0],
    [quoteCategoryById, quoteCategories]
  );

  const getCategoryForQuote = useCallback(
    (quote: Pick<QuoteItem, 'category'>): QuoteCategory => {
      if (quote && quote.category) {
        const found = quoteCategoryById.get(quote.category);
        if (found) return found;
      }
      return wisdomCategory;
    },
    [quoteCategoryById, wisdomCategory]
  );

  const validateCategoryName = (rawName: string, excludeId?: string): string => {
    const trimmed = (rawName || '').trim();
    if (!trimmed) {
      throw new Error('Category name cannot be empty.');
    }
    if (trimmed.length > 24) {
      throw new Error('Category name must be 24 characters or fewer.');
    }
    const lower = trimmed.toLowerCase();
    const conflict = quoteCategoriesRaw.find(
      c => !c.deletedAt && c.id !== excludeId && c.name.trim().toLowerCase() === lower
    );
    if (conflict) {
      throw new Error(`A category named "${conflict.name}" already exists.`);
    }
    return trimmed;
  };

  const addQuoteCategory = (name: string, color?: string): QuoteCategory => {
    const validName = validateCategoryName(name);
    const usedColors = new Set(
      quoteCategoriesRaw.filter(c => !c.deletedAt).map(c => c.color.toLowerCase())
    );
    const chosenColor =
      color && color.trim()
        ? color.trim().toLowerCase()
        : EXTRA_PALETTE_KEYS.find(k => !usedColors.has(k)) || 'slate';

    const maxOrder = quoteCategoriesRaw.reduce(
      (max, c) => (c.order > max ? c.order : max),
      -1
    );
    const now = new Date().toISOString();
    const rand4 = Math.random().toString(36).substring(2, 6).padEnd(4, '0');
    const newCat: QuoteCategory = {
      id: `cat_${Date.now()}_${rand4}`,
      name: validName,
      color: chosenColor,
      order: maxOrder + 1,
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    };

    setQuoteCategoriesRaw(prev => {
      const next = [...prev, newCat];
      saveStoredQuoteCategories(next);
      return next;
    });

    return newCat;
  };

  const updateQuoteCategory = (
    id: string,
    patch: { name?: string; color?: string }
  ) => {
    const validName =
      patch.name !== undefined ? validateCategoryName(patch.name, id) : undefined;
    const now = new Date().toISOString();
    setQuoteCategoriesRaw(prev => {
      const next = prev.map(cat => {
        if (cat.id !== id) return cat;
        return {
          ...cat,
          ...(validName !== undefined ? { name: validName } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
          updatedAt: now,
        };
      });
      saveStoredQuoteCategories(next);
      return next;
    });
  };

  const deleteQuoteCategory = (id: string) => {
    if (id === 'wisdom') {
      throw new Error('The Wisdom category cannot be deleted.');
    }
    const now = new Date().toISOString();
    setQuoteCategoriesRaw(prev => {
      const next = prev.map(cat =>
        cat.id === id ? { ...cat, deletedAt: now, updatedAt: now } : cat
      );
      saveStoredQuoteCategories(next);
      return next;
    });
  };

  const resetQuoteCategoriesToDefault = () => {
    const now = new Date().toISOString();
    const defaultMap = new Map(DEFAULT_QUOTE_CATEGORIES.map(c => [c.id, c]));
    setQuoteCategoriesRaw(prev => {
      const customCats = prev.filter(c => !defaultMap.has(c.id));
      const restoredDefaults = DEFAULT_QUOTE_CATEGORIES.map(def => {
        const existing = prev.find(c => c.id === def.id);
        return {
          ...def,
          createdAt: existing?.createdAt || def.createdAt,
          updatedAt: now,
        };
      });
      const next = [...restoredDefaults, ...customCats];
      saveStoredQuoteCategories(next);
      return next;
    });
  };

  // Favorite / Liked Quotes State
  const [favoriteQuoteIds, setFavoriteQuoteIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(QUOTE_FAVORITES_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  const favoriteQuoteIdSet = useMemo(() => new Set(favoriteQuoteIds), [favoriteQuoteIds]);

  const toggleFavoriteQuote = useCallback((id: string) => {
    const now = new Date().toISOString();
    setFavoriteQuoteIds(prev => {
      const isFav = prev.includes(id);
      const nextOn = !isFav;
      const updated = isFav ? prev.filter(item => item !== id) : [id, ...prev];
      try {
        localStorage.setItem(QUOTE_FAVORITES_KEY, JSON.stringify(updated));
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_favorite_quotes`, JSON.stringify(updated));
        const meta = loadQuoteMeta();
        meta.favorites[id] = { on: nextOn, at: now };
        saveQuoteMeta(meta);
      } catch (e) {
        console.error(e);
      }
      soundEngine.playSuccessChime();
      return updated;
    });
  }, []);

  const isQuoteFavorited = useCallback(
    (id: string) => favoriteQuoteIdSet.has(id),
    [favoriteQuoteIdSet]
  );

  // Sync user custom quotes to storage
  useEffect(() => {
    try {
      const customOnes = quotes.filter(q => isCustomQuote(q));
      localStorage.setItem('jivanos_user_custom_quotes_v5', JSON.stringify(customOnes));
    } catch (e) {
      console.error(e);
    }
  }, [quotes]);

  const addQuote = (quoteData: Omit<QuoteItem, 'id'>) => {
    const now = new Date().toISOString();
    const id = `q_custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newQuote: QuoteItem = {
      ...quoteData,
      id,
      isCustom: true,
      createdAt: now,
      updatedAt: now,
    };
    try {
      const meta = loadQuoteMeta();
      meta.updated[id] = now;
      delete meta.deleted[id];
      saveQuoteMeta(meta);
    } catch (e) {
      console.error(e);
    }
    setQuotes(prev => [newQuote, ...prev]);
    soundEngine.playSuccessChime();
    pushNotification('Quote Added', `Added quote by "${newQuote.author}" to your personal library.`, 'system');
  };

  const addQuotes = (items: Omit<QuoteItem, 'id'>[]): QuoteItem[] => {
    if (!Array.isArray(items) || items.length === 0) return [];
    const baseTs = Date.now();
    const now = new Date().toISOString();
    const created: QuoteItem[] = items.map((item, idx) => {
      const rand4 = Math.random().toString(36).substring(2, 6).padEnd(4, '0');
      return {
        ...item,
        id: `q_custom_${baseTs}_${idx}_${rand4}`,
        isCustom: true,
        createdAt: now,
        updatedAt: now,
      };
    });

    try {
      const meta = loadQuoteMeta();
      for (const q of created) {
        meta.updated[q.id] = now;
        delete meta.deleted[q.id];
      }
      saveQuoteMeta(meta);
    } catch (e) {
      console.error(e);
    }

    setQuotes(prev => [...created, ...prev]);
    soundEngine.playSuccessChime();
    pushNotification(
      'Quotes Imported',
      `${created.length} ${created.length === 1 ? 'quote' : 'quotes'} imported`,
      'system'
    );
    return created;
  };

  const updateQuote = (quote: QuoteItem) => {
    const now = new Date().toISOString();
    const stamped: QuoteItem = { ...quote, updatedAt: now };
    setQuotes(prev => prev.map(q => (q.id === stamped.id ? stamped : q)));
    try {
      const meta = loadQuoteMeta();
      meta.updated[stamped.id] = now;
      saveQuoteMeta(meta);

      if (!isCustomQuote(stamped)) {
        const savedEdited = localStorage.getItem(QUOTE_EDITED_KEY);
        const arr: QuoteItem[] = savedEdited ? JSON.parse(savedEdited) : [];
        const validArr = Array.isArray(arr) ? arr.filter(item => item.id !== stamped.id) : [];
        validArr.push(stamped);
        localStorage.setItem(QUOTE_EDITED_KEY, JSON.stringify(validArr));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const deleteQuote = (id: string) => {
    const existing = quotes.find(q => q.id === id);
    if (existing) {
      moveToTrashBin('quote', existing, existing.text.slice(0, 80), existing.author);
    }
    const now = new Date().toISOString();
    setQuotes(prev => prev.filter(q => q.id !== id));
    setDeletedQuoteIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    setFavoriteQuoteIds(prev => {
      if (!prev.includes(id)) return prev;
      const updated = prev.filter(item => item !== id);
      try {
        localStorage.setItem(QUOTE_FAVORITES_KEY, JSON.stringify(updated));
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_favorite_quotes`, JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
    try {
      const meta = loadQuoteMeta();
      meta.deleted[id] = now;
      meta.favorites[id] = { on: false, at: now };
      saveQuoteMeta(meta);

      const savedDeleted = localStorage.getItem(QUOTE_DELETED_KEY);
      const arr = savedDeleted ? JSON.parse(savedDeleted) : [];
      if (Array.isArray(arr) && !arr.includes(id)) {
        arr.push(id);
        localStorage.setItem(QUOTE_DELETED_KEY, JSON.stringify(arr));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const restoreFromTrash = useCallback((binId: string): boolean => {
    const entry = trashBin.find(item => item.id === binId);
    if (!entry || !entry.payload) return false;
    const nowIso = new Date().toISOString();
    const restoredPayload = { ...entry.payload, updatedAt: nowIso };
    const targetId = String(restoredPayload.id || entry.itemId);

    removeDeletedId(targetId);

    if (entry.type === 'task') {
      setTasks(prev => (prev.some(t => t.id === targetId) ? prev : [restoredPayload as TaskItem, ...prev]));
    } else if (entry.type === 'habit') {
      setHabits(prev => (prev.some(h => h.id === targetId) ? prev : [restoredPayload as Habit, ...prev]));
    } else if (entry.type === 'medication') {
      setMedications(prev => (prev.some(m => m.id === targetId) ? prev : [restoredPayload as Medication, ...prev]));
    } else if (entry.type === 'goal') {
      setGoals(prev => (prev.some(g => g.id === targetId) ? prev : [restoredPayload as Goal, ...prev]));
    } else if (entry.type === 'bill') {
      setBills(prev => (prev.some(b => b.id === targetId) ? prev : [restoredPayload as Bill, ...prev]));
    } else if (entry.type === 'schedule') {
      setScheduleItems(prev =>
        prev.some(s => s.id === targetId)
          ? prev
          : [...prev, restoredPayload as ScheduleItem].sort((a, b) => a.startTime.localeCompare(b.startTime))
      );
    } else if (entry.type === 'tag') {
      setTags(prev => (prev.some(t => t.id === targetId || t.name.toLowerCase() === String(restoredPayload.name || '').toLowerCase()) ? prev : [...prev, restoredPayload as AppTag]));
    } else if (entry.type === 'list') {
      setTodoLists(prev => (prev.some(l => l.id === targetId) ? prev : [...prev, restoredPayload as TodoList]));
    } else if (entry.type === 'list_group') {
      setListGroups(prev => (prev.some(g => g.id === targetId) ? prev : [...prev, restoredPayload as ListGroup]));
    } else if (entry.type === 'inbox') {
      setInboxItems(prev => (prev.some(i => i.id === targetId) ? prev : [restoredPayload as InboxItem, ...prev]));
    } else if (entry.type === 'quote') {
      setQuotes(prev => (prev.some(q => q.id === targetId) ? prev : [restoredPayload as QuoteItem, ...prev]));
      setDeletedQuoteIds(prev => prev.filter(id => id !== targetId));
      try {
        const meta = loadQuoteMeta();
        if (meta.deleted && meta.deleted[targetId]) {
          delete meta.deleted[targetId];
          saveQuoteMeta(meta);
        }
        const savedDeleted = localStorage.getItem(QUOTE_DELETED_KEY);
        if (savedDeleted) {
          const arr = JSON.parse(savedDeleted);
          if (Array.isArray(arr)) {
            localStorage.setItem(QUOTE_DELETED_KEY, JSON.stringify(arr.filter((x: string) => x !== targetId)));
          }
        }
      } catch {}
    }

    setTrashBin(prev => prev.filter(item => item.id !== binId));
    soundEngine.playSuccessChime();
    return true;
  }, [trashBin, removeDeletedId]);

  const resetQuotesToDefault = () => {
    try {
      localStorage.removeItem(QUOTE_DELETED_KEY);
      localStorage.removeItem(QUOTE_EDITED_KEY);
    } catch {
      // ignore
    }
    setDeletedQuoteIds([]);
    setQuotes(getLoadedCuratedQuotes().filter(q => !isProhibitedQuote(q)));
    if (!isCuratedQuotesLoaded()) {
      loadCuratedQuotes()
        .then(loaded => {
          setQuotes(loaded.filter(q => !isProhibitedQuote(q)));
        })
        .catch(() => {});
    }
  };

  // Task Workflow Stages (Customizable Kanban columns)
  const defaultWorkflowStages: WorkflowStage[] = [
    { id: 'todo', label: 'To Do', color: '#64748b' },
    { id: 'in_progress', label: 'In Progress', color: '#6366f1' },
    { id: 'review', label: 'In Review', color: '#f59e0b' },
    { id: 'done', label: 'Done', color: '#10b981' },
  ];

  const [workflowStages, setWorkflowStages] = useState<WorkflowStage[]>(() => {
    try {
      const saved = localStorage.getItem('jivanos_task_workflow_stages');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
    return defaultWorkflowStages;
  });

  useEffect(() => {
    try {
      localStorage.setItem('jivanos_task_workflow_stages', JSON.stringify(workflowStages));
    } catch (e) {
      console.error(e);
    }
  }, [workflowStages]);

  const addWorkflowStage = (stageData: Omit<WorkflowStage, 'id'> & { id?: string }) => {
    const newStage: WorkflowStage = {
      id: stageData.id || `stage_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      label: stageData.label,
      color: stageData.color || '#6366f1',
    };
    setWorkflowStages(prev => [...prev, newStage]);
    soundEngine.playSuccessChime();
  };

  const updateWorkflowStage = (stage: WorkflowStage) => {
    setWorkflowStages(prev => prev.map(s => (s.id === stage.id ? stage : s)));
  };

  const deleteWorkflowStage = (id: string) => {
    setWorkflowStages(prev => prev.filter(s => s.id !== id));
  };

  // App-Wide Lock & Security Handlers
  const updateAppLock = async (cfg: Partial<AppLockConfig>): Promise<void> => {
    const bioSupported = isRealBiometricSupported();
    const incomingPin = typeof cfg.passcode === 'string' ? cfg.passcode.trim() : '';
    const { passcode: _ignoredPlaintext, ...restCfg } = cfg;

    let hashedFields: Partial<AppLockConfig> = {};
    if (incomingPin.length > 0) {
      const hashed = await hashPin(incomingPin);
      hashedFields = {
        pinHash: hashed.pinHash,
        pinSalt: hashed.pinSalt,
        pinIterations: hashed.pinIterations,
        failedAttempts: 0,
        lockoutStage: 0,
        lockedUntil: 0,
      };
    }

    setAppLock(prev => {
      const next: AppLockConfig = {
        ...prev,
        ...restCfg,
        ...hashedFields,
        biometricAvailable: bioSupported ? Boolean(restCfg.biometricAvailable ?? prev.biometricAvailable) : false,
        biometricEnabled: bioSupported ? Boolean(restCfg.biometricEnabled ?? prev.biometricEnabled) : false,
        lockType: bioSupported ? (restCfg.lockType ?? prev.lockType) : 'passcode',
      };
      if (next.pinHash && next.pinSalt) {
        delete next.passcode;
      }
      if (!next.isEnabled) {
        next.isLocked = false;
      }
      appLockRef.current = next;
      persistAppLockConfig(next, localStorage, `${LOCAL_STORAGE_KEY}_applock`);
      return next;
    });
    pushNotification('Security Config Updated', 'App lock preferences saved.', 'system');
  };

  const lockAppNow = () => {
    setAppLock(prev => {
      if (!hasConfiguredPin(prev)) {
        return prev;
      }
      const next: AppLockConfig = {
        ...stripPlaintextPin(prev),
        isEnabled: true,
        isLocked: true,
      };
      appLockRef.current = next;
      persistAppLockConfig(next, localStorage, `${LOCAL_STORAGE_KEY}_applock`);
      return next;
    });
    soundEngine.playLockSound();
    pushNotification('App Locked', 'PIN required to access JivanOS.', 'system');
  };

  const unlockApp = async (passcode?: string): Promise<boolean> => {
    const current = appLockRef.current;
    if (!current.isEnabled) {
      const next = { ...current, isLocked: false };
      appLockRef.current = next;
      setAppLock(next);
      persistAppLockConfig(next, localStorage, `${LOCAL_STORAGE_KEY}_applock`);
      return true;
    }

    const result = await verifyAndMigratePin(current, passcode ?? '', {
      storage: localStorage,
    });
    appLockRef.current = result.nextConfig;
    setAppLock(result.nextConfig);
    persistAppLockConfig(result.nextConfig, localStorage, `${LOCAL_STORAGE_KEY}_applock`);

    if (result.ok) {
      soundEngine.playSuccessChime();
      return true;
    }
    return false;
  };

  // AI Assistant Chat & Action Execution
  const applyActionableItem = (action: ActionableItem) => {
    switch (action.type) {
      case 'task': {
        addTask({
          title: action.title,
          priority: action.priority || 'medium',
          dueDate: action.dueDate || new Date().toISOString().split('T')[0],
          project: action.project || 'Work & Engineering',
          notes: action.notes,
          subtasks: (action.subtasks || []).map(st => ({
            id: `sub_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            title: st,
            completed: false,
          })),
          quadrant: action.quadrant || 'urgent_important',
          status: 'todo',
          completed: false,
          estimatedPomodoros: 2,
          recurring: 'none',
        });
        break;
      }
      case 'habit': {
        addHabit({
          name: action.name,
          category: action.category || 'health',
          frequency: action.frequency || 'daily',
          targetDaysPerWeek: action.targetDaysPerWeek || 7,
          timerMinutes: action.timerMinutes,
          color: action.color || '#10b981',
          notes: action.notes,
        });
        break;
      }
      case 'bill': {
        addBill({
          title: action.title,
          category: action.category || 'other',
          amount: action.amount || 50,
          currency: action.currency || '$',
          dueDate: action.dueDate || new Date().toISOString().split('T')[0],
          recurring: action.recurring || 'monthly',
          autoPay: action.autoPay || false,
          isPaid: false,
          reminderDaysBefore: 3,
          color: '#2563eb',
          notes: action.notes,
        });
        break;
      }
      case 'goal': {
        addGoal({
          title: action.title,
          tags: action.tags,
          tag: action.tags?.[0],
          targetDate: action.targetDate || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
          progress: 0,
          status: 'on_track',
          color: '#6366f1',
          milestones: (action.milestones || []).map(m => ({
            id: `m_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
            title: m,
            completed: false,
          })),
        });
        break;
      }
      case 'medication': {
        const schedTimes: string[] =
          action.scheduleTimes && action.scheduleTimes.length > 0 ? action.scheduleTimes : ['08:00'];
        addMedication({
          name: action.name,
          dosage: action.dosage || '1 tablet',
          instructions: action.notes || 'Take as prescribed',
          frequency: (action.frequency as any) || 'daily',
          schedules: schedTimes.map((t, idx) => ({
            time: t,
            label: idx === 0 ? 'Morning Dose' : 'Evening Dose',
          })),
          color: '#10b981',
          iconType: 'pill',
          totalPills: action.totalPills || 30,
          remainingPills: action.remainingPills !== undefined ? action.remainingPills : 30,
          refillThreshold: action.refillThreshold || 5,
          startDate: new Date().toISOString().split('T')[0],
          active: true,
        });
        break;
      }
      case 'event': {
        addScheduleItem({
          title: action.title,
          date: action.date || new Date().toISOString().split('T')[0],
          startTime: action.startTime || '09:00',
          endTime: action.endTime || '10:00',
          category: (action.category as any) || 'work',
          priority: 'medium',
          completed: false,
          notes: action.notes,
        });
        break;
      }
    }
  };

  const applyMultipleActionableItems = (actions: ActionableItem[]) => {
    if (!actions || actions.length === 0) return;
    actions.forEach(action => {
      applyActionableItem(action);
    });
    soundEngine.playSuccessChime();
    pushNotification('Items Saved', `Added ${actions.length} items to your Jivan workspace.`, 'system');
  };

  const clearAIChat = () => {
    setAiMessages([]);
  };

  const verifyAIApiKey = async (
    provider: string,
    customApiKey: string,
    selectedModel: string,
    baseUrl?: string
  ): Promise<{ success: boolean; message: string; latencyMs?: number; error?: string }> => {
    try {
      const res = await fetch('/api/ai/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiProvider: provider,
          customApiKey,
          selectedModel,
          baseUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.error || 'Connection verification failed',
          error: data.error,
        };
      }
      return {
        success: true,
        message: data.message || 'Connection verified successfully!',
        latencyMs: data.latencyMs,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'Network error verifying API connection',
        error: err.message,
      };
    }
  };

  const sendAIMessage = async (text: string) => {
    if (!text.trim()) return;

    const userMsg: AIMessage = {
      id: `usr_msg_${Date.now()}`,
      sender: 'user',
      text: text.trim(),
      timestamp: new Date().toISOString(),
    };

    setAiMessages(prev => [...prev, userMsg]);
    setIsAILoading(true);

    try {
      const aiProvider = localStorage.getItem('jivanos_ai_provider') || 'gemini';
      const storedModel = localStorage.getItem('jivanos_ai_model');
      const selectedModel =
        !storedModel || storedModel === 'gemini-3.8-flash' ? 'gemini-4-hydrogen' : storedModel;
      const baseUrl = localStorage.getItem('jivanos_ai_base_url') || '';
      const customApiKey = localStorage.getItem(`jivanos_custom_${aiProvider}_api_key`) || '';

      const todayDate = new Date().toISOString().split('T')[0];
      const liveUserContext = {
        name: profile.name || 'User',
        currentTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        todayDate,
        tasksCount: tasks.filter(t => !t.archived && t.status !== 'archived').length,
        pendingTasksCount: tasks.filter(t => !t.completed && !t.archived && t.status !== 'archived').length,
        pendingTasks: tasks.filter(t => !t.completed && !t.archived && t.status !== 'archived').slice(0, 15).map(t => ({
          id: t.id,
          title: t.title,
          quadrant: t.quadrant,
          priority: t.priority,
          dueDate: t.dueDate,
          project: t.project,
        })),
        activeHabits: habits.filter(h => !h.archived).slice(0, 10).map(h => ({
          name: h.name,
          category: h.category,
          streak: h.currentStreak,
          completedToday: !!h.completionHistory?.[todayDate],
        })),
        medications: medications.filter(m => !m.archived && m.active).slice(0, 8).map(m => ({
          name: m.name,
          dosage: m.dosage,
          times: (m.schedules || []).map(s => s.time),
          remainingPills: m.remainingPills,
        })),
        unpaidBills: bills.filter(b => !b.isPaid && !b.archived).slice(0, 8).map(b => ({
          title: b.title,
          amount: b.amount,
          dueDate: b.dueDate,
        })),
        todaySchedule: scheduleItems.filter(s => s.date === todayDate).slice(0, 8).map(s => ({
          title: s.title,
          time: `${s.startTime}-${s.endTime}`,
          completed: s.completed,
        })),
      };

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text.trim(),
          conversationHistory: aiMessages.slice(-6),
          userContext: liveUserContext,
          aiProvider,
          selectedModel,
          baseUrl,
          customApiKey,
        }),
      });

      const data = await res.json();
      const rawReply = data.reply || "I've reviewed your request.";

      // Extract all actionable items: <jivan_actions>[...]</jivan_actions> or multiple <jivan_action>{...}</jivan_action>
      const collectedActions: ActionableItem[] = [];
      let cleanText = rawReply;

      // 1. Array format
      const arrayMatch = rawReply.match(/<jivan_actions>([\s\S]*?)<\/jivan_actions>/);
      if (arrayMatch && arrayMatch[1]) {
        try {
          const parsed = JSON.parse(arrayMatch[1].trim());
          if (Array.isArray(parsed)) {
            collectedActions.push(...parsed);
          }
          cleanText = cleanText.replace(/<jivan_actions>[\s\S]*?<\/jivan_actions>/g, '').trim();
        } catch (e) {
          console.warn('Failed to parse <jivan_actions> JSON', e);
        }
      }

      // 2. Individual action blocks
      const singleMatches = [...cleanText.matchAll(/<jivan_action>([\s\S]*?)<\/jivan_action>/g)];
      for (const sm of singleMatches) {
        if (sm[1]) {
          try {
            const parsed = JSON.parse(sm[1].trim());
            collectedActions.push(parsed);
          } catch (e) {
            console.warn('Failed to parse single <jivan_action> JSON', e);
          }
        }
      }
      cleanText = cleanText.replace(/<jivan_action>[\s\S]*?<\/jivan_action>/g, '').trim();

      const botMsg: AIMessage = {
        id: `bot_msg_${Date.now()}`,
        sender: 'assistant',
        text: cleanText,
        timestamp: new Date().toISOString(),
        actionableItem: collectedActions[0],
        actionableItems: collectedActions.length > 0 ? collectedActions : undefined,
        modelUsed: data.modelUsed,
      };

      setAiMessages(prev => [...prev, botMsg]);
      soundEngine.playSuccessChime();
    } catch (err: any) {
      console.warn('Network request failed, executing client-side smart assistant fallback:', err);
      const lower = text.toLowerCase();
      let fallbackText = "I've processed your request.";
      let fallbackItem: ActionableItem | undefined;

      const todayStr = new Date().toISOString().split('T')[0];
      const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

      if (
        lower.includes('habit') ||
        lower.includes('workout') ||
        lower.includes('gym') ||
        lower.includes('fitness') ||
        lower.includes('water') ||
        lower.includes('meditat') ||
        lower.includes('stretch') ||
        lower.includes('run') ||
        lower.includes('read')
      ) {
        const isFitness = lower.includes('fitness') || lower.includes('gym') || lower.includes('workout') || lower.includes('run');
        const isMind = lower.includes('meditat') || lower.includes('mind');
        const isLearning = lower.includes('read') || lower.includes('study');
        const cat = isFitness ? 'fitness' : isMind ? 'mind' : isLearning ? 'learning' : 'health';
        const rawName = text.replace(/(add|create|new|set up|habit|to|for|in|section|please|my)/gi, '').replace(/:/g, '').trim();
        const habitName = rawName || (isFitness ? 'Daily Fitness Workout' : 'Healthy Routine');
        fallbackItem = {
          type: 'habit',
          name: habitName.charAt(0).toUpperCase() + habitName.slice(1),
          category: cat,
          frequency: 'daily',
          targetDaysPerWeek: 7,
          timerMinutes: 20,
          color: isFitness ? '#f43f5e' : isMind ? '#8b5cf6' : '#10b981',
        };
        fallbackText = `I've prepared your new habit: **${fallbackItem.name}** in the **${cat}** category. Tap below to confirm and add!`;
      } else if (lower.includes('medication') || lower.includes('pill') || lower.includes('dose') || lower.includes('tablet')) {
        const cleanMed = text.replace(/(add|create|medication|pill|dose|tablet|take|remind|my)/gi, '').trim() || 'Multivitamin';
        const medName = cleanMed.charAt(0).toUpperCase() + cleanMed.slice(1);
        fallbackItem = {
          type: 'medication',
          name: medName,
          dosage: '1 tablet',
          scheduleTimes: ['08:00', '20:00'],
          totalPills: 30,
          remainingPills: 30,
          refillThreshold: 5,
          frequency: 'Daily',
        };
        fallbackText = `I've prepared your medication schedule for **${medName}**. Tap below to save it into Meds!`;
      } else if (lower.includes('meeting') || lower.includes('appointment') || lower.includes('event') || lower.includes('schedule')) {
        const cleanEv = text.replace(/(add|schedule|set|calendar|event|meeting|appointment|at|on)/gi, '').trim() || 'Team Meeting';
        fallbackItem = {
          type: 'event',
          title: cleanEv.charAt(0).toUpperCase() + cleanEv.slice(1),
          date: todayStr,
          startTime: '10:00',
          endTime: '11:00',
          category: 'work',
        };
        fallbackText = `I've scheduled **${fallbackItem.title}** on your calendar for today at 10:00 AM. Tap below to add!`;
      } else if (
        lower.includes('bill') ||
        lower.includes('electric') ||
        lower.includes('credit card') ||
        lower.includes('rent') ||
        lower.includes('internet') ||
        lower.includes('subscription')
      ) {
        const amountMatch = text.match(/\$?(\d+(\.\d+)?)/);
        const amount = amountMatch ? parseFloat(amountMatch[1]) : 85.0;
        const rawTitle = text.replace(/(add|create|remind|pay|bill|due|for|please|\$\d+(\.\d+)?)/gi, '').replace(/:/g, '').trim();
        const title = rawTitle || 'Upcoming Bill';
        fallbackItem = {
          type: 'bill',
          title: title.charAt(0).toUpperCase() + title.slice(1),
          amount,
          dueDate: nextWeek,
          recurring: 'monthly',
          autoPay: false,
        };
        fallbackText = `I've prepared a bill reminder for **${fallbackItem.title}** ($${amount.toFixed(2)}) due on ${nextWeek}. Tap below to save!`;
      } else if (lower.includes('goal') || lower.includes('target') || lower.includes('save $')) {
        const rawGoal = text.replace(/(add|create|goal|target|set|please|my)/gi, '').replace(/:/g, '').trim() || 'Key Milestone Goal';
        fallbackItem = {
          type: 'goal',
          title: rawGoal.charAt(0).toUpperCase() + rawGoal.slice(1),
          targetDate: nextWeek,
          milestones: ['Define key objectives', 'Track weekly milestones', 'Celebrate completion'],
        };
        fallbackText = `Here is your structured goal: **${fallbackItem.title}**. Tap below to add it to your active goals!`;
      } else {
        const cleanTask = text.replace(/(add|create|task|todo|to|please|remind me to)/gi, '').replace(/:/g, '').trim() || 'Action Item';
        const taskTitle = cleanTask.charAt(0).toUpperCase() + cleanTask.slice(1);
        fallbackItem = {
          type: 'task',
          title: taskTitle,
          priority: lower.includes('urgent') || lower.includes('high') || lower.includes('p1') ? 'high' : 'medium',
          dueDate: todayStr,
          project: 'Work & Engineering',
          quadrant: 'urgent_important',
        };
        fallbackText = `I've organized this task for you: **${taskTitle}**. Tap below to save it!`;
      }

      const botMsg: AIMessage = {
        id: `bot_local_${Date.now()}`,
        sender: 'assistant',
        text: fallbackText,
        timestamp: new Date().toISOString(),
        actionableItem: fallbackItem,
        actionableItems: fallbackItem ? [fallbackItem] : undefined,
      };
      setAiMessages(prev => [...prev, botMsg]);
      soundEngine.playSuccessChime();
    } finally {
      setIsAILoading(false);
    }
  };

  // Widget Handlers
  const toggleWidget = (id: string) => {
    setWidgets(prev =>
      prev.map(w => (w.id === id ? { ...w, enabled: !w.enabled } : w))
    );
  };

  const reorderWidgets = (newWidgets: DashboardWidgetConfig[]) => {
    setWidgets(newWidgets);
  };

  const resetWidgets = () => {
    setWidgets(defaultWidgets);
  };

  // Notifications
  const markNotificationRead = (id: string) => {
    setNotifications(prev =>
      prev.map(n => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const dismissNotification = (id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  const clearAllNotifications = () => {
    setNotifications([]);
  };

  const clearNotificationHistory = () => {
    setNotificationHistory([]);
  };

  const recordAlarmHistory = (item: Omit<AlarmHistoryItem, 'id' | 'triggeredAt'>) => {
    const newItem: AlarmHistoryItem = {
      ...item,
      id: `alarm_hist_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      triggeredAt: new Date().toISOString(),
    };
    setAlarmHistory(prev => [newItem, ...prev].slice(0, 100));
  };

  const clearAlarmHistory = () => {
    setAlarmHistory([]);
  };

  // Deterministic data hash to detect actual user changes (including all personal profile fields)
  const getDataHash = () => {
    try {
      return JSON.stringify({
        profile: {
          name: profile.name,
          nickname: profile.nickname,
          avatarPhoto: profile.avatarPhoto,
          email: profile.email,
          identifier: profile.identifier,
          bio: profile.bio,
          dateOfBirth: profile.dateOfBirth,
          heightCm: profile.heightCm,
          weightKg: profile.weightKg,
          gender: profile.gender,
          preferredCurrency: profile.preferredCurrency,
          updatedAt: profile.updatedAt,
        },
        medications,
        doseLogs,
        hydration,
        tasks: tasks.map(t => ({
          id: t.id,
          title: t.title,
          notes: t.notes,
          priority: t.priority,
          status: t.status,
          quadrant: t.quadrant,
          dueDate: t.dueDate,
          dueTime: t.dueTime,
          completed: t.completed,
          subtasks: t.subtasks,
          checklist: t.checklist,
          order: t.order,
          rank: t.rank,
          tags: t.tags,
          listId: t.listId,
          goalId: t.goalId,
          project: t.project,
          isStarred: t.isStarred,
          updatedAt: t.updatedAt,
        })),
        goals,
        bills,
        habits,
        routines,
        widgets,
        todoLists,
        listGroups,
        tags,
        scheduleItems,
        inboxItems,
        workflowStages,
        currency,
        theme,
        themeStyle,
        accentTone,
        appLogo,
        favoriteQuoteIds,
        quoteLibraryHash: contentHashSync(canonicalizeQuoteSyncData(buildQuoteSyncData())),
        deletedIds,
      });
    } catch {
      return '';
    }
  };

  // Cloud Sync & Backups (Includes Personal Profile Details + Tombstones + Quote Library)
  const compilePayload = () => {
    // Lazily warm WASM module on first sync/backup export (silent TS fallback if missing)
    loadQuoteWasm().catch(() => {});
    const quoteLibrary = buildQuoteSyncData();
    return JSON.stringify({
      version: 2,
      profile: joplinSyncSettings.syncPersonalDetails
        ? profile
        : { ...initialProfile, preferredCurrency: profile.preferredCurrency || (currency as any) },
      medications,
      doseLogs,
      hydration,
      waterEntries,
      waterSettings,
      checkins,
      checkinSettings,
      tasks,
      goals,
      bills,
      appLock: sanitizeAppLockForBackup(appLock),
      habits,
      routines,
      widgets,
      todoLists,
      listGroups,
      tags,
      scheduleItems,
      scheduleStartHour,
      scheduleEndHour,
      pinnedSidebarItemId,
      inboxItems,
      workflowStages,
      currency,
      theme,
      themeStyle,
      accentTone,
      appLogo,
      favoriteQuoteIds,
      quoteLibrary,
      deletedIds,
      trashBin,
      exportedAt: new Date().toISOString(),
    });
  };

  compilePayloadRef.current = compilePayload;
  useEffect(() => {
    compilePayloadRef.current = compilePayload;
  });

  const setSyncEmail = (email: string) => {
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    localStorage.setItem('jivanos_user_explicit_login', 'true');
    setSyncEmailState(clean);
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_sync_email`, clean);
    setProfile(prev => ({
      ...prev,
      identifier: prev.identifier || clean,
      email: prev.email || clean,
      name: !prev.name || prev.name === 'Guest' ? clean.split('@')[0] : prev.name,
      updatedAt: new Date().toISOString(),
    }));
    if (!savedSyncEmails.includes(clean)) {
      const updated = [...savedSyncEmails, clean];
      setSavedSyncEmails(updated);
      localStorage.setItem(`${LOCAL_STORAGE_KEY}_saved_sync_emails`, JSON.stringify(updated));
    }
    pushNotification('Sync Account Switched', `Active sync target set to ${clean}`, 'system');
  };

  const addSyncEmail = (email: string) => {
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    if (!savedSyncEmails.includes(clean)) {
      const updated = [...savedSyncEmails, clean];
      setSavedSyncEmails(updated);
      localStorage.setItem(`${LOCAL_STORAGE_KEY}_saved_sync_emails`, JSON.stringify(updated));
    }
    setSyncEmail(clean);
  };

  const removeSyncEmail = (email: string) => {
    const clean = email.trim().toLowerCase();
    if (savedSyncEmails.length <= 1) return;
    const updated = savedSyncEmails.filter(e => e !== clean);
    setSavedSyncEmails(updated);
    localStorage.setItem(`${LOCAL_STORAGE_KEY}_saved_sync_emails`, JSON.stringify(updated));
    if (syncEmail === clean) {
      setSyncEmail(updated[0]);
    }
  };

  const updateOpenSourceCloudConfig = (cfg: Partial<OpenSourceCloudConfig>) => {
    setOpenSourceCloudConfig(prev => {
      const next = { ...prev, ...cfg };
      localStorage.setItem(`${LOCAL_STORAGE_KEY}_opensource_cloud`, JSON.stringify(next));
      // Keep Joplin WebDAV / Nextcloud / S3 drive config in sync
      if (next.provider === 'nextcloud' || next.provider === 'webdav') {
        updateDriveConfig(next.provider, {
          serverUrl: next.serverUrl,
          username: next.username,
          password: next.authSecret,
          remotePath: next.remotePath || '/JivanOS',
        });
      } else if (next.provider === 'minio_s3') {
        updateDriveConfig('s3', {
          s3Endpoint: next.serverUrl,
          s3AccessKey: next.username,
          s3SecretKey: next.authSecret,
          s3Bucket: next.s3Bucket || '',
          s3Region: next.s3Region || '',
        });
      }
      return next;
    });
  };

  const pickLocalFolderForSync = async (): Promise<{ success: boolean; folderName?: string; error?: string }> => {
    const res = await pickLocalSyncDirectory();
    if (res.success && res.folderName) {
      updateDriveConfig('local_folder', {
        enabled: true,
        folderName: res.folderName,
        lastStatus: 'idle',
        lastError: undefined,
      });
      if (joplinSyncSettings.primaryTarget === 'none') {
        updateJoplinSyncSettings({ primaryTarget: 'local_folder' });
      }
    }
    return res;
  };

  const checkDriveConfiguration = async (
    driveId: SyncDriveId
  ): Promise<{ success: boolean; message: string }> => {
    const driveCfg = joplinSyncSettings.drives[driveId];
    const res = await testDriveConnection(driveId, driveCfg);
    updateDriveConfig(driveId, {
      lastStatus: res.success ? 'synced' : 'error',
      lastError: res.success ? undefined : res.message,
    });
    return res;
  };

  const setGDriveManualToken = useCallback((token: string) => {
    const clean = token.trim();
    setInMemoryGDriveToken(clean || null);
    setIsGDriveConnected(Boolean(clean));
    updateDriveConfig('gdrive', {
      enabled: Boolean(clean),
      accessToken: '',
      lastStatus: clean ? 'idle' : 'idle',
      lastError: undefined,
    });
  }, [updateDriveConfig]);

  const disconnectGDrive = useCallback(() => {
    clearInMemoryGDriveToken();
    setIsGDriveConnected(false);
    updateDriveConfig('gdrive', {
      enabled: false,
      accessToken: '',
      lastStatus: 'idle',
      lastError: undefined,
    });
  }, [updateDriveConfig]);

  const connectDriveOAuth = async (
    driveId: 'gdrive' | 'dropbox',
    customClientId?: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      if (driveId === 'gdrive') {
        const overrideClientId = (customClientId !== undefined ? customClientId : joplinSyncSettings.drives.gdrive?.clientId || '').trim();
        const res = await connectGoogleDriveWithGIS(overrideClientId || undefined);
        setIsGDriveConnected(true);
        updateDriveConfig('gdrive', {
          enabled: true,
          clientId: overrideClientId,
          accessToken: '',
          accountEmail: res.email || undefined,
          lastStatus: 'synced',
          lastError: undefined,
        });
        if (joplinSyncSettings.primaryTarget === 'none') {
          updateJoplinSyncSettings({ primaryTarget: 'gdrive' });
        }
        return { success: true };
      }

      // Dropbox uses hardcoded PKCE OAuth2 (zero user keys, tokens never persisted in plaintext)
      const account = await connectDropbox();
      updateDriveConfig('dropbox', {
        enabled: true,
        clientId: '',
        accessToken: '',
        accountEmail: account.email || account.name || undefined,
        lastStatus: 'synced',
        lastError: undefined,
      });
      if (joplinSyncSettings.primaryTarget === 'none') {
        updateJoplinSyncSettings({ primaryTarget: 'dropbox' });
      }
      return { success: true };
    } catch (err: any) {
      updateDriveConfig(driveId, {
        lastStatus: 'error',
        lastError: err?.message || 'Sign-in failed',
      });
      return { success: false, error: err?.message || 'Sign-in failed' };
    }
  };

  /**
   * Joplin-Style Bi-Directional Sync & Multi-Drive Auto-Backup
   * 1. Pulls remote state from the target drive (if present)
   * 2. Merges entities + personal profile details conflict-free
   * 3. Pushes merged state back to target drive + mirrors snapshots to all enabled Auto-Backup drives
   */
  const syncDriveNow = async (
    specificDriveId?: SyncDriveId,
    options?: { isBackupSnapshot?: boolean }
  ): Promise<{ success: boolean; message: string }> => {
    return executeDriveSync({
      joplinSyncSettings,
      specificDriveId,
      options,
      email: googleUser?.email || syncEmail || profile.identifier,
      compilePayload,
      importBackupJSON,
      setIsApplyingRemoteSync: (applying) => {
        isApplyingRemoteSyncRef.current = applying;
      },
      updateDriveConfig,
      setSyncStatus,
      setLastSyncTime,
      persistLastSyncTime: (nowIso) => {
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_last_sync_time`, nowIso);
        } catch {}
      },
    });
  };

  syncDriveNowRef.current = syncDriveNow;
  hasConfiguredSyncTargetRef.current =
    joplinSyncSettings.primaryTarget !== 'none' ||
    Object.values(joplinSyncSettings.drives || {}).some((d) => Boolean(d?.autoBackupEnabled));

  const syncWithCloud = async () => {
    if (!isOnline && joplinSyncSettings.primaryTarget !== 'local_folder') {
      setSyncStatus('offline');
      return;
    }
    await syncDriveNow();
  };

  const downloadLocalBackupFile = () => {
    try {
      const payload = compilePayload();
      exportLocalBackup(payload)
        .then(res => {
          if (res.success) {
            showAndroidToast('Backup saved to Downloads', 3000, 'success');
            pushNotification('Backup Saved', `Saved ${res.filename} to Downloads.`, 'system');
          } else {
            showAndroidToast(res.error || 'Failed to save backup', 3000, 'error');
          }
        })
        .catch(() => {
          showAndroidToast('Failed to save backup', 3000, 'error');
        });
    } catch (e) {
      console.error('Failed to download local backup', e);
      showAndroidToast('Failed to save backup', 3000, 'error');
    }
  };

  const restoreCloudBackup = async (version?: number) => {
    try {
      // If a Joplin primary drive is active and no historical version is specified, pull & merge from primary drive
      if (!version && joplinSyncSettings.primaryTarget !== 'none') {
        const res = await syncDriveNow(joplinSyncSettings.primaryTarget);
        if (res.success) return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const exportEncryptedJSON = useCallback(() => {
    return compilePayloadRef.current();
  }, []);

  const importBackupJSON = (jsonStr: string) => {
    try {
      const data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      if (!data || typeof data !== 'object') return false;

      if (data.profile) {
        setProfile(prev => {
          const merged = mergeSyncPayloads(
            { profile: prev },
            { profile: data.profile },
            joplinSyncSettings.syncPersonalDetails
          ).profile || { ...prev, ...data.profile };
          try {
            localStorage.setItem(`${LOCAL_STORAGE_KEY}_profile`, JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }
      if (data.deletedIds) {
        const normalizedDeletedIds = Array.isArray(data.deletedIds)
          ? data.deletedIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
          : typeof data.deletedIds === 'object'
          ? Object.values(data.deletedIds).filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
          : [];
        setDeletedIds(normalizedDeletedIds);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_deleted_ids`, JSON.stringify(normalizedDeletedIds));
        } catch {}
      }
      if (Array.isArray(data.trashBin)) {
        const cleanedBin = pruneExpiredTrashItems(data.trashBin);
        setTrashBin(cleanedBin);
        try {
          localStorage.setItem(TRASH_BIN_STORAGE_KEY, JSON.stringify(cleanedBin));
        } catch {}
      }
      if (Array.isArray(data.medications)) {
        setMedications(data.medications);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_meds`, JSON.stringify(data.medications)); } catch {}
      }
      if (Array.isArray(data.tasks)) {
        setTasks(data.tasks);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_tasks`, JSON.stringify(data.tasks)); } catch {}
      }
      if (Array.isArray(data.goals)) {
        setGoals(data.goals);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_goals`, JSON.stringify(data.goals)); } catch {}
      }
      if (Array.isArray(data.bills)) {
        setBills(data.bills);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_bills`, JSON.stringify(data.bills)); } catch {}
      }
      // Do not overwrite device-local PIN hash or lock state from backups/sync
      if (data.appLock && typeof data.appLock === 'object') {
        setAppLock(prev => {
          const next = stripPlaintextPin({
            ...prev,
            requireOnResume: data.appLock.requireOnResume ?? prev.requireOnResume,
            autoLockDelayMinutes: data.appLock.autoLockDelayMinutes ?? prev.autoLockDelayMinutes,
          });
          persistAppLockConfig(next, localStorage, `${LOCAL_STORAGE_KEY}_applock`);
          return next;
        });
      }
      if (data.hydration && typeof data.hydration === 'object') {
        setHydration(data.hydration);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_hydration`, JSON.stringify(data.hydration)); } catch {}
      }
      if (data.waterEntries && typeof data.waterEntries === 'object' && !Array.isArray(data.waterEntries)) {
        const sanitized = sanitizeWaterEntries(data.waterEntries);
        setWaterEntries(sanitized);
        try { localStorage.setItem(WATER_ENTRIES_STORAGE_KEY, JSON.stringify(sanitized)); } catch {}
      }
      if (data.waterSettings && typeof data.waterSettings === 'object' && !Array.isArray(data.waterSettings)) {
        const sanitized = sanitizeWaterSettings(data.waterSettings);
        setWaterSettings(sanitized);
        try { localStorage.setItem(WATER_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized)); } catch {}
      }
      if (data.checkins && typeof data.checkins === 'object' && !Array.isArray(data.checkins)) {
        const sanitized = sanitizeCheckins(data.checkins);
        setCheckins(sanitized);
        try { localStorage.setItem(CHECKINS_STORAGE_KEY, JSON.stringify(sanitized)); } catch {}
      }
      if (data.checkinSettings && typeof data.checkinSettings === 'object' && !Array.isArray(data.checkinSettings)) {
        const sanitized = sanitizeCheckinSettings(data.checkinSettings);
        setCheckinSettings(sanitized);
        try { localStorage.setItem(CHECKIN_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized)); } catch {}
      }
      if (data.habits || data.routines) {
        const baseHabits: Habit[] = Array.isArray(data.habits) ? data.habits : habits;
        const baseTags: AppTag[] = Array.isArray(data.tags) ? data.tags : tags;
        const incomingRoutines: Routine[] = Array.isArray(data.routines) ? data.routines : [];
        const { mergedHabits, mergedTags } = mergeRoutinesIntoHabitsAndTags(
          baseHabits,
          baseTags,
          incomingRoutines
        );
        setHabits(mergedHabits);
        setTags(mergedTags);
        setRoutines([]);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_habits`, JSON.stringify(mergedHabits));
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_tags`, JSON.stringify(mergedTags));
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_routines`, JSON.stringify([]));
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_routines_merged_to_habits_v1`, 'true');
        } catch {}
      }
      if (Array.isArray(data.widgets)) {
        setWidgets(data.widgets);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_widgets`, JSON.stringify(data.widgets)); } catch {}
      }
      if (Array.isArray(data.doseLogs)) {
        setDoseLogs(data.doseLogs);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_doselogs`, JSON.stringify(data.doseLogs)); } catch {}
      }
      if (Array.isArray(data.todoLists)) {
        setTodoLists(data.todoLists);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_todo_lists`, JSON.stringify(data.todoLists)); } catch {}
      }
      if (Array.isArray(data.listGroups)) {
        setListGroups(data.listGroups);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_list_groups`, JSON.stringify(data.listGroups)); } catch {}
      }
      if (Array.isArray(data.tags)) {
        setTags(data.tags);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_tags`, JSON.stringify(data.tags)); } catch {}
      }
      if (Array.isArray(data.scheduleItems)) {
        setScheduleItems(data.scheduleItems);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule`, JSON.stringify(data.scheduleItems)); } catch {}
      } else if (Array.isArray(data.schedule)) {
        setScheduleItems(data.schedule);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule`, JSON.stringify(data.schedule)); } catch {}
      }
      if (data.scheduleStartHour !== undefined) {
        setScheduleStartHourState(data.scheduleStartHour);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_start_hour`, String(data.scheduleStartHour)); } catch {}
      }
      if (data.scheduleEndHour !== undefined) {
        setScheduleEndHourState(data.scheduleEndHour);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_end_hour`, String(data.scheduleEndHour)); } catch {}
      }
      if (data.pinnedSidebarItemId) {
        setPinnedSidebarItemId(data.pinnedSidebarItemId);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_pinned_sidebar_item`, data.pinnedSidebarItemId); } catch {}
      }
      if (Array.isArray(data.inboxItems)) {
        setInboxItems(data.inboxItems);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_inbox`, JSON.stringify(data.inboxItems)); } catch {}
      }
      if (Array.isArray(data.workflowStages)) {
        setWorkflowStages(data.workflowStages);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_workflow_stages`, JSON.stringify(data.workflowStages)); } catch {}
      }
      if (data.currency) {
        setCurrencyState(data.currency);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_currency`, data.currency); } catch {}
      }
      if (data.theme) {
        setThemeState(data.theme);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_theme`, data.theme); } catch {}
      }
      if (data.themeStyle) {
        setThemeStyleState(data.themeStyle);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_theme_style`, data.themeStyle); } catch {}
      }
      if (data.accentTone) {
        setAccentToneState(data.accentTone);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_accent_tone`, data.accentTone); } catch {}
      }
      if (isValidAppLogoId(data.appLogo)) {
        setAppLogoState(data.appLogo);
        setSavedAppLogo(data.appLogo);
      }
      if (data.quoteLibrary && typeof data.quoteLibrary === 'object') {
        isApplyingRemoteSyncRef.current = true;
        const mergedQuoteLib = mergeQuoteSyncData(buildQuoteSyncData(), data.quoteLibrary);
        const applied = applyQuoteSyncData(mergedQuoteLib);
        setQuotes(applied.quotes);
        setFavoriteQuoteIds(applied.favoriteQuoteIds);
        setQuoteCategoriesRaw(applied.categoriesRaw);
        setDeletedQuoteIds(applied.deletedIds);
      } else if (Array.isArray(data.favoriteQuoteIds)) {
        setFavoriteQuoteIds(data.favoriteQuoteIds);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_favorite_quotes`, JSON.stringify(data.favoriteQuoteIds));
          localStorage.setItem(QUOTE_FAVORITES_KEY, JSON.stringify(data.favoriteQuoteIds));
        } catch {}
      }

      setTimeout(() => {
        const refreshedHash = getDataHash();
        lastSyncedPayloadHashRef.current = refreshedHash;
        lastAutoSnapshotHashRef.current = refreshedHash;
        isApplyingRemoteSyncRef.current = false;
      }, 150);

      return true;
    } catch (e) {
      console.error('Error importing backup JSON:', e);
      isApplyingRemoteSyncRef.current = false;
      return false;
    }
  };

  /**
   * Phase 1 Local Restore: Validates JSON and cleanly replaces ALL current app data
   * without merging stale items from the previous state.
   */
  const replaceAllAppDataFromBackup = (jsonStr: string): boolean => {
    const validation = validateBackupPayload(jsonStr);
    if (!validation.valid) {
      return false;
    }

    const data = validation.data as Record<string, any>;
    isApplyingLocalRestoreRef.current = true;
    isApplyingRemoteSyncRef.current = true;

    try {
      const nextProfile: UserProfile =
        data.profile && typeof data.profile === 'object'
          ? { ...initialProfile, ...data.profile }
          : { ...initialProfile };
      setProfile(nextProfile);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_profile`, JSON.stringify(nextProfile)); } catch {}

      const nextDeletedIds: string[] = Array.isArray(data.deletedIds)
        ? data.deletedIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
        : data.deletedIds && typeof data.deletedIds === 'object'
        ? Object.values(data.deletedIds).filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
        : [];
      setDeletedIds(nextDeletedIds);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_deleted_ids`, JSON.stringify(nextDeletedIds)); } catch {}

      const nextTrashBin: TrashBinItem[] = Array.isArray(data.trashBin)
        ? pruneExpiredTrashItems(data.trashBin)
        : [];
      setTrashBin(nextTrashBin);
      try { localStorage.setItem(TRASH_BIN_STORAGE_KEY, JSON.stringify(nextTrashBin)); } catch {}

      const nextMeds: Medication[] = Array.isArray(data.medications) ? data.medications : [];
      setMedications(nextMeds);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_meds`, JSON.stringify(nextMeds)); } catch {}

      const nextDoseLogs: DoseLog[] = Array.isArray(data.doseLogs) ? data.doseLogs : [];
      setDoseLogs(nextDoseLogs);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_doselogs`, JSON.stringify(nextDoseLogs)); } catch {}

      const nextHydration: HydrationState =
        data.hydration && typeof data.hydration === 'object'
          ? { ...initialHydration, ...data.hydration }
          : { ...initialHydration };
      setHydration(nextHydration);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_hydration`, JSON.stringify(nextHydration)); } catch {}

      const nextWaterEntries = sanitizeWaterEntries(data.waterEntries);
      setWaterEntries(nextWaterEntries);
      try { localStorage.setItem(WATER_ENTRIES_STORAGE_KEY, JSON.stringify(nextWaterEntries)); } catch {}

      const nextWaterSettings = sanitizeWaterSettings(data.waterSettings);
      setWaterSettings(nextWaterSettings);
      try { localStorage.setItem(WATER_SETTINGS_STORAGE_KEY, JSON.stringify(nextWaterSettings)); } catch {}

      const nextCheckins = sanitizeCheckins(data.checkins);
      setCheckins(nextCheckins);
      try { localStorage.setItem(CHECKINS_STORAGE_KEY, JSON.stringify(nextCheckins)); } catch {}

      const nextCheckinSettings = sanitizeCheckinSettings(data.checkinSettings);
      setCheckinSettings(nextCheckinSettings);
      try { localStorage.setItem(CHECKIN_SETTINGS_STORAGE_KEY, JSON.stringify(nextCheckinSettings)); } catch {}

      const nextTasks: TaskItem[] = Array.isArray(data.tasks) ? data.tasks : [];
      setTasks(nextTasks);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_tasks`, JSON.stringify(nextTasks)); } catch {}

      const nextGoals: Goal[] = Array.isArray(data.goals) ? data.goals : [];
      setGoals(nextGoals);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_goals`, JSON.stringify(nextGoals)); } catch {}

      const nextBills: Bill[] = Array.isArray(data.bills) ? data.bills : [];
      setBills(nextBills);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_bills`, JSON.stringify(nextBills)); } catch {}

      const nextAppLock: AppLockConfig = stripPlaintextPin({
        ...initialAppLock,
        requireOnResume:
          data.appLock && typeof data.appLock === 'object'
            ? Boolean(data.appLock.requireOnResume)
            : false,
        autoLockDelayMinutes:
          data.appLock && typeof data.appLock === 'object' && Number.isFinite(data.appLock.autoLockDelayMinutes)
            ? Number(data.appLock.autoLockDelayMinutes)
            : initialAppLock.autoLockDelayMinutes,
        isLocked: false,
      });
      setAppLock(nextAppLock);
      persistAppLockConfig(nextAppLock, localStorage, `${LOCAL_STORAGE_KEY}_applock`);

      const rawNextHabits: Habit[] = Array.isArray(data.habits) ? data.habits : [];
      const rawNextRoutines: Routine[] = Array.isArray(data.routines) ? data.routines : [];
      const rawNextTags: AppTag[] = Array.isArray(data.tags) ? data.tags : [];
      const { mergedHabits: nextHabits, mergedTags: nextTags } = mergeRoutinesIntoHabitsAndTags(
        rawNextHabits,
        rawNextTags,
        rawNextRoutines
      );
      setHabits(nextHabits);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_habits`, JSON.stringify(nextHabits)); } catch {}

      setRoutines([]);
      try {
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_routines`, JSON.stringify([]));
        localStorage.setItem(`${LOCAL_STORAGE_KEY}_routines_merged_to_habits_v1`, 'true');
      } catch {}

      const nextWidgets: DashboardWidgetConfig[] = Array.isArray(data.widgets)
        ? data.widgets
        : defaultWidgets;
      setWidgets(nextWidgets);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_widgets`, JSON.stringify(nextWidgets)); } catch {}

      const nextTodoLists: TodoList[] = Array.isArray(data.todoLists)
        ? data.todoLists
        : initialTodoLists;
      setTodoLists(nextTodoLists);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_todo_lists`, JSON.stringify(nextTodoLists)); } catch {}

      const nextListGroups: ListGroup[] = Array.isArray(data.listGroups)
        ? data.listGroups
        : initialListGroups;
      setListGroups(nextListGroups);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_list_groups`, JSON.stringify(nextListGroups)); } catch {}
      setTags(nextTags);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_tags`, JSON.stringify(nextTags)); } catch {}

      const nextSchedule: ScheduleItem[] = Array.isArray(data.scheduleItems)
        ? data.scheduleItems
        : Array.isArray(data.schedule)
        ? data.schedule
        : [];
      setScheduleItems(nextSchedule);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule`, JSON.stringify(nextSchedule)); } catch {}

      const nextStartHour = typeof data.scheduleStartHour === 'number' ? data.scheduleStartHour : 6;
      setScheduleStartHourState(nextStartHour);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_start_hour`, String(nextStartHour)); } catch {}

      const nextEndHour = typeof data.scheduleEndHour === 'number' ? data.scheduleEndHour : 22;
      setScheduleEndHourState(nextEndHour);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_schedule_end_hour`, String(nextEndHour)); } catch {}

      const nextPinned = typeof data.pinnedSidebarItemId === 'string' ? data.pinnedSidebarItemId : '';
      setPinnedSidebarItemId(nextPinned);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_pinned_sidebar_item`, nextPinned); } catch {}

      const nextInbox: InboxItem[] = Array.isArray(data.inboxItems) ? data.inboxItems : [];
      setInboxItems(nextInbox);
      try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_inbox`, JSON.stringify(nextInbox)); } catch {}

      if (Array.isArray(data.workflowStages) && data.workflowStages.length > 0) {
        setWorkflowStages(data.workflowStages);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_workflow_stages`, JSON.stringify(data.workflowStages));
          localStorage.setItem('jivanos_task_workflow_stages', JSON.stringify(data.workflowStages));
        } catch {}
      }

      if (typeof data.currency === 'string' && data.currency) {
        setCurrencyState(data.currency);
        try { localStorage.setItem(`${LOCAL_STORAGE_KEY}_currency`, data.currency); } catch {}
      }

      if (data.theme === 'dark' || data.theme === 'light') {
        setThemeState(data.theme);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_theme`, data.theme);
          localStorage.setItem('jivanos_theme', data.theme);
        } catch {}
      }

      if (data.themeStyle === 'bento') {
        setThemeStyleState(data.themeStyle);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_theme_style`, data.themeStyle);
          localStorage.setItem('jivanos_theme_style', data.themeStyle);
        } catch {}
      }

      if (typeof data.accentTone === 'string' && data.accentTone) {
        setAccentToneState(data.accentTone as AccentTone);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_accent_tone`, data.accentTone);
          localStorage.setItem('jivanos_accent_tone', data.accentTone);
        } catch {}
      }

      if (isValidAppLogoId(data.appLogo)) {
        setAppLogoState(data.appLogo);
        setSavedAppLogo(data.appLogo);
      }

      if (data.quoteLibrary && typeof data.quoteLibrary === 'object') {
        const applied = applyQuoteSyncData(data.quoteLibrary);
        setQuotes(applied.quotes);
        setFavoriteQuoteIds(applied.favoriteQuoteIds);
        setQuoteCategoriesRaw(applied.categoriesRaw);
        setDeletedQuoteIds(applied.deletedIds);
      } else {
        // Old backup without quoteLibrary: do not touch local quotes; only handle favoriteQuoteIds as before
        const nextFavQuotes: string[] = Array.isArray(data.favoriteQuoteIds)
          ? data.favoriteQuoteIds
          : [];
        setFavoriteQuoteIds(nextFavQuotes);
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_favorite_quotes`, JSON.stringify(nextFavQuotes));
          localStorage.setItem(QUOTE_FAVORITES_KEY, JSON.stringify(nextFavQuotes));
        } catch {}
      }

      setTimeout(() => {
        const refreshedHash = getDataHash();
        lastSyncedPayloadHashRef.current = refreshedHash;
        lastAutoSnapshotHashRef.current = refreshedHash;
        isApplyingLocalRestoreRef.current = false;
        isApplyingRemoteSyncRef.current = false;
      }, 250);

      return true;
    } catch (e) {
      console.error('Error replacing app data from backup:', e);
      isApplyingLocalRestoreRef.current = false;
      isApplyingRemoteSyncRef.current = false;
      return false;
    }
  };

  const reloadStateFromLocalStorage = useCallback(() => {
    isApplyingLocalRestoreRef.current = true;
    isApplyingRemoteSyncRef.current = true;
    try {
      setMedications(hydrateMedicationsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setDoseLogs(hydrateDoseLogsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setHydration(hydrateHydrationFromStorage(localStorage, LOCAL_STORAGE_KEY));
      try {
        const we = localStorage.getItem(WATER_ENTRIES_STORAGE_KEY);
        setWaterEntries(we ? sanitizeWaterEntries(JSON.parse(we)) : {});
      } catch {
        setWaterEntries({});
      }
      try {
        const ws = localStorage.getItem(WATER_SETTINGS_STORAGE_KEY);
        setWaterSettings(ws ? sanitizeWaterSettings(JSON.parse(ws)) : { ...DEFAULT_WATER_SETTINGS });
      } catch {
        setWaterSettings({ ...DEFAULT_WATER_SETTINGS });
      }
      try {
        const ci = localStorage.getItem(CHECKINS_STORAGE_KEY);
        setCheckins(ci ? sanitizeCheckins(JSON.parse(ci)) : {});
      } catch {
        setCheckins({});
      }
      try {
        const cs = localStorage.getItem(CHECKIN_SETTINGS_STORAGE_KEY);
        setCheckinSettings(cs ? sanitizeCheckinSettings(JSON.parse(cs)) : { ...DEFAULT_CHECKIN_SETTINGS });
      } catch {
        setCheckinSettings({ ...DEFAULT_CHECKIN_SETTINGS });
      }
      setInboxItems(hydrateInboxItemsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setTasks(hydrateTasksFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setScheduleItems(hydrateScheduleItemsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setGoals(hydrateGoalsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setBills(hydrateBillsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setHabits(hydrateHabitsFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setRoutines(hydrateRoutinesFromStorage(localStorage, LOCAL_STORAGE_KEY));
      setPinnedSidebarItemId(hydratePinnedSidebarItemIdFromStorage(localStorage, LOCAL_STORAGE_KEY));

      try {
        const savedDeleted = localStorage.getItem(`${LOCAL_STORAGE_KEY}_deleted_ids`);
        if (savedDeleted) {
          const parsed = JSON.parse(savedDeleted);
          if (Array.isArray(parsed)) {
            setDeletedIds(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-500));
          }
        } else {
          setDeletedIds([]);
        }
      } catch {}

      try {
        const savedTrash = localStorage.getItem(TRASH_BIN_STORAGE_KEY);
        if (savedTrash) {
          const parsed = JSON.parse(savedTrash);
          if (Array.isArray(parsed)) {
            setTrashBin(pruneExpiredTrashItems(parsed));
          }
        } else {
          setTrashBin([]);
        }
      } catch {}
    } finally {
      setTimeout(() => {
        isApplyingLocalRestoreRef.current = false;
        isApplyingRemoteSyncRef.current = false;
      }, 250);
    }
  }, [TRASH_BIN_STORAGE_KEY, pruneExpiredTrashItems]);

  // Keep ref updated for immediate invocation from realtime listeners
  useEffect(() => {
    importBackupJSONRef.current = importBackupJSON;
  });

  // Phase 2 Google Drive & Desktop Profile Silent Re-Auth on Launch
  useEffect(() => {
    let active = true;
    silentReAuthGoogleDrive()
      .then(account => {
        if (!active || !account?.connected) return;
        setIsGDriveConnected(true);
        try {
          const parsed = JSON.parse(compilePayloadRef.current());
          cachePayloadForBackgroundSync(parsed).catch(() => {});
        } catch {}
      })
      .catch(() => {});

    if (isTauriDesktop() && localStorage.getItem('jivanos_user_explicit_login') === 'true') {
      silentReAuthGoogleProfileTauri()
        .then(user => {
          if (active && user) {
            setGoogleUser(user);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, []);

  // Phase 4 Dropbox Silent Re-Auth on Launch
  useEffect(() => {
    let active = true;
    silentReAuthDropbox()
      .then(account => {
        if (!active || !account?.connected) return;
        try {
          const parsed = JSON.parse(compilePayloadRef.current());
          cacheDropboxPayloadForBackgroundSync(parsed).catch(() => {});
        } catch {}
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Phase 1 Offline Silent Auto-Snapshot (rotates snapshot-1.json .. snapshot-3.json on user changes)
  useEffect(() => {
    if (isAutoSnapshotMountRef.current) {
      isAutoSnapshotMountRef.current = false;
      lastAutoSnapshotHashRef.current = getDataHash();
      listLocalSnapshots()
        .then(existing => {
          if (existing.length === 0) {
            saveRotatingAutoSnapshot(compilePayloadRef.current()).catch(() => {});
          }
        })
        .catch(() => {});
      return;
    }
    if (isApplyingLocalRestoreRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      try {
        const currentHash = getDataHash();
        if (!currentHash || currentHash === lastAutoSnapshotHashRef.current) {
          return;
        }
        lastAutoSnapshotHashRef.current = currentHash;
        const compiled = compilePayloadRef.current();
        saveRotatingAutoSnapshot(compiled).catch(() => {});
        // Keep Android WorkManager background Drive & Dropbox sync payloads fresh
        try {
          const parsedPayload = JSON.parse(compiled);
          cachePayloadForBackgroundSync(parsedPayload).catch(() => {});
          cacheDropboxPayloadForBackgroundSync(parsedPayload).catch(() => {});
        } catch {}
      } catch {}
    }, 3500);

    return () => window.clearTimeout(timer);
  }, [
    tasks,
    medications,
    doseLogs,
    habits,
    routines,
    goals,
    bills,
    hydration,
    profile.updatedAt,
    todoLists,
    listGroups,
    tags,
    scheduleItems,
    inboxItems,
    workflowStages,
    widgets,
    quotes,
    deletedQuoteIds,
    favoriteQuoteIds,
    quoteCategoriesRaw,
    appLock,
    currency,
    theme,
    themeStyle,
    accentTone,
    appLogo,
    deletedIds,
  ]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter(n => !n.read).length,
    [notifications]
  );

  const syncState = useMemo(
    () => ({
      status: syncStatus,
      lastSyncTime: lastSyncTime || '',
      pendingChanges: 0,
    }),
    [syncStatus, lastSyncTime]
  );

  const updateUserProfile = useCallback(
    (p: Partial<UserProfile>) =>
      setProfile(prev => {
        const next: UserProfile = {
          ...prev,
          ...p,
          updatedAt: new Date().toISOString(),
          lastSyncedAt: new Date().toISOString(),
        };
        try {
          localStorage.setItem(`${LOCAL_STORAGE_KEY}_profile`, JSON.stringify(next));
        } catch {}
        return next;
      }),
    []
  );

  const [backStack, setBackStack] = useState<BackStackSnapshot>(() => getBackStackSnapshot());

  useEffect(() => {
    return subscribeBackStack(() => {
      setBackStack(getBackStackSnapshot());
    });
  }, []);

  const hasOpenGlobalOverlay =
    isInstallModalOpen ||
    isWidgetModalOpen ||
    isAuthModalOpen ||
    isNotificationDrawerOpen ||
    isAIChatOpen ||
    !isSidebarCollapsed;

  const canGoBack =
    backStack.count > 0 ||
    hasOpenGlobalOverlay ||
    tabHistory.length > 0 ||
    activeTab !== 'tasks';

  const showNavbarBackButton =
    (backStack.count > 0 || tabHistory.length > 0 || activeTab !== 'tasks') &&
    !backStack.hasInlineBackHeader;

  const goBackStateRef = useRef({
    isInstallModalOpen,
    isWidgetModalOpen,
    isAuthModalOpen,
    isNotificationDrawerOpen,
    isAIChatOpen,
    isSidebarCollapsed,
  });
  goBackStateRef.current = {
    isInstallModalOpen,
    isWidgetModalOpen,
    isAuthModalOpen,
    isNotificationDrawerOpen,
    isAIChatOpen,
    isSidebarCollapsed,
  };

  const goBack = useCallback((): boolean => {
    // 1. Registered LIFO handlers (sub-modals -> modals -> in-page subviews)
    if (consumeBackHandler()) {
      return true;
    }

    // 2. Global app overlays & drawers in visual z-order
    const s = goBackStateRef.current;
    if (s.isInstallModalOpen) {
      setIsInstallModalOpen(false);
      return true;
    }
    if (s.isWidgetModalOpen) {
      setIsWidgetModalOpen(false);
      return true;
    }
    if (s.isAuthModalOpen) {
      setIsAuthModalOpen(false);
      return true;
    }
    if (s.isNotificationDrawerOpen) {
      setIsNotificationDrawerOpen(false);
      return true;
    }
    if (s.isAIChatOpen) {
      setIsAIChatOpen(false);
      return true;
    }
    if (!s.isSidebarCollapsed) {
      setIsSidebarCollapsed(true);
      return true;
    }

    // 3. Tab navigation history stack
    const history = tabHistoryRef.current;
    if (history.length > 0) {
      const prevTab = history[history.length - 1];
      const remaining = prevTab === 'tasks' ? [] : history.slice(0, -1);
      tabHistoryRef.current = remaining;
      setTabHistory(remaining);
      setNavigationDirection('back');
      activeTabRef.current = prevTab;
      setActiveTabState(prevTab);
      return true;
    }

    // 4. Fallback to root 'tasks' tab if on any other tab
    if (activeTabRef.current !== 'tasks') {
      setNavigationDirection('back');
      activeTabRef.current = 'tasks';
      setActiveTabState('tasks');
      return true;
    }

    return false;
  }, [setIsSidebarCollapsed]);

  const rawHandlers: AppActions = {
    setTheme,
    setThemeStyle,
    setAccentTone,
    setAppLogo,
    setActiveTab,
    goBack,
    setSelectedDate,
    restoreFromTrash,
    permanentlyDeleteFromTrash,
    emptyTrashBin,
    addInboxItem,
    updateInboxItem,
    deleteInboxItem,
    toggleInboxItemComplete,
    convertInboxItemToTask,
    setProfile,
    clearAuthError,
    loginWithGoogle,
    logout,
    addMedication,
    updateMedication,
    deleteMedication,
    deleteDoseLog,
    logDose,
    unlogDose,
    refillPills,
    addWater,
    addWaterGlass,
    undoLastWaterGlass,
    updateWaterSettings,
    saveDailyCheckin,
    updateCheckinSettings,
    deleteHydrationLog,
    setHydrationTarget,
    setHydrationPreferredUnit,
    setHydrationIntakePerClick,
    toggleWaterReminder,
    toggleAdaptiveWaterReminder,
    flushStorageWritesNow: flushPendingStorageWrites,
    reloadStateFromLocalStorage,
    sendAdaptiveHydrationNotification,
    setTasks,
    setSelectedListId,
    addListGroup,
    updateListGroup,
    deleteListGroup,
    addTodoList,
    updateTodoList,
    deleteTodoList,
    addTask,
    batchAddTasks,
    updateTask,
    deleteTask,
    toggleTask,
    toggleStarTask,
    toggleSubtask,
    setTaskStatus,
    setTaskQuadrant,
    setScheduleStartHour,
    setScheduleEndHour,
    addEarlierScheduleHour,
    removeEarlierScheduleHour,
    addLaterScheduleHour,
    removeLaterScheduleHour,
    setScheduleTimingPreset,
    setScheduleItems,
    addScheduleItem,
    updateScheduleItem,
    deleteScheduleItem,
    toggleScheduleItem,
    autoScheduleTasksForDate,
    addGoal,
    updateGoal,
    deleteGoal,
    toggleGoalMilestone,
    linkTaskToGoal,
    addProject,
    addTag,
    updateTag,
    deleteTag,
    setIsEntitiesModalOpen,
    openEntitiesModal,
    setCurrency,
    formatCurrency,
    resetBillsToIndianDefaults,
    addBill,
    updateBill,
    deleteBill,
    markBillPaid,
    unmarkBillPaid,
    toggleHabitDay,
    addHabit,
    updateHabit,
    deleteHabit,
    updateHabitCounter,
    updateHabitSubSteps,
    toggleRoutineItem,
    addRoutineItem,
    updateRoutineItem,
    deleteRoutineItem,
    addRoutine,
    updateRoutine,
    deleteRoutine,
    reorderRoutineItems,
    updateRoutineItemSubSteps,
    addQuote,
    addQuotes,
    updateQuote,
    deleteQuote,
    resetQuotesToDefault,
    toggleFavoriteQuote,
    isQuoteFavorited,
    addQuoteCategory,
    updateQuoteCategory,
    deleteQuoteCategory,
    resetQuoteCategoriesToDefault,
    getCategoryForQuote,
    setWorkflowStages,
    addWorkflowStage,
    updateWorkflowStage,
    deleteWorkflowStage,
    deletePomodoroLog,
    resetPomodoroLogs,
    incrementTaskPomodoro,
    decrementTaskPomodoro,
    setMasterPassphrase,
    updateAppLock,
    lockAppNow,
    unlockApp,
    setIsAIChatOpen,
    sendAIMessage,
    applyActionableItem,
    applyMultipleActionableItems,
    clearAIChat,
    verifyAIApiKey,
    toggleWidget,
    reorderWidgets,
    resetWidgets,
    setPinnedSidebarItemId,
    pushNotification,
    navigateFromNotification,
    confirmPendingDeepLink,
    cancelPendingDeepLink,
    markNotificationRead,
    dismissNotification,
    clearAllNotifications,
    clearNotificationHistory,
    recordAlarmHistory,
    clearAlarmHistory,
    setSyncEmail,
    addSyncEmail,
    removeSyncEmail,
    updateOpenSourceCloudConfig,
    updateJoplinSyncSettings,
    updateDriveConfig,
    syncDriveNow,
    checkDriveConfiguration,
    pickLocalFolderForSync,
    connectDriveOAuth,
    setGDriveManualToken,
    disconnectGDrive,
    retryOfflineQueue,
    syncWithCloud,
    restoreCloudBackup,
    exportEncryptedJSON,
    downloadLocalBackupFile,
    importBackupJSON,
    replaceAllAppDataFromBackup,
    setIsAuthModalOpen,
    setIsBackupModalOpen,
    setIsWidgetModalOpen,
    setIsNotificationDrawerOpen,
    setIsInstallModalOpen,
    setIsSidebarCollapsed,
    toggleSidebar,
    soundEngine,
    haptics,
    lockApp: lockAppNow,
    triggerManualSync: syncWithCloud,
    updateUserProfile,
    configureAppLock: updateAppLock,
    showUndoSnackbar,
    hideUndoSnackbar,
    triggerUndo,
  };

  const latestHandlersRef = useRef<AppActions>(rawHandlers);
  latestHandlersRef.current = rawHandlers;

  const stableActions = useMemo<AppActions>(() => {
    const fwd = <K extends Exclude<AppActionKey, 'soundEngine' | 'haptics'>>(
      key: K
    ): AppActions[K] =>
      ((...args: any[]) => (latestHandlersRef.current[key] as (...a: any[]) => any)(...args)) as AppActions[K];

    return {
      setTheme: fwd('setTheme'),
      setThemeStyle: fwd('setThemeStyle'),
      setAccentTone: fwd('setAccentTone'),
      setAppLogo: fwd('setAppLogo'),
      setActiveTab: fwd('setActiveTab'),
      goBack: fwd('goBack'),
      setSelectedDate: fwd('setSelectedDate'),
      restoreFromTrash: fwd('restoreFromTrash'),
      permanentlyDeleteFromTrash: fwd('permanentlyDeleteFromTrash'),
      emptyTrashBin: fwd('emptyTrashBin'),
      addInboxItem: fwd('addInboxItem'),
      updateInboxItem: fwd('updateInboxItem'),
      deleteInboxItem: fwd('deleteInboxItem'),
      toggleInboxItemComplete: fwd('toggleInboxItemComplete'),
      convertInboxItemToTask: fwd('convertInboxItemToTask'),
      setProfile: fwd('setProfile'),
      clearAuthError: fwd('clearAuthError'),
      loginWithGoogle: fwd('loginWithGoogle'),
      logout: fwd('logout'),
      addMedication: fwd('addMedication'),
      updateMedication: fwd('updateMedication'),
      deleteMedication: fwd('deleteMedication'),
      deleteDoseLog: fwd('deleteDoseLog'),
      logDose: fwd('logDose'),
      unlogDose: fwd('unlogDose'),
      refillPills: fwd('refillPills'),
      addWater: fwd('addWater'),
      addWaterGlass: fwd('addWaterGlass'),
      undoLastWaterGlass: fwd('undoLastWaterGlass'),
      updateWaterSettings: fwd('updateWaterSettings'),
      saveDailyCheckin: fwd('saveDailyCheckin'),
      updateCheckinSettings: fwd('updateCheckinSettings'),
      deleteHydrationLog: fwd('deleteHydrationLog'),
      setHydrationTarget: fwd('setHydrationTarget'),
      setHydrationPreferredUnit: fwd('setHydrationPreferredUnit'),
      setHydrationIntakePerClick: fwd('setHydrationIntakePerClick'),
      toggleWaterReminder: fwd('toggleWaterReminder'),
      toggleAdaptiveWaterReminder: fwd('toggleAdaptiveWaterReminder'),
      flushStorageWritesNow: flushPendingStorageWrites,
      reloadStateFromLocalStorage: fwd('reloadStateFromLocalStorage'),
      sendAdaptiveHydrationNotification: fwd('sendAdaptiveHydrationNotification'),
      setTasks: fwd('setTasks'),
      setSelectedListId: fwd('setSelectedListId'),
      addListGroup: fwd('addListGroup'),
      updateListGroup: fwd('updateListGroup'),
      deleteListGroup: fwd('deleteListGroup'),
      addTodoList: fwd('addTodoList'),
      updateTodoList: fwd('updateTodoList'),
      deleteTodoList: fwd('deleteTodoList'),
      addTask: fwd('addTask'),
      batchAddTasks: fwd('batchAddTasks'),
      updateTask: fwd('updateTask'),
      deleteTask: fwd('deleteTask'),
      toggleTask: fwd('toggleTask'),
      toggleStarTask: fwd('toggleStarTask'),
      toggleSubtask: fwd('toggleSubtask'),
      setTaskStatus: fwd('setTaskStatus'),
      setTaskQuadrant: fwd('setTaskQuadrant'),
      setScheduleStartHour: fwd('setScheduleStartHour'),
      setScheduleEndHour: fwd('setScheduleEndHour'),
      addEarlierScheduleHour: fwd('addEarlierScheduleHour'),
      removeEarlierScheduleHour: fwd('removeEarlierScheduleHour'),
      addLaterScheduleHour: fwd('addLaterScheduleHour'),
      removeLaterScheduleHour: fwd('removeLaterScheduleHour'),
      setScheduleTimingPreset: fwd('setScheduleTimingPreset'),
      setScheduleItems: fwd('setScheduleItems'),
      addScheduleItem: fwd('addScheduleItem'),
      updateScheduleItem: fwd('updateScheduleItem'),
      deleteScheduleItem: fwd('deleteScheduleItem'),
      toggleScheduleItem: fwd('toggleScheduleItem'),
      autoScheduleTasksForDate: fwd('autoScheduleTasksForDate'),
      addGoal: fwd('addGoal'),
      updateGoal: fwd('updateGoal'),
      deleteGoal: fwd('deleteGoal'),
      toggleGoalMilestone: fwd('toggleGoalMilestone'),
      linkTaskToGoal: fwd('linkTaskToGoal'),
      addProject: fwd('addProject'),
      addTag: fwd('addTag'),
      updateTag: fwd('updateTag'),
      deleteTag: fwd('deleteTag'),
      setIsEntitiesModalOpen: fwd('setIsEntitiesModalOpen'),
      openEntitiesModal: fwd('openEntitiesModal'),
      setCurrency: fwd('setCurrency'),
      formatCurrency: fwd('formatCurrency'),
      resetBillsToIndianDefaults: fwd('resetBillsToIndianDefaults'),
      addBill: fwd('addBill'),
      updateBill: fwd('updateBill'),
      deleteBill: fwd('deleteBill'),
      markBillPaid: fwd('markBillPaid'),
      unmarkBillPaid: fwd('unmarkBillPaid'),
      toggleHabitDay: fwd('toggleHabitDay'),
      addHabit: fwd('addHabit'),
      updateHabit: fwd('updateHabit'),
      deleteHabit: fwd('deleteHabit'),
      updateHabitCounter: fwd('updateHabitCounter'),
      updateHabitSubSteps: fwd('updateHabitSubSteps'),
      toggleRoutineItem: fwd('toggleRoutineItem'),
      addRoutineItem: fwd('addRoutineItem'),
      updateRoutineItem: fwd('updateRoutineItem'),
      deleteRoutineItem: fwd('deleteRoutineItem'),
      addRoutine: fwd('addRoutine'),
      updateRoutine: fwd('updateRoutine'),
      deleteRoutine: fwd('deleteRoutine'),
      reorderRoutineItems: fwd('reorderRoutineItems'),
      updateRoutineItemSubSteps: fwd('updateRoutineItemSubSteps'),
      addQuote: fwd('addQuote'),
      addQuotes: fwd('addQuotes'),
      updateQuote: fwd('updateQuote'),
      deleteQuote: fwd('deleteQuote'),
      resetQuotesToDefault: fwd('resetQuotesToDefault'),
      toggleFavoriteQuote: fwd('toggleFavoriteQuote'),
      isQuoteFavorited: fwd('isQuoteFavorited'),
      addQuoteCategory: fwd('addQuoteCategory'),
      updateQuoteCategory: fwd('updateQuoteCategory'),
      deleteQuoteCategory: fwd('deleteQuoteCategory'),
      resetQuoteCategoriesToDefault: fwd('resetQuoteCategoriesToDefault'),
      getCategoryForQuote: fwd('getCategoryForQuote'),
      setWorkflowStages: fwd('setWorkflowStages'),
      addWorkflowStage: fwd('addWorkflowStage'),
      updateWorkflowStage: fwd('updateWorkflowStage'),
      deleteWorkflowStage: fwd('deleteWorkflowStage'),
      deletePomodoroLog: fwd('deletePomodoroLog'),
      resetPomodoroLogs: fwd('resetPomodoroLogs'),
      incrementTaskPomodoro: fwd('incrementTaskPomodoro'),
      decrementTaskPomodoro: fwd('decrementTaskPomodoro'),
      setMasterPassphrase: fwd('setMasterPassphrase'),
      updateAppLock: fwd('updateAppLock'),
      lockAppNow: fwd('lockAppNow'),
      unlockApp: fwd('unlockApp'),
      setIsAIChatOpen: fwd('setIsAIChatOpen'),
      sendAIMessage: fwd('sendAIMessage'),
      applyActionableItem: fwd('applyActionableItem'),
      applyMultipleActionableItems: fwd('applyMultipleActionableItems'),
      clearAIChat: fwd('clearAIChat'),
      verifyAIApiKey: fwd('verifyAIApiKey'),
      toggleWidget: fwd('toggleWidget'),
      reorderWidgets: fwd('reorderWidgets'),
      resetWidgets: fwd('resetWidgets'),
      setPinnedSidebarItemId: fwd('setPinnedSidebarItemId'),
      pushNotification: fwd('pushNotification'),
      navigateFromNotification: fwd('navigateFromNotification'),
      confirmPendingDeepLink: fwd('confirmPendingDeepLink'),
      cancelPendingDeepLink: fwd('cancelPendingDeepLink'),
      markNotificationRead: fwd('markNotificationRead'),
      dismissNotification: fwd('dismissNotification'),
      clearAllNotifications: fwd('clearAllNotifications'),
      clearNotificationHistory: fwd('clearNotificationHistory'),
      recordAlarmHistory: fwd('recordAlarmHistory'),
      clearAlarmHistory: fwd('clearAlarmHistory'),
      setSyncEmail: fwd('setSyncEmail'),
      addSyncEmail: fwd('addSyncEmail'),
      removeSyncEmail: fwd('removeSyncEmail'),
      updateOpenSourceCloudConfig: fwd('updateOpenSourceCloudConfig'),
      updateJoplinSyncSettings: fwd('updateJoplinSyncSettings'),
      updateDriveConfig: fwd('updateDriveConfig'),
      syncDriveNow: fwd('syncDriveNow'),
      checkDriveConfiguration: fwd('checkDriveConfiguration'),
      pickLocalFolderForSync: fwd('pickLocalFolderForSync'),
      connectDriveOAuth: fwd('connectDriveOAuth'),
      setGDriveManualToken: fwd('setGDriveManualToken'),
      disconnectGDrive: fwd('disconnectGDrive'),
      retryOfflineQueue: fwd('retryOfflineQueue'),
      syncWithCloud: fwd('syncWithCloud'),
      restoreCloudBackup: fwd('restoreCloudBackup'),
      exportEncryptedJSON: fwd('exportEncryptedJSON'),
      downloadLocalBackupFile: fwd('downloadLocalBackupFile'),
      importBackupJSON: fwd('importBackupJSON'),
      replaceAllAppDataFromBackup: fwd('replaceAllAppDataFromBackup'),
      setIsAuthModalOpen: fwd('setIsAuthModalOpen'),
      setIsBackupModalOpen: fwd('setIsBackupModalOpen'),
      setIsWidgetModalOpen: fwd('setIsWidgetModalOpen'),
      setIsNotificationDrawerOpen: fwd('setIsNotificationDrawerOpen'),
      setIsInstallModalOpen: fwd('setIsInstallModalOpen'),
      setIsSidebarCollapsed: fwd('setIsSidebarCollapsed'),
      toggleSidebar: fwd('toggleSidebar'),
      soundEngine,
      haptics,
      lockApp: fwd('lockApp'),
      triggerManualSync: fwd('triggerManualSync'),
      updateUserProfile: fwd('updateUserProfile'),
      configureAppLock: fwd('configureAppLock'),
      showUndoSnackbar: fwd('showUndoSnackbar'),
      hideUndoSnackbar: fwd('hideUndoSnackbar'),
      triggerUndo: fwd('triggerUndo'),
    };
  }, []);

  const isLoggedIn = Boolean(
    googleUser || profile.identifier || joplinSyncSettings.primaryTarget !== 'none'
  );

  const contextValue = useMemo<AppContextType>(
    () => ({
      ...stableActions,
      theme,
      themeStyle,
      accentTone,
      appLogo,
      activeTab,
      tabHistory,
      canGoBack,
      showNavbarBackButton,
      navigationDirection,
      selectedDate,
      inboxItems,
      deletedIds,
      trashBin,
      profile,
      isLoggedIn,
      googleUser,
      authError,
      medications,
      doseLogs,
      currentLocalDate,
      hydration,
      waterEntries,
      waterSettings,
      checkins,
      checkinSettings,
      tasks,
      listGroups,
      todoLists,
      selectedListId,
      scheduleItems,
      scheduleStartHour,
      scheduleEndHour,
      goals,
      projects,
      tags,
      isEntitiesModalOpen,
      entitiesModalDefaultTab,
      bills,
      currency,
      currencySymbol,
      pomodoroLogs,
      habits,
      routines,
      quotes,
      deletedQuoteIds,
      favoriteQuoteIds,
      quoteCategories,
      quoteCategoriesRaw,
      workflowStages,
      masterPassphrase,
      appLock,
      isAIChatOpen,
      aiMessages,
      isAILoading,
      widgets,
      pinnedSidebarItemId,
      notifications,
      notificationHistory,
      alarmHistory,
      unreadNotificationsCount,
      pendingDeepLinkConfirm,
      isOnline,
      offlinePendingQueue,
      syncStatus,
      lastSyncTime,
      syncEmail,
      savedSyncEmails,
      openSourceCloudConfig,
      joplinSyncSettings,
      isGDriveConnected,
      isAuthModalOpen,
      isBackupModalOpen,
      isWidgetModalOpen,
      isNotificationDrawerOpen,
      isInstallModalOpen,
      isSidebarCollapsed,
      syncState,
      userProfile: profile,
      undoSnackbar,
    }),
    [
      stableActions,
      theme,
      themeStyle,
      accentTone,
      appLogo,
      activeTab,
      tabHistory,
      canGoBack,
      showNavbarBackButton,
      navigationDirection,
      selectedDate,
      inboxItems,
      deletedIds,
      trashBin,
      profile,
      isLoggedIn,
      googleUser,
      authError,
      medications,
      doseLogs,
      currentLocalDate,
      hydration,
      waterEntries,
      waterSettings,
      checkins,
      checkinSettings,
      tasks,
      listGroups,
      todoLists,
      selectedListId,
      scheduleItems,
      scheduleStartHour,
      scheduleEndHour,
      goals,
      projects,
      tags,
      isEntitiesModalOpen,
      entitiesModalDefaultTab,
      bills,
      currency,
      currencySymbol,
      pomodoroLogs,
      habits,
      routines,
      quotes,
      deletedQuoteIds,
      favoriteQuoteIds,
      quoteCategories,
      quoteCategoriesRaw,
      workflowStages,
      masterPassphrase,
      appLock,
      isAIChatOpen,
      aiMessages,
      isAILoading,
      widgets,
      pinnedSidebarItemId,
      notifications,
      notificationHistory,
      alarmHistory,
      unreadNotificationsCount,
      pendingDeepLinkConfirm,
      isOnline,
      offlinePendingQueue,
      syncStatus,
      lastSyncTime,
      syncEmail,
      savedSyncEmails,
      openSourceCloudConfig,
      joplinSyncSettings,
      isGDriveConnected,
      isAuthModalOpen,
      isBackupModalOpen,
      isWidgetModalOpen,
      isNotificationDrawerOpen,
      isInstallModalOpen,
      isSidebarCollapsed,
      syncState,
      undoSnackbar,
    ]
  );

  const storeSnapshotRef = useRef<AppContextType>(contextValue);
  const storeListenersRef = useRef<Set<() => void>>(new Set());
  const appStore = useMemo<AppStore>(
    () => ({
      getSnapshot: () => storeSnapshotRef.current,
      subscribe: (listener) => {
        storeListenersRef.current.add(listener);
        return () => {
          storeListenersRef.current.delete(listener);
        };
      },
    }),
    []
  );

  useLayoutEffect(() => {
    if (storeSnapshotRef.current !== contextValue) {
      storeSnapshotRef.current = contextValue;
      storeListenersRef.current.forEach(listener => listener());
    }
  }, [contextValue]);

  return (
    <FocusSessionContext.Provider value={focusSession}>
      <AppActionsContext.Provider value={stableActions}>
        <AppStoreContext.Provider value={appStore}>
          <AppContext.Provider value={contextValue}>
            <AppLogoProvider logoId={appLogo}>{children}</AppLogoProvider>
          </AppContext.Provider>
        </AppStoreContext.Provider>
      </AppActionsContext.Provider>
    </FocusSessionContext.Provider>
  );
};

export const useAppActions = (): AppActions => {
  const actions = useContext(AppActionsContext);
  if (!actions) {
    throw new Error('useAppActions must be used within an AppProvider');
  }
  return actions;
};

export function useAppSelector<T>(
  selector: (state: AppContextType) => T,
  equalityFn: (a: T, b: T) => boolean = Object.is
): T {
  const store = useContext(AppStoreContext);
  if (!store) {
    throw new Error('useAppSelector must be used within an AppProvider');
  }
  const lastSnapshotRef = useRef<AppContextType | null>(null);
  const lastSelectedRef = useRef<{ hasValue: boolean; value: T }>({
    hasValue: false,
    value: undefined as unknown as T,
  });

  const getSelectedSnapshot = () => {
    const snap = store.getSnapshot();
    if (lastSelectedRef.current.hasValue && lastSnapshotRef.current === snap) {
      return lastSelectedRef.current.value;
    }
    const nextSelected = selector(snap);
    lastSnapshotRef.current = snap;
    if (lastSelectedRef.current.hasValue && equalityFn(lastSelectedRef.current.value, nextSelected)) {
      return lastSelectedRef.current.value;
    }
    lastSelectedRef.current = { hasValue: true, value: nextSelected };
    return nextSelected;
  };

  return useSyncExternalStore(store.subscribe, getSelectedSnapshot, getSelectedSnapshot);
}

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
