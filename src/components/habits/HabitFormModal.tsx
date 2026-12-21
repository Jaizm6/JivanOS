import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Habit } from '../../types';
import { HabitForm } from './HabitForm';
import { useAppActions } from '../../context/AppContext';
import {
  UNIFIED_MODAL_POSITION_CLASS,
  UNIFIED_FORM_SHEET_CLASS,
  useModalScrollLock,
} from '../common/FormPrimitives';
import { MOTION_TOKENS, useUnifiedGestureSurface } from '../../utils/motion';

export interface HabitFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  habitToEdit?: Habit | null;
  editingHabit?: Habit | null;
  defaultGoalId?: string;
  defaultTags?: string[];
  defaultTimeOfDay?: Habit['targetTimeOfDay'];
  defaultColor?: string;
  onSwitchType?: (type: 'task' | 'event') => void;
  onSwitchToTask?: () => void;
  onSwitchToEvent?: () => void;
  zIndexClass?: string;
  onCreatedHabit?: (habit: Habit) => void;
}

export const HabitFormModal: React.FC<HabitFormModalProps> = React.memo(({
  isOpen,
  onClose,
  habitToEdit = null,
  editingHabit = null,
  defaultGoalId = '',
  defaultTags,
  defaultTimeOfDay,
  defaultColor,
  onSwitchType,
  onSwitchToTask,
  onSwitchToEvent,
  zIndexClass = 'z-[200]',
  onCreatedHabit,
}) => {
  const { addHabit, updateHabit, deleteHabit } = useAppActions();
  const resolvedHabit = habitToEdit || editingHabit;

  useModalScrollLock(isOpen);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const {
    shouldRender,
    attachRef,
    controller,
    dragHandlers,
  } = useUnifiedGestureSurface(
    isOpen,
    next => {
      if (!next) onClose();
    },
    {
      axis: 'y',
      closeDirection: 1,
      fallbackSpanPx: 360,
      openDurationMs: MOTION_TOKENS.durations.sheetOpen,
      closeDurationMs: MOTION_TOKENS.durations.sheetClose,
      onProgressFrame: p => {
        if (backdropRef.current) {
          backdropRef.current.style.opacity = String(Math.max(0, Math.min(1, p)));
        }
      },
    }
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        controller.close();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, controller]);

  if (typeof document === 'undefined' || (!shouldRender && !isOpen)) return null;

  const initialHabitObj: Partial<Habit> | undefined = resolvedHabit
    ? resolvedHabit
    : (defaultGoalId || (defaultTags && defaultTags.length > 0) || defaultTimeOfDay || defaultColor)
    ? {
        ...(defaultGoalId ? { goalId: defaultGoalId } : {}),
        ...(defaultTags && defaultTags.length > 0 ? { tags: defaultTags } : {}),
        ...(defaultTimeOfDay ? { targetTimeOfDay: defaultTimeOfDay } : {}),
        ...(defaultColor ? { color: defaultColor, accentColor: defaultColor } : {}),
      }
    : undefined;

  const handleSwitchToTask =
    onSwitchToTask || (onSwitchType ? () => onSwitchType('task') : undefined);
  const handleSwitchToEvent =
    onSwitchToEvent || (onSwitchType ? () => onSwitchType('event') : undefined);

  return createPortal(
    <div
      key="habit-form-modal-root"
      data-unified-modal="true"
      className={`${UNIFIED_MODAL_POSITION_CLASS} ${zIndexClass}`}
    >
      {/* Separate GPU-light Backdrop Scrim */}
      <div
        ref={backdropRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-black/55 dark:bg-black/75 touch-none overscroll-none"
        onClick={() => controller.close()}
      />

      {/* Separate Composited Modal Sheet / Card */}
      <div
        ref={attachRef}
        data-unified-modal="true"
        onClick={e => e.stopPropagation()}
        className={UNIFIED_FORM_SHEET_CLASS}
      >
        {/* Mobile Drag Handle */}
        <div
          {...dragHandlers}
          className="sm:hidden flex justify-center pt-2.5 pb-1 bg-white/95 dark:bg-[#141418]/95 shrink-0 touch-none cursor-grab active:cursor-grabbing"
        >
          <div className="w-10 h-1 rounded-full bg-zinc-300/90 dark:bg-zinc-700/90" />
        </div>

        <HabitForm
          initialHabit={initialHabitObj}
          showHeader={true}
          onSwitchToTask={handleSwitchToTask}
          onSwitchToEvent={handleSwitchToEvent}
          onSubmit={habitData => {
            if (resolvedHabit && resolvedHabit.id) {
              updateHabit({ ...resolvedHabit, ...habitData } as Habit);
            } else {
              const created = addHabit(
                habitData as Omit<
                  Habit,
                  'id' | 'currentStreak' | 'bestStreak' | 'completionHistory' | 'createdAt'
                >
              );
              onCreatedHabit?.(created);
            }
            onClose();
          }}
          onDelete={
            resolvedHabit && resolvedHabit.id
              ? id => {
                  deleteHabit(id);
                  onClose();
                }
              : undefined
          }
          onClose={() => controller.close()}
        />
      </div>
    </div>,
    document.body
  );
});
