import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TaskItem, Priority, EisenhowerQuadrant, ScheduleItem, TaskStatus } from '../../types';
import { TaskForm } from './TaskForm';
import { useAppActions } from '../../context/AppContext';
import {
  UNIFIED_MODAL_POSITION_CLASS,
  UNIFIED_FORM_SHEET_CLASS,
  useModalScrollLock,
} from '../common/FormPrimitives';
import { MOTION_TOKENS, useUnifiedGestureSurface } from '../../utils/motion';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import {
  CardExpandOrigin,
  HERO_CARD_POSITION_CLASS,
  HERO_CARD_SHELL_CLASS,
  consumeCardExpandOrigin,
  runHeroCardEnter,
  runHeroCardExit,
} from '../../ui/cardExpandOrigin';

export interface TaskFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  taskToEdit?: TaskItem | null;
  editingTask?: TaskItem | null;
  eventToEdit?: ScheduleItem | null;
  editingEvent?: ScheduleItem | null;
  initialMode?: 'task' | 'event';
  initialTitle?: string;
  initialSubtasks?: string[];
  initialHour?: string;
  defaultListId?: string;
  defaultPriority?: Priority;
  defaultDate?: string;
  defaultDueDate?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  defaultIsAllDay?: boolean;
  defaultStatus?: TaskStatus | string;
  defaultQuadrant?: EisenhowerQuadrant;
  defaultTags?: string[];
  defaultGoalId?: string;
  defaultCategory?: string;
  defaultProject?: string;
  defaultProjectId?: string;
  defaultIsSomeday?: boolean;
  defaultIsStarred?: boolean;
  onSaveSuccess?: () => void;
  onDeleteTask?: (id: string) => void;
  onSwitchType?: (type: 'habit' | 'event') => void;
  onSwitchToHabit?: () => void;
  onSwitchToEvent?: () => void;
  onSwitchToGoal?: () => void;
  onSwitchToMed?: () => void;
  onSwitchToBill?: () => void;
  zIndexClass?: string;
  onCreatedTask?: (task: TaskItem) => void;
}

export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  isOpen,
  onClose,
  taskToEdit = null,
  editingTask = null,
  eventToEdit = null,
  editingEvent = null,
  initialMode = 'task',
  initialTitle = '',
  initialSubtasks = [],
  initialHour,
  defaultListId,
  defaultPriority = 'medium',
  defaultDate,
  defaultDueDate,
  defaultStartTime,
  defaultEndTime,
  defaultIsAllDay = false,
  defaultStatus = 'todo',
  defaultQuadrant = 'neither',
  defaultTags = [],
  defaultGoalId = '',
  defaultCategory,
  defaultProject,
  defaultProjectId,
  defaultIsSomeday = false,
  defaultIsStarred = false,
  onSaveSuccess,
  onDeleteTask,
  onSwitchType,
  onSwitchToHabit,
  zIndexClass = 'z-[200]',
  onCreatedTask,
}) => {
  const { addTask, updateTask, deleteTask, addScheduleItem, updateScheduleItem, deleteScheduleItem, pushNotification } =
    useAppActions();

  const resolvedTask = taskToEdit || editingTask;
  const resolvedEvent = eventToEdit || editingEvent;
  const resolvedItemId = resolvedTask?.id || resolvedEvent?.id;
  const resolvedDate =
    defaultDueDate || defaultDate || new Date().toISOString().split('T')[0];

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const heroCardRef = useRef<HTMLDivElement | null>(null);
  const heroOriginRef = useRef<CardExpandOrigin | null>(null);
  const isHeroModeRef = useRef(false);
  const isHeroClosingRef = useRef(false);
  const prevOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [isHeroMode, setIsHeroMode] = useState(false);
  const [heroShouldRender, setHeroShouldRender] = useState(false);

  if (isOpen && !prevOpenRef.current) {
    const captured = consumeCardExpandOrigin(resolvedItemId);
    const shouldUseHero = Boolean(captured || resolvedItemId);
    heroOriginRef.current = captured;
    isHeroModeRef.current = shouldUseHero;
    isHeroClosingRef.current = false;
  }

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;

    if (isOpen && !wasOpen) {
      const hero = isHeroModeRef.current;
      setIsHeroMode(hero);
      if (hero) {
        setHeroShouldRender(true);
      }
      return;
    }

    if (!isOpen && wasOpen && isHeroModeRef.current && !isHeroClosingRef.current) {
      isHeroClosingRef.current = true;
      runHeroCardExit(
        heroCardRef.current,
        backdropRef.current,
        heroOriginRef.current,
        () => {
          isHeroClosingRef.current = false;
          isHeroModeRef.current = false;
          heroOriginRef.current = null;
          setIsHeroMode(false);
          setHeroShouldRender(false);
        },
        'modal:task-card'
      );
    }
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen || !isHeroMode || !heroShouldRender) return;
    const handle = runHeroCardEnter(
      heroCardRef.current,
      backdropRef.current,
      heroOriginRef.current,
      'modal:task-card'
    );
    return () => handle.cancel();
  }, [isOpen, isHeroMode, heroShouldRender]);

  const {
    shouldRender: sheetShouldRender,
    attachRef,
    controller,
    dragHandlers,
  } = useUnifiedGestureSurface(
    isOpen && !isHeroModeRef.current,
    next => {
      if (!next && !isHeroModeRef.current) onCloseRef.current();
    },
    {
      axis: 'y',
      closeDirection: 1,
      fallbackSpanPx: 360,
      openDurationMs: MOTION_TOKENS.durations.sheetOpen,
      closeDurationMs: MOTION_TOKENS.durations.sheetClose,
      onProgressFrame: p => {
        if (backdropRef.current && !isHeroModeRef.current) {
          backdropRef.current.style.opacity = String(Math.max(0, Math.min(1, p)));
        }
      },
    }
  );

  const requestClose = useCallback(() => {
    if (isHeroModeRef.current) {
      if (isHeroClosingRef.current) return;
      isHeroClosingRef.current = true;
      runHeroCardExit(
        heroCardRef.current,
        backdropRef.current,
        heroOriginRef.current,
        () => {
          isHeroClosingRef.current = false;
          isHeroModeRef.current = false;
          heroOriginRef.current = null;
          setIsHeroMode(false);
          setHeroShouldRender(false);
          onCloseRef.current();
        },
        'modal:task-card'
      );
      return;
    }
    controller.close();
  }, [controller]);

  useModalScrollLock(isOpen || heroShouldRender);
  useBackHandler(isOpen, requestClose, { priority: BACK_PRIORITY.MODAL });

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, requestClose]);

  const activeHero = isHeroMode || isHeroModeRef.current;
  const visible = activeHero ? (isOpen || heroShouldRender) : (sheetShouldRender || isOpen);
  if (typeof document === 'undefined' || !visible) return null;

  const initialTaskObj: Partial<TaskItem> | undefined = resolvedTask
    ? resolvedTask
    : {
        title: initialTitle,
        subtasks: initialSubtasks.map((st, idx) => ({
          id: `st_${idx}_${Date.now()}`,
          title: st,
          completed: false,
        })),
        listId: defaultListId,
        priority: defaultPriority,
        dueDate: resolvedDate,
        dueTime: defaultStartTime,
        isAllDay: defaultIsAllDay,
        status: defaultStatus as TaskStatus,
        quadrant: defaultQuadrant,
        tags: defaultTags,
        goalId: defaultGoalId || undefined,
        category: defaultCategory,
        project: defaultProject || defaultProjectId,
        isSomeday: defaultIsSomeday,
        isStarred: defaultIsStarred,
      };

  const resolvedEventStartTime =
    defaultStartTime !== undefined
      ? defaultStartTime || '09:00'
      : initialHour
      ? initialHour.includes(':')
        ? initialHour
        : `${initialHour.padStart(2, '0')}:00`
      : '09:00';

  const resolvedEventEndTime = (() => {
    if (defaultEndTime) return defaultEndTime;
    const [hStr, mStr] = resolvedEventStartTime.split(':');
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    if (isNaN(h) || isNaN(m)) return '10:00';
    const endTotal = Math.min(23 * 60 + 55, h * 60 + m + 60);
    return `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`;
  })();

  const initialEventObj: Partial<ScheduleItem> | null = resolvedEvent
    ? resolvedEvent
    : initialMode === 'event'
    ? {
        title: initialTitle,
        date: resolvedDate,
        startTime: resolvedEventStartTime,
        endTime: resolvedEventEndTime,
        isAllDay: defaultIsAllDay,
        goalId: defaultGoalId || undefined,
      }
    : null;

  const handleSwitchToHabit =
    onSwitchToHabit || (onSwitchType ? () => onSwitchType('habit') : undefined);

  return createPortal(
    <div
      key="task-form-modal-root"
      data-unified-modal="true"
      data-hero-card={activeHero ? 'true' : undefined}
      className={`${activeHero ? HERO_CARD_POSITION_CLASS : UNIFIED_MODAL_POSITION_CLASS} ${zIndexClass} ${isOpen ? '' : 'pointer-events-none'}`}
    >
      {/* Separate GPU-light Backdrop Scrim */}
      <div
        ref={backdropRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-black/55 dark:bg-black/75 touch-none overscroll-none"
        onClick={requestClose}
      />

      {/* Separate Composited Modal Sheet / Floating Hero Card */}
      <div
        ref={activeHero ? heroCardRef : attachRef}
        data-unified-modal="true"
        onClick={e => e.stopPropagation()}
        className={activeHero ? HERO_CARD_SHELL_CLASS : UNIFIED_FORM_SHEET_CLASS}
      >
        {/* Mobile Drag Handle (bottom-sheet mode only) */}
        {!activeHero && (
          <div
            {...dragHandlers}
            className="sm:hidden flex justify-center pt-2.5 pb-1 bg-white/95 dark:bg-[#141418]/95 shrink-0 touch-none cursor-grab active:cursor-grabbing"
          >
            <div className="w-10 h-1 rounded-full bg-zinc-300/90 dark:bg-zinc-700/90" />
          </div>
        )}

            <TaskForm
              initialTask={initialTaskObj}
              initialEvent={initialEventObj}
              initialMode={resolvedEvent ? 'event' : initialMode}
              initialHour={initialHour}
              showHeader={true}
              onSwitchToHabit={handleSwitchToHabit}
              onSubmit={taskData => {
                if (resolvedTask && resolvedTask.id) {
                  updateTask({ ...resolvedTask, ...taskData } as TaskItem);
                } else {
                  const created = addTask({ ...taskData, completed: false } as Omit<TaskItem, 'id' | 'createdAt' | 'completedPomodoros'>);
                  onCreatedTask?.(created);
                }
                onSaveSuccess?.();
                requestClose();
              }}
              onSubmitEvent={eventData => {
                if (resolvedEvent && resolvedEvent.id) {
                  updateScheduleItem({ ...resolvedEvent, ...eventData } as ScheduleItem);
                } else {
                  addScheduleItem({ ...eventData, completed: false } as Omit<ScheduleItem, 'id' | 'createdAt'>);
                }
                onSaveSuccess?.();
                requestClose();
              }}
              onDelete={
                resolvedTask && resolvedTask.id
                  ? id => {
                      if (onDeleteTask) {
                        onDeleteTask(id);
                      } else {
                        deleteTask(id);
                      }
                      requestClose();
                    }
                  : undefined
              }
              onDeleteEvent={
                resolvedEvent && resolvedEvent.id
                  ? id => {
                      deleteScheduleItem(id);
                      requestClose();
                    }
                  : undefined
              }
              onArchiveToggle={
                resolvedTask && resolvedTask.id
                  ? () => {
                      const wasArchived = Boolean(resolvedTask.archived || resolvedTask.status === 'archived');
                      updateTask({
                        ...resolvedTask,
                        archived: !wasArchived,
                        archivedAt: !wasArchived ? new Date().toISOString() : undefined,
                        status: wasArchived && resolvedTask.status === 'archived'
                          ? (resolvedTask.completed ? 'done' : 'todo')
                          : resolvedTask.status,
                      });
                      pushNotification(
                        wasArchived ? 'Task Restored' : 'Task Archived',
                        wasArchived
                          ? `"${resolvedTask.title}" moved back to your active tasks.`
                          : `"${resolvedTask.title}" moved to Archive.`,
                        'task'
                      );
                      requestClose();
                    }
                  : undefined
              }
              onClose={requestClose}
            />
      </div>
    </div>,
    document.body
  );
};
