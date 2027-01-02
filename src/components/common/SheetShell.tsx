import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { BACK_PRIORITY, useBackHandler } from '../../utils/backNavigation';
import {
  useUnifiedGestureSurface,
} from '../../utils/motion';
import {
  MOTION_KIT_TOKENS,
  acquireAnimationLock,
  getExitEasing,
  getSpringEasing,
  markExitStarted,
  notifyDiagnosticAnimFinish,
  notifyDiagnosticAnimStart,
  releaseAnimationLock,
  scaleMotionDuration,
} from '../../ui/motion';

/**
 * Shared full-height sheet & sticky footer primitives using dynamic viewport units (dvh/svh)
 * and safe-area insets (never 100vh or fixed vh caps).
 */
export const SHEET_OVERLAY_CLASS =
  'fixed inset-0 z-[200] h-[100dvh] w-full flex items-end sm:items-center justify-center p-0 sm:p-4 pt-[env(safe-area-inset-top,0px)] overflow-hidden overscroll-none bg-black/55 dark:bg-black/75';

export const SHEET_PANEL_FULL_CLASS =
  'relative z-10 w-full sm:max-w-lg h-[calc(var(--app-height,100dvh)-env(safe-area-inset-top,0px))] min-h-[82svh] max-h-[100dvh] sm:h-[min(90dvh,780px)] sm:min-h-0 sm:max-h-[92dvh] min-w-0 bg-[#f6f8fc] dark:bg-[#0d0d11] text-zinc-900 dark:text-zinc-100 rounded-t-[28px] sm:rounded-[28px] ring-1 ring-black/[0.06] dark:ring-white/[0.08] shadow-2xl flex flex-col overflow-hidden touch-auto';

export const SHEET_PANEL_COMPACT_CLASS =
  'relative z-10 w-full sm:max-w-lg max-h-[92dvh] sm:max-h-[88dvh] min-h-0 bg-white dark:bg-slate-900 text-slate-900 dark:text-zinc-100 rounded-t-[28px] sm:rounded-[28px] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden touch-auto';

export const SHEET_BODY_CLASS =
  'flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar overflow-anchor-none';

export const SHEET_FOOTER_CLASS =
  'shrink-0 bg-white/95 dark:bg-[#141418]/95 border-t border-zinc-200/60 dark:border-zinc-800/70 px-4 py-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2 z-10';

export const SHEET_PRIMARY_BTN_CLASS =
  'min-h-[48px] px-5 rounded-full font-bold text-xs text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 shadow-sm transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';

export const SHEET_SECONDARY_BTN_CLASS =
  'min-h-[48px] px-4 rounded-full font-bold text-xs text-zinc-700 dark:text-zinc-200 bg-[#eff2f9] dark:bg-zinc-800/90 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';

export const SHEET_GHOST_BTN_CLASS =
  'min-h-[48px] px-4 rounded-full font-bold text-xs text-zinc-600 dark:text-zinc-400 hover:bg-[#eff2f9] dark:hover:bg-zinc-800 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';

export const SHEET_DANGER_BTN_CLASS =
  'min-h-[48px] px-3.5 sm:px-4 rounded-full font-bold text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0';

export interface SheetShellProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerIcon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  hideDefaultHeader?: boolean;
  footer?: React.ReactNode;
  variant?: 'full' | 'compact';
  maxWidthClass?: string;
  zIndexClass?: string;
  panelClassName?: string;
  bodyClassName?: string;
  ariaLabel?: string;
  /** Stable diagnostic path name (never user text), e.g. "sheet:task-edit" */
  path?: string;
  usePortal?: boolean;
  children: React.ReactNode;
}

export const SheetShell: React.FC<SheetShellProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  headerIcon,
  headerExtra,
  hideDefaultHeader = false,
  footer,
  variant = 'full',
  maxWidthClass = 'sm:max-w-xl',
  zIndexClass = 'z-[200]',
  panelClassName = '',
  bodyClassName = 'p-4 sm:p-5 space-y-4',
  ariaLabel,
  path = 'sheet:shell',
  usePortal = true,
  children,
}) => {
  useBackHandler(isOpen, onClose, { priority: BACK_PRIORITY.MODAL });

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const activeDiagIdRef = useRef(0);
  const lockHeldRef = useRef(false);
  const { state: gestureState, shouldRender, attachRef, controller, dragHandlers } =
    useUnifiedGestureSurface(isOpen, (next) => {
      if (!next) onClose();
    }, {
      axis: 'y',
      closeDirection: 1,
      fallbackSpanPx: 360,
      openDurationMs: MOTION_KIT_TOKENS.sheetEnter,
      closeDurationMs: MOTION_KIT_TOKENS.sheetExit,
      openEasing: getSpringEasing('sheet'),
      closeEasing: getExitEasing(),
      onProgressFrame: (p) => {
        if (backdropRef.current) {
          backdropRef.current.style.opacity = String(Math.max(0, Math.min(1, p)));
        }
      },
    });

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

  useEffect(() => {
    if (!isOpen && backdropRef.current) {
      markExitStarted(backdropRef.current);
      backdropRef.current.setAttribute('inert', '');
      backdropRef.current.setAttribute('aria-hidden', 'true');
      const exitMs = scaleMotionDuration(MOTION_KIT_TOKENS.sheetExit, 'exit');
      if (!lockHeldRef.current) {
        lockHeldRef.current = true;
        acquireAnimationLock();
      }
      activeDiagIdRef.current = notifyDiagnosticAnimStart(
        path,
        'close',
        backdropRef.current,
        null,
        MOTION_KIT_TOKENS.sheetExit,
        exitMs,
        getExitEasing(),
        'reverse'
      );
    } else if (isOpen && backdropRef.current) {
      backdropRef.current.removeAttribute('inert');
      backdropRef.current.removeAttribute('aria-hidden');
      const enterMs = scaleMotionDuration(MOTION_KIT_TOKENS.sheetEnter, 'enter');
      activeDiagIdRef.current = notifyDiagnosticAnimStart(
        path,
        'open',
        backdropRef.current,
        null,
        MOTION_KIT_TOKENS.sheetEnter,
        enterMs,
        getSpringEasing('sheet'),
        'normal'
      );
    }
  }, [isOpen, path]);

  useEffect(() => {
    if (gestureState === 'closed' || gestureState === 'open') {
      if (activeDiagIdRef.current) {
        notifyDiagnosticAnimFinish(activeDiagIdRef.current, backdropRef.current, gestureState === 'closed');
        activeDiagIdRef.current = 0;
      }
      if (lockHeldRef.current) {
        lockHeldRef.current = false;
        releaseAnimationLock();
      }
    }
  }, [gestureState]);

  useEffect(() => {
    return () => {
      if (lockHeldRef.current) {
        lockHeldRef.current = false;
        releaseAnimationLock();
      }
    };
  }, []);

  if (!shouldRender && !isOpen) return null;

  const basePanel = variant === 'compact' ? SHEET_PANEL_COMPACT_CLASS : SHEET_PANEL_FULL_CLASS;

  const content = (
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      aria-label={typeof ariaLabel === 'string' ? ariaLabel : typeof title === 'string' ? title : undefined}
      data-sheet="true"
      data-sheet-shell="true"
      data-gesture-state={gestureState}
      className={`${SHEET_OVERLAY_CLASS} ${zIndexClass} ${isOpen ? '' : 'pointer-events-none'}`}
      onClick={() => {
        markExitStarted(backdropRef.current);
        controller.close();
      }}
    >
      <div
        ref={attachRef}
        data-sheet-panel="true"
        onClick={e => e.stopPropagation()}
        className={`${basePanel} ${maxWidthClass} ${panelClassName}`}
      >
        {/* Mobile Drag Handle with 1:1 Pointer Capture swipe */}
        <div
          {...dragHandlers}
          className="sm:hidden flex justify-center pt-2.5 pb-1 bg-white/95 dark:bg-[#141418]/95 shrink-0 touch-none cursor-grab active:cursor-grabbing"
        >
          <div className="w-10 h-1 rounded-full bg-zinc-300/90 dark:bg-zinc-700/90" />
        </div>

        {!hideDefaultHeader && (title || headerIcon || headerExtra) && (
          <div
            {...dragHandlers}
            className="flex items-center justify-between gap-2.5 px-4 py-3 bg-white/95 dark:bg-[#141418]/95 border-b border-zinc-200/60 dark:border-zinc-800/70 shrink-0 touch-pan-x"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {headerIcon && <div className="shrink-0">{headerIcon}</div>}
              <div className="min-w-0 flex-1">
                {title && (
                  <div className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                    {title}
                  </div>
                )}
                {subtitle && (
                  <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                    {subtitle}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0" onPointerDown={e => e.stopPropagation()}>
              {headerExtra}
              <button
                type="button"
                onClick={() => controller.close()}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center bg-[#f1f4fa] dark:bg-zinc-800/80 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                title="Close (Esc)"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        <div className={`${SHEET_BODY_CLASS} ${bodyClassName}`}>{children}</div>

        {footer && <div className={SHEET_FOOTER_CLASS}>{footer}</div>}
      </div>
    </div>
  );

  if (usePortal && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};
