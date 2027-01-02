import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Flame,
  Pill,
  ReceiptText,
  Target,
  X,
} from 'lucide-react';
import { useModalScrollLock } from './FormPrimitives';
import { haptics } from '../../utils/haptics';
import {
  MOTION_TOKENS,
  animateCompositor,
  useMotionProfile,
} from '../../utils/motion';
import { markExitStarted } from '../../ui/motion';

interface UniversalAddMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectType: (
    type: 'task' | 'habit' | 'event' | 'medication' | 'bill' | 'goal'
  ) => void;
}

export const UniversalAddMenu: React.FC<UniversalAddMenuProps> = ({
  isOpen,
  onClose,
  onSelectType,
}) => {
  useModalScrollLock(isOpen);
  const { allowStagger } = useMotionProfile();
  const [rendered, setRendered] = useState(isOpen);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const exitTokenRef = useRef(0);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useLayoutEffect(() => {
    if (isOpen) {
      exitTokenRef.current += 1;
      if (!rendered) {
        setRendered(true);
        return;
      }
      if (scrimRef.current) {
        animateCompositor(
          scrimRef.current,
          [{ opacity: 0 }, { opacity: 1 }],
          { duration: MOTION_TOKENS.durations.micro, easing: MOTION_TOKENS.easings.standard }
        );
      }
      if (fabRef.current) {
        animateCompositor(
          fabRef.current,
          [
            { opacity: 0, transform: 'scale(0.86) rotate(-45deg)' },
            { opacity: 1, transform: 'scale(1) rotate(0deg)' },
          ],
          {
            duration: MOTION_TOKENS.durations.press,
            easing: MOTION_TOKENS.easings.floatingOvershoot,
            floating: true,
          }
        );
      }
      itemRefs.current.forEach((btn, idx) => {
        if (!btn) return;
        const reverseIdx = Math.max(0, 4 - idx);
        animateCompositor(
          btn,
          [
            { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.94)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          {
            duration: MOTION_TOKENS.durations.press,
            easing: MOTION_TOKENS.easings.floatingOvershoot,
            floating: true,
            delay: allowStagger ? reverseIdx * 16 : 0,
          }
        );
      });
      return;
    }

    if (!rendered) return;
    const token = ++exitTokenRef.current;
    markExitStarted(rootRef.current);
    rootRef.current?.setAttribute('inert', '');
    if (scrimRef.current) {
      animateCompositor(
        scrimRef.current,
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: MOTION_TOKENS.durations.micro, easing: MOTION_TOKENS.easings.exit }
      );
    }
    itemRefs.current.forEach((btn, idx) => {
      if (!btn) return;
      animateCompositor(
        btn,
        [
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.94)' },
        ],
        {
          duration: MOTION_TOKENS.durations.micro,
          easing: MOTION_TOKENS.easings.exit,
          delay: allowStagger ? idx * 10 : 0,
        }
      );
    });
    animateCompositor(
      fabRef.current,
      [
        { opacity: 1, transform: 'scale(1) rotate(0deg)' },
        { opacity: 0, transform: 'scale(0.86) rotate(-45deg)' },
      ],
      {
        duration: MOTION_TOKENS.durations.micro,
        easing: MOTION_TOKENS.easings.exit,
        onFinish: () => {
          if (exitTokenRef.current === token) setRendered(false);
        },
      }
    );
  }, [isOpen, rendered, allowStagger]);

  if (typeof document === 'undefined' || !rendered) return null;

  const options: {
    id: 'task' | 'habit' | 'goal' | 'medication' | 'bill';
    label: string;
    icon: React.ReactNode;
    pillClass: string;
  }[] = [
    {
      id: 'task',
      label: 'Task',
      icon: <CheckSquare className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />,
      pillClass:
        'bg-[#e0e7ff] text-[#312e81] hover:bg-[#c7d2fe] dark:bg-[#1e1b4b] dark:text-[#e0e7ff] dark:hover:bg-[#312e81] ring-1 ring-indigo-500/20 dark:ring-indigo-400/25',
    },
    {
      id: 'habit',
      label: 'Habit',
      icon: <Flame className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />,
      pillClass:
        'bg-[#d1fae5] text-[#064e3b] hover:bg-[#a7f3d0] dark:bg-[#064e3b] dark:text-[#d1fae5] dark:hover:bg-[#065f46] ring-1 ring-emerald-500/20 dark:ring-emerald-400/25',
    },
    {
      id: 'goal',
      label: 'Goal',
      icon: <Target className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />,
      pillClass:
        'bg-[#ffedd5] text-[#7c2d12] hover:bg-[#fed7aa] dark:bg-[#431407] dark:text-[#ffedd5] dark:hover:bg-[#7c2d12] ring-1 ring-orange-500/20 dark:ring-orange-400/25',
    },
    {
      id: 'medication',
      label: 'Medication',
      icon: <Pill className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />,
      pillClass:
        'bg-[#f3e8ff] text-[#581c87] hover:bg-[#e9d5ff] dark:bg-[#3b0764] dark:text-[#f3e8ff] dark:hover:bg-[#581c87] ring-1 ring-purple-500/20 dark:ring-purple-400/25',
    },
    {
      id: 'bill',
      label: 'Bills',
      icon: <ReceiptText className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />,
      pillClass:
        'bg-[#fef3c7] text-[#78350f] hover:bg-[#fde68a] dark:bg-[#451a03] dark:text-[#fef3c7] dark:hover:bg-[#78350f] ring-1 ring-amber-500/20 dark:ring-amber-400/25',
    },
  ];

  return createPortal(
    <div
      ref={rootRef}
      key="m3-fab-menu-root"
      data-unified-modal="true"
      className={`fixed inset-0 z-[110] ${isOpen ? '' : 'pointer-events-none'}`}
      role="dialog"
      aria-modal="true"
      aria-hidden={!isOpen || undefined}
      aria-label="Quick Create Menu"
    >
      {/* Separate GPU-light Opacity-Only Scrim */}
      <div
        ref={scrimRef}
        data-unified-modal="true"
        className="fixed inset-0 bg-slate-950/35 dark:bg-black/65 touch-none"
        onClick={() => {
          haptics.tap();
          onClose();
        }}
      />

      {/* Material 3 Expressive FAB Menu: Right-Aligned Floating Pills + Single Close FAB */}
      <div className="fixed inset-x-0 bottom-0 z-10 pointer-events-none pb-safe">
        <div className="max-w-7xl mx-auto px-2 sm:px-5 pb-2.5 sm:pb-3 flex flex-col items-end gap-2.5 max-h-[calc(100dvh-24px)] overflow-y-auto no-scrollbar">
          <div className="flex flex-col items-end gap-2.5 mb-2">
            {options.map((opt, idx) => (
              <button
                key={opt.id}
                ref={el => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                data-no-press-scale="true"
                onClick={() => {
                  haptics.select();
                  onSelectType(opt.id);
                  onClose();
                }}
                className={`pointer-events-auto inline-flex items-center gap-2.5 h-11 sm:h-12 px-4.5 sm:px-5 rounded-full font-bold text-[13.5px] tracking-tight shadow-md cursor-pointer whitespace-nowrap select-none transition-transform duration-[160ms] active:scale-[0.97] ${opt.pillClass}`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <button
            ref={fabRef}
            type="button"
            data-no-press-scale="true"
            onClick={() => {
              haptics.tap();
              onClose();
            }}
            aria-label="Close Quick Create"
            title="Close"
            className="pointer-events-auto w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/35 flex items-center justify-center cursor-pointer transition-transform duration-[160ms] active:scale-[0.97]"
          >
            <X className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
