import React, { useState, useMemo, useCallback, useRef, useLayoutEffect, useEffect } from 'react';
import {
  consumePendingDeepLink,
  DEEP_LINK_EVENT,
  DeepLinkEventDetail,
  scrollAndHighlightElement,
} from '../../utils/notificationDeepLink';
import {
  Target,
  Plus,
  CheckSquare,
  Tag,
  Trophy,
  Archive,
} from 'lucide-react';
import { useAppSelector, useAppActions, shallowEqual } from '../../context/AppContext';
import { Goal, TaskItem } from '../../types';
import { GoalEditModal } from './GoalEditModal';
import { LinkTasksModal } from './LinkTasksModal';
import { LinkEntitiesModal } from './LinkEntitiesModal';
import { TaskFormModal } from '../tasks/TaskFormModal';
import { HabitFormModal } from '../habits/HabitFormModal';
import {
  PetalShapeBadge,
  useIsDesktopMd,
  distributeIntoTwoColumns,
} from '../common/PetalExpressive';
import { ArchiveConfirmModal } from '../common/ArchiveConfirmModal';
import { GoalCardItem, GoalCardMetrics, isGoalTaskDone } from './GoalCardItem';
import { CountUp } from '../../ui/MotionPrimitives';
import { getProgressScaleStyle, useFirstRenderStagger } from '../../utils/motion';
import {
  AddIconButton,
  FilterChip,
  HeroNumber,
  SoftCard,
  StitchButton,
  StitchChip,
} from '../../ui';
import { useUiMode } from '../../ui/uiMode';

export const GoalsManager: React.FC = React.memo(() => {
  const { goals, tasks, habits = [], tags = [], theme } = useAppSelector(
    s => ({
      goals: s.goals,
      tasks: s.tasks,
      habits: s.habits,
      tags: s.tags,
      theme: s.theme,
    }),
    shallowEqual
  );
  const {
    updateGoal,
    toggleTask,
    toggleHabitDay,
    openEntitiesModal,
    pushNotification,
  } = useAppActions();

  const isDarkMode = theme === 'dark';
  const { effectiveMode: uiMode, isMinimal } = useUiMode();

  const [showGoalModal, setShowGoalModal] = useState(false);

  // Edit Modals State
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [expandedGoalIds, setExpandedGoalIds] = useState<Record<string, boolean>>({});

  // Link Entities Modal State (Tasks, Events, Habits)
  const [linkEntitiesGoal, setLinkEntitiesGoal] = useState<Goal | null>(null);
  const [linkEntitiesTab, setLinkEntitiesTab] = useState<'tasks' | 'events' | 'habits'>('tasks');

  // Habit Modal State linked to goal
  const [habitModalGoal, setHabitModalGoal] = useState<Goal | null>(null);

  // Link Tasks Modal State
  const [linkModalTarget, setLinkModalTarget] = useState<{
    type: 'goal';
    id: string;
    title: string;
    color?: string;
  } | null>(null);

  // Create Task Directly Linked Modal State
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalDefaultGoalId, setTaskModalDefaultGoalId] = useState<string | undefined>(undefined);

  const [filterMode, setFilterModeState] = useState<'all' | 'linked' | 'completed' | 'archived'>('all');
  const scrollByFilterRef = useRef<Record<string, number>>({});
  const setFilterMode = useCallback((next: 'all' | 'linked' | 'completed' | 'archived') => {
    setFilterModeState(prev => {
      if (prev !== next && typeof window !== 'undefined') {
        scrollByFilterRef.current[prev] = window.scrollY || 0;
      }
      return next;
    });
  }, []);
  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: scrollByFilterRef.current[filterMode] ?? 0, behavior: 'auto' });
    }
  }, [filterMode]);
  const [pendingArchiveGoal, setPendingArchiveGoal] = useState<Goal | null>(null);
  const isDesktopMd = useIsDesktopMd();

  const applyGoalDeepLink = useCallback(
    (detail: DeepLinkEventDetail | null) => {
      if (!detail || detail.type !== 'goal' || !detail.id) return;
      const target = goals.find(g => g.id === detail.id);
      if (!target) return;
      if (detail.openView === 'archived' || target.archived) {
        setFilterMode('archived');
      } else if (detail.openView === 'completed') {
        setFilterMode('completed');
      } else {
        setFilterMode('all');
      }
      setExpandedGoalIds(prev => ({ ...prev, [target.id]: true }));
      window.setTimeout(() => {
        scrollAndHighlightElement(document.querySelector<HTMLElement>(`[data-deeplink-id="${target.id}"]`));
      }, 80);
    },
    [goals, setFilterMode]
  );

  useEffect(() => {
    const pending = consumePendingDeepLink('goal');
    if (pending) applyGoalDeepLink(pending);
    const onDeepLink = (e: Event) => {
      const detail = (e as CustomEvent<DeepLinkEventDetail>)?.detail;
      if (detail?.type === 'goal') {
        const consumed = consumePendingDeepLink('goal');
        applyGoalDeepLink(consumed || detail);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, onDeepLink);
    return () => window.removeEventListener(DEEP_LINK_EVENT, onDeepLink);
  }, [applyGoalDeepLink]);

  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const activeGoals = useMemo(() => goals.filter(g => !g.archived), [goals]);
  const archivedGoals = useMemo(() => goals.filter(g => Boolean(g.archived)), [goals]);

  const executeToggleArchiveGoal = useCallback((goal: Goal) => {
    const wasArchived = Boolean(goal.archived);
    updateGoal({
      ...goal,
      archived: !wasArchived,
      archivedAt: !wasArchived ? new Date().toISOString() : undefined,
    });
    pushNotification(
      wasArchived ? 'Goal Restored' : 'Goal Archived',
      wasArchived ? `${goal.title} moved back to active goals` : `${goal.title} moved to archive`,
      'system'
    );
  }, [updateGoal, pushNotification]);

  const handleToggleArchiveGoal = useCallback((goal: Goal) => {
    if (goal.archived) {
      executeToggleArchiveGoal(goal);
    } else {
      setPendingArchiveGoal(goal);
    }
  }, [executeToggleArchiveGoal]);

  const toggleGoalExpanded = useCallback((goalId: string) => {
    setExpandedGoalIds(prev => ({ ...prev, [goalId]: !prev[goalId] }));
  }, []);

  const handleOpenLinkEntities = useCallback((goal: Goal, tab: 'tasks' | 'habits') => {
    setLinkEntitiesGoal(goal);
    setLinkEntitiesTab(tab);
  }, []);

  // Unified, deduplicated milestone metrics per goal (strictly active linked tasks and habits)
  const goalMetricsById = useMemo(() => {
    const map: Record<string, GoalCardMetrics> = {};

    goals.forEach(goal => {
      const seenTaskIds = new Set<string>();
      const linkedTasks = tasks.filter(t => {
        if (t.archived || t.status === 'archived') return false;
        const matches =
          t.goalId === goal.id ||
          t.projectId === goal.id ||
          (t.project && t.project.toLowerCase() === goal.title.toLowerCase());
        if (!matches || seenTaskIds.has(t.id)) return false;
        seenTaskIds.add(t.id);
        return true;
      });

      const seenHabitIds = new Set<string>();
      const linkedHabits = habits.filter(h => {
        if (h.archived) return false;
        if (h.goalId !== goal.id || seenHabitIds.has(h.id)) return false;
        seenHabitIds.add(h.id);
        return true;
      });

      const completedTasksCount = linkedTasks.filter(t => isGoalTaskDone(t, todayStr)).length;
      const completedHabitsCount = linkedHabits.filter(h =>
        Boolean(h.completionHistory?.[todayStr])
      ).length;

      const totalCount = linkedTasks.length + linkedHabits.length;
      const completedCount = completedTasksCount + completedHabitsCount;

      const calculatedProgress =
        totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : goal.progress;
      const isCompleted =
        goal.status === 'completed' || calculatedProgress === 100 || goal.progress === 100;
      const hasLinkedItems = totalCount > 0;

      map[goal.id] = {
        linkedTasks,
        linkedHabits,
        totalCount,
        completedCount,
        calculatedProgress,
        isCompleted,
        hasLinkedItems,
      };
    });

    return map;
  }, [goals, tasks, habits, todayStr]);

  const completedGoalsCount = useMemo(
    () => activeGoals.filter(g => goalMetricsById[g.id]?.isCompleted).length,
    [activeGoals, goalMetricsById]
  );

  const linkedGoalsCount = useMemo(
    () => activeGoals.filter(g => goalMetricsById[g.id]?.hasLinkedItems).length,
    [activeGoals, goalMetricsById]
  );

  const activeInProgressCount = useMemo(
    () => activeGoals.filter(g => !goalMetricsById[g.id]?.isCompleted).length,
    [activeGoals, goalMetricsById]
  );

  const averageProgressPct = useMemo(() => {
    if (activeGoals.length === 0) return 0;
    const sum = activeGoals.reduce(
      (acc, g) => acc + (goalMetricsById[g.id]?.calculatedProgress ?? g.progress ?? 0),
      0
    );
    return Math.round(sum / activeGoals.length);
  }, [activeGoals, goalMetricsById]);

  const goalsByFilterMode = useMemo(() => {
    const linked: Goal[] = [];
    const completed: Goal[] = [];
    for (let i = 0; i < activeGoals.length; i++) {
      const g = activeGoals[i];
      const metrics = goalMetricsById[g.id];
      if (metrics?.isCompleted) completed.push(g);
      if (metrics?.hasLinkedItems) linked.push(g);
    }
    return {
      all: activeGoals,
      linked,
      completed,
      archived: archivedGoals,
    };
  }, [activeGoals, archivedGoals, goalMetricsById]);

  const filteredGoals = goalsByFilterMode[filterMode];
  const { shouldAnimateItem: shouldStaggerGoal, getItemStaggerStyle: getGoalStaggerStyle } =
    useFirstRenderStagger(goals.length);

  return (
    <div className="space-y-1.5 animate-in fade-in duration-200 pb-6">
      {/* 1. Unified Page Toolbar (icon-only FilterChips left, Tags + single icon-only + right) */}
      <div className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-[18px] bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-1.5 w-full min-w-0 max-w-full relative z-20 shrink-0 flex-nowrap">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
          <FilterChip
            selected={filterMode === 'all'}
            tone="sage"
            label="All"
            count={activeGoals.length}
            icon={<Target className="w-4 h-4 shrink-0" />}
            onSelect={() => setFilterMode('all')}
          />
          <FilterChip
            selected={filterMode === 'linked'}
            tone="lavender"
            label="Linked"
            count={linkedGoalsCount}
            icon={<CheckSquare className="w-4 h-4 shrink-0" />}
            onSelect={() => setFilterMode('linked')}
          />
          <FilterChip
            selected={filterMode === 'completed'}
            tone="butter"
            label="Done"
            count={completedGoalsCount}
            icon={<Trophy className="w-4 h-4 shrink-0" />}
            onSelect={() => setFilterMode('completed')}
          />
          <FilterChip
            selected={filterMode === 'archived'}
            tone="default"
            label="Archived"
            count={archivedGoals.length}
            icon={<Archive className="w-4 h-4 shrink-0" />}
            onSelect={() => setFilterMode('archived')}
          />
        </div>

        <div className="flex items-center justify-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openEntitiesModal('tags')}
            className="min-h-[36px] px-2 rounded-xl bg-[var(--jivan-surface)] border border-[var(--jivan-border)] text-[var(--jivan-ink)] text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
            title="Manage Tags Hub"
          >
            <Tag className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span className="hidden sm:inline text-[11px]">Tags</span>
          </button>
          <AddIconButton
            id="btn-open-add-goal"
            onClick={() => setShowGoalModal(true)}
            label="Add goal"
            variant="accent"
            size="sm"
          />
        </div>
      </div>

      {/* 2. Compact Summary Card (no add buttons inside) */}
      {activeGoals.length === 0 ? (
        <SoftCard
          tone={isMinimal ? 'default' : 'sage'}
          padding="none"
          data-goals-summary="empty"
          className={`px-[14px] py-[12px] rounded-[20px] flex items-center min-w-0 ${!isMinimal ? 'border-dashed' : ''}`}
        >
          <span className="text-xs font-semibold text-[var(--ui-muted)] truncate">
            No goals yet — tap + to add a goal
          </span>
        </SoftCard>
      ) : (
        <SoftCard
          tone={isMinimal ? 'default' : 'sage'}
          padding="none"
          data-goals-summary="compact"
          className={`px-[14px] py-[12px] rounded-[20px] space-y-2 min-w-0 ${!isMinimal ? 'border-dashed' : ''}`}
        >
          <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap min-[340px]:flex-nowrap">
            <HeroNumber
              value={activeInProgressCount}
              durationMs={0}
              compact
              inlineLabel
              label="active"
              className="shrink-0"
            />
            <span className="text-[12px] font-semibold text-[var(--ui-muted)] truncate min-w-0 text-right tabular-nums">
              {completedGoalsCount} achieved · {activeGoals.length} total
            </span>
          </div>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              role="progressbar"
              aria-valuenow={averageProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Average goal progress"
              className="h-[4px] flex-1 min-w-0 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"
            >
              <div
                className="w-full h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
                style={getProgressScaleStyle(averageProgressPct, 'x')}
              />
            </div>
            <span className="text-[12px] font-semibold text-[var(--ui-muted)] whitespace-nowrap shrink-0 tabular-nums leading-none">
              {averageProgressPct}% avg
            </span>
          </div>
        </SoftCard>
      )}

      {/* Compact KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-1.5">
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="group px-2.5 py-1.5 rounded-[16px] flex items-center gap-2"
        >
          <PetalShapeBadge
            shape="clover"
            sizeClass="w-8 h-8"
            fillColor={isDarkMode ? 'rgba(99, 102, 241, 0.2)' : 'rgba(79, 70, 229, 0.12)'}
            strokeColor={isDarkMode ? 'rgba(129, 140, 248, 0.35)' : 'rgba(79, 70, 229, 0.25)'}
          >
            <Target className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          </PetalShapeBadge>
          <div className="min-w-0 flex items-baseline justify-between flex-1 gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 truncate">
              Total Goals
            </span>
            <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight tabular-nums">
              <CountUp value={activeGoals.length} durationMs={0} />
            </span>
          </div>
        </div>

        <div
          data-m3-tonal-card="true"
          data-tonal-tone="paid"
          className="group px-2.5 py-1.5 rounded-[16px] flex items-center gap-2"
        >
          <PetalShapeBadge
            shape="cookie12"
            sizeClass="w-8 h-8"
            fillColor={isDarkMode ? 'rgba(16, 185, 129, 0.2)' : 'rgba(16, 185, 129, 0.12)'}
            strokeColor={isDarkMode ? 'rgba(52, 211, 153, 0.35)' : 'rgba(16, 185, 129, 0.25)'}
          >
            <Trophy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </PetalShapeBadge>
          <div className="min-w-0 flex items-baseline justify-between flex-1 gap-1.5">
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
              Achieved
            </span>
            <span className="text-sm sm:text-base font-extrabold text-emerald-600 dark:text-emerald-400 leading-tight tabular-nums">
              <CountUp value={completedGoalsCount} durationMs={0} />
            </span>
          </div>
        </div>
      </div>

      {/* Goal Cards Grid */}
      {filteredGoals.length === 0 ? (
        <SoftCard
          tone={isMinimal ? 'default' : 'sage'}
          className={`p-7 text-center flex flex-col items-center justify-center gap-3 ${!isMinimal ? 'border-dashed' : ''}`}
        >
          <PetalShapeBadge
            shape="scallop"
            sizeClass="w-12 h-12"
            fillColor={isDarkMode ? 'rgba(99, 102, 241, 0.18)' : 'rgba(79, 70, 229, 0.1)'}
            strokeColor={isDarkMode ? 'rgba(129, 140, 248, 0.3)' : 'rgba(79, 70, 229, 0.2)'}
          >
            <Target className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </PetalShapeBadge>
          <div>
            <p className="text-sm font-bold text-[var(--jivan-ink)]">
              {filterMode === 'all'
                ? 'No goals created yet'
                : filterMode === 'archived'
                ? 'No archived goals'
                : `No ${filterMode} goals`}
            </p>
            <p className="text-xs text-[var(--jivan-muted)] mt-0.5">
              {filterMode === 'archived'
                ? 'Achieved or paused goals you archive will appear here for easy restoration.'
                : 'Tap + to add a goal and connect tasks or habits to track real progress.'}
            </p>
          </div>
          {filterMode !== 'all' && (
            <StitchButton type="button" variant="secondary" onClick={() => setFilterMode('all')} className="min-h-[42px] px-4 text-xs">
              Show All Goals
            </StitchButton>
          )}
        </SoftCard>
      ) : (
        (() => {
          const renderGoalCard = (goal: Goal, goalIdx: number, colTotal: number) => {
            const stagger = shouldStaggerGoal(goalIdx);
            return (
              <div
                key={goal.id}
                data-deeplink-id={goal.id}
                className={stagger ? 'animate-first-stagger' : undefined}
                style={stagger ? getGoalStaggerStyle(goalIdx) : undefined}
              >
                <GoalCardItem
                  goal={goal}
                  goalIdx={goalIdx}
                  colTotal={colTotal}
                  metrics={goalMetricsById[goal.id]}
                  todayStr={todayStr}
                  isExpanded={Boolean(expandedGoalIds[goal.id])}
                  isDarkMode={isDarkMode}
                  tags={tags}
                  uiMode={uiMode}
                  onToggleArchive={handleToggleArchiveGoal}
                  onEditGoal={setEditingGoal}
                  onToggleExpanded={toggleGoalExpanded}
                  onToggleTask={toggleTask}
                  onToggleHabitDay={toggleHabitDay}
                  onOpenLinkEntities={handleOpenLinkEntities}
                />
              </div>
            );
          };

          if (isDesktopMd && filteredGoals.length > 1) {
            const [leftGoals, rightGoals] = distributeIntoTwoColumns(filteredGoals);
            return (
              <div className="grid grid-cols-2 gap-2.5 items-start w-full min-w-0">
                <div className="flex flex-col gap-[3px] min-w-0">
                  {leftGoals.map((g, idx) => renderGoalCard(g, idx, leftGoals.length))}
                </div>
                <div className="flex flex-col gap-[3px] min-w-0">
                  {rightGoals.map((g, idx) => renderGoalCard(g, idx, rightGoals.length))}
                </div>
              </div>
            );
          }

          return (
            <div className="flex flex-col gap-[3px] w-full min-w-0">
              {filteredGoals.map((g, idx) => renderGoalCard(g, idx, filteredGoals.length))}
            </div>
          );
        })()
      )}

      {/* Create or Edit Goal Unified Modal */}
      <GoalEditModal
        isOpen={showGoalModal || Boolean(editingGoal)}
        onClose={() => {
          setShowGoalModal(false);
          setEditingGoal(null);
        }}
        goal={editingGoal}
      />

      {/* Link Tasks Modal */}
      {linkModalTarget && (
        <LinkTasksModal
          isOpen={Boolean(linkModalTarget)}
          onClose={() => setLinkModalTarget(null)}
          targetType={linkModalTarget.type}
          targetId={linkModalTarget.id}
          targetTitle={linkModalTarget.title}
          targetColor={linkModalTarget.color}
        />
      )}

      {/* Link Entities Modal (Tasks & Habits) */}
      {linkEntitiesGoal && (
        <LinkEntitiesModal
          isOpen={Boolean(linkEntitiesGoal)}
          onClose={() => setLinkEntitiesGoal(null)}
          goal={linkEntitiesGoal}
          initialTab={linkEntitiesTab === 'habits' ? 'habits' : 'tasks'}
          onOpenCreateTask={() => {
            setTaskModalDefaultGoalId(linkEntitiesGoal.id);
            setIsTaskModalOpen(true);
          }}
          onOpenCreateHabit={() => {
            setHabitModalGoal(linkEntitiesGoal);
          }}
        />
      )}

      {/* Create Habit Directly Linked to Goal Modal */}
      <HabitFormModal
        isOpen={Boolean(habitModalGoal)}
        onClose={() => setHabitModalGoal(null)}
        defaultGoalId={habitModalGoal?.id}
      />

      {/* Create Task Directly Linked Modal */}
      <TaskFormModal
        isOpen={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        defaultGoalId={taskModalDefaultGoalId}
      />

      {/* Archive Goal Confirmation Modal */}
      <ArchiveConfirmModal
        isOpen={Boolean(pendingArchiveGoal)}
        itemName={pendingArchiveGoal?.title}
        itemType="Goal"
        onConfirm={() => {
          if (pendingArchiveGoal) {
            executeToggleArchiveGoal(pendingArchiveGoal);
            setPendingArchiveGoal(null);
          }
        }}
        onCancel={() => setPendingArchiveGoal(null)}
      />
    </div>
  );
});
