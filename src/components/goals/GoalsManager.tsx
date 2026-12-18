import React, { useState, useMemo, useCallback } from 'react';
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

  const [filterMode, setFilterMode] = useState<'all' | 'linked' | 'completed' | 'archived'>('all');
  const [pendingArchiveGoal, setPendingArchiveGoal] = useState<Goal | null>(null);
  const isDesktopMd = useIsDesktopMd();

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

  const filteredGoals = useMemo(() => {
    if (filterMode === 'archived') return archivedGoals;
    return activeGoals.filter(g => {
      const metrics = goalMetricsById[g.id];
      if (filterMode === 'completed') return Boolean(metrics?.isCompleted);
      if (filterMode === 'linked') return Boolean(metrics?.hasLinkedItems);
      return true;
    });
  }, [activeGoals, archivedGoals, goalMetricsById, filterMode]);

  return (
    <div className="space-y-1.5 animate-in fade-in duration-200 pb-6">
      {/* Single Compact Material 3 Expressive Control Bar */}
      <div
        data-m3-tonal-card="true"
        data-tonal-tone="neutral"
        className="p-1 rounded-[20px] flex items-center justify-between gap-1.5 w-full min-w-0 max-w-full relative z-20"
      >
        <div className="inline-flex items-center gap-[2px] p-0.5 rounded-full bg-[#f3f6fc] dark:bg-zinc-900 border border-slate-200/60 dark:border-zinc-800 text-xs overflow-x-auto no-scrollbar min-w-0">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-3 py-1.5 ${
              filterMode === 'all' ? 'rounded-full' : 'rounded-l-full rounded-r-[6px]'
            } font-bold text-[11px] sm:text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
              filterMode === 'all'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800'
            }`}
          >
            All ({activeGoals.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('linked')}
            className={`px-3 py-1.5 ${
              filterMode === 'linked' ? 'rounded-full' : 'rounded-[6px]'
            } font-bold text-[11px] sm:text-xs transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
              filterMode === 'linked'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800'
            }`}
          >
            <CheckSquare className={`w-3 h-3 shrink-0 ${filterMode === 'linked' ? 'text-white' : 'text-indigo-500'}`} />
            <span>Linked ({linkedGoalsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('completed')}
            className={`px-3 py-1.5 ${
              filterMode === 'completed' ? 'rounded-full' : 'rounded-[6px]'
            } font-bold text-[11px] sm:text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
              filterMode === 'completed'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800'
            }`}
          >
            Done ({completedGoalsCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('archived')}
            className={`px-3 py-1.5 ${
              filterMode === 'archived' ? 'rounded-full' : 'rounded-r-full rounded-l-[6px]'
            } font-bold text-[11px] sm:text-xs transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
              filterMode === 'archived'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800'
            }`}
          >
            <Archive className="w-3 h-3 shrink-0" />
            <span>Archived{archivedGoals.length > 0 ? ` (${archivedGoals.length})` : ''}</span>
          </button>
        </div>

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-1.5 shrink-0 ml-auto">
          <button
            type="button"
            onClick={() => openEntitiesModal('tags')}
            className="h-8 px-2.5 rounded-full bg-[#f3f6fc] dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
            title="Manage Tags Hub"
          >
            <Tag className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span className="hidden sm:inline text-[11px]">Tags</span>
          </button>
          <button
            type="button"
            onClick={() => setShowGoalModal(true)}
            className="h-8 w-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white transition shadow-2xs shrink-0 cursor-pointer flex items-center justify-center"
            title="New Goal"
            aria-label="New Goal"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      </div>

      {/* Material 3 Expressive Compact KPI Summary Strip */}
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
              <CountUp value={activeGoals.length} />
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
              <CountUp value={completedGoalsCount} />
            </span>
          </div>
        </div>
      </div>

      {/* Material 3 Expressive Goal Cards Grid */}
      {filteredGoals.length === 0 ? (
        <div
          data-m3-tonal-card="true"
          data-tonal-tone="neutral"
          className="p-7 rounded-[22px] text-center flex flex-col items-center justify-center gap-2.5"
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
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {filterMode === 'all'
                ? 'No goals created yet'
                : filterMode === 'archived'
                ? 'No archived goals'
                : `No ${filterMode} goals`}
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {filterMode === 'archived'
                ? 'Achieved or paused goals you archive will appear here for easy restoration.'
                : 'Set a milestone and connect tasks or habits to track real progress.'}
            </p>
          </div>
        </div>
      ) : (
        (() => {
          const renderGoalCard = (goal: Goal, goalIdx: number, colTotal: number) => (
            <GoalCardItem
              key={goal.id}
              goal={goal}
              goalIdx={goalIdx}
              colTotal={colTotal}
              metrics={goalMetricsById[goal.id]}
              todayStr={todayStr}
              isExpanded={Boolean(expandedGoalIds[goal.id])}
              isDarkMode={isDarkMode}
              tags={tags}
              onToggleArchive={handleToggleArchiveGoal}
              onEditGoal={setEditingGoal}
              onToggleExpanded={toggleGoalExpanded}
              onToggleTask={toggleTask}
              onToggleHabitDay={toggleHabitDay}
              onOpenLinkEntities={handleOpenLinkEntities}
            />
          );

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
