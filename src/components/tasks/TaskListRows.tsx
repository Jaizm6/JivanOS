import React from 'react';
import {
  Check,
  Calendar,
  Trash2,
  Repeat,
  Timer,
  ChevronDown,
  Pencil,
  Archive,
  ArchiveRestore,
  Target,
  Bell,
  AlertTriangle,
} from 'lucide-react';
import { Goal, ScheduleItem, AppTag, TaskItem } from '../../types';
import { SmoothCollapse } from '../common/PetalExpressive';
import { registerWarmExpandable } from '../../hooks/useOnePieceExpand';
import { InteractiveTagButton, cleanTagName } from '../common/TagVisuals';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import { CheckmarkCelebration, AnimatedCheckIcon } from '../common/CheckmarkCelebration';
import { SubtaskBranchIcon } from '../common/SubtaskBranchIcon';
import { formatOSDate } from '../../utils/date';
import { formatTimer } from '../../utils/formatTimer';
import { isMinimalUiMode } from '../../ui/uiMode';
import { CompletionPop } from '../../ui/MotionPrimitives';
import { mapTaskPriorityLevel } from '../../ui/PriorityChip';
import { LevelChip } from '../../ui/LevelChip';
import { OverdueMark } from '../../ui/OverdueMark';
import {
  CardActionsRow,
  CardChecklistAddRow,
  CardChecklistBlock,
  CardChipsRow,
  CardExpandedContent,
  CardNoteBubble,
  CardProgressBar,
} from '../../ui/CardSharedBlocks';
import {
  getLevelMeta,
  resolveLevelSlot,
} from '../../ui/levelScale';
import { SourceLinkChip } from '../common/SourceLinkChip';
import { captureCardExpandOrigin } from '../../ui/cardExpandOrigin';
export { mapTaskPriorityLevel };

const EMPTY_GOALS: Goal[] = [];
const EMPTY_TAGS: AppTag[] = [];

export const formatCompactTime12h = (tStr?: string): string => {
  if (!tStr) return '';
  const [hS, mS] = tStr.split(':');
  const h = parseInt(hS, 10);
  if (isNaN(h)) return tStr;
  const period = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mS || '00'}${period}`;
};

export const getTaskPriorityBarClass = (task?: { priority?: string; quadrant?: string } | null): string => {
  const slot = resolveLevelSlot(task);
  if (slot === 'P1') return 'bg-[var(--level-1-dot)]';
  if (slot === 'P2') return 'bg-[var(--level-2-dot)]';
  if (slot === 'P3') return 'bg-[var(--level-3-dot)]';
  return 'bg-[var(--level-4-dot)]';
};

export const getTaskCheckboxPriorityClass = (
  task?: { priority?: string; quadrant?: string; completed?: boolean } | null,
  isVisuallyDone?: boolean
): string => {
  const isDone = Boolean(isVisuallyDone || task?.completed);
  const slot = resolveLevelSlot(task);
  if (slot === 'P1') {
    return isDone
      ? 'bg-[var(--level-1-dot)] border-2 border-[var(--level-1-dot)] text-white shadow-2xs'
      : 'border-2 border-[var(--level-1-dot)] bg-[var(--level-1-tint)] hover:scale-105';
  }
  if (slot === 'P2') {
    return isDone
      ? 'bg-[var(--level-2-dot)] border-2 border-[var(--level-2-dot)] text-white shadow-2xs'
      : 'border-2 border-[var(--level-2-dot)] bg-[var(--level-2-tint)] hover:scale-105';
  }
  if (slot === 'P3') {
    return isDone
      ? 'bg-[var(--level-3-dot)] border-2 border-[var(--level-3-dot)] text-white shadow-2xs'
      : 'border-2 border-[var(--level-3-dot)] bg-[var(--level-3-tint)] hover:scale-105';
  }
  return isDone
    ? 'bg-[var(--level-4-dot)] border-2 border-[var(--level-4-dot)] text-white shadow-2xs'
    : 'border-2 border-[var(--level-4-dot)] bg-[var(--level-4-tint)] hover:scale-105';
};

export interface ScheduleEventListRowProps {
  sched: ScheduleItem;
  todayStr: string;
  groupRadiusClass: string;
  isExpanded: boolean;
  isCompletingSched: boolean;
  isFadingSched: boolean;
  isAnimating: boolean;
  isCelebrating: boolean;
  celebrationKey: number;
  rowPerfClass?: string;
  isDraggingThis?: boolean;
  dropPositionOnThis?: 'before' | 'after' | null;
  clashWarning?: string;
  onRowPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onRowContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onOpenEditEvent: (sched: ScheduleItem) => void;
  onToggleScheduleWithAnim: (schedId: string) => void;
  onToggleExpand: (id: string) => void;
  onDeleteScheduleItem: (id: string) => void;
}

export const ScheduleEventListRow: React.FC<ScheduleEventListRowProps> = React.memo(({
  sched,
  todayStr,
  groupRadiusClass,
  isExpanded,
  isCompletingSched,
  isFadingSched,
  isAnimating,
  isCelebrating,
  celebrationKey,
  rowPerfClass = '',
  isDraggingThis = false,
  dropPositionOnThis = null,
  clashWarning,
  onRowPointerDown,
  onRowContextMenu,
  onOpenEditEvent,
  onToggleScheduleWithAnim,
  onToggleExpand,
  onDeleteScheduleItem,
}) => {
  const isVisuallyDone = Boolean(sched.completed) || isCompletingSched;
  const pDisplay = resolveLevelSlot({ priority: sched.priority });

  const timeWindowLabel = sched.isAllDay
    ? 'All day'
    : sched.startTime && sched.endTime && sched.endTime !== sched.startTime
    ? `${formatCompactTime12h(sched.startTime)}–${formatCompactTime12h(sched.endTime)}`
    : formatCompactTime12h(sched.startTime);

  const getEventDateLabel = () => {
    if (!sched.date) return timeWindowLabel;
    if (sched.date === todayStr) return timeWindowLabel ? `Today, ${timeWindowLabel}` : 'Today';
    const [, m, d] = sched.date.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const shortDate = `${d} ${months[(m || 1) - 1] || ''}`;
    return timeWindowLabel ? `${shortDate}, ${timeWindowLabel}` : shortDate;
  };

  const eventTone = !isVisuallyDone && sched.date < todayStr
    ? 'overdue'
    : sched.date === todayStr
    ? 'today'
    : 'upcoming';

  const hasEventAlarm = Boolean(sched.reminderType && sched.reminderType !== 'none');
  const hasEventRepeat = Boolean(sched.repeatType && sched.repeatType !== 'none');

  return (
    <div
      id={`task-${sched.id}`}
      data-task-id={sched.id}
      data-task-title={sched.title}
      data-drag-kind="event"
      onPointerDown={onRowPointerDown}
      onContextMenu={onRowContextMenu}
      onClick={() => onToggleExpand(sched.id)}
      className={`group ui-list-card relative px-3 py-1.5 sm:px-3.5 sm:py-1.5 transition-[transform,opacity,background-color,border-color] duration-200 cursor-pointer select-none [-webkit-touch-callout:none] ${
        isDraggingThis ? 'touch-none' : 'touch-pan-y'
      } ${groupRadiusClass} ${rowPerfClass} ${
        isFadingSched
          ? 'opacity-0 translate-x-6 scale-[0.98] max-h-0 overflow-hidden py-0 my-0 border-transparent pointer-events-none'
          : ''
      } ${
        isDraggingThis
          ? 'opacity-30 scale-[0.98] ring-2 ring-indigo-400/70 bg-indigo-50/20 dark:bg-indigo-950/20 shadow-none'
          : dropPositionOnThis === 'before'
          ? 'border-t-2 border-t-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
          : dropPositionOnThis === 'after'
          ? 'border-b-2 border-b-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
          : isCompletingSched
          ? 'bg-emerald-50/75 dark:bg-emerald-950/30 ring-1 ring-emerald-400/50'
          : isVisuallyDone
          ? 'bg-slate-50/50 dark:bg-slate-900/40 hover:bg-slate-50 dark:hover:bg-slate-800/50'
          : isExpanded
          ? 'bg-indigo-50/20 dark:bg-indigo-950/15 shadow-xs'
          : 'bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-2)]/40'
      }`}
    >
      {dropPositionOnThis === 'before' && (
        <div className="absolute -top-1 left-0 right-0 h-1 bg-indigo-600 rounded-full z-30 pointer-events-none shadow-sm flex items-center">
          <span className="w-2.5 h-2.5 -ml-0.5 rounded-full bg-indigo-600 ring-2 ring-white dark:ring-slate-900" />
        </div>
      )}
      {dropPositionOnThis === 'after' && (
        <div className="absolute -bottom-1 left-0 right-0 h-1 bg-indigo-600 rounded-full z-30 pointer-events-none shadow-sm flex items-center">
          <span className="w-2.5 h-2.5 -ml-0.5 rounded-full bg-indigo-600 ring-2 ring-white dark:ring-slate-900" />
        </div>
      )}
      <div className="flex items-center gap-2.5 w-full min-w-0">
        <div className="relative flex items-center justify-center w-[26px] h-[26px] shrink-0">
          {isCelebrating && (
            <CheckmarkCelebration
              activeKey={celebrationKey}
              badgeText="Done✔️"
              ringColor="border-blue-500"
              align="left"
            />
          )}
          <button
            type="button"
            onPointerDown={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            onTouchStart={e => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleScheduleWithAnim(sched.id);
            }}
            className="absolute -inset-2.5 flex items-center justify-center rounded-full cursor-pointer touch-manipulation z-10 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 active:scale-[0.97] transition-[transform,background-color] duration-[160ms]"
            title={`Time Block (${pDisplay}) — Click to toggle completion`}
            aria-label={isVisuallyDone ? 'Mark incomplete' : 'Mark complete'}
          >
            <CompletionPop triggeredKey={isAnimating ? (celebrationKey || 1) : false}>
              <span
                className={`w-[26px] h-[26px] rounded-full flex items-center justify-center transition-[transform,background-color,border-color] duration-[140ms] ${getTaskCheckboxPriorityClass({ priority: sched.priority, completed: sched.completed }, isVisuallyDone)}`}
              >
                {isVisuallyDone ? (
                  <AnimatedCheckIcon
                    className="w-3.5 h-3.5 text-white"
                    strokeWidth={3}
                    animate={isAnimating}
                  />
                ) : null}
              </span>
            </CompletionPop>
          </button>
        </div>

        <div className="flex-1 min-w-0 min-h-[19px] flex flex-col justify-center">
          <h4
            onClick={(e) => {
              e.stopPropagation();
              captureCardExpandOrigin(e.currentTarget, sched.id);
              onOpenEditEvent(sched);
            }}
            className={`text-[14px] font-sans font-normal sm:font-medium tracking-normal leading-[19px] transition-colors duration-150 antialiased break-words w-fit max-w-full cursor-pointer ${
              !isExpanded ? 'line-clamp-2' : ''
            } ${
              isVisuallyDone
                ? 'line-through text-slate-400 dark:text-slate-500 opacity-75'
                : 'text-slate-800 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400'
            }`}
          >
            <span>{sched.title}</span>
          </h4>

          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] leading-[16px] font-sans">
            <span
              className={`whitespace-nowrap shrink-0 leading-[16px] tabular-nums ${
                isVisuallyDone
                  ? 'text-slate-400 dark:text-slate-500'
                  : eventTone === 'overdue'
                  ? 'text-rose-500 dark:text-rose-400 font-medium'
                  : eventTone === 'today'
                  ? 'text-indigo-600 dark:text-indigo-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400 font-normal'
              }`}
            >
              {getEventDateLabel()}
            </span>

            {(hasEventAlarm || hasEventRepeat) && (
              <span className="inline-flex items-center gap-1.5 h-[16px] shrink-0 text-slate-500 dark:text-slate-400">
                {hasEventAlarm && <Bell className="w-[12px] h-[12px] stroke-[2.2]" />}
                {hasEventRepeat && <Repeat className="w-[12px] h-[12px] stroke-[2.2]" />}
              </span>
            )}

            {sched.source && <SourceLinkChip source={sched.source} compact />}
          </div>

          {clashWarning && (
            <div
              data-testid="event-clash-badge"
              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 truncate max-w-full"
            >
              <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">{clashWarning}</span>
            </div>
          )}
        </div>

        <div className="shrink-0 flex items-center gap-1.5 h-[20px] self-start ml-1.5">
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(sched.id);
            }}
            className={`w-[20px] h-[20px] inline-flex items-center justify-center rounded-full transition-[transform,background-color,color] shrink-0 cursor-pointer active:scale-95 ${
              isExpanded
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={isExpanded ? 'Collapse details' : 'Expand details'}
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      <SmoothCollapse onePiece={true} warmId={`sched_${sched.id}`} isOpen={isExpanded} path="card:schedule" onClick={e => e.stopPropagation()}>
        <div className="pt-2.5">
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
            <CardExpandedContent
              note={
                sched.notes && sched.notes.trim().length > 0 ? (
                  <CardNoteBubble note={sched.notes} />
                ) : undefined
              }
              chips={
                <CardChipsRow>
                  <LevelChip slot={resolveLevelSlot({ priority: sched.priority })} variant="long" />
                  {sched.category && (
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700 text-[10.5px] font-semibold capitalize">
                      {sched.category}
                    </span>
                  )}
                  {sched.source && <SourceLinkChip source={sched.source} showExternalIcon />}
                </CardChipsRow>
              }
              actions={
                <CardActionsRow>
                  <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                    Time Block
                  </span>
                  <div className="flex items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        captureCardExpandOrigin(e.currentTarget, sched.id);
                        onOpenEditEvent(sched);
                      }}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-[11px] font-semibold transition cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteScheduleItem(sched.id);
                      }}
                      className="h-7 px-2.5 inline-flex items-center gap-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/70 text-[11px] font-semibold transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </CardActionsRow>
              }
            />
          </div>
        </div>
      </SmoothCollapse>
    </div>
  );
});
ScheduleEventListRow.displayName = 'ScheduleEventListRow';

export interface TaskListRowProps {
  task: TaskItem;
  linkedSched?: ScheduleItem;
  todayStr: string;
  groupRadiusClass: string;
  isExpanded: boolean;
  inlineSubtaskDraft: string;
  isCompleting: boolean;
  isFading: boolean;
  isAnimating: boolean;
  isCelebrating: boolean;
  celebrationKey: number;
  isBulkSelectMode: boolean;
  isBulkSelected: boolean;
  isDraggingThis: boolean;
  dropPositionOnThis: 'before' | 'after' | null;
  isRecentlyCreated: boolean;
  isTaskRunningInPiP: boolean;
  isThisTaskFocused: boolean;
  isPomRunning: boolean;
  focusTimeRemaining: number;
  isArchived: boolean;
  activeTagFilterLower: string;
  goals: Goal[];
  tags: AppTag[];
  rowPerfClass?: string;
  uiMode?: 'funky' | 'minimal';
  onRowPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onRowContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onRowClick: (task: TaskItem) => void;
  onToggleBulkId: (id: string, e?: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleTaskWithAnim: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onToggleArchiveTask: (task: TaskItem) => void;
  onToggleSubtask: (taskId: string, subId: string) => void;
  onInlineSubtaskChange: (taskId: string, value: string) => void;
  onAddInlineSubtask: (task: TaskItem) => void;
  onCycleEisenhower: (task: TaskItem) => void;
  onTagFilterClick: (cleanTag: string) => void;
  onUpdateTaskGoal: (task: TaskItem, goalId: string) => void;
  onOpenEditTask: (task: TaskItem) => void;
  onFocusAction: (task: TaskItem) => void;
}

const TaskChecklistItemRow: React.FC<{
  taskId: string;
  sub: { id: string; title: string; completed: boolean };
  onToggleSubtask: (taskId: string, subId: string) => void;
}> = React.memo(({ taskId, sub, onToggleSubtask }) => (
  <button
    type="button"
    data-subtask-id={sub.id}
    onClick={(e) => {
      e.stopPropagation();
      onToggleSubtask(taskId, sub.id);
    }}
    className="w-full flex items-start gap-2 px-2 py-1.5 rounded-xl hover:bg-white dark:hover:bg-slate-800/90 transition-colors cursor-pointer text-left group/sub"
  >
    <span className="h-[18px] flex items-center shrink-0">
      <span
        className={`w-[15px] h-[15px] rounded-full border-[1.75px] flex items-center justify-center transition-colors shrink-0 ${
          sub.completed
            ? 'bg-emerald-500 border-emerald-500 text-white shadow-2xs'
            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 group-hover/sub:border-indigo-500'
        }`}
      >
        {sub.completed && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
      </span>
    </span>
    <span
      className={`text-[12.5px] font-sans leading-[18px] flex-1 min-w-0 break-words transition-colors ${
        sub.completed
          ? 'line-through text-slate-400 dark:text-slate-500'
          : 'text-slate-700 dark:text-slate-200 font-normal'
      }`}
    >
      {sub.title}
    </span>
  </button>
));
TaskChecklistItemRow.displayName = 'TaskChecklistItemRow';

export const TaskListRow: React.FC<TaskListRowProps> = React.memo(({
  task,
  linkedSched,
  todayStr,
  groupRadiusClass,
  isExpanded,
  inlineSubtaskDraft,
  isCompleting,
  isFading,
  isAnimating,
  isCelebrating,
  celebrationKey,
  isBulkSelectMode,
  isBulkSelected,
  isDraggingThis,
  dropPositionOnThis,
  isRecentlyCreated,
  isTaskRunningInPiP,
  isThisTaskFocused,
  isPomRunning,
  focusTimeRemaining,
  isArchived,
  activeTagFilterLower,
  goals,
  tags,
  rowPerfClass = '',
  uiMode,
  onRowPointerDown,
  onRowContextMenu,
  onRowClick,
  onToggleBulkId,
  onToggleTaskWithAnim,
  onToggleExpand,
  onToggleArchiveTask,
  onToggleSubtask,
  onInlineSubtaskChange,
  onAddInlineSubtask,
  onCycleEisenhower,
  onTagFilterClick,
  onUpdateTaskGoal,
  onOpenEditTask,
  onFocusAction,
}) => {
  const [isWarm, setIsWarm] = React.useState(false);
  const handleWarmPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isExpanded && !isWarm) {
      setIsWarm(true);
      registerWarmExpandable(`task_${task.id}`, () => setIsWarm(false));
    }
    onRowPointerDown(e);
  };

  const taskSubtasks = (Array.isArray(task.subtasks) && task.subtasks.length > 0)
    ? task.subtasks
    : (Array.isArray(task.checklist) && task.checklist.length > 0)
    ? task.checklist
    : [];
  const completedSubs = taskSubtasks.filter(s => s.completed).length;
  const hasChecklist = taskSubtasks.length > 0;
  const allSubsDone = hasChecklist && completedSubs === taskSubtasks.length;
  const subsProgressPct = hasChecklist ? Math.round((completedSubs / taskSubtasks.length) * 100) : 0;

  const isVisuallyDone = task.completed || isCompleting;
  const taskSlot = resolveLevelSlot(task);
  const taskLevelMeta = getLevelMeta(taskSlot);

  const hasAlarmSet = Boolean(
    task.dueTime ||
      (task.alerts && task.alerts.length > 0) ||
      (task.reminderType && task.reminderType !== 'none') ||
      (task.dateSchedules &&
        task.dateSchedules.some(ds => ds.dueTime || (ds.alerts && ds.alerts.length > 0)))
  );
  const hasRepeatSet = Boolean(
    (task.recurring && task.recurring !== 'none') ||
      (task.repeatType && task.repeatType !== 'none')
  );

  const effectiveTimeLabel = formatCompactTime12h(
    task.dueTime || linkedSched?.startTime
  );

  const getBottomDateTimeDisplay = (): {
    label: string;
    tone: 'overdue' | 'today' | 'upcoming';
  } | null => {
    const time12 = effectiveTimeLabel;
    if (!task.dueDate) {
      return time12 ? { label: time12, tone: 'today' } : null;
    }
    if (task.dueDate === todayStr) {
      if (task.dueTime || (linkedSched && linkedSched.startTime)) {
        const checkTime = task.dueTime || linkedSched?.startTime || '';
        const now = new Date();
        const nowHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const isOverdueTime = !task.completed && checkTime < nowHm;
        return {
          label: `Today, ${time12}`,
          tone: isOverdueTime ? 'overdue' : 'today',
        };
      }
      return { label: 'Today', tone: 'today' };
    }
    const [, m, d] = task.dueDate.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const shortDate = `${d} ${months[(m || 1) - 1] || ''}`;
    return {
      label: time12 ? `${shortDate}, ${time12}` : shortDate,
      tone: task.dueDate < todayStr ? 'overdue' : 'upcoming',
    };
  };

  const bottomDateTime = getBottomDateTimeDisplay();
  const hasBottomMetaLine = Boolean(
    bottomDateTime || hasAlarmSet || hasRepeatSet || hasChecklist || task.source
  );

  const formattedFocusTimer = isThisTaskFocused
    ? formatTimer(focusTimeRemaining)
    : null;

  const activeGoals = goals.length > 0 ? goals : EMPTY_GOALS;
  const activeTags = tags.length > 0 ? tags : EMPTY_TAGS;

  const effectiveMode = uiMode ?? (isMinimalUiMode() ? 'minimal' : 'funky');
  const isMinimal = effectiveMode === 'minimal';
  const mappedPriority = mapTaskPriorityLevel(task);
  const isOverdueRow = !isVisuallyDone && bottomDateTime?.tone === 'overdue';

  return (
    <div
      id={`task-${task.id}`}
      data-task-id={task.id}
      data-task-title={task.title}
      data-ui-primitive="list-card"
      data-ui-mode={effectiveMode}
      data-overdue={isOverdueRow ? 'true' : 'false'}
      onPointerDown={handleWarmPointerDown}
      onContextMenu={onRowContextMenu}
      onClick={() => onToggleExpand(task.id)}
      className={`group ui-list-card relative px-3 py-1.5 sm:px-3.5 sm:py-1.5 transition-[transform,opacity,background-color,border-color] duration-200 cursor-pointer select-none [-webkit-touch-callout:none] ${
        isDraggingThis ? 'touch-none' : 'touch-pan-y'
      } ${groupRadiusClass} ${rowPerfClass} ${
        isFading
          ? 'opacity-0 translate-x-6 scale-[0.98] pointer-events-none transition-[transform,opacity] duration-200 ease-out'
          : ''
      } ${
        isDraggingThis
          ? 'opacity-30 scale-[0.98] ring-2 ring-indigo-400/70 bg-indigo-50/20 dark:bg-indigo-950/20 shadow-none'
          : dropPositionOnThis === 'before'
          ? 'border-t-2 border-t-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
          : dropPositionOnThis === 'after'
          ? 'border-b-2 border-b-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
          : isBulkSelected
          ? 'bg-indigo-50/80 dark:bg-indigo-950/40 ring-2 ring-indigo-500/70'
          : isTaskRunningInPiP
          ? 'ring-2 ring-amber-400/60 shadow-md bg-amber-50/20 dark:bg-amber-950/20'
          : isCompleting
          ? 'bg-emerald-50/75 dark:bg-emerald-950/30 ring-1 ring-emerald-400/45'
          : isVisuallyDone
          ? 'bg-slate-50/50 dark:bg-slate-900/40 hover:bg-slate-50 dark:hover:bg-slate-800/50'
          : isRecentlyCreated
          ? 'bg-emerald-50/50 dark:bg-emerald-950/30 ring-1 ring-emerald-500/45'
          : isExpanded
          ? 'bg-indigo-50/20 dark:bg-indigo-950/15 shadow-xs'
          : isOverdueRow
          ? 'bg-rose-50/30 dark:bg-rose-950/10 hover:bg-rose-50/45 dark:hover:bg-rose-950/20'
          : 'bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-2)]/40'
      }`}
    >
      {dropPositionOnThis === 'before' && (
        <div className="absolute -top-1 left-0 right-0 h-1 bg-indigo-600 rounded-full z-30 pointer-events-none shadow-sm flex items-center">
          <span className="w-2.5 h-2.5 -ml-0.5 rounded-full bg-indigo-600 ring-2 ring-white dark:ring-slate-900" />
        </div>
      )}
      {dropPositionOnThis === 'after' && (
        <div className="absolute -bottom-1 left-0 right-0 h-1 bg-indigo-600 rounded-full z-30 pointer-events-none shadow-sm flex items-center">
          <span className="w-2.5 h-2.5 -ml-0.5 rounded-full bg-indigo-600 ring-2 ring-white dark:ring-slate-900" />
        </div>
      )}

      <div className="flex items-center gap-2.5 w-full min-w-0">
        <div className="flex items-center gap-1.5 shrink-0">
          {isBulkSelectMode && (
            <input
              type="checkbox"
              checked={isBulkSelected}
              onChange={(e) => onToggleBulkId(task.id, e)}
              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
              onClick={(e) => e.stopPropagation()}
            />
          )}

          <div className="relative flex items-center justify-center w-[26px] h-[26px] shrink-0">
            {isCelebrating && (
              <CheckmarkCelebration
                activeKey={celebrationKey}
                badgeText="Done✅"
                ringColor="border-emerald-500"
                align="left"
              />
            )}
            <button
              type="button"
              onPointerDown={e => e.stopPropagation()}
              onMouseDown={e => e.stopPropagation()}
              onTouchStart={e => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleTaskWithAnim(task.id);
              }}
              className="absolute -inset-2.5 flex items-center justify-center rounded-full cursor-pointer touch-manipulation z-10 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 active:scale-[0.92] transition-[transform,background-color] duration-[160ms]"
              title={`Priority: ${taskLevelMeta.longLabel} — Click to toggle completion`}
              aria-label={isVisuallyDone ? 'Mark task incomplete' : 'Mark task complete'}
            >
              <CompletionPop triggeredKey={isAnimating ? (celebrationKey || 1) : false}>
                <span
                  className={`w-[26px] h-[26px] rounded-full flex items-center justify-center transition-[transform,background-color,border-color] duration-150 ${getTaskCheckboxPriorityClass(task, isVisuallyDone)}`}
                >
                  {isVisuallyDone ? (
                    <AnimatedCheckIcon
                      className="w-3.5 h-3.5 text-white"
                      strokeWidth={3}
                      animate={isAnimating}
                    />
                  ) : null}
                </span>
              </CompletionPop>
            </button>
          </div>
        </div>

        <div className="flex-1 min-w-0 min-h-[19px] flex flex-col justify-center">
          <h4
            onClick={(e) => {
              e.stopPropagation();
              captureCardExpandOrigin(e.currentTarget, task.id);
              onRowClick(task);
            }}
            className={`text-[14px] font-sans font-normal sm:font-medium tracking-normal leading-[19px] transition-colors duration-150 antialiased break-words w-fit max-w-full cursor-pointer ${
              !isExpanded ? 'line-clamp-2' : ''
            } ${
              isVisuallyDone
                ? 'line-through text-slate-400 dark:text-slate-500 opacity-75'
                : 'text-slate-800 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400'
            }`}
          >
            <span>{task.title}</span>
            {isTaskRunningInPiP && (
              <span className="inline-flex items-center gap-1 text-[10px] font-sans font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.2 rounded-full shrink-0 ml-1.5 align-middle">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping inline-block" />
                PiP
              </span>
            )}
          </h4>

          {hasBottomMetaLine && (
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] leading-[16px] font-sans">
              {bottomDateTime && (
                <span
                  className={`whitespace-nowrap shrink-0 leading-[16px] ${
                    isVisuallyDone
                      ? 'text-slate-400 dark:text-slate-500'
                      : bottomDateTime.tone === 'overdue'
                      ? 'text-rose-500 dark:text-rose-400 font-medium'
                      : bottomDateTime.tone === 'today'
                      ? 'text-indigo-600 dark:text-indigo-400 font-medium'
                      : 'text-slate-500 dark:text-slate-400 font-normal'
                  }`}
                >
                  {bottomDateTime.label}
                </span>
              )}

              {isOverdueRow && <OverdueMark />}

              {(hasAlarmSet || hasRepeatSet) && (
                <span
                  className={`inline-flex items-center gap-1.5 h-[16px] shrink-0 ${
                    isVisuallyDone
                      ? 'text-slate-400 dark:text-slate-500'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {hasAlarmSet && (
                    <span
                      className="inline-flex items-center justify-center h-[16px]"
                      title={task.dueTime ? `Reminder / Time: ${formatCompactTime12h(task.dueTime)}` : 'Reminder active'}
                    >
                      <Bell
                        className={`w-[12.5px] h-[12.5px] stroke-[2.2] shrink-0 ${
                          isVisuallyDone
                            ? 'text-slate-400 dark:text-slate-500'
                            : bottomDateTime?.tone === 'overdue'
                            ? 'text-rose-500 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                    </span>
                  )}
                  {hasRepeatSet && (
                    <span
                      className="inline-flex items-center justify-center h-[16px]"
                      title={`Repeats: ${task.recurring || task.repeatType}`}
                    >
                      <Repeat className="w-[12.5px] h-[12.5px] stroke-[2.2] shrink-0" />
                    </span>
                  )}
                </span>
              )}

              {hasChecklist && (
                <span
                  className={`pointer-events-none inline-flex items-center gap-1.5 h-[16px] text-[11.5px] leading-[16px] font-sans shrink-0 ${
                    isVisuallyDone
                      ? 'text-slate-400 dark:text-slate-500'
                      : allSubsDone
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : 'text-slate-500 dark:text-slate-400 font-normal'
                  }`}
                  title={`Subtasks: ${completedSubs}/${taskSubtasks.length} completed`}
                >
                  <SubtaskBranchIcon className="w-[13px] h-[13px] shrink-0" />
                  <span className="tabular-nums leading-[16px]">{completedSubs}/{taskSubtasks.length}</span>
                  <CardProgressBar
                    pct={subsProgressPct}
                    size="sm"
                    done={allSubsDone}
                    dataChecklistProgressBar={true}
                  />
                </span>
              )}

              {task.source && (
                <SourceLinkChip source={task.source} compact />
              )}

              {mappedPriority !== 'none' && (
                <LevelChip slot={taskSlot} variant="short" className="scale-[0.92] origin-left" />
              )}
            </div>
          )}

          {!hasBottomMetaLine && mappedPriority !== 'none' && (
            <div className="mt-0.5 flex items-center gap-1.5">
              <LevelChip slot={taskSlot} variant="short" className="scale-[0.92] origin-left" />
            </div>
          )}
        </div>

        <div className="shrink-0 flex items-center gap-1.5 h-[20px] self-start ml-1.5">
          {isArchived && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleArchiveTask(task);
              }}
              className="h-[22px] px-2 inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 text-[10.5px] font-bold transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
              title="Restore task to active list"
            >
              <ArchiveRestore className="w-3 h-3 shrink-0" />
              <span>Restore</span>
            </button>
          )}

          {isThisTaskFocused && (isPomRunning || focusTimeRemaining > 0) && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onFocusAction(task);
              }}
              aria-label={`Open focus timer for ${task.title}`}
              className={`h-[18px] px-1.5 inline-flex items-center gap-1 rounded-full text-white text-[9.5px] font-sans font-bold shadow-2xs shrink-0 cursor-pointer ${
                isPomRunning ? 'bg-rose-500 animate-pulse' : 'bg-amber-500'
              }`}
            >
              <Timer className="w-2.5 h-2.5 text-white" />
              <span>{formattedFocusTimer}</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(task.id);
            }}
            className={`w-[20px] h-[20px] inline-flex items-center justify-center rounded-full transition-[transform,background-color,color] duration-[160ms] shrink-0 cursor-pointer active:scale-95 ${
              isExpanded
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={isExpanded ? 'Collapse details' : 'Expand details'}
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${isExpanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      <SmoothCollapse
        onePiece={true}
        isWarm={isWarm}
        warmId={`task_${task.id}`}
        onWarmEvict={() => setIsWarm(false)}
        isOpen={isExpanded}
        path="card:task"
        onClick={e => e.stopPropagation()}
      >
        <div className="pt-2.5">
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
            <CardExpandedContent
              checklist={
                <CardChecklistBlock
                  completed={completedSubs}
                  total={taskSubtasks.length}
                  addRow={
                    <CardChecklistAddRow
                      value={inlineSubtaskDraft}
                      onChange={v => onInlineSubtaskChange(task.id, v)}
                      onSubmit={() => onAddInlineSubtask(task)}
                    />
                  }
                >
                  {hasChecklist && taskSubtasks.map(sub => (
                    <TaskChecklistItemRow
                      key={sub.id}
                      taskId={task.id}
                      sub={sub}
                      onToggleSubtask={onToggleSubtask}
                    />
                  ))}
                </CardChecklistBlock>
              }
              note={
                task.notes && task.notes.trim().length > 0 ? (
                  <CardNoteBubble note={task.notes} />
                ) : undefined
              }
              chips={
                <CardChipsRow>
                  <LevelChip
                    slot={taskSlot}
                    variant="eisenhower"
                    showSubLabel={true}
                    onClick={() => onCycleEisenhower(task)}
                    title={`Eisenhower Matrix: ${taskLevelMeta.eisenhowerWord} · ${taskLevelMeta.longLabel} (Tap to cycle)`}
                  />

                  {task.dueDate && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10.5px] font-semibold shrink-0 ${
                        !task.completed && task.dueDate < todayStr
                          ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200/80 dark:border-rose-800/70'
                          : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700/70'
                      }`}
                    >
                      <Calendar className="w-3 h-3 shrink-0 opacity-80" />
                      <span>
                        {formatOSDate(task.dueDate, 'DDMonthYYYY')}
                        {task.dueTime ? `, ${task.dueTime}` : ''}
                      </span>
                    </span>
                  )}

                  {task.recurring && task.recurring !== 'none' && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 text-[10.5px] font-semibold shrink-0"
                      title={`Repeats: ${task.recurring}`}
                    >
                      <Repeat className="w-3 h-3 stroke-[2.2]" />
                      <span className="capitalize">{task.recurring}</span>
                    </span>
                  )}

                  {task.source && (
                    <SourceLinkChip source={task.source} showExternalIcon />
                  )}

                  {task.tags && task.tags.length > 0 && task.tags.map(t => {
                    const cleanT = cleanTagName(t);
                    const isActiveTagFilter = activeTagFilterLower === cleanT.toLowerCase();
                    return (
                      <InteractiveTagButton
                        key={t}
                        tag={t}
                        selected={isActiveTagFilter}
                        appTags={activeTags}
                        variant="card"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTagFilterClick(cleanT);
                        }}
                      />
                    );
                  })}
                </CardChipsRow>
              }
              actions={
                <CardActionsRow>
                  <div
                    onClick={e => e.stopPropagation()}
                    className="relative inline-flex items-center h-7 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700 transition min-w-0 max-w-[165px] sm:max-w-[200px]"
                  >
                    <Target className="w-3.5 h-3.5 text-indigo-500 shrink-0 ml-2.5 pointer-events-none" />
                    <select
                      value={task.goalId || task.projectId || ''}
                      onChange={e => {
                        e.stopPropagation();
                        onUpdateTaskGoal(task, e.target.value);
                      }}
                      className="w-full appearance-none bg-transparent pl-1.5 pr-6 h-full text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer truncate focus:outline-none"
                      title="Link task to a Goal"
                    >
                      <option value="" className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200">Goal: None</option>
                      {activeGoals
                        .filter(g => !g.archived || g.id === task.goalId || g.id === task.projectId)
                        .map(g => (
                          <option key={g.id} value={g.id} className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200">
                            {g.title}
                          </option>
                        ))}
                    </select>
                    <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 pointer-events-none" />
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5 ml-auto flex-wrap justify-end">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleArchiveTask(task);
                      }}
                      className={`h-7 px-2.5 inline-flex items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition cursor-pointer active:scale-95 shadow-2xs whitespace-nowrap shrink-0 ${
                        isArchived
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/80'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700'
                      }`}
                      title={isArchived ? 'Restore Task' : 'Archive Task'}
                    >
                      {isArchived ? (
                        <ArchiveRestore className="w-3 h-3 shrink-0" />
                      ) : (
                        <Archive className="w-3 h-3 shrink-0" />
                      )}
                      <span>{isArchived ? 'Restore' : 'Archive'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        captureCardExpandOrigin(e.currentTarget, task.id);
                        onOpenEditTask(task);
                      }}
                      className="h-7 px-2.5 inline-flex items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-[11px] font-semibold transition cursor-pointer active:scale-95 shadow-2xs whitespace-nowrap shrink-0"
                      title="Edit Task"
                    >
                      <Pencil className="w-3 h-3 shrink-0" />
                      <span>Edit</span>
                    </button>

                    <CardCalendarButton
                      className="h-7 px-2.5 rounded-xl text-[11px]"
                      item={{
                        id: task.id,
                        title: task.title,
                        type: 'task',
                        dueDate: task.dueDate,
                        dueTime: task.dueTime,
                        isAllDay: task.isAllDay,
                        repeatType: task.repeatType || task.recurring,
                        repeatUntil: task.repeatUntil,
                        reminderType: task.reminderType || (task.dueDate ? 'notification' : 'none'),
                        reminderTiming: task.reminderTiming,
                      }}
                    />

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusAction(task);
                      }}
                      className={`h-7 px-2.5 inline-flex items-center justify-center rounded-xl transition cursor-pointer shrink-0 active:scale-95 shadow-2xs text-[11px] font-semibold ${
                        isPomRunning
                          ? 'gap-1 bg-rose-500 hover:bg-rose-600 text-white border border-rose-400 font-mono font-bold'
                          : isThisTaskFocused && focusTimeRemaining > 0
                          ? 'gap-1 bg-amber-500 hover:bg-amber-600 text-white border border-amber-400 font-mono font-bold'
                          : 'gap-1 bg-indigo-50/90 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80'
                      }`}
                      title={
                        isPomRunning
                          ? `Focus active: ${formattedFocusTimer} (tap to open)`
                          : isThisTaskFocused
                          ? `Focus paused: ${formattedFocusTimer} (tap to open)`
                          : 'Open Focus timer'
                      }
                    >
                      <Timer className={`w-3 h-3 shrink-0 ${isPomRunning ? 'animate-pulse text-white' : ''}`} />
                      <span>{isThisTaskFocused ? formattedFocusTimer : 'Focus'}</span>
                    </button>
                  </div>
                </CardActionsRow>
              }
            />
          </div>
        </div>
      </SmoothCollapse>
    </div>
  );
});
TaskListRow.displayName = 'TaskListRow';
