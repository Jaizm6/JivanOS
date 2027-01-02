import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  Check,
  Pencil,
  Repeat,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { TaskItem } from '../../types';
import { formatLocalDate, formatOSDate } from '../../utils/date';
import { CardCalendarButton } from '../common/CardReminderCalendarModal';
import { SourceLinkChip } from '../common/SourceLinkChip';
import { useModalScrollLock } from '../common/FormPrimitives';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import {
  CardExpandOrigin,
  HERO_CARD_POSITION_CLASS,
  HERO_CARD_SHELL_CLASS,
  consumeCardExpandOrigin,
  runHeroCardEnter,
  runHeroCardExit,
} from '../../ui/cardExpandOrigin';
import {
  CardActionsRow,
  CardChecklistAddRow,
  CardChecklistBlock,
  CardChecklistToggleRow,
  CardChipsRow,
  CardExpandedContent,
  CardNoteBubble,
} from '../../ui/CardSharedBlocks';
import { LevelChip } from '../../ui/LevelChip';
import { OverdueMark } from '../../ui/OverdueMark';
import { resolveLevelSlot } from '../../ui/levelScale';

export interface TaskDetailModalProps {
  task: TaskItem | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (task: TaskItem) => void;
  onDelete?: (taskId: string) => void;
  onToggleComplete?: (taskId: string) => void;
  onToggleStar?: (taskId: string) => void;
  onUpdateTask?: (task: TaskItem) => void;
  onStartPomodoro?: (taskId: string) => void;
  onPausePomodoro?: () => void;
  isPomodoroRunning?: boolean;
  soundEngine?: any;
}

/**
 * Floating hero popup card displaying the exact same CardExpandedContent subcomponents
 * as the inline card dropdown (header -> checklist -> note -> chips -> actions).
 * The title inside the popup is plain text (never a tap target).
 */
export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  task,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onToggleComplete,
  onUpdateTask,
  onStartPomodoro,
}) => {
  const [stepDraft, setStepDraft] = useState('');
  const [shouldRender, setShouldRender] = useState(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const heroCardRef = useRef<HTMLDivElement | null>(null);
  const originRef = useRef<CardExpandOrigin | null>(null);
  const closingRef = useRef(false);
  const prevOpenRef = useRef(false);
  const lastTaskRef = useRef<TaskItem | null>(task);
  if (task) lastTaskRef.current = task;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  if (isOpen && !prevOpenRef.current && task) {
    originRef.current = consumeCardExpandOrigin(task.id);
    closingRef.current = false;
  }

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (isOpen && !wasOpen) {
      setStepDraft('');
      setShouldRender(true);
      return;
    }
    if (!isOpen && wasOpen && !closingRef.current) {
      closingRef.current = true;
      runHeroCardExit(
        heroCardRef.current,
        backdropRef.current,
        originRef.current,
        () => {
          closingRef.current = false;
          originRef.current = null;
          setShouldRender(false);
        },
        'modal:task-detail'
      );
    }
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen || !shouldRender) return;
    const handle = runHeroCardEnter(
      heroCardRef.current,
      backdropRef.current,
      originRef.current,
      'modal:task-detail'
    );
    return () => handle.cancel();
  }, [isOpen, shouldRender]);

  const handleAnimatedClose = useCallback((afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    runHeroCardExit(
      heroCardRef.current,
      backdropRef.current,
      originRef.current,
      () => {
        closingRef.current = false;
        originRef.current = null;
        setShouldRender(false);
        if (afterClose) afterClose();
        else onCloseRef.current();
      },
      'modal:task-detail'
    );
  }, []);

  useModalScrollLock(isOpen || shouldRender);
  useBackHandler(isOpen, () => handleAnimatedClose(), { priority: BACK_PRIORITY.MODAL });

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleAnimatedClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleAnimatedClose]);

  const activeTask = task || lastTaskRef.current;
  if (typeof document === 'undefined' || !activeTask || (!isOpen && !shouldRender)) return null;

  const todayStr = formatLocalDate(new Date());
  const isOverdue = Boolean(!activeTask.completed && activeTask.dueDate && activeTask.dueDate < todayStr);
  const slot = resolveLevelSlot(activeTask);
  const isArchived = Boolean(activeTask.archived || activeTask.status === 'archived');
  const subtasks = Array.isArray(activeTask.subtasks) && activeTask.subtasks.length > 0
    ? activeTask.subtasks
    : Array.isArray(activeTask.checklist) && activeTask.checklist.length > 0
    ? activeTask.checklist
    : [];
  const completedSubs = subtasks.filter(s => s.completed).length;

  const handleToggleSubtask = (subId: string) => {
    if (!onUpdateTask) return;
    const nextSubs = subtasks.map(s => (s.id === subId ? { ...s, completed: !s.completed } : s));
    onUpdateTask({ ...activeTask, subtasks: nextSubs });
  };

  const handleAddStep = () => {
    const clean = stepDraft.trim();
    if (!clean || !onUpdateTask) return;
    const nextSubs = [
      ...subtasks,
      { id: `sub_${Date.now()}`, title: clean, completed: false },
    ];
    onUpdateTask({ ...activeTask, subtasks: nextSubs });
    setStepDraft('');
  };

  return createPortal(
    <div
      data-unified-modal="true"
      data-hero-card="true"
      data-testid="task-hero-popup"
      className={`${HERO_CARD_POSITION_CLASS} z-[200] ${isOpen ? '' : 'pointer-events-none'}`}
    >
      <div
        ref={backdropRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-black/55 dark:bg-black/75 touch-none overscroll-none"
        onClick={() => handleAnimatedClose()}
      />

      <div
        ref={heroCardRef}
        data-unified-modal="true"
        onClick={e => e.stopPropagation()}
        className={HERO_CARD_SHELL_CLASS}
      >
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 custom-scrollbar">
          <CardExpandedContent
            header={
              <div className="flex items-start justify-between gap-2.5 pb-2 border-b border-slate-100 dark:border-zinc-800/80">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  {onToggleComplete && (
                    <button
                      type="button"
                      onClick={() => onToggleComplete(activeTask.id)}
                      aria-label={activeTask.completed ? 'Mark task incomplete' : 'Mark task complete'}
                      className={`mt-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        activeTask.completed
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'border-slate-300 dark:border-zinc-600'
                      }`}
                    >
                      {activeTask.completed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3
                      data-testid="hero-popup-title"
                      className={`text-[16px] sm:text-[18px] font-bold leading-snug break-words ${
                        activeTask.completed
                          ? 'line-through text-slate-400 dark:text-zinc-500'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {activeTask.title}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAnimatedClose()}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            }
            checklist={
              subtasks.length > 0 || onUpdateTask ? (
                <CardChecklistBlock
                  completed={completedSubs}
                  total={subtasks.length}
                  addRow={
                    onUpdateTask ? (
                      <CardChecklistAddRow
                        value={stepDraft}
                        onChange={setStepDraft}
                        onSubmit={handleAddStep}
                      />
                    ) : undefined
                  }
                >
                  {subtasks.map(sub => (
                    <CardChecklistToggleRow
                      key={sub.id}
                      title={sub.title}
                      completed={sub.completed}
                      onToggle={() => handleToggleSubtask(sub.id)}
                    />
                  ))}
                </CardChecklistBlock>
              ) : undefined
            }
            note={
              activeTask.notes && activeTask.notes.trim().length > 0 ? (
                <CardNoteBubble note={activeTask.notes} clamp={false} />
              ) : undefined
            }
            chips={
              <CardChipsRow>
                <LevelChip slot={slot} variant="long" />
                <LevelChip slot={slot} variant="eisenhower" showSubLabel={true} />
                {isOverdue && <OverdueMark />}
                {activeTask.dueDate && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10.5px] font-semibold shrink-0 ${
                      isOverdue
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200/80 dark:border-rose-800/70'
                        : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700/70'
                    }`}
                  >
                    <Calendar className="w-3 h-3 shrink-0 opacity-80" />
                    <span>
                      {formatOSDate(activeTask.dueDate, 'DDMonthYYYY')}
                      {activeTask.dueTime ? `, ${activeTask.dueTime}` : ''}
                    </span>
                  </span>
                )}
                {activeTask.recurring && activeTask.recurring !== 'none' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 text-[10.5px] font-semibold shrink-0">
                    <Repeat className="w-3 h-3 stroke-[2.2]" />
                    <span className="capitalize">{activeTask.recurring}</span>
                  </span>
                )}
                {activeTask.source && (
                  <SourceLinkChip source={activeTask.source} showExternalIcon />
                )}
              </CardChipsRow>
            }
            actions={
              <CardActionsRow className="flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onUpdateTask && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateTask({
                          ...activeTask,
                          archived: !isArchived,
                          archivedAt: !isArchived ? new Date().toISOString() : undefined,
                          status:
                            isArchived && activeTask.status === 'archived'
                              ? activeTask.completed
                                ? 'done'
                                : 'todo'
                              : activeTask.status,
                        })
                      }
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-700 text-[11px] font-semibold cursor-pointer"
                    >
                      {isArchived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                      <span>{isArchived ? 'Restore' : 'Archive'}</span>
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => handleAnimatedClose(() => onDelete(activeTask.id))}
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/70 text-[11px] font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 ml-auto flex-wrap">
                  <CardCalendarButton
                    className="h-8 px-2.5 rounded-xl text-[11px]"
                    item={{
                      id: activeTask.id,
                      title: activeTask.title,
                      type: 'task',
                      dueDate: activeTask.dueDate,
                      dueTime: activeTask.dueTime,
                      isAllDay: activeTask.isAllDay,
                      repeatType: activeTask.repeatType || activeTask.recurring,
                      repeatUntil: activeTask.repeatUntil,
                      reminderType: activeTask.reminderType || (activeTask.dueDate ? 'notification' : 'none'),
                      reminderTiming: activeTask.reminderTiming,
                    }}
                  />
                  {onStartPomodoro && (
                    <button
                      type="button"
                      onClick={() => handleAnimatedClose(() => onStartPomodoro(activeTask.id))}
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 text-[11px] font-semibold cursor-pointer"
                    >
                      <Timer className="w-3.5 h-3.5" />
                      <span>Focus</span>
                    </button>
                  )}
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => handleAnimatedClose(() => onEdit(activeTask))}
                      className="h-8 px-3 inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
              </CardActionsRow>
            }
          />
        </div>
      </div>
    </div>,
    document.body
  );
};
