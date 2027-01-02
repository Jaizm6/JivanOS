import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, useDeferredValue, Suspense, lazy } from 'react';
import {
  consumePendingDeepLink,
  DEEP_LINK_EVENT,
  DeepLinkEventDetail,
  scrollAndHighlightElement,
} from '../../utils/notificationDeepLink';
import {
  CheckSquare,
  Plus,
  Play,
  Check,
  Calendar,
  Flag,
  Trash2,
  ListTodo,
  Tag,
  Clock,
  RotateCw,
  Repeat,
  RefreshCw,
  RotateCcw,
  Pause,
  Timer,
  X,
  ChevronDown,
  ChevronRight,
  Filter,
  Columns3,
  Grid2X2,
  List,
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Equal,
  Flame,
  Sparkles,
  BarChart3,
  Edit2,
  Sliders,
  Target,
  Star,
  Bell,
  MapPin,
  Folder,
  FolderPlus,
  Layers,
  Sparkle,
  LayoutList,
  AlignJustify,
  Search,
  Download,
  Upload,
  Database,
  FileText,
  MessageSquare,
  Pencil,
  Workflow,
  CloudOff,
  Archive,
  ArchiveRestore,
  Sun,
  CalendarDays,
  CalendarClock,
} from 'lucide-react';
import { shallowEqual, useAppActions, useAppSelector } from '../../context/AppContext';
import { makeFocusItemKey, useFocusSession } from '../../context/FocusSessionContext';
import { Priority, TaskItem, TaskStatus, EisenhowerQuadrant, DEFAULT_TASK_CATEGORIES, TaskCategory, ScheduleItem } from '../../types';
import { compareTasksByDoPlanPassSkip, compareTasksWithRank, sortTasksByDoPlanPassSkip, getQuadrantLabel } from '../../utils/taskSorter';
import { matchesTaskSearch } from '../../utils/taskSearch';
import { buildEventClashesByDate } from '../../utils/eventClash';
import { MAX_RENDERED_SEARCH_ROWS, sharedTaskIndex } from '../../data/derivedIndex';
import { recordDevRender, recordDevSearchMs } from '../../utils/devPerfMetrics';
import { ListWindowSentinel } from '../common/ListWindowSentinel';
import { SmoothCollapse, getPetalPosition } from '../common/PetalExpressive';
import { AnchoredPopover } from '../common/AnchoredPopover';
import {
  MOTION_KIT_TOKENS,
  finishClosing,
  getEffectiveAnimationMode,
  isSlowMo3xEnabled,
  markExitStarted,
  notifyDiagnosticAnimFinish,
  notifyDiagnosticAnimStart,
  registerClosing,
  scaleCardDuration,
} from '../../ui/motion';
import {
  InteractiveTagButton,
  InlineTagMeta,
  cleanTagName,
  formatTagLabel,
  hasTagCaseInsensitive,
} from '../common/TagVisuals';
import { OverdueIcon } from '../common/OverdueIcon';
import { useTaskDragAndDrop, TouchDragGhost } from '../../hooks/useTaskDragAndDrop';
import { formatOSDate, formatLocalDate } from '../../utils/date';
import { getEisenhowerMeta } from '../../utils/eisenhower';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import { ScrollableCompactDateStrip } from '../common/ScrollableCompactDateStrip';
import { isScheduleItemOnDate } from '../../utils/scheduleRecurrence';
import {
  computeMixedVisibleOrderMap,
  reorderScheduleItemsDescending,
  reorderTasksDescending,
} from '../../utils/taskReorder';

import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { prefetchChunk, tabImporters } from '../../utils/tabPrefetch';
import { CheckmarkCelebration, AnimatedCheckIcon } from '../common/CheckmarkCelebration';
import { ArchiveConfirmModal } from '../common/ArchiveConfirmModal';
import { TaskListRow, ScheduleEventListRow } from './TaskListRows';
import {
  AddIconButton,
  FilterChip,
  HeroNumber,
  StitchChip,
  SoftCard,
  DashedDivider,
  StitchButton,
  ToolbarIconButton,
} from '../../ui';
import { useUiMode } from '../../ui/uiMode';

const TaskReportSection = lazyWithRetry(() => import('./TaskReportSection').then(m => ({ default: m.TaskReportSection })));
const TaskFormModal = lazyWithRetry(() => import('./TaskFormModal').then(m => ({ default: m.TaskFormModal })));
const PlannerPage = lazyWithRetry(() => import('../planner/PlannerPage').then(m => ({ default: m.PlannerPage })));
const ActivityManager = lazyWithRetry(() => import('../common/ActivityManager').then(m => ({ default: m.ActivityManager })));
const TaskDetailModal = lazyWithRetry(() => import('./TaskDetailModal').then(m => ({ default: m.TaskDetailModal })));
const EisenhowerGoogleBoard = lazyWithRetry(tabImporters.eisenhower);
const QuickAddBatchModal = lazyWithRetry(() => import('./QuickAddBatchModal').then(m => ({ default: m.QuickAddBatchModal })));
const TaskExportImportModal = lazyWithRetry(() => import('./TaskExportImportModal').then(m => ({ default: m.TaskExportImportModal })));
const TaskConflictModal = lazyWithRetry(() => import('./TaskConflictModal').then(m => ({ default: m.TaskConflictModal })));
import { AnimatedStreakBadge } from '../common/AnimatedStreakBadge';
import {
  getFontInlineStyle,
  getFontSizeClass,
  getFontTypeClass,
  isWhiteColor,
  isBlackColor,
  getSafeFontColor,
} from '../../utils/activityStyles';
import { PriorityIcon } from '../common/PriorityIcon';
import { SubtaskBranchIcon } from '../common/SubtaskBranchIcon';
import { haptics } from '../../utils/haptics';
import { useFirstRenderStagger } from '../../utils/motion';

export const EisenhowerIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-label="Eisenhower Matrix"
  >
    <rect x="3" y="3" width="18" height="18" rx="2.5" strokeWidth="2" />
    <line x1="12" y1="3" x2="12" y2="21" strokeWidth="1.75" />
    <line x1="3" y1="12" x2="21" y2="12" strokeWidth="1.75" />
    <rect x="4.5" y="4.5" width="6" height="6" rx="1" fill="currentColor" fillOpacity="0.4" />
    <circle cx="16.5" cy="7.5" r="1.2" fill="currentColor" fillOpacity="0.7" />
    <circle cx="7.5" cy="16.5" r="1.2" fill="currentColor" fillOpacity="0.7" />
    <circle cx="16.5" cy="16.5" r="1.2" fill="currentColor" fillOpacity="0.3" />
  </svg>
);

export const WalkingTaskTitle: React.FC<{
  title: string;
  isVisuallyDone: boolean;
  fontInlineStyle?: React.CSSProperties;
  fontSizeClass?: string;
  fontTypeClass?: string;
  fontColor?: string;
  isTaskRunningInPiP?: boolean;
}> = React.memo(({
  title,
  isVisuallyDone,
  fontInlineStyle,
  fontSizeClass = 'text-[13.8px] sm:text-[14.8px]',
  fontTypeClass = '',
  fontColor,
  isTaskRunningInPiP,
}) => {
  return (
    <div
      className="flex-1 min-w-0 overflow-hidden relative select-none group antialiased"
      title={title}
    >
      <div className="flex items-center min-w-0">
        <span
          className={`${fontSizeClass} ${fontTypeClass} font-semibold truncate transition-colors antialiased ${
            isVisuallyDone
              ? 'line-through text-slate-400 dark:text-slate-500 opacity-75'
              : fontColor ? '' : 'text-slate-900 dark:text-white'
          }`}
          style={fontInlineStyle}
        >
          {title}
        </span>
        {isTaskRunningInPiP && (
          <span className="ml-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.2 rounded-full shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping inline-block" />
            PiP Active
          </span>
        )}
      </div>
    </div>
  );
});

const RowLeaveCollapse: React.FC<{
  entryId: string;
  isLeaving: boolean;
  onLeaveDone: (id: string) => void;
  children: React.ReactNode;
}> = React.memo(({ entryId, isLeaving, onLeaveDone, children }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const onLeaveDoneRef = useRef(onLeaveDone);
  onLeaveDoneRef.current = onLeaveDone;

  useLayoutEffect(() => {
    if (!isLeaving) return undefined;
    const root = rootRef.current;
    const inner = innerRef.current;
    if (!root || !inner) return undefined;

    const mode = getEffectiveAnimationMode();
    if (mode === 'off') {
      onLeaveDoneRef.current(entryId);
      return undefined;
    }

    const dur =
      mode === 'reduced'
        ? isSlowMo3xEnabled()
          ? Math.round(MOTION_KIT_TOKENS.reducedFade * 3)
          : MOTION_KIT_TOKENS.reducedFade
        : scaleCardDuration(MOTION_KIT_TOKENS.cardCollapse);
    const easing = MOTION_KIT_TOKENS.cardEasing;
    const fadeDur = Math.max(1, Math.round(dur * 0.55));
    const closeId = `row:${entryId}`;

    markExitStarted(root);
    const startHeight = inner.getBoundingClientRect?.().height || root.getBoundingClientRect?.().height || 0;
    registerClosing(closeId, dur, 'row:complete-leave');

    root.style.gridTemplateRows = '1fr';
    inner.style.opacity = '1';
    void root.offsetHeight;

    root.style.willChange = 'grid-template-rows';
    root.style.overflowAnchor = 'none';
    root.style.transition = `grid-template-rows ${dur}ms ${easing}`;
    root.style.gridTemplateRows = '0fr';

    inner.style.willChange = 'opacity';
    inner.style.transition = `opacity ${fadeDur}ms ${easing} 0ms`;
    inner.style.opacity = '0';

    const diagId = notifyDiagnosticAnimStart(
      'row:complete-leave',
      'close',
      inner,
      null,
      MOTION_KIT_TOKENS.cardCollapse,
      dur,
      easing,
      'grid',
      undefined,
      startHeight
    );

    let settled = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      root.removeEventListener('transitionend', onEnd);
      root.removeEventListener('transitioncancel', onCancel);
      notifyDiagnosticAnimFinish(diagId, inner, false);
      finishClosing(closeId);
      onLeaveDoneRef.current(entryId);
    };
    const onEnd = (e: Event) => {
      if (e.target !== root) return;
      const prop = (e as TransitionEvent).propertyName;
      if (prop && prop !== 'grid-template-rows') return;
      finish();
    };
    const onCancel = (e: Event) => {
      if (e.target !== root) return;
      finish();
    };
    root.addEventListener('transitionend', onEnd);
    root.addEventListener('transitioncancel', onCancel);
    fallbackTimer = setTimeout(finish, dur + 100);

    return () => {
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      root.removeEventListener('transitionend', onEnd);
      root.removeEventListener('transitioncancel', onCancel);
      finishClosing(closeId);
    };
  }, [entryId, isLeaving]);

  if (!isLeaving) {
    return <>{children}</>;
  }

  return (
    <div
      ref={rootRef}
      data-smooth-collapse="true"
      data-row-leaving="true"
      aria-hidden="true"
      inert={true}
      className="grid grid-cols-[minmax(0,1fr)] w-full min-w-0 overflow-anchor-none pointer-events-none"
    >
      <div
        ref={innerRef}
        style={{ overflow: 'hidden', minHeight: 0, contain: 'layout paint style' }}
        className="w-full min-w-0 self-start"
      >
        {children}
      </div>
    </div>
  );
});
RowLeaveCollapse.displayName = 'RowLeaveCollapse';

export const TaskManager: React.FC<{ initialViewMode?: 'list' | 'events' | 'kanban' | 'matrix' | 'reports' }> = React.memo(({
  initialViewMode = 'list',
}) => {
  const {
    tasks,
    listGroups,
    todoLists,
    selectedListId,
    scheduleItems,
    selectedDate,
    projects,
    goals,
    tags,
    workflowStages,
    isOnline,
    offlinePendingQueue,
    joplinSyncSettings,
    theme,
  } = useAppSelector(
    s => ({
      tasks: s.tasks,
      listGroups: s.listGroups,
      todoLists: s.todoLists,
      selectedListId: s.selectedListId,
      scheduleItems: s.scheduleItems,
      selectedDate: s.selectedDate,
      projects: s.projects,
      goals: s.goals,
      tags: s.tags,
      workflowStages: s.workflowStages,
      isOnline: s.isOnline,
      offlinePendingQueue: s.offlinePendingQueue,
      joplinSyncSettings: s.joplinSyncSettings,
      theme: s.theme,
    }),
    shallowEqual
  );
  const {
    setTasks,
    setSelectedListId,
    addTask,
    batchAddTasks,
    updateTask,
    deleteTask,
    toggleTask,
    toggleStarTask,
    toggleSubtask,
    setTaskStatus,
    setTaskQuadrant,
    setScheduleItems,
    toggleScheduleItem,
    updateScheduleItem,
    deleteScheduleItem,
    incrementTaskPomodoro,
    decrementTaskPomodoro,
    addProject,
    setActiveTab,
    soundEngine,
    openEntitiesModal,
    pushNotification,
    retryOfflineQueue,
  } = useAppActions();
  const isDarkMode = theme === 'dark';
  const { effectiveMode } = useUiMode();
  const focus = useFocusSession();

  const [viewMode, setViewModeState] = useState<'list' | 'events' | 'kanban' | 'matrix' | 'reports'>(initialViewMode);
  const scrollByViewModeRef = useRef<Record<string, number>>({});
  const setViewMode = useCallback((nextMode: 'list' | 'events' | 'kanban' | 'matrix' | 'reports') => {
    setViewModeState(prev => {
      if (prev === nextMode) return prev;
      if (typeof window !== 'undefined') {
        scrollByViewModeRef.current[prev] = window.scrollY || 0;
      }
      return nextMode;
    });
  }, []);
  useEffect(() => {
    setViewModeState(initialViewMode);
  }, [initialViewMode]);
  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: scrollByViewModeRef.current[viewMode] || 0, behavior: 'auto' });
      } catch {
        // Ignore jsdom scrollTo errors
      }
    }
  }, [viewMode]);
  const { shouldAnimateItem: shouldStaggerTask, getItemStaggerStyle: getTaskStaggerStyle } =
    useFirstRenderStagger(tasks.length);
  const [isFilterPopoverOpen, setIsFilterPopoverOpen] = useState(false);
  const taskFilterAnchorRef = useRef<HTMLSpanElement | null>(null);
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [animatingTaskId, setAnimatingTaskId] = useState<string | null>(null);
  const [celebratingTaskId, setCelebratingTaskId] = useState<string | null>(null);
  const [taskCelebrationKey, setTaskCelebrationKey] = useState<number>(0);
  const [completingTaskIds, setCompletingTaskIds] = useState<Set<string>>(new Set());
  const [fadingTaskIds, setFadingTaskIds] = useState<Set<string>>(new Set());
  const [leavingTaskIds, setLeavingTaskIds] = useState<Set<string>>(new Set());
  const [completingScheduleIds, setCompletingScheduleIds] = useState<Set<string>>(new Set());
  const [fadingScheduleIds, setFadingScheduleIds] = useState<Set<string>>(new Set());
  const [leavingScheduleIds, setLeavingScheduleIds] = useState<Set<string>>(new Set());
  const activeAnimTimeoutsRef = useRef<Record<string, NodeJS.Timeout[]>>({});
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const scheduleItemsRef = useRef(scheduleItems);
  scheduleItemsRef.current = scheduleItems;
  const completingTaskIdsRef = useRef(completingTaskIds);
  completingTaskIdsRef.current = completingTaskIds;
  const completingScheduleIdsRef = useRef(completingScheduleIds);
  completingScheduleIdsRef.current = completingScheduleIds;
  const goalsRef = useRef(goals);
  goalsRef.current = goals;
  const filterRef = useRef<'all' | 'today' | 'overdue' | 'upcoming' | 'completed' | 'date' | 'archived'>('today');

  // Cleanup timeouts on unmount
  useEffect(() => {
    return () => {
      Object.values(activeAnimTimeoutsRef.current).forEach((timeouts: NodeJS.Timeout[]) => {
        timeouts.forEach(t => clearTimeout(t));
      });
    };
  }, []);

  const handleTaskLeaveDone = useCallback((taskId: string) => {
    setCompletingTaskIds(prev => {
      if (!prev.has(taskId)) return prev;
      const next = new Set(prev);
      next.delete(taskId);
      return next;
    });
    setLeavingTaskIds(prev => {
      if (!prev.has(taskId)) return prev;
      const next = new Set(prev);
      next.delete(taskId);
      return next;
    });
  }, []);

  const handleScheduleLeaveDone = useCallback((schedId: string) => {
    setCompletingScheduleIds(prev => {
      if (!prev.has(schedId)) return prev;
      const next = new Set(prev);
      next.delete(schedId);
      return next;
    });
    setLeavingScheduleIds(prev => {
      if (!prev.has(schedId)) return prev;
      const next = new Set(prev);
      next.delete(schedId);
      return next;
    });
  }, []);

  const handleToggleTaskWithAnim = useCallback((taskId: string) => {
    const task = tasksRef.current.find(t => t.id === taskId);
    if (!task) return;
    const wasCompleted = task.completed || task.status === 'done';

    // If unchecking an already completed task
    if (wasCompleted) {
      if (activeAnimTimeoutsRef.current[taskId]) {
        activeAnimTimeoutsRef.current[taskId].forEach(t => clearTimeout(t));
        delete activeAnimTimeoutsRef.current[taskId];
      }
      setCompletingTaskIds(prev => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
      setFadingTaskIds(prev => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
      setLeavingTaskIds(prev => {
        if (!prev.has(taskId)) return prev;
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
      setAnimatingTaskId(prev => (prev === taskId ? null : prev));
      setCelebratingTaskId(prev => (prev === taskId ? null : prev));
      toggleTask(taskId);
      haptics.toggle();
      return;
    }

    // Commit completion immediately on tap so task counts & UndoSnackbar update immediately
    if (activeAnimTimeoutsRef.current[taskId]) {
      activeAnimTimeoutsRef.current[taskId].forEach(t => clearTimeout(t));
      delete activeAnimTimeoutsRef.current[taskId];
    }

    toggleTask(taskId, { skipSound: true });

    const willLeaveFilteredList =
      viewMode === 'list' &&
      filterRef.current !== 'completed' &&
      filterRef.current !== 'archived' &&
      getEffectiveAnimationMode() !== 'off';

    if (willLeaveFilteredList) {
      setExpandedSubtasks(prev => {
        if (!prev[taskId]) return prev;
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
      setCompletingTaskIds(prev => {
        const next = new Set(prev);
        next.add(taskId);
        return next;
      });
      setLeavingTaskIds(prev => {
        const next = new Set(prev);
        next.add(taskId);
        return next;
      });
    }

    setAnimatingTaskId(taskId);
    setCelebratingTaskId(taskId);
    setTaskCelebrationKey(prev => prev + 1);

    const runFeedback = () => {
      try {
        soundEngine.playWaterDripNotification();
        haptics.complete();
      } catch {}
    };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(runFeedback);
    } else {
      runFeedback();
    }

    const clearTimer = setTimeout(() => {
      setAnimatingTaskId(prev => (prev === taskId ? null : prev));
      setCelebratingTaskId(prev => (prev === taskId ? null : prev));
      delete activeAnimTimeoutsRef.current[taskId];
    }, 420);

    activeAnimTimeoutsRef.current[taskId] = [clearTimer];
  }, [toggleTask, soundEngine, viewMode]);

  const handleToggleScheduleWithAnim = useCallback((schedId: string) => {
    const sched = (scheduleItemsRef.current || []).find(s => s.id === schedId);
    if (!sched) return;
    const key = `sched_${schedId}`;

    if (sched.completed) {
      if (activeAnimTimeoutsRef.current[key]) {
        activeAnimTimeoutsRef.current[key].forEach(t => clearTimeout(t));
        delete activeAnimTimeoutsRef.current[key];
      }
      setCompletingScheduleIds(prev => {
        const next = new Set(prev);
        next.delete(schedId);
        return next;
      });
      setFadingScheduleIds(prev => {
        const next = new Set(prev);
        next.delete(schedId);
        return next;
      });
      setLeavingScheduleIds(prev => {
        if (!prev.has(schedId)) return prev;
        const next = new Set(prev);
        next.delete(schedId);
        return next;
      });
      toggleScheduleItem(schedId);
      haptics.toggle();
      return;
    }

    if (activeAnimTimeoutsRef.current[key]) {
      activeAnimTimeoutsRef.current[key].forEach(t => clearTimeout(t));
      delete activeAnimTimeoutsRef.current[key];
    }

    toggleScheduleItem(schedId);

    const willLeaveFilteredList =
      viewMode === 'list' &&
      filterRef.current !== 'completed' &&
      filterRef.current !== 'archived' &&
      getEffectiveAnimationMode() !== 'off';

    if (willLeaveFilteredList) {
      setExpandedSubtasks(prev => {
        if (!prev[schedId]) return prev;
        const next = { ...prev };
        delete next[schedId];
        return next;
      });
      setCompletingScheduleIds(prev => {
        const next = new Set(prev);
        next.add(schedId);
        return next;
      });
      setLeavingScheduleIds(prev => {
        const next = new Set(prev);
        next.add(schedId);
        return next;
      });
    }

    setAnimatingTaskId(key);
    setCelebratingTaskId(key);
    setTaskCelebrationKey(prev => prev + 1);

    const runFeedback = () => {
      try {
        soundEngine.playWaterDripNotification();
        haptics.complete();
      } catch {}
    };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(runFeedback);
    } else {
      runFeedback();
    }

    const clearTimer = setTimeout(() => {
      setAnimatingTaskId(prev => (prev === key ? null : prev));
      setCelebratingTaskId(prev => (prev === key ? null : prev));
      delete activeAnimTimeoutsRef.current[key];
    }, 420);

    activeAnimTimeoutsRef.current[key] = [clearTimer];
  }, [toggleScheduleItem, soundEngine, viewMode]);

  const sortedStages = [...(workflowStages || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const [selectedStageFilter, setSelectedStageFilter] = useState<string>('all');

  const displayedEntriesRef = useRef<Array<{ kind: 'task' | 'event'; id: string }>>([]);
  const overdueEntriesRef = useRef<Array<{ kind: 'task' | 'event'; id: string }>>([]);

  const handleReorderTasks = useCallback((draggedId: string, targetTaskId: string, position: 'before' | 'after') => {
    if (!draggedId || !targetTaskId || draggedId === targetTaskId) return;

    const overdueIds = overdueEntriesRef.current.map(e => e.id);
    const activeIds = displayedEntriesRef.current.map(e => e.id);
    const visibleIds =
      overdueIds.includes(draggedId) && overdueIds.includes(targetTaskId)
        ? overdueIds
        : activeIds;

    const orderMap = computeMixedVisibleOrderMap(visibleIds, draggedId, targetTaskId, position);
    if (orderMap) {
      let hasTask = false;
      let hasEvent = false;
      const sourceEntries = visibleIds === overdueIds ? overdueEntriesRef.current : displayedEntriesRef.current;
      for (let i = 0; i < sourceEntries.length; i++) {
        const entry = sourceEntries[i];
        if (!orderMap.has(entry.id)) continue;
        if (entry.kind === 'task') hasTask = true;
        else hasEvent = true;
      }

      // Shared offset above hidden tasks & events so cross-kind ordering stays exact
      // while leaving all hidden records completely untouched.
      let sharedOffset = 0;
      const currentTasks = tasksRef.current || [];
      for (let i = 0; i < currentTasks.length; i++) {
        const t = currentTasks[i];
        if (!orderMap.has(t.id)) {
          const ord = typeof t.order === 'number' ? t.order : 0;
          if (ord > sharedOffset) sharedOffset = ord;
        }
      }
      const currentSchedule = scheduleItemsRef.current || [];
      for (let i = 0; i < currentSchedule.length; i++) {
        const s = currentSchedule[i];
        if (!orderMap.has(s.id)) {
          const ord = typeof s.order === 'number' ? s.order : 0;
          if (ord > sharedOffset) sharedOffset = ord;
        }
      }

      if (hasTask) {
        setTasks(prev =>
          prev.map(t => {
            const rankVal = orderMap.get(t.id);
            if (rankVal === undefined) return t;
            const nextOrder = sharedOffset + rankVal;
            const updated: TaskItem = { ...t, order: nextOrder };
            if (typeof t.weight === 'number' && t.weight > 0) updated.weight = nextOrder;
            if (typeof t.rank === 'number' && t.rank > 0) updated.rank = nextOrder;
            return updated;
          })
        );
      }

      if (hasEvent) {
        setScheduleItems(prev =>
          prev.map(s => {
            const rankVal = orderMap.get(s.id);
            if (rankVal === undefined) return s;
            return { ...s, order: sharedOffset + rankVal };
          })
        );
      }
    } else {
      // Fallback for non-list views (e.g. Kanban / Eisenhower)
      setTasks(prev => reorderTasksDescending(prev, draggedId, targetTaskId, position, activeIds));
      setScheduleItems(prev =>
        reorderScheduleItemsDescending(prev, draggedId, targetTaskId, position, activeIds)
      );
    }

    setIsSmartSort(false);
    try {
      localStorage.setItem('jivanos_task_smart_sort', 'false');
    } catch {}
  }, [setTasks, setScheduleItems]);

  const dnd = useTaskDragAndDrop({
    tasks,
    onReorderTasks: handleReorderTasks,
    onDropOnStage: (draggedId, stageId) => {
      setTaskStatus(draggedId, stageId as TaskStatus);
    },
    onDropOnQuadrant: (draggedId, quadId) => {
      setTaskQuadrant(draggedId, quadId as EisenhowerQuadrant);
    },
    onDropOnCategory: (draggedId, categoryId) => {
      const t = tasks.find(item => item.id === draggedId);
      if (t) updateTask({ ...t, category: categoryId });
    },
    onDropOnProject: (draggedId, projId) => {
      const t = tasks.find(item => item.id === draggedId);
      const p = projects.find(proj => proj.id === projId);
      if (t) {
        updateTask({
          ...t,
          projectId: projId || undefined,
          project: p?.name || 'General',
          goalId: p?.goalId || t.goalId,
        });
      }
    },
    onDropOnGoal: (draggedId, gId) => {
      const t = tasks.find(item => item.id === draggedId);
      if (t) updateTask({ ...t, goalId: gId || undefined });
    },
  });

  const {
    draggedTaskId,
    dragOverTaskId,
    dropPosition,
    dragOverStageId,
    dragOverQuadrantId,
    dragOverCategory,
    dragOverProjectId,
    dragOverGoalId,
    touchGhostPos,
    draggedTaskTitle,
    draggedTaskPreview,
    wasDraggingRef,
    getTaskItemProps,
    rowDragHandlers,
    getStageDropProps,
    getQuadrantDropProps,
    getCategoryDropProps,
    getProjectDropProps,
    getGoalDropProps,
  } = dnd;
  const draggedTaskIdRef = useRef(draggedTaskId);
  draggedTaskIdRef.current = draggedTaskId;

  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [isExportImportModalOpen, setIsExportImportModalOpen] = useState(false);
  type TaskFilterTab = 'all' | 'today' | 'overdue' | 'upcoming' | 'completed' | 'date' | 'archived';
  const [filter, setFilterState] = useState<TaskFilterTab>('today');
  filterRef.current = filter;
  const scrollByFilterRef = useRef<Record<TaskFilterTab, number>>({
    today: 0,
    overdue: 0,
    upcoming: 0,
    date: 0,
    all: 0,
    completed: 0,
    archived: 0,
  });
  const setFilter = useCallback((nextFilter: TaskFilterTab) => {
    setFilterState(prev => {
      if (prev === nextFilter) return prev;
      if (typeof window !== 'undefined') {
        scrollByFilterRef.current[prev] = window.scrollY || 0;
      }
      return nextFilter;
    });
  }, []);
  useLayoutEffect(() => {
    if (viewMode !== 'list') return;
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: scrollByFilterRef.current[filter] || 0, behavior: 'auto' });
      } catch {
        // Ignore jsdom scrollTo errors
      }
    }
  }, [filter, viewMode]);
  const [isOverdueSectionOpen, setIsOverdueSectionOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('jivanos_tasks_overdue_open');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const toggleOverdueSection = () => {
    setIsOverdueSectionOpen(prev => {
      const next = !prev;
      try {
        localStorage.setItem('jivanos_tasks_overdue_open', String(next));
      } catch {}
      return next;
    });
  };
  const [selectedTaskDate, setSelectedTaskDate] = useState<string>(formatLocalDate());
  const [selectedPriority, setSelectedPriority] = useState<Priority | 'all'>('all');
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [selectedGoal, setSelectedGoal] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>('all');
  const [taskTypeFilter, setTaskTypeFilter] = useState<'all' | 'goal' | 'project'>('all');

  // Smart Sort state: Pin high-priority overdue, sort by priority and due date proximity
  const [isSmartSort, setIsSmartSort] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('jivanos_task_smart_sort');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });

  const toggleSmartSort = () => {
    const nextVal = !isSmartSort;
    setIsSmartSort(nextVal);
    try {
      localStorage.setItem('jivanos_task_smart_sort', String(nextVal));
    } catch {}
    if (nextVal) {
      soundEngine?.playSuccessChime?.();
      pushNotification('Smart Sort Enabled', 'Tasks are prioritized by High/Med/Low & urgency with overdue items pinned to the top.', 'task');
    } else {
      soundEngine?.playPill?.();
      pushNotification('Standard Sort', 'Tasks sorted by priority and creation date.', 'task');
    }
  };
  
  // Custom Lists Dropdown state

  // Quick Task & Batch Add Bar state
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [isBatchQuickAddOpen, setIsBatchQuickAddOpen] = useState(false);
  const [quickBatchText, setQuickBatchText] = useState('');
  const [quickPriority, setQuickPriority] = useState<Priority>('medium');
  const [quickListId, setQuickListId] = useState<string>('inbox');
  const [quickDueDate, setQuickDueDate] = useState<string>(formatLocalDate(new Date()));
  const [quickIsStarred, setQuickIsStarred] = useState(false);
  const [quickCategory, setQuickCategory] = useState<string>('');
  const [quickProjectId, setQuickProjectId] = useState<string>('');
  const [quickGoalId, setQuickGoalId] = useState<string>('');
  const [recentlyCreatedTaskId, setRecentlyCreatedTaskId] = useState<string | null>(null);

  // Unified Task & Event Modal (Add and Edit)
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalInitialMode, setTaskModalInitialMode] = useState<'task' | 'event'>('task');
  const [universalModalType, setUniversalModalType] = useState<'event' | 'task' | 'habit' | 'goal' | 'medication' | 'bill' | null>(null);
  const [taskToEdit, setTaskToEdit] = useState<TaskItem | null>(null);
  const [eventToEdit, setEventToEdit] = useState<ScheduleItem | null>(null);
  const [taskModalDefaultStatus, setTaskModalDefaultStatus] = useState<string | undefined>(undefined);
  const [taskModalDefaultQuadrant, setTaskModalDefaultQuadrant] = useState<EisenhowerQuadrant | undefined>(undefined);

  // Workflow Customizer Modal
  const [isWorkflowModalOpen, setIsWorkflowModalOpen] = useState(false);

  const [expandedSubtasks, setExpandedSubtasks] = useState<Record<string, boolean>>({});
  const [inlineSubtaskText, setInlineSubtaskText] = useState<Record<string, string>>({});
  const inlineSubtaskTextRef = useRef(inlineSubtaskText);
  inlineSubtaskTextRef.current = inlineSubtaskText;
  const [isCompletedSectionOpen, setIsCompletedSectionOpen] = useState(false);

  const handleAddInlineSubtask = useCallback((task: TaskItem) => {
    const raw = (inlineSubtaskTextRef.current[task.id] || '').trim();
    if (!raw) return;
    const existing = Array.isArray(task.subtasks) && task.subtasks.length > 0
      ? task.subtasks
      : Array.isArray(task.checklist) && task.checklist.length > 0
      ? task.checklist
      : [];
    const newSub = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: raw,
      completed: false,
    };
    const updatedSubs = [...existing, newSub];
    updateTask({
      ...task,
      subtasks: updatedSubs,
      checklist: updatedSubs,
    });
    setInlineSubtaskText(prev => ({ ...prev, [task.id]: '' }));
    soundEngine?.playClick?.();
  }, [updateTask, soundEngine]);

  // Task Detail Modal
  const [detailTask, setDetailTask] = useState<TaskItem | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [conflictData, setConflictData] = useState<{ local: TaskItem; server: TaskItem } | null>(null);

  // Hover Peek
  const [notePeek, setNotePeek] = useState<{
    taskId: string;
    text: string;
    x: number;
    y: number;
    position: 'above' | 'below';
    arrowOffset: number;
  } | null>(null);

  const triggerNotePeek = (e: React.MouseEvent, taskId: string, text: string) => {
    const rect = e.currentTarget.getBoundingClientRect();
    // Compact screens use 280px width, larger screens use 320px
    const tooltipWidth = window.innerWidth < 640 ? 280 : 320;
    
    // Centered horizontally on the note icon
    let x = rect.left + (rect.width / 2) - (tooltipWidth / 2);
    
    // Keep inside screen boundaries with a 16px margin on left/right edges
    const minX = 16;
    const maxX = window.innerWidth - tooltipWidth - 16;
    if (x < minX) x = minX;
    if (x > maxX) x = maxX;
    
    // Calculate vertical position (check space above)
    // Approximate a line height calculation to check if tooltip fits above the viewport
    const approxHeight = Math.min(240, 60 + Math.ceil(text.length / 28) * 18);
    const hasSpaceAbove = rect.top > approxHeight + 20;
    
    let y = 0;
    let position: 'above' | 'below' = 'above';
    
    if (hasSpaceAbove) {
      y = rect.top - 10; // Positioned 10px above the icon
      position = 'above';
    } else {
      y = rect.bottom + 10; // Positioned 10px below the icon
      position = 'below';
    }
    
    // Align the arrow dynamically with the notes icon's center relative to the tooltip left edge
    const arrowOffset = Math.max(12, Math.min(tooltipWidth - 12, rect.left + (rect.width / 2) - x));
    
    setNotePeek({ taskId, text, x, y, position, arrowOffset });
  };

  // Global Search state (Super Productivity instant title or tag filter)
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Progressive list windowing (keeps DOM lean on large datasets while preserving exact counts/search/sort)
  const LIST_WINDOW_INITIAL = 80;
  const LIST_WINDOW_STEP = 80;
  const [windowLimits, setWindowLimits] = useState<Record<string, number>>({});
  const getGroupWindowLimit = useCallback(
    (groupKey: string) => windowLimits[groupKey] ?? LIST_WINDOW_INITIAL,
    [windowLimits]
  );
  const expandGroupWindow = useCallback((groupKey: string) => {
    setWindowLimits(prev => ({
      ...prev,
      [groupKey]: (prev[groupKey] ?? LIST_WINDOW_INITIAL) + LIST_WINDOW_STEP,
    }));
  }, []);
  recordDevRender();

  useEffect(() => {
    sharedTaskIndex.syncFromArray(tasks);
  }, [tasks]);

  useEffect(() => {
    if (!import.meta.env.DEV || !deferredSearchQuery.trim()) return;
    const t0 =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    sharedTaskIndex.search(deferredSearchQuery, MAX_RENDERED_SEARCH_ROWS);
    const t1 =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    recordDevSearchMs(t1 - t0);
  }, [deferredSearchQuery, tasks]);

  useEffect(() => {
    setWindowLimits({});
  }, [filter, deferredSearchQuery, selectedListId, selectedCategory, selectedSourceFilter, selectedPriority, selectedGoal, selectedProject, selectedTag, selectedTaskDate, selectedStageFilter, taskTypeFilter]);

  const applyTaskDeepLink = useCallback(
    (detail: DeepLinkEventDetail | null) => {
      if (!detail || detail.type !== 'task') return;
      if (!detail.id) return;
      const target = tasks.find(t => t.id === detail.id);
      if (!target) {
        if (detail.openView === 'archived') setFilter('archived');
        else if (detail.openView === 'completed') setFilter('completed');
        return;
      }
      setViewMode('list');
      setSearchQuery('');
      setSelectedListId('all');
      setSelectedCategory('all');
      setSelectedSourceFilter('all');
      setSelectedPriority('all');
      setSelectedGoal('all');
      setSelectedProject('all');
      setSelectedTag('all');
      setSelectedStageFilter('all');
      setTaskTypeFilter('all');
      setIsOverdueSectionOpen(true);
      setWindowLimits({
        overdue: Math.max(200, tasks.length),
        today: Math.max(200, tasks.length),
        upcoming: Math.max(200, tasks.length),
        all: Math.max(200, tasks.length),
        completed: Math.max(200, tasks.length),
        archived: Math.max(200, tasks.length),
        date: Math.max(200, tasks.length),
      });

      const isArchived = target.archived || target.status === 'archived';
      const isCompleted = target.completed || target.status === 'done';
      if (detail.openView === 'archived' || isArchived) {
        setFilter('archived');
      } else if (detail.openView === 'completed' || isCompleted) {
        setFilter('completed');
      } else if (detail.occurrenceDate) {
        setSelectedTaskDate(detail.occurrenceDate);
        setFilter('date');
      } else {
        setFilter('all');
      }

      if (detail.subtaskId) {
        setExpandedSubtasks(prev => ({ ...prev, [target.id]: true }));
      }
      setDetailTask(target);
      setIsDetailModalOpen(true);

      window.setTimeout(() => {
        if (detail.subtaskId) {
          const subEl = document.querySelector<HTMLElement>(`[data-subtask-id="${detail.subtaskId}"]`);
          if (subEl) {
            scrollAndHighlightElement(subEl);
            return;
          }
        }
        scrollAndHighlightElement(document.querySelector<HTMLElement>(`[data-task-id="${target.id}"]`));
      }, 90);
    },
    [tasks, setFilter, setSelectedListId, setViewMode]
  );

  useEffect(() => {
    const pending = consumePendingDeepLink('task');
    if (pending) applyTaskDeepLink(pending);
    const onDeepLink = (e: Event) => {
      const detail = (e as CustomEvent<DeepLinkEventDetail>)?.detail;
      if (detail?.type === 'task') {
        const consumed = consumePendingDeepLink('task');
        applyTaskDeepLink(consumed || detail);
      } else if (detail?.type === 'schedule') {
        setViewMode('events');
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, onDeepLink);
    return () => window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
  }, [applyTaskDeepLink, setViewMode]);

  // Scroll position preservation strategy using refs and session storage per viewMode
  const scrollPositionsRef = useRef<Record<string, number>>({
    list: 0,
    kanban: 0,
    matrix: 0,
    reports: 0,
  });
  const prevViewModeRef = useRef(viewMode);

  useEffect(() => {
    const handleScroll = () => {
      const currentScroll = window.scrollY || document.documentElement.scrollTop;
      scrollPositionsRef.current[viewMode] = currentScroll;
      try {
        sessionStorage.setItem(`task_scroll_${viewMode}`, currentScroll.toString());
      } catch (e) {}
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [viewMode]);

  useEffect(() => {
    const oldMode = prevViewModeRef.current;
    if (oldMode !== viewMode) {
      const currentScroll = window.scrollY || document.documentElement.scrollTop;
      scrollPositionsRef.current[oldMode] = currentScroll;
      try {
        sessionStorage.setItem(`task_scroll_${oldMode}`, currentScroll.toString());
      } catch (e) {}
    }
    prevViewModeRef.current = viewMode;

    requestAnimationFrame(() => {
      let targetScroll = scrollPositionsRef.current[viewMode] || 0;
      if (!targetScroll) {
        try {
          const saved = sessionStorage.getItem(`task_scroll_${viewMode}`);
          if (saved) targetScroll = parseInt(saved, 10) || 0;
        } catch (e) {}
      }
      window.scrollTo({ top: targetScroll, behavior: 'instant' });
    });
  }, [viewMode]);

  // Bulk selection mode state
  const [isBulkSelectMode, setIsBulkSelectMode] = useState(false);
  const [selectedBulkIds, setSelectedBulkIds] = useState<Set<string>>(new Set());
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [pendingArchiveTarget, setPendingArchiveTarget] = useState<
    null | { kind: 'single'; task: TaskItem } | { kind: 'bulk'; count: number }
  >(null);

  const handleToggleBulkSelectAll = () => {
    if (selectedBulkIds.size === matchingTaskIds.length && matchingTaskIds.length > 0) {
      setSelectedBulkIds(new Set());
    } else {
      setSelectedBulkIds(new Set(matchingTaskIds));
    }
  };

  const handleToggleBulkId = useCallback((id: string, e?: React.MouseEvent | React.ChangeEvent<HTMLInputElement>) => {
    e?.stopPropagation();
    setSelectedBulkIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const isTaskArchived = (t: TaskItem) => Boolean(t.archived || t.status === 'archived');

  const executeToggleArchiveTask = useCallback((task: TaskItem) => {
    const wasArchived = isTaskArchived(task);
    updateTask({
      ...task,
      archived: !wasArchived,
      archivedAt: !wasArchived ? new Date().toISOString() : undefined,
      status: wasArchived && task.status === 'archived' ? (task.completed ? 'done' : 'todo') : task.status,
    });
    try { soundEngine?.playClick?.(); } catch {}
    pushNotification(
      wasArchived ? 'Task Restored' : 'Task Archived',
      wasArchived
        ? `"${task.title}" moved back to your active tasks.`
        : `"${task.title}" moved to Archive.`,
      'task'
    );
  }, [updateTask, soundEngine, pushNotification]);

  const handleToggleArchiveTask = useCallback((task: TaskItem) => {
    if (isTaskArchived(task)) {
      executeToggleArchiveTask(task);
    } else {
      setPendingArchiveTarget({ kind: 'single', task });
    }
  }, [executeToggleArchiveTask]);

  const executeBulkArchive = () => {
    const targets = tasks.filter(t => selectedBulkIds.has(t.id));
    if (targets.length === 0) return;
    const allArchived = targets.every(t => isTaskArchived(t));
    const nowIso = new Date().toISOString();
    targets.forEach(t => {
      updateTask({
        ...t,
        archived: !allArchived,
        archivedAt: !allArchived ? nowIso : undefined,
        status: allArchived && t.status === 'archived' ? (t.completed ? 'done' : 'todo') : t.status,
      });
    });
    try { soundEngine?.playClick?.(); } catch {}
    pushNotification(
      allArchived ? 'Tasks Restored' : 'Tasks Archived',
      allArchived
        ? `Restored ${targets.length} task${targets.length === 1 ? '' : 's'} to active list.`
        : `Archived ${targets.length} task${targets.length === 1 ? '' : 's'}.`,
      'task'
    );
    setSelectedBulkIds(new Set());
    setIsBulkSelectMode(false);
  };

  const handleConfirmBulkArchive = () => {
    const targets = tasks.filter(t => selectedBulkIds.has(t.id));
    if (targets.length === 0) return;
    const allArchived = targets.every(t => isTaskArchived(t));
    if (allArchived) {
      executeBulkArchive();
    } else {
      setPendingArchiveTarget({ kind: 'bulk', count: targets.length });
    }
  };

  const handleConfirmBulkDelete = () => {
    selectedBulkIds.forEach(id => {
      deleteTask(id);
    });
    setSelectedBulkIds(new Set());
    setShowBulkDeleteModal(false);
    setIsBulkSelectMode(false);
  };

  // Global keyboard shortcut ('/' focuses search bar, Escape clears)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        const el = document.getElementById('input-task-global-search') as HTMLInputElement | null;
        el?.focus({ preventScroll: true });
        el?.select();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const openDetailTask = useCallback((task: TaskItem) => {
    if (wasDraggingRef.current || draggedTaskIdRef.current) return;
    setDetailTask(task);
    setIsDetailModalOpen(true);
  }, [wasDraggingRef]);

  const openAddTask = useCallback((defaultSt?: string, defaultQuad?: EisenhowerQuadrant) => {
    setTaskToEdit(null);
    setEventToEdit(null);
    setTaskModalInitialMode('task');
    setTaskModalDefaultStatus(defaultSt);
    setTaskModalDefaultQuadrant(defaultQuad);
    setIsTaskModalOpen(true);
  }, []);

  const openAddEvent = useCallback(() => {
    setTaskToEdit(null);
    setEventToEdit(null);
    setTaskModalInitialMode('event');
    setTaskModalDefaultStatus(undefined);
    setTaskModalDefaultQuadrant(undefined);
    setIsTaskModalOpen(true);
  }, []);

  const openEditTask = useCallback((task: TaskItem) => {
    setEventToEdit(null);
    setTaskToEdit(task);
    setTaskModalInitialMode('task');
    setTaskModalDefaultStatus(undefined);
    setTaskModalDefaultQuadrant(undefined);
    setIsTaskModalOpen(true);
  }, []);

  const openEditEvent = useCallback((item: ScheduleItem) => {
    if (wasDraggingRef.current || draggedTaskIdRef.current) return;
    setTaskToEdit(null);
    setEventToEdit(item);
    setTaskModalInitialMode('event');
    setTaskModalDefaultStatus(undefined);
    setTaskModalDefaultQuadrant(undefined);
    setIsTaskModalOpen(true);
  }, [wasDraggingRef]);

  const handleCycleEisenhower = useCallback((task: TaskItem) => {
    const nextPriorityMap: Record<Priority, Priority> = {
      high: 'medium',
      medium: 'low',
      low: 'high',
    };
    const nextP = nextPriorityMap[task.priority] || 'high';
    const quadMap: Record<Priority, EisenhowerQuadrant> = {
      high: 'urgent_important',
      medium: 'not_urgent_important',
      low: 'urgent_not_important',
    };
    soundEngine?.playPill();
    updateTask({
      ...task,
      priority: nextP,
      quadrant: quadMap[nextP],
    });
  }, [updateTask, soundEngine]);

  const todayStr = useMemo(() => formatLocalDate(new Date()), []);

  const clashDatesList = useMemo(() => {
    const dates = new Set<string>([todayStr, selectedTaskDate]);
    for (const s of scheduleItems || []) {
      if (s?.date) dates.add(s.date);
    }
    return Array.from(dates);
  }, [scheduleItems, todayStr, selectedTaskDate]);

  const eventClashesByDate = useMemo(
    () => buildEventClashesByDate(scheduleItems || [], clashDatesList),
    [scheduleItems, clashDatesList]
  );

  // Auto-reveal newly created tasks: whenever tasks count increases, ensure no active filter hides the new task!
  const prevTasksCountRef = useRef(tasks.length);
  useEffect(() => {
    if (tasks.length > prevTasksCountRef.current) {
      const newest = tasks[0];
      if (newest) {
        setRecentlyCreatedTaskId(newest.id);
        // Clear any filters that would hide this newly created task
        if (searchQuery) setSearchQuery('');
        if (taskTypeFilter !== 'all') setTaskTypeFilter('all');
        if (filter === 'completed' || filter === 'archived') setFilter('today');
        if (selectedPriority !== 'all' && newest.priority !== selectedPriority) setSelectedPriority('all');
        if (selectedCategory !== 'all' && newest.category && newest.category.toLowerCase() !== selectedCategory.toLowerCase()) setSelectedCategory('all');
        if (selectedProject !== 'all' && newest.project && newest.project !== selectedProject) setSelectedProject('all');
        if (selectedGoal !== 'all' && newest.goalId && newest.goalId !== selectedGoal) setSelectedGoal('all');
        if (
          selectedSourceFilter === 'linked'
            ? !newest.source
            : selectedSourceFilter.startsWith('app:') &&
              newest.source?.app !== selectedSourceFilter.slice(4)
        ) {
          setSelectedSourceFilter('all');
        }
        if (newest.dueDate && newest.dueDate > todayStr && filter === 'today') {
          setFilter('all');
        }
        const timer = setTimeout(() => {
          setRecentlyCreatedTaskId(null);
        }, 4000);
        return () => clearTimeout(timer);
      }
    }
    prevTasksCountRef.current = tasks.length;
  }, [tasks, searchQuery, taskTypeFilter, filter, selectedPriority, selectedCategory, selectedSourceFilter, selectedProject, selectedGoal, todayStr]);

  // Ensure running task is visible when jumped to from PiP widget
  useEffect(() => {
    const handleJumpToTask = (e: Event) => {
      const customEv = e as CustomEvent<{ taskId?: string; id?: string }>;
      const targetId = customEv.detail?.taskId || customEv.detail?.id;
      if (!targetId) return;

      const targetTask = tasks.find(t => t.id === targetId);
      if (targetTask) {
        if (isTaskArchived(targetTask) || filter === 'archived') {
          setFilter(isTaskArchived(targetTask) ? 'archived' : 'all');
        } else if (targetTask.completed || filter === 'completed') {
          setFilter('all');
        }
        if (searchQuery) setSearchQuery('');
        if (taskTypeFilter !== 'all') setTaskTypeFilter('all');
        if (selectedPriority !== 'all' && targetTask.priority !== selectedPriority) setSelectedPriority('all');
        if (selectedCategory !== 'all') setSelectedCategory('all');
        if (selectedSourceFilter !== 'all') setSelectedSourceFilter('all');
        if (selectedProject !== 'all') setSelectedProject('all');
        if (selectedGoal !== 'all') setSelectedGoal('all');
      }
    };

    window.addEventListener('jivanos-jump-to-task', handleJumpToTask);
    window.addEventListener('jivanos-jump-task', handleJumpToTask);
    return () => {
      window.removeEventListener('jivanos-jump-to-task', handleJumpToTask);
      window.removeEventListener('jivanos-jump-task', handleJumpToTask);
    };
  }, [tasks, filter, searchQuery, taskTypeFilter, selectedPriority, selectedCategory, selectedProject, selectedGoal]);

  const isBulkSelectModeRef = useRef(isBulkSelectMode);
  isBulkSelectModeRef.current = isBulkSelectMode;

  const toggleSubtasksView = useCallback((taskId: string) => {
    setExpandedSubtasks(prev => ({ ...prev, [taskId]: !prev[taskId] }));
  }, []);

  const handleRowClick = useCallback((task: TaskItem) => {
    if (wasDraggingRef.current) return;
    if (isBulkSelectModeRef.current) {
      handleToggleBulkId(task.id);
      return;
    }
    openDetailTask(task);
  }, [wasDraggingRef, handleToggleBulkId, openDetailTask]);

  const handleToggleSubtaskRow = useCallback((taskId: string, subId: string) => {
    toggleSubtask(taskId, subId);
    haptics.toggle();
  }, [toggleSubtask]);

  const handleInlineSubtaskChange = useCallback((taskId: string, value: string) => {
    setInlineSubtaskText(prev => ({ ...prev, [taskId]: value }));
  }, []);

  const handleTagFilterClick = useCallback((cleanT: string) => {
    setSearchQuery(prev =>
      cleanTagName(prev).toLowerCase() === cleanT.toLowerCase() ? '' : `#${cleanT}`
    );
  }, []);

  const handleUpdateTaskGoal = useCallback((task: TaskItem, val: string) => {
    if (val) {
      const matchedGoal = goalsRef.current.find(g => g.id === val);
      updateTask({
        ...task,
        goalId: val,
        projectId: val,
        project: matchedGoal?.title || 'General',
      });
    } else {
      updateTask({
        ...task,
        goalId: undefined,
        projectId: undefined,
        project: 'General',
      });
    }
    soundEngine?.playClick?.();
  }, [updateTask, soundEngine]);

  const handleFocusAction = useCallback((task: TaskItem) => {
    focus.openFocus('task', task.id, task.title);
  }, [focus.openFocus]);

  const priorityOrder: Record<Priority, number> = {
    high: 1,
    medium: 2,
    low: 3,
  };

  const priorityMeta: Record<Priority, { text: string; bg: string; badge: string; bar: string }> = {
    high: { 
      text: 'text-rose-950 dark:text-rose-200 font-semibold', 
      bg: 'bg-rose-50 dark:bg-rose-950/40', 
      badge: 'bg-rose-100 dark:bg-rose-900/60 text-rose-900 dark:text-rose-200 font-bold',
      bar: 'bg-rose-500'
    },
    medium: { 
      text: 'text-amber-950 dark:text-amber-200 font-semibold', 
      bg: 'bg-amber-50 dark:bg-amber-950/40', 
      badge: 'bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold',
      bar: 'bg-amber-500'
    },
    low: { 
      text: 'text-violet-950 dark:text-violet-200 font-semibold', 
      bg: 'bg-violet-50 dark:bg-violet-950/40', 
      badge: 'bg-violet-100 dark:bg-violet-900/60 text-violet-900 dark:text-violet-200 font-bold',
      bar: 'bg-violet-500'
    },
  };

  const getPriorityMeta = (taskPriority?: string, taskQuadrant?: string) => {
    const p = (taskPriority || taskQuadrant || 'low').toString().toLowerCase().trim();
    if (p === 'high' || p === 'p1' || p === 'urgent_important' || p === 'urgent-important') {
      return priorityMeta.high;
    }
    if (p === 'medium' || p === 'p2' || p === 'not_urgent_important' || p === 'not-urgent-important') {
      return priorityMeta.medium;
    }
    return priorityMeta.low;
  };

  const getTaskPriorityBarClass = (task?: { priority?: string; quadrant?: string } | null) => {
    if (!task) return 'bg-violet-500';
    const q = (task.quadrant || '').toString().toLowerCase().trim();
    if (q === 'urgent_important' || q === 'urgent-important') return 'bg-rose-500';
    if (q === 'not_urgent_important' || q === 'not-urgent-important') return 'bg-amber-500';
    if (q === 'urgent_not_important' || q === 'urgent-not-important') return 'bg-blue-500';
    if (q === 'not_urgent_not_important' || q === 'not-urgent-not-important' || q === 'neither') return 'bg-violet-500';
    const p = (task.priority || 'low').toString().toLowerCase().trim();
    if (p === 'high' || p === 'p1') return 'bg-rose-500';
    if (p === 'medium' || p === 'p2') return 'bg-amber-500';
    if (p === 'p3') return 'bg-blue-500';
    return 'bg-violet-500';
  };

  const getTaskCheckboxPriorityClass = (task?: { priority?: string; quadrant?: string; completed?: boolean } | null, isVisuallyDone?: boolean) => {
    if (!task) return 'border-2 border-violet-500 dark:border-violet-400 bg-violet-500/8';
    const isDone = isVisuallyDone || task.completed;
    const q = (task.quadrant || '').toString().toLowerCase().trim();

    if (q === 'urgent_important' || q === 'urgent-important') {
      return isDone
        ? 'bg-rose-500 border-2 border-rose-500 text-white shadow-2xs'
        : 'border-2 border-rose-500 dark:border-rose-400 bg-rose-500/8 dark:bg-rose-500/15 hover:bg-rose-500/18 hover:scale-105';
    }
    if (q === 'not_urgent_important' || q === 'not-urgent-important') {
      return isDone
        ? 'bg-amber-500 border-2 border-amber-500 text-white shadow-2xs'
        : 'border-2 border-amber-500 dark:border-amber-400 bg-amber-500/8 dark:bg-amber-500/15 hover:bg-amber-500/18 hover:scale-105';
    }
    if (q === 'urgent_not_important' || q === 'urgent-not-important') {
      return isDone
        ? 'bg-blue-500 border-2 border-blue-500 text-white shadow-2xs'
        : 'border-2 border-blue-500 dark:border-blue-400 bg-blue-500/8 dark:bg-blue-500/15 hover:bg-blue-500/18 hover:scale-105';
    }
    if (q === 'not_urgent_not_important' || q === 'not-urgent-not-important' || q === 'neither') {
      return isDone
        ? 'bg-violet-500 border-2 border-violet-500 text-white shadow-2xs'
        : 'border-2 border-violet-500 dark:border-violet-400 bg-violet-500/8 dark:bg-violet-500/15 hover:bg-violet-500/18 hover:scale-105';
    }
    const p = (task.priority || 'low').toString().toLowerCase().trim();
    if (p === 'high' || p === 'p1') {
      return isDone
        ? 'bg-rose-500 border-2 border-rose-500 text-white shadow-2xs'
        : 'border-2 border-rose-500 dark:border-rose-400 bg-rose-500/8 dark:bg-rose-500/15 hover:bg-rose-500/18 hover:scale-105';
    }
    if (p === 'medium' || p === 'p2') {
      return isDone
        ? 'bg-amber-500 border-2 border-amber-500 text-white shadow-2xs'
        : 'border-2 border-amber-500 dark:border-amber-400 bg-amber-500/8 dark:bg-amber-500/15 hover:bg-amber-500/18 hover:scale-105';
    }
    if (p === 'p3') {
      return isDone
        ? 'bg-blue-500 border-2 border-blue-500 text-white shadow-2xs'
        : 'border-2 border-blue-500 dark:border-blue-400 bg-blue-500/8 dark:bg-blue-500/15 hover:bg-blue-500/18 hover:scale-105';
    }
    return isDone
      ? 'bg-violet-500 border-2 border-violet-500 text-white shadow-2xs'
      : 'border-2 border-violet-500 dark:border-violet-400 bg-violet-500/8 dark:bg-violet-500/15 hover:bg-violet-500/18 hover:scale-105';
  };

  // Distinct projects and tags memoized
  const allProjects = useMemo(() => {
    return Array.from(new Set([...tasks.map(t => t.project).filter(Boolean), ...projects.map(p => p.name)]));
  }, [tasks, projects]);

  const allTags = useMemo(() => {
    return Array.from(new Set(tasks.flatMap(t => t.tags || []).filter(Boolean)));
  }, [tasks]);

  // Helper to check if task matches active custom list and tags
  const matchesListAndTags = (task: TaskItem) => {
    if (selectedTag !== 'all') {
      if (!task.tags || !task.tags.includes(selectedTag)) return false;
    }

    if (selectedListId === 'all') {
      // In "All", respect excludeFromAll (unless completed or specifically marked)
      if (task.isSomeday) return false;
      const taskList = todoLists.find(l => l.id === task.listId);
      if (taskList?.excludeFromAll) return false;
      return true;
    }

    if (selectedListId === 'smart-starred') {
      return !!task.isStarred;
    }
    if (selectedListId === 'smart-today') {
      return task.dueDate <= todayStr && !task.completed;
    }
    if (selectedListId === 'smart-alerts') {
      return Array.isArray(task.alerts) && task.alerts.length > 0;
    }
    if (selectedListId === 'smart-someday') {
      return !!task.isSomeday || task.listId === 'someday';
    }
    if (selectedListId === 'smart-next') {
      return task.listId === 'next' || task.priority === 'high';
    }

    if (selectedListId === 'inbox' || selectedListId === 'list_inbox') {
      return !task.listId || task.listId === 'inbox' || task.listId === 'list_inbox';
    }

    return task.listId === selectedListId || (!task.listId && selectedListId === 'inbox');
  };

  // Category helpers
  const getCategoryForTask = (task: TaskItem): TaskCategory => {
    const raw = (task.category || task.project || 'personal').toLowerCase();
    const found = DEFAULT_TASK_CATEGORIES.find(c => c.id === raw || c.name.toLowerCase() === raw);
    if (found) return found;
    return {
      id: raw,
      name: task.category || task.project || 'Personal',
      color: '#64748b',
      bgColor: 'bg-slate-100 dark:bg-slate-800',
      textColor: 'text-slate-700 dark:text-slate-300',
      borderColor: 'border-slate-300 dark:border-slate-700',
      dotColor: 'bg-slate-500',
      icon: '🏷️',
    };
  };

  const countForCategory = (catId: string) => {
    return tasks.filter(t => {
      if (isTaskArchived(t)) return false;
      const isDone = t.completed || t.status === 'done';
      if (isDone) return false;
      const raw = (t.category || t.project || 'personal').toLowerCase();
      return raw === catId.toLowerCase();
    }).length;
  };

  // Global search matcher: WeakMap-cached lowercase haystack (zero re-lowercasing per pass)
  const matchesSearch = (task: TaskItem) => {
    if (!deferredSearchQuery) return true;
    return matchesTaskSearch(task, deferredSearchQuery);
  };

  // Helper to check if task matches selected priority, project, category, goal, and global search query
  const matchesPriorityAndProject = (task: TaskItem) => {
    if (!matchesSearch(task)) return false;
    if (selectedCategory !== 'all') {
      const tagMatch = hasTagCaseInsensitive(task.tags, selectedCategory);
      const catMatch = (task.category || task.project || 'personal').toLowerCase() === selectedCategory.toLowerCase();
      if (!tagMatch && !catMatch) return false;
    }
    if (selectedPriority !== 'all') {
      const p = (task.priority || '').toLowerCase();
      const sp = selectedPriority.toLowerCase();
      const matches = p === sp || (sp === 'high' && p === 'p1') || (sp === 'medium' && p === 'p2') || (sp === 'low' && (p === 'p3' || p === 'p4'));
      if (!matches) return false;
    }
    if (selectedGoal !== 'all') {
      const matchedGoal = goals.find(g => g.id === selectedGoal);
      const isGoalMatch = task.goalId === selectedGoal ||
                          task.projectId === selectedGoal ||
                          (matchedGoal && (task.project || '').toLowerCase() === matchedGoal.title.toLowerCase());
      if (!isGoalMatch) return false;
    }
    if (selectedProject !== 'all' && selectedGoal === 'all' && task.project !== selectedProject) return false;
    if (taskTypeFilter !== 'all') {
      const isGoal = task.taskType === 'goal' || !!task.goalId;
      const isProject = (task.taskType as any) === 'project' || !!task.projectId || !!task.project;
      if (taskTypeFilter === 'goal' && !isGoal) return false;
      if (taskTypeFilter === 'project' && !isProject) return false;
    }
    if (selectedSourceFilter !== 'all') {
      if (selectedSourceFilter === 'linked') {
        if (!task.source) return false;
      } else if (selectedSourceFilter.startsWith('app:')) {
        const targetApp = selectedSourceFilter.slice(4);
        if (!task.source || task.source.app.toLowerCase() !== targetApp) return false;
      }
    }
    if (!matchesListAndTags(task)) return false;
    return true;
  };

  // Helper to check if task matches active time/status filter tab across List, Kanban, and Eisenhower views
  const matchesFilterTab = (
    task: TaskItem,
    options?: {
      forKanbanColId?: TaskStatus;
      overrideFilter?: 'all' | 'today' | 'overdue' | 'upcoming' | 'completed' | 'date' | 'archived';
    }
  ) => {
    const activeTabFilter = options?.overrideFilter ?? filter;
    const taskArchived = isTaskArchived(task);

    // If task was just created (and isn't archived), keep it visible on its own tab so user sees it immediately
    if (!options?.overrideFilter && recentlyCreatedTaskId === task.id && !taskArchived) return true;

    if (!matchesPriorityAndProject(task)) return false;

    if (selectedStageFilter !== 'all' && !options?.forKanbanColId) {
      const taskStage = task.status || (task.completed ? 'done' : 'todo');
      if (taskStage !== selectedStageFilter) return false;
    }

    // Archived tab: only show archived tasks (never mix into active/done tabs)
    if (activeTabFilter === 'archived') {
      return taskArchived;
    }
    if (taskArchived) return false;

    // If currently playing completion animation, keep task in active list until fade-out finishes
    const isCompletingNow = completingTaskIds.has(task.id);
    const isTaskCompleted = (task.completed || task.status === 'done') && !isCompletingNow;

    // 1. Done tab: only show completed (non-archived) tasks
    if (activeTabFilter === 'completed') {
      return (task.completed || task.status === 'done') && !isCompletingNow;
    }

    // 2. Today tab: strictly tasks due today (or undated) — Overdue is rendered in its own dedicated collapsible section
    if (activeTabFilter === 'today') {
      if (options?.forKanbanColId === 'done') {
        return (
          isTaskCompleted &&
          ((task.completedAt && (task.completedAt.startsWith(todayStr) || formatLocalDate(new Date(task.completedAt)) === todayStr)) || task.dueDate === todayStr)
        );
      }
      return !isTaskCompleted && (!task.dueDate || task.dueDate === todayStr);
    }

    // 2b. Overdue tab: strictly active tasks whose dueDate is strictly before today
    if (activeTabFilter === 'overdue') {
      if (options?.forKanbanColId === 'done') {
        return false;
      }
      return !isTaskCompleted && Boolean(task.dueDate) && task.dueDate < todayStr;
    }

    // 3. Upcoming tab
    if (activeTabFilter === 'upcoming') {
      if (options?.forKanbanColId === 'done') {
        return false;
      }
      return !isTaskCompleted && Boolean(task.dueDate) && task.dueDate > todayStr;
    }

    // 4. Specific Date tab ('date')
    if (activeTabFilter === 'date') {
      if (options?.forKanbanColId === 'done') {
        return (
          isTaskCompleted &&
          ((task.completedAt && (task.completedAt.startsWith(selectedTaskDate) || formatLocalDate(new Date(task.completedAt)) === selectedTaskDate)) || task.dueDate === selectedTaskDate)
        );
      }
      return !isTaskCompleted && task.dueDate === selectedTaskDate;
    }

    // 5. All Active tab ('all')
    if (options?.forKanbanColId === 'done') {
      return (
        isTaskCompleted &&
        ((task.completedAt && task.completedAt.startsWith(todayStr)) || task.dueDate === todayStr)
      );
    }

    return !isTaskCompleted;
  };

  // Standalone Time-Bounded ScheduleItems (excluding items already linked to a TaskItem to prevent duplicates)
  const { standaloneScheduleItems, linkedScheduleByTaskId } = useMemo(() => {
    const taskIds = new Set(tasks.map(t => t.id));
    const linked = new Map<string, ScheduleItem>();
    const standalone: ScheduleItem[] = [];
    (scheduleItems || []).forEach(s => {
      if (s.taskId && taskIds.has(s.taskId)) {
        if (!linked.has(s.taskId)) linked.set(s.taskId, s);
      } else {
        standalone.push(s);
      }
    });
    return { standaloneScheduleItems: standalone, linkedScheduleByTaskId: linked };
  }, [scheduleItems, tasks]);

  const matchesScheduleContext = useCallback((s: ScheduleItem) => {
    if (deferredSearchQuery.trim()) {
      const q = deferredSearchQuery.trim().toLowerCase();
      const hit =
        s.title.toLowerCase().includes(q) ||
        (s.notes || '').toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q) ||
        (s.location || '').toLowerCase().includes(q) ||
        (s.source?.title || '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    if (selectedSourceFilter !== 'all') {
      if (selectedSourceFilter === 'linked') {
        if (!s.source) return false;
      } else if (selectedSourceFilter.startsWith('app:')) {
        const targetApp = selectedSourceFilter.slice(4);
        if (!s.source || s.source.app.toLowerCase() !== targetApp) return false;
      }
    }
    if (selectedCategory !== 'all') {
      if ((s.category || '').toLowerCase() !== selectedCategory.toLowerCase()) return false;
    }
    if (selectedPriority !== 'all') {
      const sp = selectedPriority.toLowerCase();
      const rawP = (s.priority || 'medium').toString().toLowerCase();
      const normalized = rawP === 'p1' || rawP === 'high' ? 'high' : rawP === 'p2' || rawP === 'p3' || rawP === 'medium' ? 'medium' : 'low';
      if (normalized !== sp) return false;
    }
    if (selectedGoal !== 'all' && s.goalId !== selectedGoal) return false;
    if (selectedProject !== 'all' && selectedGoal === 'all') return false;
    if (selectedTag !== 'all') return false;
    if (taskTypeFilter === 'goal' && !s.goalId) return false;
    if (taskTypeFilter === 'project') return false;
    if (selectedStageFilter !== 'all') {
      const stage = s.completed ? 'done' : 'todo';
      if (stage !== selectedStageFilter) return false;
    }
    if (selectedListId !== 'all' && selectedListId !== 'smart-today' && selectedListId !== 'inbox' && selectedListId !== 'list_inbox') {
      if (selectedListId === 'smart-alerts') {
        if (!s.reminderType || s.reminderType === 'none') return false;
      } else {
        return false;
      }
    }
    return true;
  }, [deferredSearchQuery, selectedSourceFilter, selectedCategory, selectedPriority, selectedGoal, selectedProject, selectedTag, taskTypeFilter, selectedStageFilter, selectedListId]);

  const matchesScheduleTab = useCallback((s: ScheduleItem, tab: 'all' | 'today' | 'overdue' | 'upcoming' | 'completed' | 'date' | 'archived') => {
    if (tab === 'archived') return false;
    if (!matchesScheduleContext(s)) return false;
    const isCompleting = completingScheduleIds.has(s.id);
    const isDone = Boolean(s.completed) && !isCompleting;
    if (tab === 'completed') return Boolean(s.completed) && !isCompleting;
    if (isDone) return false;
    if (tab === 'today') {
      return isScheduleItemOnDate(s, todayStr);
    }
    if (tab === 'overdue') {
      return (!s.repeatType || s.repeatType === 'none') && Boolean(s.date) && s.date < todayStr;
    }
    if (tab === 'upcoming') {
      return Boolean(s.date) && s.date > todayStr;
    }
    if (tab === 'date') {
      return isScheduleItemOnDate(s, selectedTaskDate);
    }
    return true;
  }, [matchesScheduleContext, todayStr, selectedTaskDate, completingScheduleIds]);

  // Pre-computed memoized counts for filter buttons in a single pass
  const filterCounts = useMemo(() => {
    const counts = { today: 0, overdue: 0, upcoming: 0, all: 0, completed: 0, date: 0, archived: 0 };
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      if (!matchesSearch(t)) continue;
      if (selectedCategory !== 'all') {
        const tagMatch = hasTagCaseInsensitive(t.tags, selectedCategory);
        const catMatch = (t.category || t.project || 'personal').toLowerCase() === selectedCategory.toLowerCase();
        if (!tagMatch && !catMatch) continue;
      }
      if (selectedPriority !== 'all' && t.priority !== selectedPriority) continue;
      if (selectedProject !== 'all' && t.project !== selectedProject) continue;
      if (selectedGoal !== 'all' && t.goalId !== selectedGoal) continue;
      if (selectedStageFilter !== 'all') {
        const taskStage = t.status || (t.completed ? 'done' : 'todo');
        if (taskStage !== selectedStageFilter) continue;
      }
      if (!matchesListAndTags(t)) continue;

      if (isTaskArchived(t)) {
        counts.archived++;
        continue;
      }

      const isDone = t.completed || t.status === 'done';
      if (isDone) {
        counts.completed++;
        continue;
      }
      counts.all++;
      if (!t.dueDate || t.dueDate === todayStr) {
        counts.today++;
      } else if (t.dueDate < todayStr) {
        counts.overdue++;
      } else if (t.dueDate > todayStr) {
        counts.upcoming++;
      }
      if (t.dueDate === selectedTaskDate) {
        counts.date++;
      }
    }

    for (let i = 0; i < standaloneScheduleItems.length; i++) {
      const s = standaloneScheduleItems[i];
      if (!matchesScheduleContext(s)) continue;
      if (s.completed) {
        counts.completed++;
        continue;
      }
      counts.all++;
      if (isScheduleItemOnDate(s, todayStr)) {
        counts.today++;
      } else if ((!s.repeatType || s.repeatType === 'none') && Boolean(s.date) && s.date < todayStr) {
        counts.overdue++;
      } else if (s.date && s.date > todayStr) {
        counts.upcoming++;
      }
      if (isScheduleItemOnDate(s, selectedTaskDate)) {
        counts.date++;
      }
    }

    return counts;
  }, [
    tasks,
    standaloneScheduleItems,
    matchesScheduleContext,
    deferredSearchQuery,
    selectedCategory,
    selectedPriority,
    selectedProject,
    selectedGoal,
    selectedStageFilter,
    selectedTag,
    selectedListId,
    todoLists,
    todayStr,
    selectedTaskDate,
  ]);

  const countForFilter = (tab: 'today' | 'overdue' | 'upcoming' | 'all' | 'completed' | 'date' | 'archived') => filterCounts[tab];

  // Count active tasks for a specific list or smart list
  const countForList = (listId: string) => {
    return tasks.filter(t => {
      if (isTaskArchived(t)) return false;
      const isDone = t.completed || t.status === 'done';
      if (isDone) return false;
      if (listId === 'all') {
        if (t.isSomeday) return false;
        const l = todoLists.find(item => item.id === t.listId);
        return !l?.excludeFromAll;
      }
      if (listId === 'smart-starred') return !!t.isStarred;
      if (listId === 'smart-today') return t.dueDate <= todayStr;
      if (listId === 'smart-alerts') return Array.isArray(t.alerts) && t.alerts.length > 0;
      if (listId === 'smart-someday') return !!t.isSomeday || t.listId === 'someday';
      if (listId === 'smart-next') return t.listId === 'next' || t.priority === 'high';
      return t.listId === listId || (!t.listId && listId === 'inbox');
    }).length;
  };

  // Quick task creation
  const handleQuickAddSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTaskTitle.trim()) return;

    const targetList =
      selectedListId && !selectedListId.startsWith('smart-') && selectedListId !== 'all'
        ? selectedListId
        : quickListId || 'inbox';

    const quadrantMap: Record<Priority, EisenhowerQuadrant> = {
      high: 'urgent_important',
      medium: 'not_urgent_important',
      low: 'urgent_not_important',
    };

    const taskCategory = quickCategory || (selectedCategory !== 'all' ? selectedCategory : 'work');
    const boundProj = projects.find(p => p.id === quickProjectId);
    const categoryName = DEFAULT_TASK_CATEGORIES.find(c => c.id === taskCategory)?.name || 'Work';

    addTask({
      title: quickTaskTitle.trim(),
      completed: false,
      priority: quickPriority,
      quadrant: quadrantMap[quickPriority] || 'urgent_important',
      dueDate: quickDueDate || todayStr,
      project: boundProj ? boundProj.name : categoryName,
      projectId: quickProjectId || undefined,
      goalId: quickGoalId || boundProj?.goalId || undefined,
      category: taskCategory,
      listId: targetList,
      isStarred: quickIsStarred,
      isSomeday: selectedListId === 'smart-someday',
      estimatedPomodoros: 1,
      subtasks: [],
      status: 'todo',
      recurring: 'none',
      updatedAt: new Date().toISOString(),
    });

    setQuickTaskTitle('');
    setQuickIsStarred(false);
    if (searchQuery) setSearchQuery('');
    if (taskTypeFilter !== 'all') setTaskTypeFilter('all');
    if (filter === 'completed' || filter === 'archived') setFilter('today');
    if (selectedPriority !== 'all' && quickPriority !== selectedPriority) setSelectedPriority('all');
    if (selectedCategory !== 'all' && taskCategory.toLowerCase() !== selectedCategory.toLowerCase()) setSelectedCategory('all');
    if (quickDueDate && quickDueDate > todayStr && filter === 'today') setFilter('all');
  };

  // Batch task creation (one per line)
  const handleBatchAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = quickBatchText
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    const targetList =
      selectedListId && !selectedListId.startsWith('smart-') && selectedListId !== 'all'
        ? selectedListId
        : quickListId || 'inbox';

    const quadrantMap: Record<Priority, EisenhowerQuadrant> = {
      high: 'urgent_important',
      medium: 'not_urgent_important',
      low: 'urgent_not_important',
    };

    const taskCategory = quickCategory || (selectedCategory !== 'all' ? selectedCategory : 'work');
    const boundProj = projects.find(p => p.id === quickProjectId);
    const categoryName = DEFAULT_TASK_CATEGORIES.find(c => c.id === taskCategory)?.name || 'Work';

    const newTasks = lines.map(line => ({
      title: line,
      completed: false,
      priority: quickPriority,
      quadrant: quadrantMap[quickPriority] || 'urgent_important',
      dueDate: quickDueDate || todayStr,
      project: boundProj ? boundProj.name : categoryName,
      projectId: quickProjectId || undefined,
      goalId: quickGoalId || boundProj?.goalId || undefined,
      category: taskCategory,
      listId: targetList,
      isStarred: quickIsStarred,
      isSomeday: selectedListId === 'smart-someday',
      estimatedPomodoros: 1,
      subtasks: [],
      status: 'todo' as TaskStatus,
      recurring: 'none' as const,
    }));

    batchAddTasks(newTasks);
    setQuickBatchText('');
    setIsBatchQuickAddOpen(false);
    if (searchQuery) setSearchQuery('');
    if (taskTypeFilter !== 'all') setTaskTypeFilter('all');
    if (filter === 'completed' || filter === 'archived') setFilter('today');
    if (selectedPriority !== 'all' && quickPriority !== selectedPriority) setSelectedPriority('all');
    if (selectedCategory !== 'all' && taskCategory.toLowerCase() !== selectedCategory.toLowerCase()) setSelectedCategory('all');
    if (quickDueDate && quickDueDate > todayStr && filter === 'today') setFilter('all');
  };

  // Stable global rank mapping so task numbers remain identical across all platforms and view tabs
  const taskGlobalRankMap = useMemo(() => {
    const map = new Map<string, number>();
    const used = new Set<number>();
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const explicit = typeof t.weight === 'number' && t.weight > 0 ? t.weight : typeof t.rank === 'number' && t.rank > 0 ? t.rank : typeof t.order === 'number' && t.order > 0 ? t.order : 0;
      if (explicit > 0) {
        map.set(t.id, explicit);
        used.add(explicit);
      }
    }
    let seq = 1;
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      if (!map.has(t.id)) {
        while (used.has(seq)) {
          seq++;
        }
        map.set(t.id, seq);
        used.add(seq);
        seq++;
      }
    }
    return map;
  }, [tasks]);

  const getUnifiedPriorityTier = (entry: { kind: 'task'; task: TaskItem } | { kind: 'event'; event: ScheduleItem }): number => {
    if (entry.kind === 'task') {
      const q = entry.task.quadrant;
      if (q === 'urgent_important') return 1;
      if (q === 'not_urgent_important') return 2;
      if (q === 'urgent_not_important') return 3;
      if (q === 'not_urgent_not_important' || q === 'neither') return 4;
      if (entry.task.priority === 'high') return 1;
      if (entry.task.priority === 'medium') return 2;
      if (entry.task.priority === 'low') return 4;
      return 4;
    }
    const p = (entry.event.priority || 'medium').toString().toLowerCase();
    if (p === 'p1' || p === 'high') return 1;
    if (p === 'p2' || p === 'medium') return 2;
    if (p === 'p3') return 3;
    return 4;
  };

  type UnifiedTaskListEntry =
    | { kind: 'task'; id: string; task: TaskItem; displayRank: number }
    | { kind: 'event'; id: string; event: ScheduleItem };

  const sortUnifiedEntries = useCallback((list: UnifiedTaskListEntry[], pinRecentId: string | null) => {
    list.sort((a, b) => {
      if (pinRecentId) {
        if (a.id === pinRecentId) return -1;
        if (b.id === pinRecentId) return 1;
      }
      if (!isSmartSort) {
        const orderA =
          a.kind === 'task'
            ? (typeof a.task.order === 'number' ? a.task.order : 0)
            : (typeof a.event.order === 'number' ? a.event.order : 0);
        const orderB =
          b.kind === 'task'
            ? (typeof b.task.order === 'number' ? b.task.order : 0)
            : (typeof b.event.order === 'number' ? b.event.order : 0);
        if (orderA !== orderB) {
          return orderB - orderA; // descending (largest order renders first)
        }
      }
      const tierDiff = getUnifiedPriorityTier(a) - getUnifiedPriorityTier(b);
      if (tierDiff !== 0) return tierDiff;
      if (a.kind === 'task' && b.kind === 'task') {
        return compareTasksWithRank(a.task, a.displayRank, b.task, b.displayRank);
      }
      const dateA = a.kind === 'task' ? (a.task.dueDate || '') : (a.event.date || '');
      const dateB = b.kind === 'task' ? (b.task.dueDate || '') : (b.event.date || '');
      if (dateA !== dateB) {
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateA < dateB ? -1 : 1;
      }
      const timeA = a.kind === 'task' ? (a.task.dueTime || '') : (a.event.startTime || '');
      const timeB = b.kind === 'task' ? (b.task.dueTime || '') : (b.event.startTime || '');
      return timeA < timeB ? -1 : timeA > timeB ? 1 : 0;
    });
    return list;
  }, [isSmartSort]);

  // Build ONLY the active tab's sorted entries (and overdue section when on 'today') in a single pass
  const { displayedListEntries, overdueListEntries, matchingTaskIds } = useMemo(() => {
    const activeEntries: UnifiedTaskListEntry[] = [];
    const overdueEntries: UnifiedTaskListEntry[] = [];
    const matchedIds: string[] = [];
    const collectOverdue = filter === 'today';

    for (let tIdx = 0; tIdx < tasks.length; tIdx++) {
      const task = tasks[tIdx];
      const matchActive = matchesFilterTab(task, { overrideFilter: filter });
      const matchOverdue = collectOverdue && matchesFilterTab(task, { overrideFilter: 'overdue' });
      if (!matchActive && !matchOverdue) continue;

      const explicit = typeof task.weight === 'number' && task.weight > 0 ? task.weight : typeof task.rank === 'number' && task.rank > 0 ? task.rank : typeof task.order === 'number' && task.order > 0 ? task.order : 0;
      const displayRank = explicit > 0 ? explicit : (taskGlobalRankMap.get(task.id) ?? (tIdx + 1));
      const entry: UnifiedTaskListEntry = { kind: 'task', id: task.id, task, displayRank };

      if (matchActive) {
        activeEntries.push(entry);
        matchedIds.push(task.id);
      }
      if (matchOverdue) {
        overdueEntries.push(entry);
      }
    }

    for (let sIdx = 0; sIdx < standaloneScheduleItems.length; sIdx++) {
      const event = standaloneScheduleItems[sIdx];
      if (matchesScheduleTab(event, filter)) {
        activeEntries.push({ kind: 'event', id: event.id, event });
      }
      if (collectOverdue && matchesScheduleTab(event, 'overdue')) {
        overdueEntries.push({ kind: 'event', id: event.id, event });
      }
    }

    sortUnifiedEntries(activeEntries, recentlyCreatedTaskId);
    if (collectOverdue && overdueEntries.length > 1) {
      sortUnifiedEntries(overdueEntries, null);
    }

    return {
      displayedListEntries: activeEntries,
      overdueListEntries: overdueEntries,
      matchingTaskIds: matchedIds,
    };
  }, [
    tasks,
    standaloneScheduleItems,
    taskGlobalRankMap,
    matchesScheduleTab,
    sortUnifiedEntries,
    filter,
    isSmartSort,
    selectedTaskDate,
    todayStr,
    selectedCategory,
    selectedPriority,
    selectedGoal,
    selectedProject,
    selectedStageFilter,
    taskTypeFilter,
    deferredSearchQuery,
    selectedTag,
    selectedListId,
    recentlyCreatedTaskId,
    completingTaskIds,
  ]);

  displayedEntriesRef.current = displayedListEntries;
  overdueEntriesRef.current = overdueListEntries;

  const handleBulkRescheduleOverdue = useCallback((target: 'today' | 'tomorrow' | 'next_week') => {
    if (overdueListEntries.length === 0) return;
    const targetDateObj = new Date();
    if (target === 'tomorrow') {
      targetDateObj.setDate(targetDateObj.getDate() + 1);
    } else if (target === 'next_week') {
      targetDateObj.setDate(targetDateObj.getDate() + 7);
    }
    const targetDateStr = formatLocalDate(targetDateObj);
    const label = target === 'today' ? 'Today' : target === 'tomorrow' ? 'Tomorrow' : 'Next Week';

    let movedCount = 0;
    overdueListEntries.forEach(entry => {
      if (entry.kind === 'task') {
        updateTask({ ...entry.task, dueDate: targetDateStr });
        movedCount++;
      } else {
        updateScheduleItem({ ...entry.event, date: targetDateStr });
        movedCount++;
      }
    });

    try {
      soundEngine?.playSuccessChime?.();
      haptics.toggle();
    } catch {}
    pushNotification(
      'Overdue Rescheduled',
      `Moved ${movedCount} overdue ${movedCount === 1 ? 'item' : 'items'} to ${label}.`,
      'task'
    );
  }, [overdueListEntries, updateTask, updateScheduleItem, soundEngine, pushNotification]);

  const todayDisplayHeader = useMemo(() => {
    try {
      return new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    } catch {
      return todayStr;
    }
  }, [todayStr]);

  // Completed tasks matching current context filters (memoized, excluding archived)
  const completedTasks = useMemo(() => {
    const matched = tasks.filter(t => !isTaskArchived(t) && (t.completed || t.status === 'done') && matchesPriorityAndProject(t));
    if (!isCompletedSectionOpen) return matched;
    return matched.sort((a, b) => ((b.completedAt || b.dueDate) || '').localeCompare((a.completedAt || a.dueDate) || ''));
  }, [tasks, isCompletedSectionOpen, selectedCategory, selectedPriority, selectedGoal, selectedProject, deferredSearchQuery, selectedTag, selectedListId]);

  const completedScheduleItems = useMemo(() => {
    return standaloneScheduleItems
      .filter(s => Boolean(s.completed) && matchesScheduleContext(s))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [standaloneScheduleItems, matchesScheduleContext]);

  const handleMatrixAddTask = useCallback((quad: EisenhowerQuadrant) => {
    openAddTask(undefined, quad);
  }, [openAddTask]);

  const handleMatrixFilterCategory = useCallback((catId: string) => {
    setSelectedCategory(prev => (prev === catId ? 'all' : catId));
  }, []);

  const handleMatrixFilterTag = useCallback((tag: string) => {
    setSelectedTag(prev => (prev === tag ? 'all' : tag));
  }, []);

  const handleMatrixFilterProject = useCallback((proj: string) => {
    setSelectedProject(prev => (prev === proj ? 'all' : proj));
  }, []);

  const availableSourceApps = useMemo(() => {
    const apps = new Set<string>();
    for (const t of tasks) {
      if (t.source?.app) apps.add(t.source.app.toLowerCase());
    }
    for (const s of scheduleItems || []) {
      if (s.source?.app) apps.add(s.source.app.toLowerCase());
    }
    return Array.from(apps).sort();
  }, [tasks, scheduleItems]);

  const activeFilterCount =
    (selectedCategory !== 'all' ? 1 : 0) +
    (selectedSourceFilter !== 'all' ? 1 : 0) +
    (selectedListId !== 'all' ? 1 : 0) +
    (selectedGoal !== 'all' || selectedProject !== 'all' ? 1 : 0);

  return (
    <div className={`w-full min-w-0 max-w-full flex-1 min-h-0 flex flex-col ${viewMode === 'matrix' ? 'h-full overflow-hidden space-y-1' : 'space-y-2.5 sm:space-y-3 pb-4'}`}>
      {/* Single-Row Unified View Switcher & Right-Aligned Icon Controls (Search, Filter, Extra, +) */}
      <div
        data-testid="tasks-toolbar"
        className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-[18px] bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-1.5 w-full min-w-0 max-w-full relative z-30 shrink-0 flex-nowrap"
      >
        {/* Left: Shrinkable / Scrollable Segmented View Switcher (List | Events | Matrix | Reports) */}
        <div className="inline-flex items-center p-0.5 rounded-full bg-slate-100/95 dark:bg-slate-800/95 text-xs flex-1 min-w-0 gap-[2px] border border-slate-200/60 dark:border-slate-700/60 overflow-x-auto scrollbar-none max-w-fit">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            title="Tasks View"
            className={`flex items-center justify-center gap-1 py-1 px-2.5 sm:px-3 ${
              viewMode === 'list' ? 'rounded-full' : 'rounded-l-full rounded-r-[6px]'
            } font-semibold text-xs transition-[background-color,color] duration-[160ms] cursor-pointer shrink-0 ${
              viewMode === 'list'
                ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span>Tasks</span>
            <span className={`text-[10px] font-mono ${viewMode === 'list' ? 'text-white/85' : 'opacity-70'}`}>
              {countForFilter('all')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('events')}
            title="Timeline & Time-Blocking Schedule"
            className={`flex items-center justify-center gap-1 py-1 px-2.5 sm:px-3 ${
              viewMode === 'events' ? 'rounded-full' : 'rounded-[6px]'
            } font-semibold text-xs transition-[background-color,color] duration-[160ms] cursor-pointer shrink-0 ${
              viewMode === 'events'
                ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
            <span>Timeline</span>
            <span className={`text-[10px] font-mono ${viewMode === 'events' ? 'text-white/85' : 'opacity-70'}`}>
              {(scheduleItems || []).length}
            </span>
          </button>
          <button
            type="button"
            onPointerEnter={() => prefetchChunk('eisenhower')}
            onTouchStart={() => prefetchChunk('eisenhower')}
            onFocus={() => prefetchChunk('eisenhower')}
            onClick={() => setViewMode('matrix')}
            title="Eisenhower Priority Matrix"
            className={`flex items-center justify-center gap-1 py-1 px-2.5 sm:px-3 ${
              viewMode === 'matrix' ? 'rounded-full' : 'rounded-[6px]'
            } font-semibold text-xs transition-[background-color,color] duration-[160ms] cursor-pointer shrink-0 ${
              viewMode === 'matrix'
                ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
            }`}
          >
            <EisenhowerIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xs:inline">Matrix</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('reports')}
            title="Task Analytics & Velocity Reports"
            className={`flex items-center justify-center py-1 px-2.5 ${
              viewMode === 'reports' ? 'rounded-full' : 'rounded-r-full rounded-l-[6px]'
            } font-semibold text-xs transition-[background-color,color] duration-[160ms] cursor-pointer shrink-0 ${
              viewMode === 'reports'
                ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>

        {/* Right: Fixed Order Icon-Only Controls (Search, Filter, Extra/Batch, +) */}
        <div
          data-testid="tasks-toolbar-actions"
          className="flex items-center justify-end gap-1 shrink-0 ml-auto flex-nowrap"
        >
          {isBulkSelectMode && (
            <button
              type="button"
              onClick={() => {
                setIsBulkSelectMode(false);
                setSelectedBulkIds(new Set());
              }}
              className="px-2.5 min-h-[44px] rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-2xs transition cursor-pointer flex items-center gap-1 shrink-0"
              title="Exit Bulk Selection Mode"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Done ({selectedBulkIds.size})</span>
            </button>
          )}

          {viewMode === 'list' && (
            <ToolbarIconButton
              id="btn-task-search-toggle"
              testId="toolbar-search"
              active={Boolean(isSearchExpanded || searchQuery)}
              label={searchQuery ? `Search tasks (${matchingTaskIds.length} results)` : 'Search tasks by title or #tag'}
              icon={<Search className="w-4 h-4" />}
              onClick={() => {
                setIsSearchExpanded(prev => {
                  const next = !prev;
                  if (next) {
                    window.setTimeout(() => {
                      document.getElementById('input-task-global-search')?.focus();
                    }, 30);
                  } else {
                    setSearchQuery('');
                  }
                  return next;
                });
              }}
            />
          )}

          {viewMode === 'list' && (
            <div className="relative shrink-0">
              <span ref={taskFilterAnchorRef} className="inline-flex shrink-0">
                <ToolbarIconButton
                  id="btn-task-filters-popover"
                  testId="toolbar-filter"
                  active={isFilterPopoverOpen}
                  hasDot={activeFilterCount > 0}
                  label={activeFilterCount > 0 ? `Filters & Smart Sort (${activeFilterCount} active)` : 'Filters & Smart Sort'}
                  icon={<Sliders className="w-4 h-4" />}
                  onClick={() => setIsFilterPopoverOpen(prev => !prev)}
                />
              </span>

              <AnchoredPopover
                isOpen={isFilterPopoverOpen}
                anchorRef={taskFilterAnchorRef}
                onClose={() => setIsFilterPopoverOpen(false)}
                placement="bottom-end"
                path="popover:task-filter"
                role="dialog"
                ariaLabel="Task filters and sort"
                className="w-72 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xl p-3 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-2">
                  <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Filters & Sort</span>
                  </span>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory('all');
                        setSelectedSourceFilter('all');
                        setSelectedListId('all');
                        setSelectedPriority('all');
                        setSelectedProject('all');
                        setSelectedGoal('all');
                        setTaskTypeFilter('all');
                      }}
                      className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Reset all
                    </button>
                  )}
                </div>

                {/* Filter by Tag */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                    Tag
                  </label>
                  <select
                    id="select-task-category-filter"
                    value={selectedCategory}
                    onChange={e => {
                      setSelectedCategory(e.target.value);
                      setSelectedListId('all');
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 font-medium cursor-pointer focus:outline-none"
                  >
                    <option value="all">All Tags</option>
                    {tags.map(t => (
                      <option key={t.id || t.name} value={t.name}>
                        {formatTagLabel(t.name)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Filter by External Source */}
                {(availableSourceApps.length > 0 || selectedSourceFilter !== 'all') && (
                  <div className="space-y-1">
                    <label
                      htmlFor="select-task-source-filter"
                      className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500"
                    >
                      Source
                    </label>
                    <select
                      id="select-task-source-filter"
                      value={selectedSourceFilter}
                      onChange={e => setSelectedSourceFilter(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 font-medium cursor-pointer focus:outline-none"
                    >
                      <option value="all">All Sources</option>
                      <option value="linked">Linked (Any App)</option>
                      {availableSourceApps.map(app => (
                        <option key={app} value={`app:${app}`}>
                          {app.charAt(0).toUpperCase() + app.slice(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Filter by Goal / Project */}
                {(goals || []).length > 0 && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                      Goal / Project
                    </label>
                    <select
                      value={selectedGoal}
                      onChange={e => {
                        const val = e.target.value;
                        setSelectedGoal(val);
                        if (val === 'all') {
                          setSelectedProject('all');
                        } else {
                          const matched = goals.find(g => g.id === val);
                          setSelectedProject(matched?.title || 'all');
                        }
                      }}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 font-medium cursor-pointer focus:outline-none"
                    >
                      <option value="all">All Goals</option>
                      {(goals || [])
                        .filter(g => !g.archived || g.id === selectedGoal)
                        .map(g => (
                          <option key={g.id} value={g.id}>
                            {g.title}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                {/* Smart Sort & Quick Utilities */}
                <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-1">
                  <button
                    id="btn-task-smart-sort"
                    type="button"
                    onClick={toggleSmartSort}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-medium transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      <span>Eisenhower Smart Sort</span>
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold uppercase ${
                      isSmartSort
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-slate-200 dark:bg-zinc-800 text-slate-500'
                    }`}>
                      {isSmartSort ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFilterPopoverOpen(false);
                      openEntitiesModal('tags');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-medium transition cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Manage Tags</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFilterPopoverOpen(false);
                      setIsBulkSelectMode(!isBulkSelectMode);
                      if (isBulkSelectMode) setSelectedBulkIds(new Set());
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-medium transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <CheckSquare className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Bulk Selection Mode</span>
                    </span>
                    {isBulkSelectMode && <span className="text-[10px] font-bold text-indigo-600">Active</span>}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsFilterPopoverOpen(false);
                      setIsBatchModalOpen(true);
                    }}
                    className="min-[360px]:hidden w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200 font-medium transition cursor-pointer"
                  >
                    <ListTodo className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Batch Quick-Add Tasks</span>
                  </button>
                </div>
              </AnchoredPopover>
            </div>
          )}

          {viewMode !== 'events' && viewMode !== 'reports' && (
            <ToolbarIconButton
              testId="toolbar-bulk"
              label="Batch Quick-Add Multiple Tasks"
              icon={<ListTodo className="w-4 h-4" />}
              onClick={() => setIsBatchModalOpen(true)}
              className="hidden min-[360px]:inline-flex"
            />
          )}

          <AddIconButton
            id="btn-open-add-task"
            onClick={() => (viewMode === 'events' ? openAddEvent() : openAddTask())}
            label={viewMode === 'events' ? 'Add scheduled timeline block' : 'Add task'}
            variant="indigo"
            size="sm"
          />
        </div>
      </div>

      {/* Expandable Search Input Directly Below Toolbar */}
      {viewMode === 'list' && (
        <SmoothCollapse isOpen={Boolean(isSearchExpanded || searchQuery.length > 0)}>
          <div className="bg-[var(--ui-surface)] rounded-2xl border border-[var(--ui-list-card-border)] p-2 flex items-center gap-2 shadow-2xs">
            <div className="relative flex-1 flex items-center">
              <Search className="absolute left-3 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input
                id="input-task-global-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('');
                    setIsSearchExpanded(false);
                  }
                }}
                placeholder="Search tasks by title or #tag..."
                className="w-full pl-8.5 pr-8 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/40"
              />
              {(searchQuery || isSearchExpanded) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsSearchExpanded(false);
                  }}
                  className="absolute right-2 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  title="Close search"
                  aria-label="Close search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </SmoothCollapse>
      )}

      {/* Offline Pending Queue Summary Card (shown only when a sync target is configured) */}
      {(joplinSyncSettings.primaryTarget !== 'none' ||
        Object.values(joplinSyncSettings.drives || {}).some((d) => Boolean(d?.autoBackupEnabled))) &&
        (!isOnline || offlinePendingQueue.length > 0) && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <CloudOff className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {isOnline ? 'Pending Offline Synchronizations' : 'Offline Mode Active'}
              </div>
              <div className="text-[11px] text-amber-700 dark:text-amber-400">
                {offlinePendingQueue.length} operation{offlinePendingQueue.length === 1 ? '' : 's'} waiting to sync across connected drives.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={retryOfflineQueue}
            disabled={!isOnline}
            className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Sync Now</span>
          </button>
        </div>
      )}

      {/* Unified Single-Row Tasks Toolbar (Strictly scoped to Tasks list view so Timeline & Reports never jump) */}
      {viewMode === 'list' && (() => {
        const todayLeftCount = countForFilter('today');
        const overdueCount = countForFilter('overdue');
        const upcomingCount = countForFilter('upcoming');
        const dateCount = countForFilter('date');
        const allCount = countForFilter('all');
        const completedCount = countForFilter('completed');
        const archivedCount = countForFilter('archived');

        return (
          <div className="space-y-2 w-full min-w-0 max-w-full shrink-0 relative z-20">
            {/* Compact HeroNumber Header (no add button — toolbar + remains) */}
            {allCount === 0 ? (
              <SoftCard
                tone="lavender"
                padding="none"
                data-tasks-summary="empty"
                className="px-[14px] py-[12px] rounded-[20px] flex items-center min-w-0"
              >
                <span className="text-xs font-semibold text-[var(--ui-muted)] truncate">
                  No tasks yet — tap + to add a task
                </span>
              </SoftCard>
            ) : (
              <SoftCard
                tone="lavender"
                padding="none"
                data-tasks-summary="compact"
                className="px-[14px] py-[12px] flex items-center justify-between gap-2 rounded-[20px]"
              >
                <HeroNumber
                  label="Today"
                  value={todayLeftCount}
                  durationMs={0}
                  compact
                  inlineLabel
                  sublabel={
                    overdueCount > 0
                      ? `${todayLeftCount === 1 ? 'task' : 'tasks'} left today · ${overdueCount} overdue`
                      : `${todayLeftCount === 1 ? 'task' : 'tasks'} left today · ${completedCount} done`
                  }
                />
              </SoftCard>
            )}

            {/* Full-Width Icon-Only FilterChip Row (Selected expands to icon + label + count) */}
            <div
              data-testid="tasks-chip-row"
              className="bg-[var(--ui-surface)] rounded-2xl border border-[var(--ui-divider-dash)] p-1.5 w-full min-w-0 max-w-full shrink-0 relative z-20"
            >
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-none min-w-0 flex-nowrap w-full">
                <FilterChip
                  selected={filter === 'today'}
                  tone="butter"
                  onSelect={() => setFilter('today')}
                  label="Today"
                  count={todayLeftCount}
                  icon={<Sun className={`w-4 h-4 shrink-0 ${filter === 'today' ? 'text-current' : 'text-amber-500'}`} />}
                />

                {(overdueCount > 0 || filter === 'overdue') && (
                  <FilterChip
                    selected={filter === 'overdue'}
                    tone="pink"
                    onSelect={() => setFilter('overdue')}
                    label="Overdue"
                    count={overdueCount}
                    icon={<OverdueIcon className={`w-4 h-4 shrink-0 ${filter === 'overdue' ? 'text-current' : 'text-rose-500'}`} />}
                  />
                )}

                <FilterChip
                  selected={filter === 'upcoming'}
                  tone="lavender"
                  onSelect={() => setFilter('upcoming')}
                  label="Upcoming"
                  count={upcomingCount}
                  icon={<Clock className={`w-4 h-4 shrink-0 ${filter === 'upcoming' ? 'text-current' : 'text-indigo-500'}`} />}
                />

                <FilterChip
                  selected={filter === 'date'}
                  tone="peach"
                  onSelect={() => setFilter('date')}
                  label="Date"
                  count={dateCount}
                  icon={<Calendar className={`w-4 h-4 shrink-0 ${filter === 'date' ? 'text-current' : 'text-rose-500'}`} />}
                />

                <FilterChip
                  selected={filter === 'all'}
                  tone="cream"
                  onSelect={() => setFilter('all')}
                  label="All"
                  count={allCount}
                  icon={<Layers className={`w-4 h-4 shrink-0 ${filter === 'all' ? 'text-current' : 'text-indigo-500'}`} />}
                />

                <FilterChip
                  selected={filter === 'completed'}
                  tone="sage"
                  onSelect={() => setFilter('completed')}
                  label="Done"
                  count={completedCount}
                  icon={<Check className={`w-4 h-4 shrink-0 ${filter === 'completed' ? 'text-current' : 'text-emerald-600 dark:text-emerald-400'}`} />}
                />

                <FilterChip
                  selected={filter === 'archived'}
                  tone="default"
                  onSelect={() => setFilter('archived')}
                  label="Archived"
                  count={archivedCount}
                  icon={<Archive className={`w-4 h-4 shrink-0 ${filter === 'archived' ? 'text-current' : 'text-slate-500 dark:text-zinc-400'}`} />}
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Quiet Active Filter Context Bar if secondary filters are applied */}
      {viewMode === 'list' && (selectedCategory !== 'all' || selectedListId !== 'all' || selectedProject !== 'all' || selectedGoal !== 'all') && (
        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400">Filtered by:</span>
            {selectedCategory !== 'all' && (
              <InlineTagMeta tag={selectedCategory} appTags={tags} className="text-xs" />
            )}
            {selectedListId !== 'all' && (
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {todoLists.find(l => l.id === selectedListId)?.name || selectedListId}
              </span>
            )}
            {selectedGoal !== 'all' && (
              <span className="font-semibold text-purple-600 dark:text-purple-400">
                {goals.find(g => g.id === selectedGoal)?.title || selectedGoal}
              </span>
            )}
          </div>
          <button
            onClick={() => {
              setSelectedCategory('all');
              setSelectedListId('all');
              setSelectedPriority('all');
              setSelectedProject('all');
              setSelectedGoal('all');
              setTaskTypeFilter('all');
            }}
            className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition ml-2 shrink-0 cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      {/* Date Carousel Strip when By Date filter is active in Tasks list */}
      {viewMode === 'list' && filter === 'date' && (
        <div className="animate-view-enter">
          <ScrollableCompactDateStrip
            selectedDateStr={selectedTaskDate}
            onSelectDate={setSelectedTaskDate}
            storageKey="tasks_list"
            defaultFinish="clean"
            defaultShape="circle"
            defaultTheme="cobalt"
            className="my-1"
          />
        </div>
      )}

      {/* Unified One-for-All Timeline View (Clubs Spine + Structured + 24h Grid into one responsive workspace) */}
      {viewMode === 'events' && (
        <Suspense fallback={<div className="h-64 rounded-3xl bg-slate-200/50 dark:bg-slate-800/40 animate-pulse" />}>
          <PlannerPage embedded />
        </Suspense>
      )}

      {/* Tasks List View (Includes Tasks + Time-Bounded Blocks/Events) */}
      {viewMode === 'list' && (() => {
        const activeTagFilterLower = cleanTagName(deferredSearchQuery).toLowerCase();
        const renderEntriesGroup = (groupEntries: UnifiedTaskListEntry[], groupKey: string) => {
          const rawWindowLimit = getGroupWindowLimit(groupKey);
          const groupWindowLimit = deferredSearchQuery.trim()
            ? Math.min(rawWindowLimit, MAX_RENDERED_SEARCH_ROWS)
            : rawWindowLimit;
          const visibleEntries = groupEntries.length > groupWindowLimit
            ? groupEntries.slice(0, groupWindowLimit)
            : groupEntries;
          const remainingCount = groupEntries.length - visibleEntries.length;
          const groupRowPerfClass = groupEntries.length > 150 ? 'cv-list-row' : '';
          return (
          <div
            key={groupKey}
            className="space-y-[3px] ui-list-stack--funky"
          >
            {visibleEntries.map((entry, idx) => {
              const petalPos = getPetalPosition(idx, visibleEntries.length);
              const isExpanded = !!expandedSubtasks[entry.id];
              const groupRadiusClass = isExpanded
                ? 'rounded-[20px] my-1.5 shadow-sm ring-1 ring-indigo-500/20 dark:ring-indigo-400/20'
                : petalPos === 'SINGLE'
                ? 'rounded-[20px]'
                : petalPos === 'TOP'
                ? 'rounded-t-[20px] rounded-b-[6px]'
                : petalPos === 'BOTTOM'
                ? 'rounded-t-[6px] rounded-b-[20px]'
                : 'rounded-[6px]';

              const isFirstStagger = shouldStaggerTask(idx);
              const wrapFirstStagger = (node: React.ReactNode, itemKey: string) => (
                <div
                  key={itemKey}
                  className={isFirstStagger ? 'animate-first-stagger' : undefined}
                  style={isFirstStagger ? getTaskStaggerStyle(idx) : undefined}
                >
                  {node}
                </div>
              );

              if (entry.kind === 'event') {
                const sched = entry.event;
                const schedAnimKey = `sched_${sched.id}`;
                const isCelebratingSched = celebratingTaskId === schedAnimKey;
                const isSchedLeaving = leavingScheduleIds.has(sched.id);
                return wrapFirstStagger(
                  <RowLeaveCollapse
                    entryId={sched.id}
                    isLeaving={isSchedLeaving}
                    onLeaveDone={handleScheduleLeaveDone}
                  >
                    <ScheduleEventListRow
                      sched={sched}
                      todayStr={todayStr}
                      groupRadiusClass={groupRadiusClass}
                      rowPerfClass={groupRowPerfClass}
                      isExpanded={isExpanded && !isSchedLeaving}
                      isCompletingSched={completingScheduleIds.has(sched.id)}
                      isFadingSched={fadingScheduleIds.has(sched.id)}
                      isAnimating={animatingTaskId === schedAnimKey}
                      isCelebrating={isCelebratingSched}
                      celebrationKey={isCelebratingSched ? taskCelebrationKey : 0}
                      isDraggingThis={draggedTaskId === sched.id}
                      dropPositionOnThis={dragOverTaskId === sched.id ? dropPosition : null}
                      clashWarning={
                        eventClashesByDate
                          .get(
                            filter === 'date'
                              ? selectedTaskDate
                              : groupKey === 'today'
                              ? todayStr
                              : sched.date
                          )
                          ?.get(sched.id)?.[0]?.message ||
                        eventClashesByDate.get(sched.date)?.get(sched.id)?.[0]?.message
                      }
                      onRowPointerDown={rowDragHandlers.onPointerDown}
                      onRowContextMenu={rowDragHandlers.onContextMenu}
                      onOpenEditEvent={openEditEvent}
                      onToggleScheduleWithAnim={handleToggleScheduleWithAnim}
                      onToggleExpand={toggleSubtasksView}
                      onDeleteScheduleItem={deleteScheduleItem}
                    />
                  </RowLeaveCollapse>,
                  `event_${sched.id}`
                );
              }

              const task = entry.task;
              const isTaskLeaving = leavingTaskIds.has(task.id);
              const isActiveFocusTask =
                focus.session.itemType === 'task' &&
                focus.session.itemId === task.id &&
                focus.session.status !== 'idle';
              const savedTaskFocus = focus.pausedByItem[makeFocusItemKey('task', task.id)];
              const isThisTaskFocused = isActiveFocusTask || Boolean(savedTaskFocus && savedTaskFocus.remainingSec > 0);
              const isTaskRunningInPiP = isActiveFocusTask;
              const isCelebratingTask = celebratingTaskId === task.id;

              return wrapFirstStagger(
                <RowLeaveCollapse
                  entryId={task.id}
                  isLeaving={isTaskLeaving}
                  onLeaveDone={handleTaskLeaveDone}
                >
                  <TaskListRow
                    task={task}
                    linkedSched={linkedScheduleByTaskId.get(task.id)}
                    todayStr={todayStr}
                    groupRadiusClass={groupRadiusClass}
                    rowPerfClass={groupRowPerfClass}
                    uiMode={effectiveMode}
                    isExpanded={isExpanded && !isTaskLeaving}
                    inlineSubtaskDraft={isExpanded ? (inlineSubtaskText[task.id] || '') : ''}
                    isCompleting={completingTaskIds.has(task.id)}
                    isFading={fadingTaskIds.has(task.id)}
                    isAnimating={animatingTaskId === task.id}
                    isCelebrating={isCelebratingTask}
                    celebrationKey={isCelebratingTask ? taskCelebrationKey : 0}
                    isBulkSelectMode={isBulkSelectMode}
                    isBulkSelected={selectedBulkIds.has(task.id)}
                    isDraggingThis={draggedTaskId === task.id}
                    dropPositionOnThis={dragOverTaskId === task.id ? dropPosition : null}
                    isRecentlyCreated={recentlyCreatedTaskId === task.id}
                    isTaskRunningInPiP={isTaskRunningInPiP}
                    isThisTaskFocused={isThisTaskFocused}
                    isPomRunning={isActiveFocusTask && focus.session.status === 'running'}
                    focusTimeRemaining={
                      isActiveFocusTask
                        ? focus.session.remainingSec
                        : savedTaskFocus?.remainingSec || 0
                    }
                    isArchived={isTaskArchived(task)}
                    activeTagFilterLower={isExpanded ? activeTagFilterLower : ''}
                    goals={goals}
                    tags={tags}
                    onRowPointerDown={rowDragHandlers.onPointerDown}
                    onRowContextMenu={rowDragHandlers.onContextMenu}
                    onRowClick={handleRowClick}
                    onToggleBulkId={handleToggleBulkId}
                    onToggleTaskWithAnim={handleToggleTaskWithAnim}
                    onToggleExpand={toggleSubtasksView}
                    onToggleArchiveTask={handleToggleArchiveTask}
                    onToggleSubtask={handleToggleSubtaskRow}
                    onInlineSubtaskChange={handleInlineSubtaskChange}
                    onAddInlineSubtask={handleAddInlineSubtask}
                    onCycleEisenhower={handleCycleEisenhower}
                    onTagFilterClick={handleTagFilterClick}
                    onUpdateTaskGoal={handleUpdateTaskGoal}
                    onOpenEditTask={openEditTask}
                    onFocusAction={handleFocusAction}
                  />
                </RowLeaveCollapse>,
                task.id
              );
            })}
            <ListWindowSentinel
              remaining={remainingCount}
              step={LIST_WINDOW_STEP}
              onLoadMore={() => expandGroupWindow(groupKey)}
            />
          </div>
          );
        };

        const isTodayEmpty = displayedListEntries.length === 0 && (filter !== 'today' || overdueListEntries.length === 0);

        return (
          <div className="space-y-3">
            {isTodayEmpty ? (
              <SoftCard
                tone="cream"
                padding="lg"
                className="text-center space-y-3 rounded-[24px]"
              >
                <div className="w-12 h-12 rounded-2xl bg-[var(--ui-surface)] border border-dashed border-[var(--ui-stitch-border)] text-[var(--ui-brand)] mx-auto flex items-center justify-center">
                  <CheckSquare className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-extrabold text-[var(--ui-ink)]">
                    {searchQuery
                      ? `No matches for "${searchQuery}"`
                      : filter === 'overdue'
                      ? 'All caught up!'
                      : filter === 'archived'
                      ? 'No archived tasks'
                      : filter === 'completed'
                      ? 'No completed tasks yet'
                      : 'Nothing scheduled here'}
                  </h4>
                  <p className="text-xs text-[var(--ui-muted)] max-w-xs mx-auto leading-relaxed">
                    {searchQuery
                      ? 'Try a different keyword or clear the search filter.'
                      : filter === 'overdue'
                      ? 'Zero overdue tasks right now — enjoy the breathing room.'
                      : filter === 'archived'
                      ? 'Archived tasks stay tucked away here whenever you need them.'
                      : filter === 'completed'
                      ? 'Check off a task to celebrate your progress here.'
                      : 'Tap + to add your first task for this view.'}
                  </p>
                </div>
                {(searchQuery || filter === 'overdue' || filter === 'archived' || filter === 'completed') && (
                  <div className="pt-1 flex justify-center">
                    {searchQuery ? (
                      <StitchButton variant="secondary" onClick={() => setSearchQuery('')}>
                        <X className="w-4 h-4" />
                        <span>Clear Search</span>
                      </StitchButton>
                    ) : (
                      <StitchButton variant="secondary" onClick={() => setFilter('all')}>
                        <Layers className="w-4 h-4" />
                        <span>View All Tasks</span>
                      </StitchButton>
                    )}
                  </div>
                )}
              </SoftCard>
            ) : filter === 'today' ? (
              <div className="space-y-3">
                {/* 1. Unified Overdue Container: Header AND Overdue Items enclosed together inside one card shell */}
                {overdueListEntries.length > 0 && (
                  <div className="rounded-[24px] bg-rose-50/65 dark:bg-rose-950/25 border border-rose-200/90 dark:border-rose-900/65 overflow-hidden shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-rose-100/65 dark:bg-rose-950/45">
                      <button
                        type="button"
                        onClick={toggleOverdueSection}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer select-none"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${isOverdueSectionOpen ? 'rotate-90' : ''}`}
                        />
                        <OverdueIcon className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span>Overdue</span>
                        <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-sans font-bold tabular-nums leading-none shadow-2xs">
                          {overdueListEntries.length}
                        </span>
                      </button>

                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10.5px] font-semibold text-rose-600/80 dark:text-rose-400/80 mr-0.5 hidden sm:inline">
                          Reschedule all:
                        </span>
                        <button
                          type="button"
                          onClick={() => handleBulkRescheduleOverdue('today')}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 hover:bg-rose-600 hover:text-white text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/70 text-[11px] font-semibold transition cursor-pointer active:scale-95"
                          title="Move all overdue items to Today"
                        >
                          → Today
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkRescheduleOverdue('tomorrow')}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 hover:bg-slate-800 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-zinc-700 text-[11px] font-semibold transition cursor-pointer active:scale-95"
                          title="Postpone all overdue items to Tomorrow"
                        >
                          Tomorrow
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBulkRescheduleOverdue('next_week')}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 hover:bg-slate-800 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-zinc-700 text-[11px] font-semibold transition cursor-pointer active:scale-95"
                          title="Move all overdue items to Next Week"
                        >
                          +7d
                        </button>
                      </div>
                    </div>

                    <SmoothCollapse isOpen={isOverdueSectionOpen} disableSiblingSlide path="section:overdue">
                      <div className="p-1.5 pt-1 border-t border-rose-200/70 dark:border-rose-900/50">
                        {renderEntriesGroup(overdueListEntries, `overdue-in-today-${todayStr}`)}
                      </div>
                    </SmoothCollapse>
                  </div>
                )}

                {/* 2. Unified Today Container: Header AND Today's Tasks enclosed together when Overdue section is present */}
                <div
                  className={
                    overdueListEntries.length > 0
                      ? 'rounded-[24px] bg-slate-100/75 dark:bg-slate-900/65 border border-slate-200/90 dark:border-slate-800/90 overflow-hidden shadow-2xs'
                      : 'space-y-1.5'
                  }
                >
                  {overdueListEntries.length > 0 && (
                    <div className="flex items-center justify-between px-3 py-2 bg-slate-200/55 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800/80">
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                        <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>Today</span>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          · {todayDisplayHeader}
                        </span>
                      </div>
                      <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-indigo-600 text-white text-[11px] font-sans font-bold tabular-nums leading-none shadow-2xs">
                        {displayedListEntries.length}
                      </span>
                    </div>
                  )}

                  <div className={overdueListEntries.length > 0 ? 'p-1.5 pt-1' : ''}>
                    {displayedListEntries.length === 0 ? (
                      <div className="rounded-[18px] border border-dashed border-slate-200 dark:border-slate-800 px-5 py-6 text-center bg-white/90 dark:bg-slate-900/80">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Nothing else scheduled for today.
                        </p>
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                          Use <span className="font-semibold text-rose-600 dark:text-rose-400">→ Today</span> above to pull overdue items into today’s plan, or tap + to add a task.
                        </p>
                      </div>
                    ) : (
                      renderEntriesGroup(displayedListEntries, `detailed-today-${todayStr}`)
                    )}
                  </div>
                </div>
              </div>
            ) : filter === 'overdue' ? (
              <div className="rounded-[24px] bg-rose-50/65 dark:bg-rose-950/25 border border-rose-200/90 dark:border-rose-900/65 overflow-hidden shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-rose-100/65 dark:bg-rose-950/45 border-b border-rose-200/70 dark:border-rose-900/50">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                    <OverdueIcon className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{displayedListEntries.length} Overdue {displayedListEntries.length === 1 ? 'Item' : 'Items'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleBulkRescheduleOverdue('today')}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold transition cursor-pointer active:scale-95"
                    >
                      Move all to Today
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkRescheduleOverdue('tomorrow')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-zinc-700 text-[11px] font-semibold transition cursor-pointer active:scale-95"
                    >
                      Tomorrow
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkRescheduleOverdue('next_week')}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-zinc-700 text-[11px] font-semibold transition cursor-pointer active:scale-95"
                    >
                      Next Week
                    </button>
                  </div>
                </div>
                <div className="p-1.5 pt-1">
                  {renderEntriesGroup(displayedListEntries, `detailed-overdue-${todayStr}`)}
                </div>
              </div>
            ) : (
              renderEntriesGroup(displayedListEntries, `detailed-${filter}-${selectedTaskDate}`)
            )}

          {/* Google Tasks / TickTick Collapsible Completed Tasks & Blocks Drawer */}
          {filter !== 'completed' && filter !== 'archived' && (completedTasks.length + completedScheduleItems.length) > 0 && (
            <div className="mt-3 space-y-2">
              <DashedDivider />
              <button
                type="button"
                id="btn-toggle-completed-tasks"
                onClick={() => setIsCompletedSectionOpen(!isCompletedSectionOpen)}
                className="w-full flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-100/70 dark:hover:bg-slate-800/50 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white transition cursor-pointer select-none"
              >
                <span className="flex items-center gap-1.5">
                  <ChevronRight className={`w-3.5 h-3.5 transition-transform duration-200 ${isCompletedSectionOpen ? 'rotate-90 text-emerald-500' : ''}`} />
                  <span>Completed ({completedTasks.length + completedScheduleItems.length})</span>
                </span>
                <span className="text-[10px] text-slate-400">
                  {isCompletedSectionOpen ? 'Hide' : 'Show'}
                </span>
              </button>

              <SmoothCollapse isOpen={isCompletedSectionOpen} disableSiblingSlide path="section:completed">
                <div className="mt-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/40 divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
                  {completedTasks.slice(0, getGroupWindowLimit('completed-drawer')).map(cTask => (
                    <div
                      key={cTask.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-white dark:hover:bg-slate-800/70 transition group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative w-6 h-6 shrink-0 flex items-center justify-center">
                          <button
                            type="button"
                            onPointerDown={e => e.stopPropagation()}
                            onMouseDown={e => e.stopPropagation()}
                            onTouchStart={e => e.stopPropagation()}
                            onClick={() => toggleTask(cTask.id)}
                            title="Click to restore task"
                            aria-label="Mark task incomplete"
                            className="absolute -inset-2.5 flex items-center justify-center rounded-full cursor-pointer touch-manipulation z-10 hover:bg-emerald-500/12 active:scale-90 transition"
                          >
                            <span className="w-6 h-6 rounded-full bg-emerald-500/90 border border-emerald-500 text-white flex items-center justify-center hover:bg-emerald-600 transition">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </span>
                          </button>
                        </div>

                        <span
                          onClick={() => openDetailTask(cTask)}
                          className="text-xs line-through text-slate-400 dark:text-slate-500 truncate cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition flex-1"
                          title={cTask.title}
                        >
                          {cTask.title}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleArchiveTask(cTask)}
                          className="p-1.5 rounded-md text-slate-300 dark:text-slate-600 hover:text-indigo-500 dark:hover:text-indigo-400 transition cursor-pointer"
                          title="Archive task"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTask(cTask.id)}
                          className="p-1.5 rounded-md text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 transition cursor-pointer"
                          title="Delete task"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {completedScheduleItems.map(cSched => (
                    <div
                      key={`comp_sched_${cSched.id}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-white dark:hover:bg-slate-800/70 transition group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative w-6 h-6 shrink-0 flex items-center justify-center">
                          <button
                            type="button"
                            onPointerDown={e => e.stopPropagation()}
                            onMouseDown={e => e.stopPropagation()}
                            onTouchStart={e => e.stopPropagation()}
                            onClick={() => toggleScheduleItem(cSched.id)}
                            title="Click to restore time block"
                            aria-label="Mark time block incomplete"
                            className="absolute -inset-2.5 flex items-center justify-center rounded-full cursor-pointer touch-manipulation z-10 hover:bg-emerald-500/12 active:scale-90 transition"
                          >
                            <span className="w-6 h-6 rounded-full bg-emerald-500/90 border border-emerald-500 text-white flex items-center justify-center hover:bg-emerald-600 transition">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </span>
                          </button>
                        </div>

                        <span
                          onClick={() => openEditEvent(cSched)}
                          className="text-xs line-through text-slate-400 dark:text-slate-500 truncate cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition flex-1"
                          title={`${cSched.title} (${cSched.startTime}–${cSched.endTime})`}
                        >
                          {cSched.title}
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                          {cSched.startTime}–{cSched.endTime}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => deleteScheduleItem(cSched.id)}
                          className="p-1.5 rounded-md text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 transition cursor-pointer"
                          title="Delete time block"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {completedTasks.length > getGroupWindowLimit('completed-drawer') && (
                    <div className="p-2">
                      <ListWindowSentinel
                        remaining={completedTasks.length - getGroupWindowLimit('completed-drawer')}
                        step={LIST_WINDOW_STEP}
                        onLoadMore={() => expandGroupWindow('completed-drawer')}
                      />
                    </div>
                  )}
                </div>
              </SmoothCollapse>
            </div>
          )}
          </div>
        );
      })()}

      {/* Eisenhower Priority Matrix (2x2 Grid & Board) */}
      {viewMode === 'matrix' && (
        <Suspense fallback={<div className="h-48 rounded-2xl bg-slate-200/50 dark:bg-slate-800/40 animate-pulse" />}>
          <EisenhowerGoogleBoard
            tasks={tasks}
            onToggleTask={toggleTask}
            onToggleStar={toggleStarTask}
            onOpenEditTask={openEditTask}
            onOpenDetailTask={openDetailTask}
            onAddTask={handleMatrixAddTask}
            onUpdateTaskQuadrant={setTaskQuadrant}
            matchesFilterTab={matchesFilterTab}
            onToggleSubtask={toggleSubtask}
            onCycleEisenhower={handleCycleEisenhower}
            onFilterCategory={handleMatrixFilterCategory}
            onFilterTag={handleMatrixFilterTag}
            onFilterProject={handleMatrixFilterProject}
            dndProps={dnd}
            filter={filter}
            onFilterChange={setFilter}
            selectedTaskDate={selectedTaskDate}
            onSelectTaskDate={setSelectedTaskDate}
            todayCount={countForFilter('today')}
            overdueCount={countForFilter('overdue')}
            upcomingCount={countForFilter('upcoming')}
            allCount={countForFilter('all')}
            dateCount={countForFilter('date')}
            completedCount={countForFilter('completed')}
            archivedCount={countForFilter('archived')}
          />
        </Suspense>
      )}

      {/* Reports & Velocity Analytics View */}
      {viewMode === 'reports' && (
        <Suspense fallback={<div className="h-48 rounded-2xl bg-slate-200/50 dark:bg-slate-800/40 animate-pulse" />}>
          <TaskReportSection tasks={tasks} />
        </Suspense>
      )}

      {viewMode !== 'matrix' && (
        <TouchDragGhost pos={touchGhostPos} title={draggedTaskTitle} preview={draggedTaskPreview} />
      )}

      {/* Lazy-Loaded Task Modals */}
      <Suspense fallback={null}>
        <TaskFormModal
          isOpen={isTaskModalOpen}
          onClose={() => {
            setIsTaskModalOpen(false);
            setTaskToEdit(null);
            setEventToEdit(null);
            if (filter === 'completed' || filter === 'archived') {
              setFilter('today');
            }
            if (searchQuery) {
              setSearchQuery('');
            }
            if (taskTypeFilter !== 'all') {
              setTaskTypeFilter('all');
            }
          }}
          taskToEdit={taskToEdit}
          eventToEdit={eventToEdit}
          initialMode={taskModalInitialMode}
          defaultDate={viewMode === 'events' ? selectedDate : (filter === 'date' ? selectedTaskDate : todayStr)}
          defaultStatus={taskModalDefaultStatus}
          defaultQuadrant={taskModalDefaultQuadrant}
          defaultCategory={selectedCategory !== 'all' ? selectedCategory : 'work'}
          defaultPriority={selectedPriority !== 'all' ? selectedPriority : undefined}
          defaultProjectId={quickProjectId || (selectedProject !== 'all' ? projects.find(p => p.name === selectedProject)?.id : undefined)}
          defaultProject={quickProjectId ? projects.find(p => p.id === quickProjectId)?.name : (selectedProject !== 'all' ? selectedProject : undefined)}
          defaultGoalId={quickGoalId || (selectedGoal !== 'all' ? selectedGoal : undefined)}
          defaultListId={selectedListId && !selectedListId.startsWith('smart-') && selectedListId !== 'all' ? selectedListId : quickListId || 'list_inbox'}
          onSwitchToEvent={() => setTaskModalInitialMode('event')}
          onSwitchToHabit={() => { setIsTaskModalOpen(false); setUniversalModalType('habit'); }}
          onSwitchToGoal={() => { setIsTaskModalOpen(false); setUniversalModalType('goal'); }}
          onSwitchToMed={() => { setIsTaskModalOpen(false); setUniversalModalType('medication'); }}
          onSwitchToBill={() => { setIsTaskModalOpen(false); setUniversalModalType('bill'); }}
        />

        {universalModalType && (
          <ActivityManager
            isOpen={Boolean(universalModalType)}
            onClose={() => setUniversalModalType(null)}
            type={universalModalType}
          />
        )}

        <TaskDetailModal
          task={detailTask ? tasks.find(t => t.id === detailTask.id) || detailTask : null}
          isOpen={isDetailModalOpen}
          onClose={() => {
            setIsDetailModalOpen(false);
            setDetailTask(null);
          }}
          onEdit={task => {
            setIsDetailModalOpen(false);
            openEditTask(task);
          }}
          onDelete={taskId => {
            deleteTask(taskId);
            setIsDetailModalOpen(false);
            setDetailTask(null);
          }}
          onToggleComplete={taskId => toggleTask(taskId)}
          onToggleStar={taskId => toggleStarTask(taskId)}
          onUpdateTask={updated => updateTask(updated)}
          onStartPomodoro={taskId => {
            setIsDetailModalOpen(false);
            setDetailTask(null);
            focus.openFocus('task', taskId);
          }}
          onPausePomodoro={() => focus.pause()}
          isPomodoroRunning={focus.session.status === 'running'}
          soundEngine={soundEngine}
        />

        {isBatchModalOpen && (
          <QuickAddBatchModal
            isOpen={isBatchModalOpen}
            onClose={() => setIsBatchModalOpen(false)}
            defaultCategory={selectedCategory !== 'all' ? selectedCategory : 'work'}
            defaultPriority={selectedPriority !== 'all' ? selectedPriority : 'medium'}
            defaultListId={selectedListId !== 'all' ? selectedListId : 'inbox'}
          />
        )}

        {isExportImportModalOpen && (
          <TaskExportImportModal
            isOpen={isExportImportModalOpen}
            onClose={() => setIsExportImportModalOpen(false)}
          />
        )}

        {conflictData && (
          <TaskConflictModal
            isOpen={Boolean(conflictData)}
            localTask={conflictData.local}
            serverTask={conflictData.server}
            onResolve={chosen => {
              setTaskToEdit(chosen);
              setConflictData(null);
              setTaskModalDefaultStatus(undefined);
              setTaskModalDefaultQuadrant(undefined);
              setIsTaskModalOpen(true);
            }}
            onClose={() => setConflictData(null)}
          />
        )}
      </Suspense>

      {/* Bulk Selection Floating Action Bar */}
      {isBulkSelectMode && (
        <div className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] overflow-x-auto scrollbar-none bg-slate-900/95 dark:bg-slate-900/95 text-white px-3.5 py-2.5 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0">
            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse" />
            <span>{selectedBulkIds.size} selected</span>
          </div>
          <div className="h-4 w-px bg-slate-700 shrink-0" />
          <button
            type="button"
            onClick={handleToggleBulkSelectAll}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {selectedBulkIds.size === matchingTaskIds.length && matchingTaskIds.length > 0 ? 'Deselect All' : 'Select All'}
          </button>
          <button
            type="button"
            disabled={selectedBulkIds.size === 0}
            onClick={handleConfirmBulkArchive}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              selectedBulkIds.size > 0
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer shadow-md'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            {filter === 'archived' ? (
              <ArchiveRestore className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Archive className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{filter === 'archived' ? 'Restore' : 'Archive'} ({selectedBulkIds.size})</span>
          </button>
          <button
            type="button"
            disabled={selectedBulkIds.size === 0}
            onClick={() => setShowBulkDeleteModal(true)}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              selectedBulkIds.size > 0
                ? 'bg-rose-600 hover:bg-rose-700 text-white cursor-pointer shadow-md'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Delete ({selectedBulkIds.size})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsBulkSelectMode(false);
              setSelectedBulkIds(new Set());
            }}
            className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer shrink-0"
            title="Exit Bulk Mode"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-sm w-full p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center font-bold text-xl">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Delete {selectedBulkIds.size} tasks?</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                This action is permanent and cannot be undone. All selected tasks and their subtasks will be removed.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBulkDeleteModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-md cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Task(s) Confirmation Modal */}
      <ArchiveConfirmModal
        isOpen={Boolean(pendingArchiveTarget)}
        itemName={pendingArchiveTarget?.kind === 'single' ? pendingArchiveTarget.task.title : undefined}
        itemType={pendingArchiveTarget?.kind === 'bulk' ? 'Tasks' : 'Task'}
        count={pendingArchiveTarget?.kind === 'bulk' ? pendingArchiveTarget.count : undefined}
        onConfirm={() => {
          if (pendingArchiveTarget?.kind === 'single') {
            executeToggleArchiveTask(pendingArchiveTarget.task);
          } else if (pendingArchiveTarget?.kind === 'bulk') {
            executeBulkArchive();
          }
          setPendingArchiveTarget(null);
        }}
        onCancel={() => setPendingArchiveTarget(null)}
      />
    </div>
  );
});
