import React from 'react';
import {
  Target,
  Plus,
  Edit2,
  Calendar,
  Check,
  CheckSquare,
  Flame,
  ChevronDown,
  ChevronUp,
  Archive,
  ArchiveRestore,
  Play,
} from 'lucide-react';
import { AppTag, Goal, Habit, TaskItem } from '../../types';
import { useFocusSession } from '../../context/FocusSessionContext';
import {
  PetalShapeBadge,
  getPetalGroupRadiusClass,
  SmoothCollapse,
} from '../common/PetalExpressive';
import { getSafeFontColor } from '../../utils/activityStyles';
import { InlineTagMeta } from '../common/TagVisuals';
import { DashedDivider, SoftCard } from '../../ui';
import { EffectiveUiMode } from '../../ui/uiMode';
import { CompletionPop } from '../../ui/MotionPrimitives';
import { haptics } from '../../utils/haptics';
import { getProgressScaleStyle } from '../../utils/motion';
import { captureCardExpandOrigin } from '../../ui/cardExpandOrigin';

const formatGoalDueDate = (dateStr?: string): string => {
  if (!dateStr) return 'No target date';
  try {
    const parsed = new Date(`${dateStr}T00:00:00`);
    if (isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
};

const GOAL_STATUS_META: Record<
  Goal['status'],
  { label: string; textClass: string }
> = {
  on_track: { label: 'On Track', textClass: 'text-emerald-600 dark:text-emerald-400' },
  at_risk: { label: 'At Risk', textClass: 'text-amber-600 dark:text-amber-400' },
  behind: { label: 'Behind', textClass: 'text-rose-600 dark:text-rose-400' },
  completed: { label: 'Completed', textClass: 'text-indigo-600 dark:text-indigo-400' },
};

export const isGoalTaskDone = (t: TaskItem, todayStr: string): boolean =>
  Boolean(
    t.completed ||
      (t.recurring &&
        t.recurring !== 'none' &&
        (t.lastCompletedDate === todayStr || t.completedAt?.startsWith(todayStr)))
  );

export interface GoalCardMetrics {
  linkedTasks: TaskItem[];
  linkedHabits: Habit[];
  totalCount: number;
  completedCount: number;
  calculatedProgress: number;
  isCompleted: boolean;
  hasLinkedItems: boolean;
}

export interface GoalCardItemProps {
  goal: Goal;
  goalIdx: number;
  colTotal: number;
  metrics: GoalCardMetrics | undefined;
  todayStr: string;
  isExpanded: boolean;
  isDarkMode: boolean;
  tags: AppTag[];
  uiMode?: EffectiveUiMode;
  onToggleArchive: (goal: Goal) => void;
  onEditGoal: (goal: Goal) => void;
  onToggleExpanded: (goalId: string) => void;
  onToggleTask: (taskId: string) => void;
  onToggleHabitDay: (habitId: string, dateStr: string) => void;
  onOpenLinkEntities: (goal: Goal, tab: 'tasks' | 'habits') => void;
}

export const GoalCardItem: React.FC<GoalCardItemProps> = React.memo(({
  goal,
  goalIdx,
  colTotal,
  metrics,
  todayStr,
  isExpanded,
  isDarkMode,
  tags,
  uiMode = 'funky',
  onToggleArchive,
  onEditGoal,
  onToggleExpanded,
  onToggleTask,
  onToggleHabitDay,
  onOpenLinkEntities,
}) => {
  const focus = useFocusSession();
  const isMinimal = uiMode === 'minimal';
  const [popMilestoneKey, setPopMilestoneKey] = React.useState<string | null>(null);
  const popTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => () => {
    if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
  }, []);

  const linkedTasks = metrics?.linkedTasks || [];
  const linkedHabits = metrics?.linkedHabits || [];
  const totalCount = metrics?.totalCount || 0;
  const completedCount = metrics?.completedCount || 0;
  const calculatedProgress = metrics?.calculatedProgress ?? goal.progress;
  const isCompleted = metrics?.isCompleted ?? false;
  const remainingCount = Math.max(0, totalCount - completedCount);

  const accentColor =
    goal.accentColor || (goal.color && goal.color !== '#ffffff' ? goal.color : '#4f46e5');
  const safeTitleColor = getSafeFontColor(goal.fontColor, isDarkMode);
  const goalTags =
    goal.tags && goal.tags.length > 0 ? goal.tags : goal.tag ? [goal.tag] : [];
  const statusMeta =
    GOAL_STATUS_META[isCompleted ? 'completed' : goal.status] || GOAL_STATUS_META.on_track;

  type MilestoneEntry =
    | { kind: 'task'; key: string; id: string; title: string; done: boolean; recurring?: string }
    | { kind: 'habit'; key: string; id: string; title: string; done: boolean; icon?: string };

  const allMilestones: MilestoneEntry[] = [
    ...linkedTasks.map(t => ({
      kind: 'task' as const,
      key: `task-${t.id}`,
      id: t.id,
      title: t.title,
      done: isGoalTaskDone(t, todayStr),
      recurring: t.recurring && t.recurring !== 'none' ? t.recurring : undefined,
    })),
    ...linkedHabits.map(h => ({
      kind: 'habit' as const,
      key: `habit-${h.id}`,
      id: h.id,
      title: h.name,
      done: Boolean(h.completionHistory?.[todayStr]),
      icon: h.icon,
    })),
  ];

  return (
    <SoftCard
      tone={isMinimal ? 'default' : isCompleted ? 'sage' : 'default'}
      onClick={() => onToggleExpanded(goal.id)}
      data-goal-id={goal.id}
      data-m3-tonal-card="true"
      data-tonal-tone={goal.archived ? 'archived' : isCompleted ? 'done' : 'neutral'}
      className={`group relative w-full min-w-0 max-w-full overflow-hidden p-2.5 sm:p-3 ${isMinimal ? 'rounded-[14px]' : getPetalGroupRadiusClass(goalIdx, colTotal, false)} ui-list-card flex flex-col justify-between gap-2 cursor-pointer`}
    >
      {/* Compact Header: M3 Petal Badge, Title, Metadata & Quick Actions */}
      <div className="space-y-1.5 min-w-0 w-full">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <PetalShapeBadge
              shape={isCompleted ? 'cookie12' : 'clover'}
              sizeClass="w-8 h-8 mt-0.5"
              fillColor={`${accentColor}1c`}
              strokeColor={`${accentColor}40`}
            >
              {isCompleted ? (
                <Check className="w-4 h-4 stroke-[2.75]" style={{ color: accentColor }} />
              ) : (
                <Target className="w-4 h-4" style={{ color: accentColor }} />
              )}
            </PetalShapeBadge>

            <div className="min-w-0 flex-1">
              <h3
                onClick={(e) => {
                  e.stopPropagation();
                  captureCardExpandOrigin(e.currentTarget, goal.id);
                  onEditGoal(goal);
                }}
                className={`text-[14.5px] sm:text-[15px] leading-snug tracking-tight truncate w-fit max-w-full cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors ${
                  goal.isBold ? 'font-extrabold' : 'font-bold'
                } text-slate-900 dark:text-white`}
                style={safeTitleColor ? { color: safeTitleColor } : undefined}
              >
                {goal.title}
              </h3>

              {/* Quiet Unboxed Typographic Metadata Line */}
              <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
                <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
                  <Calendar className="w-3 h-3 opacity-75 shrink-0" />
                  <span>{formatGoalDueDate(goal.targetDate)}</span>
                </span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span className={`font-semibold whitespace-nowrap ${statusMeta.textClass}`}>
                  {statusMeta.label}
                </span>
                {goalTags.length > 0 && (
                  <>
                    <span aria-hidden="true" className="opacity-50">·</span>
                    <span className="inline-flex items-center gap-1.5 flex-wrap">
                      {goalTags.slice(0, 2).map(tag => (
                        <InlineTagMeta
                          key={tag}
                          tag={tag}
                          appTags={tags}
                          className="text-[10.5px]"
                        />
                      ))}
                      {goalTags.length > 2 && (
                        <span className="text-slate-400 dark:text-zinc-500 tabular-nums">
                          +{goalTags.length - 2}
                        </span>
                      )}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-0.5 shrink-0" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => focus.openFocus('goal', goal.id, goal.title)}
              aria-label={`Focus on ${goal.title}`}
              className="w-7 h-7 rounded-full flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 transition-colors cursor-pointer"
              title="Open Focus timer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
            {!goal.archived && (
              <button
                type="button"
                onClick={() => onToggleArchive(goal)}
                aria-label={`Archive ${goal.title}`}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Archive Goal"
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                captureCardExpandOrigin(e.currentTarget, goal.id);
                onEditGoal(goal);
              }}
              aria-label={`Edit ${goal.title}`}
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              title="Edit Goal"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {goal.description && (
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate pl-10 -mt-0.5">
            {goal.description}
          </p>
        )}
      </div>

      {/* Unified Compact Milestones + Progress Drawer */}
      <div className="min-w-0 w-full">
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpanded(goal.id);
          }}
          className="w-full min-w-0 px-2.5 py-1.5 rounded-[12px] bg-[#f5f7fb] dark:bg-[#171a24] border border-slate-300/80 dark:border-zinc-700/80 hover:border-indigo-300 dark:hover:border-indigo-500/60 flex flex-col gap-1.5 text-[11px] transition-colors cursor-pointer"
        >
          <div className="w-full min-w-0 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-bold text-slate-700 dark:text-zinc-200 shrink-0">
                Milestones
              </span>
              <span className="text-slate-400 dark:text-zinc-500 font-semibold tabular-nums inline-flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-0.5">
                  <CheckSquare className="w-3 h-3 text-indigo-500" />
                  {linkedTasks.length}
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5">
                  <Flame className="w-3 h-3 text-emerald-500" />
                  {linkedHabits.length}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10.5px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                {totalCount > 0 ? `${completedCount}/${totalCount}` : '0/0'}
              </span>
              <span
                className="text-[11px] font-extrabold tabular-nums"
                style={{ color: isCompleted ? '#10b981' : accentColor }}
              >
                {calculatedProgress}%
              </span>
              {isExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              )}
            </div>
          </div>

          <div className="relative w-full h-1.5 rounded-full bg-slate-200/90 dark:bg-zinc-800 overflow-hidden">
            <div
              className="w-full h-full rounded-full"
              style={{
                ...getProgressScaleStyle(calculatedProgress, 'x'),
                backgroundColor: isCompleted ? '#10b981' : accentColor,
              }}
            />
          </div>
        </button>

        <SmoothCollapse onePiece={true} warmId={`goal_${goal.id}`} isOpen={isExpanded} path="card:goal" onClick={e => e.stopPropagation()}>
          <div className="pt-1.5 min-w-0 w-full">
            {totalCount > 0 ? (
              <div className="space-y-[3px] min-w-0 w-full">
                {allMilestones.map((item, idx) => {
                  const radiusClass = getPetalGroupRadiusClass(
                    idx,
                    allMilestones.length,
                    true
                  );

                  const handleToggle = () => {
                    const willComplete = !item.done;
                    if (willComplete) {
                      if (remainingCount === 1) haptics.heavy();
                      else haptics.success();
                      if (!isMinimal) {
                        setPopMilestoneKey(item.key);
                        if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
                        popTimerRef.current = window.setTimeout(() => setPopMilestoneKey(null), 450);
                      }
                    } else {
                      haptics.select();
                    }
                    if (item.kind === 'task') onToggleTask(item.id);
                    else onToggleHabitDay(item.id, todayStr);
                  };

                  return (
                    <div
                      key={item.key}
                      className={`${radiusClass} w-full min-w-0 max-w-full overflow-hidden px-2.5 py-1.5 flex items-center justify-between gap-2 border border-slate-200/80 dark:border-zinc-800/80 transition-colors ${
                        item.kind === 'habit'
                          ? 'bg-emerald-50/55 hover:bg-emerald-50/90 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/35'
                          : 'bg-[#f5f7fb] hover:bg-[#edf1f9] dark:bg-[#171a24] dark:hover:bg-[#1e2230]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <CompletionPop triggeredKey={popMilestoneKey === item.key && !isMinimal ? item.key : false} className="inline-flex shrink-0">
                          <button
                            type="button"
                            onClick={handleToggle}
                            className={`w-[22px] h-[22px] rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              item.done
                                ? item.kind === 'habit'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-indigo-600 text-white'
                                : item.kind === 'habit'
                                ? 'bg-white dark:bg-zinc-900 ring-[1.5px] ring-emerald-400/80 dark:ring-emerald-700 hover:ring-emerald-600'
                                : 'bg-white dark:bg-zinc-900 ring-[1.5px] ring-slate-300 dark:ring-zinc-600 hover:ring-indigo-500'
                            }`}
                            title={item.done ? 'Mark incomplete' : 'Mark complete'}
                            aria-label={`${item.done ? 'Mark incomplete' : 'Mark complete'}: ${item.title}`}
                          >
                            {item.done && <Check className="w-3 h-3 stroke-[3]" />}
                          </button>
                        </CompletionPop>

                        <div className="min-w-0 flex-1">
                          <span
                            className={`text-xs block truncate select-none ${
                              item.done
                                ? 'line-through text-slate-400 dark:text-zinc-500'
                                : 'text-slate-800 dark:text-zinc-200 font-medium'
                            }`}
                          >
                            {item.kind === 'habit' && item.icon ? `${item.icon} ` : ''}
                            {item.title}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-semibold shrink-0 ${
                          item.kind === 'habit'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-indigo-500 dark:text-indigo-400'
                        }`}
                      >
                        {item.kind === 'habit'
                          ? 'Habit'
                          : item.recurring
                          ? item.recurring
                          : 'Task'}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-3 py-2 rounded-[12px] bg-[#f5f7fb] dark:bg-[#171a24] border border-slate-200/80 dark:border-zinc-800 text-[11px] text-slate-500 dark:text-zinc-400">
                Link tasks or habits below to track milestones.
              </div>
            )}
          </div>
        </SmoothCollapse>
      </div>

      {/* Compact Footer */}
      <DashedDivider />
      <div className="pt-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums truncate">
          {totalCount === 0
            ? '0 linked'
            : remainingCount === 0
            ? 'All done'
            : `${remainingCount} remaining`}
        </span>
        <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
          {goal.archived ? (
            <button
              type="button"
              onClick={() => onToggleArchive(goal)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/55 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 text-[10.5px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              title="Restore goal to active list"
            >
              <ArchiveRestore className="w-3 h-3" />
              <span>Restore</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenLinkEntities(goal, 'tasks')}
                className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/55 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 text-[10.5px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                title="Add or link task for this goal"
              >
                <Plus className="w-3 h-3 stroke-[2.5]" />
                <span>Task</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenLinkEntities(goal, 'habits')}
                className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/55 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                title="Add or link habit for this goal"
              >
                <Plus className="w-3 h-3 stroke-[2.5]" />
                <span>Habit</span>
              </button>
            </>
          )}
        </div>
      </div>
    </SoftCard>
  );
});
