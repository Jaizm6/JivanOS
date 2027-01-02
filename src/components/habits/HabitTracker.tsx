import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, useContext, Suspense } from 'react';
import {
  Flame,
  Plus,
  Moon,
  BarChart3,
  Tag,
  Sliders,
  Archive,
  ChevronDown,
} from 'lucide-react';
import { HabitCardItem } from './HabitCardItem';
import { useAppSelector, useAppActions, shallowEqual } from '../../context/AppContext';
import {
  FocusSessionContext,
  DEFAULT_FOCUS_MINUTES,
  resolveHabitFocusMinutes,
} from '../../context/FocusSessionContext';
import { Habit, HabitCategory, HabitFrequency, HabitType, ReminderType } from '../../types';
import { soundEngine } from '../../utils/audio';
import {
  consumePendingDeepLink,
  DEEP_LINK_EVENT,
  DeepLinkEventDetail,
  scrollAndHighlightElement,
} from '../../utils/notificationDeepLink';
import {
  getCardThemeStyles,
  getFontInlineStyle,
  getFontSizeClass,
  getFontTypeClass,
  isWhiteColor,
  isBlackColor,
  getSafeFontColor,
} from '../../utils/activityStyles';
import { HabitsSelfCareSection } from './HabitsSelfCareSection';
import { ScrollableCompactDateStrip } from '../common/ScrollableCompactDateStrip';
import { HabitsReportSection } from './HabitsReportSection';

const WaterCheckinSection = React.lazy(() => import('./WaterCheckinSection'));

const HealthPackPlaceholder: React.FC = () => (
  <div
    data-testid="habits-health-pack-placeholder"
    aria-hidden="true"
    className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 w-full min-w-0 min-h-[260px]"
  >
    <div className="rounded-[20px] min-h-[260px] bg-slate-100/70 dark:bg-zinc-900/40 border border-slate-200/50 dark:border-zinc-800/50" />
    <div className="rounded-[20px] min-h-[260px] bg-slate-100/70 dark:bg-zinc-900/40 border border-slate-200/50 dark:border-zinc-800/50" />
  </div>
);
import { IconRenderer } from '../common/IconRenderer';
import { ActivityManager } from '../common/ActivityManager';
import { HabitFormModal } from './HabitFormModal';
import { HabitDetailModal } from './HabitDetailModal';
import { ArchiveConfirmModal } from '../common/ArchiveConfirmModal';
import { AnchoredPopover } from '../common/AnchoredPopover';
import { formatLocalDate } from '../../utils/date';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import {
  SmoothCollapse,
  PetalShapeBadge,
  getHabitExpressiveShape,
  getPetalGroupRadiusClass,
  useIsDesktopMd,
  distributeIntoTwoColumns,
} from '../common/PetalExpressive';
import {
  isHabitScheduledForDate,
  getNextScheduledDayInfo,
} from '../../utils/habitSchedule';
import { haptics } from '../../utils/haptics';
import { CountUp } from '../../ui/MotionPrimitives';
import {
  MotionTabContent,
  getProgressScaleStyle,
  useFirstRenderStagger,
} from '../../utils/motion';
import {
  AddIconButton,
  HeroNumber,
  SoftCard,
  DashedDivider,
  StitchButton,
  StitchChip,
  ToolbarIconButton,
} from '../../ui';
import { useUiMode } from '../../ui/uiMode';
import { computePerfectDaysAndRate } from '../../utils/habitStats';
import { CheckmarkCelebration, AnimatedCheckIcon } from '../common/CheckmarkCelebration';
import { AnimatedStreakBadge } from '../common/AnimatedStreakBadge';
import { CircularProgress } from '../common/CircularProgress';
import { SubtaskBranchIcon } from '../common/SubtaskBranchIcon';
import {
  cleanTagName,
  dedupeTagsCaseInsensitive,
  formatTagLabel,
  getTagColor,
} from '../common/TagVisuals';

export const HabitTracker: React.FC = React.memo(() => {
  const {
    habits,
    selectedDate: selectedDateStr,
    tags,
    hydration,
    theme,
  } = useAppSelector(
    s => ({
      habits: s.habits,
      selectedDate: s.selectedDate,
      tags: s.tags,
      hydration: s.hydration,
      theme: s.theme,
    }),
    shallowEqual
  );
  const {
    addHabit,
    updateHabit,
    deleteHabit,
    toggleHabitDay,
    updateHabitCounter,
    updateHabitSubSteps,
    soundEngine,
    setSelectedDate: setSelectedDateStr,
    addWater,
    openEntitiesModal,
    pushNotification,
  } = useAppActions();
  const isDarkMode = theme === 'dark';
  const focusCtx = useContext(FocusSessionContext);
  const focusCtxRef = useRef(focusCtx);
  focusCtxRef.current = focusCtx;
  const handlePauseFocusSession = useCallback(() => {
    focusCtxRef.current?.pause();
  }, []);
  const handleResumeFocusSession = useCallback(() => {
    focusCtxRef.current?.resume();
  }, []);
  const defaultFocusMinutes = focusCtx?.settings.focusMinutes ?? DEFAULT_FOCUS_MINUTES;

  const currentTotalMl = hydration?.todayLogs?.reduce((acc, curr) => acc + (curr.amountMl || 0), 0) || 0;
  const targetMl = hydration?.targetMl || 3000;

  // Navigation tab: 'habits' | 'selfcare' | 'reports' (Routines merged into Habits as Tags)
  const [activeTab, setActiveTabState] = useState<'habits' | 'selfcare' | 'reports'>('habits');
  const [visitedSubTabs, setVisitedSubTabs] = useState<{ selfcare: boolean; reports: boolean }>({
    selfcare: false,
    reports: false,
  });
  useEffect(() => {
    if (activeTab === 'selfcare' && !visitedSubTabs.selfcare) {
      setVisitedSubTabs(prev => ({ ...prev, selfcare: true }));
    } else if (activeTab === 'reports' && !visitedSubTabs.reports) {
      setVisitedSubTabs(prev => ({ ...prev, reports: true }));
    }
  }, [activeTab, visitedSubTabs.selfcare, visitedSubTabs.reports]);
  const prevTabRef = useRef<'habits' | 'selfcare' | 'reports'>('habits');
  const scrollByTabRef = useRef<Record<'habits' | 'selfcare' | 'reports', number>>({
    habits: 0,
    selfcare: 0,
    reports: 0,
  });
  const setActiveTab = useCallback((next: 'habits' | 'selfcare' | 'reports') => {
    setActiveTabState(prev => {
      if (prev !== next && typeof window !== 'undefined') {
        scrollByTabRef.current[prev] = window.scrollY || 0;
        prevTabRef.current = prev;
      }
      return next;
    });
  }, []);
  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: scrollByTabRef.current[activeTab] ?? 0, behavior: 'auto' });
    }
  }, [activeTab]);
  const [showArchivedHabits, setShowArchivedHabits] = useState(false);

  useBackHandler(showArchivedHabits, () => setShowArchivedHabits(false), {
    priority: BACK_PRIORITY.SUBVIEW,
  });
  const isDesktopMd = useIsDesktopMd();

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [habitSort, setHabitSort] = useState<'custom' | 'alphabetical' | 'completion' | 'recent'>('custom');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [selectedDetailHabit, setSelectedDetailHabit] = useState<Habit | null>(null);
  const [expandedSubStepHabitId, setExpandedSubStepHabitId] = useState<string | null>(null);
  const [showQuickTypePicker, setShowQuickTypePicker] = useState(false);
  const [isHabitFilterOpen, setIsHabitFilterOpen] = useState(false);
  const habitFilterAnchorRef = useRef<HTMLSpanElement | null>(null);
  const [collapsedTagGroups, setCollapsedTagGroups] = useState<Record<string, boolean>>({});
  const [expandedRestGroups, setExpandedRestGroups] = useState<Record<string, boolean>>({});
  const [addModalDefaults, setAddModalDefaults] = useState<{ tags?: string[]; color?: string }>({});
  const [, setPaletteTick] = useState(0);

  const toggleTagGroupCollapse = (tagKey: string) => {
    setCollapsedTagGroups(prev => ({ ...prev, [tagKey]: !prev[tagKey] }));
  };

  const toggleRestGroupExpand = (tagKey: string) => {
    setExpandedRestGroups(prev => ({ ...prev, [tagKey]: !prev[tagKey] }));
    haptics.toggle();
  };

  useEffect(() => {
    const handlePalette = () => setPaletteTick(t => t + 1);
    window.addEventListener('jivanos-palette-change', handlePalette);
    return () => window.removeEventListener('jivanos-palette-change', handlePalette);
  }, []);

  const applyHabitDeepLink = useCallback(
    (detail: DeepLinkEventDetail | null) => {
      if (!detail || detail.type !== 'habit' || !detail.id) return;
      const target = habits.find(h => h.id === detail.id);
      if (!target) return;
      setActiveTab('habits');
      setSelectedCategory('all');
      if (detail.occurrenceDate) {
        setSelectedDateStr(detail.occurrenceDate);
      }
      if (detail.openView === 'archived' || target.archived) {
        setShowArchivedHabits(true);
      } else {
        setShowArchivedHabits(false);
      }
      setSelectedDetailHabit(target);
      window.setTimeout(() => {
        scrollAndHighlightElement(document.querySelector<HTMLElement>(`[data-habit-id="${target.id}"]`));
      }, 80);
    },
    [habits, setActiveTab, setSelectedDateStr]
  );

  useEffect(() => {
    const pending = consumePendingDeepLink('habit');
    if (pending) applyHabitDeepLink(pending);
    const onDeepLink = (e: Event) => {
      const detail = (e as CustomEvent<DeepLinkEventDetail>)?.detail;
      if (detail?.type === 'habit') {
        const consumed = consumePendingDeepLink('habit');
        applyHabitDeepLink(consumed || detail);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, onDeepLink);
    return () => window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
  }, [applyHabitDeepLink]);

  // Quick Daily Counters State
  const [waterGlasses, setWaterGlasses] = useState(() => {
    try {
      const saved = localStorage.getItem('jivanos_quick_water');
      return saved ? Number(saved) : 4;
    } catch {
      return 4;
    }
  });
  const [sleepHours, setSleepHours] = useState(() => {
    try {
      const saved = localStorage.getItem('jivanos_quick_sleep');
      return saved ? Number(saved) : 7.5;
    } catch {
      return 7.5;
    }
  });
  const [exerciseMins, setExerciseMins] = useState(() => {
    try {
      const saved = localStorage.getItem('jivanos_quick_exercise');
      return saved ? Number(saved) : 30;
    } catch {
      return 30;
    }
  });

  const [animatingHabitId, setAnimatingHabitId] = useState<string | null>(null);
  const [celebratingHabitId, setCelebratingHabitId] = useState<string | null>(null);
  const [celebrationKey, setCelebrationKey] = useState<number>(0);

  const animationTimeoutRef = useRef<any>(null);
  const celebrationTimeoutRef = useRef<any>(null);
  const clearAnimatingTimeoutRef = useRef<any>(null);
  const clearCelebratingTimeoutRef = useRef<any>(null);
  const habitsRef = useRef(habits);
  habitsRef.current = habits;
  const selectedDateRef = useRef(selectedDateStr);
  selectedDateRef.current = selectedDateStr;

  const clearAllToggleTimeouts = useCallback(() => {
    if (animationTimeoutRef.current) clearTimeout(animationTimeoutRef.current);
    if (celebrationTimeoutRef.current) clearTimeout(celebrationTimeoutRef.current);
    if (clearAnimatingTimeoutRef.current) clearTimeout(clearAnimatingTimeoutRef.current);
    if (clearCelebratingTimeoutRef.current) clearTimeout(clearCelebratingTimeoutRef.current);
  }, []);

  useEffect(() => {
    return () => {
      clearAllToggleTimeouts();
    };
  }, [clearAllToggleTimeouts]);

  const handleToggleHabitWithAnimation = useCallback((habitId: string, dateStr: string) => {
    const habit = habitsRef.current.find(h => h.id === habitId);
    const wasChecked = !!habit?.completionHistory?.[dateStr];

    clearAllToggleTimeouts();

    setAnimatingHabitId(null);
    setCelebratingHabitId(null);

    toggleHabitDay(habitId, dateStr, { skipSound: true, skipUndoSnackbar: true });
    if (!wasChecked) {
      setAnimatingHabitId(habitId);
      try {
        soundEngine.playWaterDropNotification();
        haptics.complete();
      } catch {}
      celebrationTimeoutRef.current = setTimeout(() => {
        setCelebratingHabitId(habitId);
        setCelebrationKey(prev => prev + 1);
      }, 120);
      clearAnimatingTimeoutRef.current = setTimeout(() => setAnimatingHabitId(null), 420);
      clearCelebratingTimeoutRef.current = setTimeout(() => setCelebratingHabitId(null), 1250);
    } else {
      setCelebratingHabitId(null);
      setAnimatingHabitId(null);
      haptics.toggle();
    }
  }, [clearAllToggleTimeouts, toggleHabitDay, soundEngine]);

  // Date strip offset & selected date
  const [dateOffset, setDateOffset] = useState(0); // in weeks
  const todayStr = formatLocalDate();

  // Form State for modal
  const [name, setName] = useState('');
  const [category, setCategory] = useState<HabitCategory>('fitness');
  const [frequency, setFrequency] = useState<HabitFrequency>('daily');
  const [targetDaysPerWeek, setTargetDaysPerWeek] = useState(7);
  const [habitType, setHabitType] = useState<HabitType>('boolean');
  const [timerMinutes, setTimerMinutes] = useState<string>('30');
  const [unit, setUnit] = useState('min');
  const [targetCount, setTargetCount] = useState<number>(0);
  const [color, setColor] = useState('#10b981');
  const [icon, setIcon] = useState('🎯');
  const [notes, setNotes] = useState('');
  const [reminderTime, setReminderTime] = useState('');
  const [reminderType, setReminderType] = useState<ReminderType>('notification');

  // Weekly Date strip generation (7 days according to dateOffset)
  const weekDays = useMemo(() => {
    const days: { dateStr: string; dayName: string; dayNumber: string; isToday: boolean; isSelected: boolean }[] = [];
    const base = new Date();
    base.setDate(base.getDate() + dateOffset * 7);

    // Get Sunday of current week
    const currentDayOfWeek = base.getDay();
    const sunday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - currentDayOfWeek);

    for (let i = 0; i < 7; i++) {
      const d = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i);
      const dStr = formatLocalDate(d);
      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayNumber = d.getDate().toString();
      days.push({
        dateStr: dStr,
        dayName,
        dayNumber,
        isToday: dStr === todayStr,
        isSelected: dStr === selectedDateStr,
      });
    }
    return days;
  }, [dateOffset, todayStr, selectedDateStr]);

  const activeHabits = useMemo(() => habits.filter(h => !h.archived), [habits]);
  const archivedHabits = useMemo(() => habits.filter(h => Boolean(h.archived)), [habits]);
  const [pendingArchiveHabit, setPendingArchiveHabit] = useState<Habit | null>(null);

  const executeToggleArchiveHabit = useCallback((habit: Habit) => {
    const wasArchived = Boolean(habit.archived);
    updateHabit({
      ...habit,
      archived: !wasArchived,
      archivedAt: !wasArchived ? new Date().toISOString() : undefined,
    });
    haptics.toggle();
    pushNotification(
      wasArchived ? 'Habit Restored' : 'Habit Archived',
      wasArchived
        ? `"${habit.name}" restored to your active habits.`
        : `"${habit.name}" moved to Archived Habits.`,
      'habit'
    );
  }, [updateHabit, pushNotification]);

  const handleToggleArchiveHabit = useCallback((habit: Habit) => {
    if (habit.archived) {
      executeToggleArchiveHabit(habit);
    } else {
      setPendingArchiveHabit(habit);
    }
  }, [executeToggleArchiveHabit]);

  const [customHabits, setCustomHabits] = useState<Habit[]>(activeHabits);
  useEffect(() => {
    setCustomHabits(showArchivedHabits ? archivedHabits : activeHabits);
  }, [activeHabits, archivedHabits, showArchivedHabits]);
  const customHabitsRef = useRef(customHabits);
  customHabitsRef.current = customHabits;
  const showArchivedHabitsRef = useRef(showArchivedHabits);
  showArchivedHabitsRef.current = showArchivedHabits;

  const [activeNoteHabitId, setActiveNoteHabitId] = useState<string | null>(null);
  const [habitNoteInput, setHabitNoteInput] = useState<string>('');

  const handleReorderHabits = useCallback((draggedId: string, targetId: string) => {
    if (showArchivedHabitsRef.current) return;
    const list = customHabitsRef.current;
    const idx1 = list.findIndex(h => h.id === draggedId);
    const idx2 = list.findIndex(h => h.id === targetId);
    if (idx1 === -1 || idx2 === -1) return;
    const updated = [...list];
    const [moved] = updated.splice(idx1, 1);
    updated.splice(idx2, 0, moved);
    setCustomHabits(updated);
    updated.forEach((h, index) => {
      if (h.order !== index) {
        updateHabit({ ...h, order: index });
      }
    });
  }, [updateHabit]);

  const handleToggleExpandSubSteps = useCallback((habitId: string) => {
    setExpandedSubStepHabitId(prev => (prev === habitId ? null : habitId));
  }, []);

  const handleToggleSubStep = useCallback((habit: Habit, stepId: string) => {
    const dateStr = selectedDateRef.current;
    const updatedSteps = habit.subSteps?.map(s => s.id === stepId ? { ...s, completed: !s.completed } : s) || [];
    let shouldComplete = false;
    if (habit.doneWhen === 'any') {
      shouldComplete = updatedSteps.some(s => s.completed);
    } else {
      shouldComplete = updatedSteps.length > 0 && updatedSteps.every(s => s.completed);
    }
    const wasChecked = !!habit.completionHistory?.[dateStr];

    setAnimatingHabitId(null);
    setCelebratingHabitId(null);

    updateHabitSubSteps(habit.id, updatedSteps, dateStr);

    if (shouldComplete && !wasChecked) {
      setTimeout(() => {
        setAnimatingHabitId(habit.id);
      }, 20);
      try {
        soundEngine.playWaterDropNotification();
        haptics.complete();
      } catch {}
      setTimeout(() => {
        setCelebratingHabitId(habit.id);
        setCelebrationKey(prev => prev + 1);
      }, 280);
      setTimeout(() => setAnimatingHabitId(null), 450);
      setTimeout(() => setCelebratingHabitId(null), 1400);
    } else {
      haptics.toggle();
      try {
        soundEngine.playWaterDropNotification();
      } catch {}
    }
  }, [updateHabitSubSteps, soundEngine]);

  // All unique tags across current view habits (case-insensitive deduplicated)
  const allUniqueTags = useMemo(() => {
    const raw: string[] = [];
    (showArchivedHabits ? archivedHabits : activeHabits).forEach(h => {
      (h.tags || []).forEach(t => {
        if (t) raw.push(t);
      });
      if ((!h.tags || h.tags.length === 0) && h.category) {
        raw.push(h.category);
      }
    });
    return dedupeTagsCaseInsensitive(raw).sort((a, b) =>
      formatTagLabel(a).localeCompare(formatTagLabel(b))
    );
  }, [activeHabits, archivedHabits, showArchivedHabits]);

  // Filtered & Sorted habits
  const filteredHabits = useMemo(() => {
    let list = customHabits.filter(h => {
      if (selectedCategory === 'all') return true;
      const target = cleanTagName(selectedCategory).toLowerCase();
      const tagMatch = h.tags?.some(t => cleanTagName(t).toLowerCase() === target);
      const catMatch = h.category?.toLowerCase() === target;
      return tagMatch || catMatch;
    });
    if (habitSort === 'alphabetical') {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    } else if (habitSort === 'completion') {
      list = [...list].sort((a, b) => (b.currentStreak || 0) - (a.currentStreak || 0));
    } else if (habitSort === 'recent') {
      list = [...list].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    } else if (habitSort === 'custom') {
      list = [...list].sort((a, b) => (a.order || 0) - (b.order || 0));
    }
    return list;
  }, [customHabits, selectedCategory, habitSort]);

  // Group habits by Tag (case-insensitive canonical grouping)
  const habitsByTag = useMemo(() => {
    const groups: Record<string, Habit[]> = {};
    const canonicalByKey = new Map<string, string>();
    filteredHabits.forEach(h => {
      const rawTag =
        h.tags && h.tags.length > 0
          ? h.tags[0]
          : h.category || 'General';
      const cleaned = cleanTagName(rawTag) || 'General';
      const key = cleaned.toLowerCase();
      if (!canonicalByKey.has(key)) {
        canonicalByKey.set(key, formatTagLabel(cleaned));
      }
      const groupLabel = canonicalByKey.get(key)!;
      if (!groups[groupLabel]) groups[groupLabel] = [];
      groups[groupLabel].push(h);
    });
    return groups;
  }, [filteredHabits]);

  const tagGroupModels = useMemo(() => {
    const map = new Map<
      string,
      {
        scheduledHabits: Habit[];
        restingHabits: Habit[];
        groupCompletedCount: number;
        groupTotalCount: number;
        restBonusCompletedCount: number;
        isAllRestingGroup: boolean;
        groupProgressPct: number;
        soonestRestNext: ReturnType<typeof getNextScheduledDayInfo>;
      }
    >();
    const isDone = (h: Habit) => {
      const isSyncedWater =
        Boolean(h.syncHydration) &&
        (h.habitType === 'counter' || h.habitType === 'measurement');
      return Boolean(h.completionHistory?.[selectedDateStr]) || (isSyncedWater && currentTotalMl >= targetMl);
    };
    for (const [tagGroup, groupHabits] of Object.entries(habitsByTag)) {
      const scheduledHabits = showArchivedHabits
        ? groupHabits
        : groupHabits.filter(h => isHabitScheduledForDate(h, selectedDateStr));
      const restingHabits = showArchivedHabits
        ? []
        : groupHabits.filter(h => !isHabitScheduledForDate(h, selectedDateStr));
      const groupCompletedCount = scheduledHabits.filter(isDone).length;
      const groupTotalCount = scheduledHabits.length;
      const restBonusCompletedCount = restingHabits.filter(isDone).length;
      const isAllRestingGroup = !showArchivedHabits && groupTotalCount === 0 && restingHabits.length > 0;
      const groupProgressPct =
        groupTotalCount > 0 ? Math.round((groupCompletedCount / groupTotalCount) * 100) : 0;
      let soonestRestNext: ReturnType<typeof getNextScheduledDayInfo> = null;
      let minDays = 99;
      for (const h of restingHabits) {
        const next = getNextScheduledDayInfo(h, selectedDateStr);
        const days = next?.daysUntil ?? 99;
        if (days < minDays || (soonestRestNext === null && next !== null)) {
          minDays = days;
          soonestRestNext = next;
        }
      }
      map.set(tagGroup, {
        scheduledHabits,
        restingHabits,
        groupCompletedCount,
        groupTotalCount,
        restBonusCompletedCount,
        isAllRestingGroup,
        groupProgressPct,
        soonestRestNext,
      });
    }
    return map;
  }, [habitsByTag, showArchivedHabits, selectedDateStr, currentTotalMl, targetMl]);

  const { shouldAnimateItem: shouldStaggerGroup, getItemStaggerStyle: getGroupStaggerStyle } =
    useFirstRenderStagger(Object.keys(habitsByTag).length);

  // Today's completed habits calculation (counts scheduled habits for selected date so rest-day habits never block 100%)
  const { scheduledTodayHabits, completedTodayCount, totalHabitsCount, todayProgressPercent, activeStreaksCount } =
    useMemo(() => {
      const scheduled = activeHabits.filter(h => isHabitScheduledForDate(h, selectedDateStr));
      let completed = 0;
      for (const h of scheduled) {
        const isSyncedWater =
          Boolean(h.syncHydration) &&
          (h.habitType === 'counter' || h.habitType === 'measurement');
        if (Boolean(h.completionHistory?.[selectedDateStr]) || (isSyncedWater && currentTotalMl >= targetMl)) {
          completed += 1;
        }
      }
      const total = scheduled.length;
      let streaks = 0;
      for (const h of activeHabits) {
        if ((h.currentStreak || 0) > 0) streaks += 1;
      }
      return {
        scheduledTodayHabits: scheduled,
        completedTodayCount: completed,
        totalHabitsCount: total,
        todayProgressPercent: total > 0 ? Math.round((completed / total) * 100) : 0,
        activeStreaksCount: streaks,
      };
    }, [activeHabits, selectedDateStr, currentTotalMl, targetMl]);
  const { effectiveMode } = useUiMode();
  const { perfectDays, completionRatePct } = useMemo(
    () => computePerfectDaysAndRate(activeHabits, selectedDateStr, 30),
    [activeHabits, selectedDateStr]
  );

  // Ensure habit is visible if jumped to from Focus pill or page
  useEffect(() => {
    const handleJumpToHabit = (e: Event) => {
      const customEv = e as CustomEvent<{ habitId?: string; id?: string }>;
      const habitId = customEv.detail?.id || customEv.detail?.habitId;
      if (!habitId) return;
      if (selectedCategory !== 'all') {
        setSelectedCategory('all');
      }
    };
    window.addEventListener('jivanos-jump-to-habit', handleJumpToHabit);
    window.addEventListener('jivanos-jump-habit', handleJumpToHabit);
    return () => {
      window.removeEventListener('jivanos-jump-to-habit', handleJumpToHabit);
      window.removeEventListener('jivanos-jump-habit', handleJumpToHabit);
    };
  }, [selectedCategory]);

  const handleStartTimer = useCallback((habit: Habit) => {
    focusCtx?.openFocus('habit', habit.id, habit.name);
  }, [focusCtx?.openFocus]);

  const openAddModal = (presetTag?: string, presetColor?: string) => {
    setEditingHabit(null);
    const cleaned = presetTag ? cleanTagName(presetTag) : '';
    const isGeneral =
      !cleaned ||
      cleaned.toLowerCase() === 'general' ||
      cleaned.toLowerCase() === 'untagged';
    setAddModalDefaults({
      tags: !isGeneral ? [cleaned] : undefined,
      color: presetColor,
    });
    setShowAddModal(true);
  };

  const openEditModal = (habit: Habit) => {
    setAddModalDefaults({});
    setEditingHabit(habit);
    setShowAddModal(true);
  };

  const scrollToSection = (secId: string, tab: 'habits' | 'selfcare' | 'reports') => {
    setActiveTab(tab);
    haptics.toggle();
  };

  const handleSaveHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const parsedMins = habitType === 'timer' && timerMinutes ? parseInt(timerMinutes, 10) : undefined;

    if (editingHabit) {
      updateHabit({
        ...editingHabit,
        name: name.trim(),
        category,
        frequency,
        targetDaysPerWeek,
        habitType,
        timerMinutes: parsedMins,
        durationMinutes: parsedMins,
        unit: habitType === 'quit' || habitType === 'counter' ? unit : undefined,
        targetCount: habitType === 'quit' || habitType === 'counter' ? targetCount : undefined,
        icon,
        color,
        notes: notes.trim() || undefined,
        reminderTime: reminderTime.trim() || undefined,
        reminderType: reminderTime.trim() ? reminderType : undefined,
      });
    } else {
      addHabit({
        name: name.trim(),
        category,
        frequency,
        targetDaysPerWeek,
        habitType,
        timerMinutes: parsedMins,
        durationMinutes: parsedMins,
        unit: habitType === 'quit' || habitType === 'counter' ? unit : undefined,
        targetCount: habitType === 'quit' || habitType === 'counter' ? targetCount : undefined,
        counterValue: 0,
        icon,
        color,
        notes: notes.trim() || undefined,
        reminderTime: reminderTime.trim() || undefined,
        reminderType: reminderTime.trim() ? reminderType : undefined,
      });
    }

    setShowAddModal(false);
  };

  return (
    <div className="space-y-1.5 max-w-6xl mx-auto pb-8 w-full min-w-0 overflow-x-hidden">
      {/* Scrollable Compact Date Strip (Independent customization per Habits subpage) */}
      <ScrollableCompactDateStrip
        selectedDateStr={selectedDateStr}
        onSelectDate={setSelectedDateStr}
        storageKey={`habits_${activeTab}`}
        defaultFinish={activeTab === 'habits' ? 'dualtone' : 'clean'}
        defaultShape={
          activeTab === 'habits'
            ? 'clover'
            : activeTab === 'selfcare'
            ? 'scallop'
            : 'hexagon'
        }
        defaultTheme={
          activeTab === 'habits'
            ? 'sage'
            : activeTab === 'selfcare'
            ? 'rosewood'
            : 'cerulean'
        }
        className="my-0"
      />

      {/* Single Compact Material 4 Control Bar: Connected Segmented Sub-Tabs + Filter + Add */}
      <div
        data-m3-tonal-card="true"
        data-tonal-tone="neutral"
        className="p-1 rounded-[18px] flex items-center justify-between gap-1.5 w-full min-w-0 max-w-full relative z-30"
      >
        {/* Left: Material 4 Connected Segmented Sub-Tabs (Unified Habits + Routines) */}
        <div className="inline-flex items-center gap-[2px] p-0.5 rounded-full bg-slate-100/95 dark:bg-zinc-900 border border-slate-200/60 dark:border-zinc-800 overflow-x-auto no-scrollbar min-w-0">
          <button
            type="button"
            onClick={() => scrollToSection('habits', 'habits')}
            className={`py-1 px-2.5 sm:px-3 ${
              activeTab === 'habits' ? 'rounded-full' : 'rounded-l-full rounded-r-[6px]'
            } text-[11px] sm:text-xs font-bold transition-[background-color,color] duration-[160ms] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'habits'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span>Habits</span>
            <span className={`text-[10px] px-1 py-0.1 rounded-full font-mono ${
              activeTab === 'habits' ? 'bg-white/25 text-white' : 'bg-slate-200 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
            }`}>
              <CountUp value={completedTodayCount} />/<CountUp value={totalHabitsCount} />
            </span>
          </button>

          <button
            type="button"
            onClick={() => scrollToSection('selfcare', 'selfcare')}
            className={`py-1 px-2.5 sm:px-3 ${
              activeTab === 'selfcare' ? 'rounded-full' : 'rounded-[6px]'
            } text-[11px] sm:text-xs font-bold transition-[background-color,color] duration-[160ms] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'selfcare'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>Self-Care</span>
          </button>

          <button
            type="button"
            onClick={() => scrollToSection('reports', 'reports')}
            className={`py-1 px-2.5 sm:px-3 ${
              activeTab === 'reports' ? 'rounded-full' : 'rounded-r-full rounded-l-[6px]'
            } text-[11px] sm:text-xs font-bold transition-[background-color,color] duration-[160ms] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xs:inline">Reports</span>
          </button>
        </div>

        {/* Right: Archived Toggle, Filter Popover & Simple + Action */}
        <div className="flex items-center gap-1 shrink-0 relative">
          {activeTab === 'habits' && (
            <button
              type="button"
              onClick={() => {
                haptics.toggle();
                setShowArchivedHabits(prev => !prev);
                setSelectedCategory('all');
              }}
              className={`h-7 px-2 inline-flex items-center gap-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                showArchivedHabits
                  ? 'bg-slate-800 dark:bg-zinc-200 text-white dark:text-zinc-900 border-slate-800 dark:border-zinc-200 shadow-2xs'
                  : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200/80 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
              title={showArchivedHabits ? 'Back to Active' : 'View Archived'}
            >
              <Archive className="w-3.5 h-3.5 shrink-0" />
              <span className={showArchivedHabits ? 'inline' : 'hidden md:inline'}>Archived</span>
              {archivedHabits.length > 0 && (
                <span className="font-mono text-[10px] opacity-80">{archivedHabits.length}</span>
              )}
            </button>
          )}

          {activeTab === 'habits' && (
            <>
              {(selectedCategory !== 'all' || habitSort !== 'custom') && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setHabitSort('custom');
                  }}
                  className="text-[10px] font-bold text-rose-500 hover:underline px-1 cursor-pointer hidden sm:inline"
                >
                  Reset
                </button>
              )}
              <span ref={habitFilterAnchorRef} className="inline-flex shrink-0">
                <ToolbarIconButton
                  testId="toolbar-filter"
                  active={isHabitFilterOpen}
                  hasDot={selectedCategory !== 'all' || habitSort !== 'custom'}
                  label="Filter by Tag, Sort & Manage Tags"
                  icon={<Sliders className="w-4 h-4" />}
                  onClick={() => setIsHabitFilterOpen(prev => !prev)}
                />
              </span>

              <AnchoredPopover
                isOpen={isHabitFilterOpen}
                anchorRef={habitFilterAnchorRef}
                onClose={() => setIsHabitFilterOpen(false)}
                placement="bottom-end"
                path="popover:habit-filter"
                role="dialog"
                ariaLabel="Filter and sort habits"
                className="w-64 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xl p-3 space-y-3 text-xs"
              >
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                    Filter by Tag
                  </label>
                  <select
                    value={selectedCategory}
                    onChange={e => {
                      haptics.toggle();
                      setSelectedCategory(e.target.value);
                    }}
                    className="w-full h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-200 font-medium cursor-pointer focus:outline-hidden"
                  >
                    <option value="all">
                      All Tags ({showArchivedHabits ? archivedHabits.length : activeHabits.length})
                    </option>
                    {allUniqueTags.map(t => (
                      <option key={t} value={t}>
                        {formatTagLabel(t)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                    Sort Order
                  </label>
                  <select
                    value={habitSort}
                    onChange={e => {
                      haptics.toggle();
                      setHabitSort(e.target.value as any);
                    }}
                    className="w-full h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-200 font-medium cursor-pointer focus:outline-hidden"
                  >
                    <option value="custom">Default (Drag Order)</option>
                    <option value="alphabetical">Alphabetical (A-Z)</option>
                    <option value="completion">Highest Streak</option>
                    <option value="recent">Recently Added</option>
                  </select>
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsHabitFilterOpen(false);
                      setShowArchivedHabits(prev => !prev);
                      setSelectedCategory('all');
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-medium transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Archive className="w-3.5 h-3.5 text-slate-500" />
                      <span>{showArchivedHabits ? 'View Active Habits' : 'View Archived Habits'}</span>
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-500">
                      {showArchivedHabits ? activeHabits.length : archivedHabits.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsHabitFilterOpen(false);
                      openEntitiesModal('tags');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-medium transition cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Manage Tags Hub</span>
                  </button>
                </div>
              </AnchoredPopover>
            </>
          )}

          <AddIconButton
            onClick={() => openAddModal()}
            label="Add habit"
            variant="emerald"
            size="sm"
            id="btn-open-add-habit"
          />
        </div>
      </div>

      {/* SEGMENTED TAB CONTENT VIEWS (keep-alive MotionTabContent: 160ms fade + 8px slide, never remount) */}
      <MotionTabContent active={activeTab === 'habits'} direction="left" className="w-full min-w-0">
        <div id="section-habits" className="space-y-2 w-full min-w-0 max-w-full">
          {/* Compact Habits Today Summary Card (<=80px target on 390px phone) */}
          {!showArchivedHabits && totalHabitsCount === 0 && (
            <SoftCard
              tone="sage"
              padding="none"
              data-habits-summary="empty"
              className="px-[14px] py-[12px] rounded-[20px] flex items-center min-w-0"
            >
              <span className="text-xs font-semibold text-[var(--ui-muted)] truncate">
                No habits yet — tap + to add a habit
              </span>
            </SoftCard>
          )}
          {!showArchivedHabits && totalHabitsCount > 0 && (
            <SoftCard
              tone="sage"
              padding="none"
              data-habits-summary="compact"
              className="px-[14px] py-[12px] rounded-[20px] space-y-2 min-w-0"
            >
              {/* Row 1: 28px HH/TT + inline HABITS TODAY label | compact 12px chips */}
              <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap min-[340px]:flex-nowrap">
                <HeroNumber
                  label="Habits Today"
                  value={completedTodayCount}
                  suffix={`/${totalHabitsCount}`}
                  compact
                  inlineLabel
                  className="shrink-0"
                />
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap justify-end">
                  <StitchChip
                    tone="butter"
                    title="Days in the last 30 where every scheduled habit was completed"
                    ariaLabel={`${perfectDays} perfect days in last 30 days`}
                    className="!text-[12px] !min-h-[24px] !px-2 !py-0.5 whitespace-nowrap"
                  >
                    <span data-habit-stat="perfect-days" className="tabular-nums">
                      {perfectDays} perfect {perfectDays === 1 ? 'day' : 'days'}
                    </span>
                  </StitchChip>
                  <StitchChip
                    tone="lavender"
                    title="30-day completion rate across scheduled habits"
                    ariaLabel={`${completionRatePct}% 30-day completion rate`}
                    className="!text-[12px] !min-h-[24px] !px-2 !py-0.5 whitespace-nowrap"
                  >
                    <span data-habit-stat="completion-rate" className="tabular-nums">
                      {completionRatePct}% 30d
                    </span>
                  </StitchChip>
                </div>
              </div>

              {/* Row 2: 4px progress bar + compact status text */}
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  role="progressbar"
                  aria-valuenow={todayProgressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Scheduled habits completed today"
                  className="h-[4px] flex-1 min-w-0 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"
                >
                  <div
                    className="w-full h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
                    style={getProgressScaleStyle(todayProgressPercent, 'x')}
                  />
                </div>
                <span
                  data-habit-stat="today-sublabel"
                  className="text-[12px] font-semibold text-[var(--ui-muted)] whitespace-nowrap shrink-0 tabular-nums leading-none"
                >
                  {todayProgressPercent}% done · {activeStreaksCount} {activeStreaksCount === 1 ? 'streak' : 'streaks'}
                </span>
              </div>
            </SoftCard>
          )}

          {showArchivedHabits && (
            <SoftCard
              tone="default"
              padding="sm"
              className="px-3 py-1.5 rounded-[18px] flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0 text-[var(--ui-ink)] font-semibold">
                <Archive className="w-4 h-4 text-[var(--ui-muted)] shrink-0" />
                <span className="truncate">Viewing Archived Habits · {archivedHabits.length}</span>
              </div>
            </SoftCard>
          )}

          {/* Each Tag Group renders inside its own dedicated Card containing its linked habits */}
          <div className="space-y-1.5 w-full min-w-0">
            {filteredHabits.length === 0 ? (
              <SoftCard
                tone="cream"
                padding="lg"
                className="col-span-full text-center rounded-[24px] space-y-3"
              >
                <div className="w-12 h-12 rounded-2xl bg-[var(--ui-surface)] border border-dashed border-[var(--ui-stitch-border)] text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
                  {showArchivedHabits ? <Archive className="w-6 h-6 text-[var(--ui-muted)]" /> : <Flame className="w-6 h-6" />}
                </div>
                <div className="space-y-1">
                  <h4 className="font-extrabold text-sm text-[var(--ui-ink)]">
                    {showArchivedHabits ? 'No archived habits' : 'No habits yet'}
                  </h4>
                  <p className="text-xs text-[var(--ui-muted)] max-w-xs mx-auto leading-relaxed">
                    {showArchivedHabits
                      ? 'Habits you archive will appear here so you can restore them anytime.'
                      : 'Tap + to add your first daily habit and build steady momentum.'}
                  </p>
                </div>
                {showArchivedHabits && (
                  <div className="pt-1 flex justify-center">
                    <StitchButton
                      variant="secondary"
                      onClick={() => {
                        setShowArchivedHabits(false);
                        setSelectedCategory('all');
                      }}
                    >
                      <span>View Active Habits</span>
                    </StitchButton>
                  </div>
                )}
              </SoftCard>
            ) : (
              (() => {
                const tagEntries = Object.entries(habitsByTag);
                const renderTagGroupCard = ([tagGroup]: [string, Habit[]], groupIdx: number) => {
                  const tagColor = getTagColor(tagGroup, tags);
                  const tagTitle = formatTagLabel(tagGroup);
                  const isTagCollapsed = Boolean(collapsedTagGroups[tagGroup]);
                  const isRestExpanded = Boolean(expandedRestGroups[tagGroup]);
                  const model = tagGroupModels.get(tagGroup);
                  const scheduledHabits = model?.scheduledHabits || [];
                  const restingHabits = model?.restingHabits || [];
                  const groupCompletedCount = model?.groupCompletedCount || 0;
                  const groupTotalCount = model?.groupTotalCount || 0;
                  const restBonusCompletedCount = model?.restBonusCompletedCount || 0;
                  const isAllRestingGroup = model?.isAllRestingGroup || false;
                  const groupProgressPct = model?.groupProgressPct || 0;
                  const soonestRestNext = model?.soonestRestNext || null;

                const isHabitDoneToday = (h: Habit) => {
                  const isSyncedWater =
                    Boolean(h.syncHydration) &&
                    (h.habitType === 'counter' || h.habitType === 'measurement');
                  return (
                    Boolean(h.completionHistory?.[selectedDateStr]) ||
                    (isSyncedWater && currentTotalMl >= targetMl)
                  );
                };


                const renderHabitCard = (
                  habit: Habit,
                  habitIdx: number,
                  totalInList: number,
                  isRestShelfCard = false
                ) => {
                  const isSyncedWaterHabit =
                    Boolean(habit.syncHydration) &&
                    (habit.habitType === 'counter' || habit.habitType === 'measurement');
                  const isSessionActiveOnThis = Boolean(
                    focusCtx &&
                      focusCtx.session.itemType === 'habit' &&
                      focusCtx.session.itemId === habit.id &&
                      focusCtx.session.status !== 'idle'
                  );
                  const isRunningInPiP = isSessionActiveOnThis;
                  return (
                    <HabitCardItem
                      key={habit.id}
                      habit={habit}
                      habitIdx={habitIdx}
                      groupIdx={groupIdx}
                      totalInList={totalInList}
                      isRestShelfCard={isRestShelfCard}
                      selectedDateStr={selectedDateStr}
                      weekDays={weekDays}
                      isDarkMode={isDarkMode}
                      canDrag={habitSort === 'custom' && !isRestShelfCard}
                      isCheckedToday={isHabitDoneToday(habit)}
                      isSubStepsExpanded={expandedSubStepHabitId === habit.id}
                      isAnimating={animatingHabitId === habit.id}
                      isCelebrating={celebratingHabitId === habit.id}
                      celebrationKey={celebratingHabitId === habit.id ? celebrationKey : 0}
                      isRunningInPiP={isRunningInPiP}
                      isSessionActiveOnThis={isSessionActiveOnThis}
                      sessionIsRunning={
                        isSessionActiveOnThis && focusCtx
                          ? focusCtx.session.status === 'running'
                          : false
                      }
                      sessionTimeRemaining={
                        isSessionActiveOnThis && focusCtx
                          ? focusCtx.session.remainingSec
                          : 0
                      }
                      hydrationTotalMl={isSyncedWaterHabit ? currentTotalMl : 0}
                      hydrationTargetMl={isSyncedWaterHabit ? targetMl : 0}
                      hydrationPreferredUnit={isSyncedWaterHabit ? (hydration?.preferredUnit || 'ml') : 'ml'}
                      rowPerfClass={filteredHabits.length > 150 ? 'cv-list-card' : ''}
                      defaultFocusMinutes={defaultFocusMinutes}
                      uiMode={effectiveMode}
                      onSelectDetail={setSelectedDetailHabit}
                      onToggleHabitDay={handleToggleHabitWithAnimation}
                      onToggleExpandSubSteps={handleToggleExpandSubSteps}
                      onReorderHabits={handleReorderHabits}
                      onToggleArchiveHabit={handleToggleArchiveHabit}
                      onDeleteHabit={deleteHabit}
                      onPauseSession={handlePauseFocusSession}
                      onResumeSession={handleResumeFocusSession}
                      onStartTimer={handleStartTimer}
                      onAddWater={addWater}
                      onUpdateHabitCounter={updateHabitCounter}
                      onToggleSubStep={handleToggleSubStep}
                    />
                  );
                };

                return (
                <div
                  key={tagGroup}
                  data-m3-tonal-card="true"
                  data-tonal-tone="subcard"
                  style={{
                    ...(shouldStaggerGroup(groupIdx) ? getGroupStaggerStyle(groupIdx) : undefined),
                    backgroundColor: isDarkMode ? '#121620' : '#ffffff',
                    borderWidth: '1.25px',
                    borderStyle: 'solid',
                    borderColor: `${tagColor}${isDarkMode ? '75' : '66'}`,
                  }}
                  className={`rounded-[18px] w-full min-w-0 overflow-visible ${shouldStaggerGroup(groupIdx) ? 'animate-first-stagger' : ''}`}
                >
                  {/* Full-Bleed Single-Row Tag-Tinted Header Banner */}
                  <div
                    style={{
                      backgroundColor: `${tagColor}${isDarkMode ? '24' : '1b'}`,
                      borderBottom: isTagCollapsed
                        ? 'none'
                        : `1px solid ${tagColor}${isDarkMode ? '33' : '26'}`,
                    }}
                    className={`flex items-center px-2.5 sm:px-3 py-1.5 min-w-0 transition-colors ${
                      isTagCollapsed ? 'rounded-[17px]' : 'rounded-t-[17px]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTagGroupCollapse(tagGroup)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      title={isTagCollapsed ? `Expand ${tagTitle}` : `Collapse ${tagTitle}`}
                    >
                      <PetalShapeBadge
                        shape="flower"
                        sizeClass="w-5.5 h-5.5"
                        fillColor={isDarkMode ? `${tagColor}33` : '#ffffffdd'}
                        strokeColor={`${tagColor}${isDarkMode ? '88' : '70'}`}
                      >
                        <Tag className="w-2.5 h-2.5 fill-current/20" style={{ color: tagColor }} strokeWidth={2.4} />
                      </PetalShapeBadge>

                      <h4 className="font-extrabold text-slate-900 dark:text-white text-[13px] sm:text-[13.5px] tracking-tight truncate leading-tight shrink-0 max-w-[46%]">
                        {tagTitle}
                      </h4>

                      {isAllRestingGroup ? (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-[1px] rounded-full bg-white/85 dark:bg-zinc-900/75 text-slate-600 dark:text-zinc-300 shrink-0 leading-tight">
                          <Moon className="w-2.5 h-2.5" />
                          <span>Rest</span>
                        </span>
                      ) : (
                        <>
                          <span
                            className="text-[10px] font-extrabold px-1.5 py-[1px] rounded-full tabular-nums shrink-0 leading-tight bg-white/85 dark:bg-zinc-900/75"
                            style={{ color: tagColor }}
                          >
                            {groupCompletedCount}/{groupTotalCount}
                          </span>

                          <div className="flex-1 min-w-[56px] max-w-[180px] h-1.5 rounded-full bg-white/80 dark:bg-black/35 overflow-hidden">
                            <div
                              className="w-full h-full rounded-full"
                              style={{ ...getProgressScaleStyle(groupProgressPct, 'x'), backgroundColor: tagColor }}
                            />
                          </div>
                        </>
                      )}
                    </button>
                  </div>

                  <SmoothCollapse isOpen={!isTagCollapsed} eager={true}>
                    <div className="p-1.5 sm:p-2 space-y-1.5 w-full min-w-0">
                      {/* Scheduled Today Habits — Single-column Material 3 Expressive connected stack */}
                      {scheduledHabits.length > 0 && (
                        <div className="flex flex-col gap-[3px] w-full min-w-0">
                          {scheduledHabits.map((habit, habitIdx) =>
                            renderHabitCard(habit, habitIdx, scheduledHabits.length, false)
                          )}
                        </div>
                      )}

                      {/* Option A Enhanced: Compact Collapsible Rest Shelf for Off-Day Habits */}
                      {restingHabits.length > 0 && (
                        <div className="relative w-full min-w-0 overflow-visible space-y-1.5">
                          {scheduledHabits.length > 0 && <DashedDivider />}
                          <button
                            type="button"
                            onClick={() => toggleRestGroupExpand(tagGroup)}
                            style={{
                              borderColor: `${tagColor}${isDarkMode ? '60' : '55'}`,
                            }}
                            className={`relative z-10 w-full rounded-[14px] px-2.5 py-1.5 flex items-center justify-between gap-2 transition-[transform,background-color,border-color] duration-150 cursor-pointer border border-dashed ${
                              isRestExpanded
                                ? 'bg-white dark:bg-[#161a24]'
                                : 'bg-white dark:bg-[#161a24] hover:bg-slate-50 dark:hover:bg-zinc-900'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {/* Overlapping Mini Habit Icon Stack */}
                              <div className="flex items-center -space-x-1.5 shrink-0">
                                {restingHabits.slice(0, 3).map(rh => {
                                  const rhColor = rh.accentColor || rh.color || tagColor;
                                  return (
                                    <span
                                      key={rh.id}
                                      className="w-5 h-5 rounded-full flex items-center justify-center ring-[1.5px] ring-white dark:ring-zinc-900 shadow-2xs"
                                      style={{
                                        backgroundColor: `${rhColor}${isDarkMode ? '30' : '20'}`,
                                        color: rhColor,
                                      }}
                                    >
                                      <IconRenderer icon={rh.icon} className="w-2.5 h-2.5" fallback="🎯" />
                                    </span>
                                  );
                                })}
                              </div>

                              <div className="flex items-center gap-1.5 min-w-0 flex-1 text-left">
                                <Moon className="w-3 h-3 text-indigo-500 dark:text-indigo-400 shrink-0" />
                                <span className="text-[11px] font-bold text-slate-700 dark:text-zinc-200 shrink-0">
                                  Resting
                                </span>
                                <span className="text-[10px] font-extrabold px-1.5 py-[0.5px] rounded-full bg-white/90 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 tabular-nums shrink-0 border border-slate-200/80 dark:border-zinc-700/80">
                                  {restingHabits.length}
                                </span>
                                <span className="text-[10.5px] font-medium text-slate-500 dark:text-zinc-400 truncate min-w-0">
                                  {restingHabits.length === 1
                                    ? `${restingHabits[0].name}${soonestRestNext ? ` · ${soonestRestNext.compactLabel}` : ''}`
                                    : soonestRestNext
                                    ? soonestRestNext.compactLabel
                                    : restingHabits.map(h => h.name).join(', ')}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {restBonusCompletedCount > 0 && (
                                <span className="text-[9.5px] font-extrabold px-1.5 py-[1px] rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                                  +{restBonusCompletedCount} Bonus
                                </span>
                              )}
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                                  isRestExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </div>
                          </button>

                          <SmoothCollapse isOpen={isRestExpanded} className="relative z-30">
                            <div className="pt-1.5 flex flex-col gap-[3px] w-full min-w-0 overflow-visible">
                              {restingHabits.map((habit, habitIdx) =>
                                renderHabitCard(habit, habitIdx, restingHabits.length, true)
                              )}
                            </div>
                          </SmoothCollapse>
                        </div>
                      )}
                    </div>
                  </SmoothCollapse>
                </div>
                  );
                };

                if (isDesktopMd && tagEntries.length > 1) {
                  const [leftCol, rightCol] = distributeIntoTwoColumns(
                    tagEntries,
                    ([, hs]) => hs.length + 1
                  );
                  return (
                    <div className="grid grid-cols-2 gap-2.5 items-start w-full min-w-0">
                      <div className="space-y-2.5 min-w-0">
                        {leftCol.map((entry, idx) => renderTagGroupCard(entry, idx * 2))}
                      </div>
                      <div className="space-y-2.5 min-w-0">
                        {rightCol.map((entry, idx) => renderTagGroupCard(entry, idx * 2 + 1))}
                      </div>
                    </div>
                  );
                }

                return tagEntries.map((entry, idx) => renderTagGroupCard(entry, idx));
              })()
              )}
            </div>

            {!showArchivedHabits && (
              <div data-testid="habits-health-pack-slot" className="min-h-[260px] w-full min-w-0 pt-1">
                <Suspense fallback={<HealthPackPlaceholder />}>
                  <WaterCheckinSection selectedDateStr={selectedDateStr} />
                </Suspense>
              </div>
            )}
          </div>
      </MotionTabContent>

      {/* Self-Care Tab Section (mount on first visit, keep-alive thereafter) */}
      <MotionTabContent active={activeTab === 'selfcare'} direction="right" className="w-full min-w-0">
        {(visitedSubTabs.selfcare || activeTab === 'selfcare') && (
          <div id="section-selfcare" data-m3-tonal-card="true" data-tonal-tone="neutral" className="rounded-[22px] p-3 sm:p-4 space-y-2.5">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-zinc-100 pb-2 border-b border-slate-200/70 dark:border-zinc-800 flex items-center gap-2">
              💚 Wellness & Daily Self-Care
            </h3>
            <HabitsSelfCareSection />
          </div>
        )}
      </MotionTabContent>

      {/* Reports Tab Section (mount on first visit, keep-alive thereafter) */}
      <MotionTabContent active={activeTab === 'reports'} direction="right" className="w-full min-w-0">
        {(visitedSubTabs.reports || activeTab === 'reports') && (
          <div id="section-reports" data-m3-tonal-card="true" data-tonal-tone="neutral" className="rounded-[22px] p-3 sm:p-4 space-y-2.5">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-zinc-100 pb-2 border-b border-slate-200/70 dark:border-zinc-800 flex items-center gap-2">
              📊 Reports & Progress Analytics
            </h3>
            <HabitsReportSection habits={activeHabits} />
          </div>
        )}
      </MotionTabContent>

      {/* Add / Edit Habit Modal (kept mounted so AnimatePresence animates closed) */}
      <HabitFormModal
        isOpen={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          setEditingHabit(null);
          setAddModalDefaults({});
        }}
        habitToEdit={editingHabit}
        defaultTags={addModalDefaults.tags}
        defaultColor={addModalDefaults.color}
      />

      {/* Habit Detailed View Modal (Pixel Habit Tracker Style) */}
      {selectedDetailHabit && (
        <HabitDetailModal
          key={selectedDetailHabit.id}
          habit={selectedDetailHabit}
          onClose={() => setSelectedDetailHabit(null)}
          onEdit={(h) => {
            setSelectedDetailHabit(null);
            openEditModal(h);
          }}
        />
      )}

      {/* Archive Habit Confirmation Modal */}
      <ArchiveConfirmModal
        isOpen={Boolean(pendingArchiveHabit)}
        itemName={pendingArchiveHabit?.name}
        itemType="Habit"
        onConfirm={() => {
          if (pendingArchiveHabit) {
            executeToggleArchiveHabit(pendingArchiveHabit);
            setPendingArchiveHabit(null);
          }
        }}
        onCancel={() => setPendingArchiveHabit(null)}
      />
    </div>
  );
});
