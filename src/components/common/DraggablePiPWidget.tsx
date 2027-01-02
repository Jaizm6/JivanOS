import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Square,
  ArrowUpRight,
} from 'lucide-react';
import { shallowEqual, useAppActions, useAppSelector } from '../../context/AppContext';
import { useFocusSession } from '../../context/FocusSessionContext';
import { formatTimer } from '../../utils/formatTimer';
import { Presence } from '../../ui/MotionPrimitives';

const PILL_POS_STORAGE_KEY = 'jivanos_focus_pill_pos';
const PILL_HEIGHT = 48;
const PILL_MAX_WIDTH = 320;
const PILL_MARGIN = 12;
const SCROLL_FADE_MS = 850;

interface PillPosition {
  x: number;
  y: number;
}

function getViewportBounds(width: number, height: number) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  return {
    minX: PILL_MARGIN,
    maxX: Math.max(PILL_MARGIN, vw - width - PILL_MARGIN),
    minY: PILL_MARGIN,
    maxY: Math.max(PILL_MARGIN, vh - height - PILL_MARGIN),
  };
}

function clampPosition(pos: PillPosition, width: number, height: number): PillPosition {
  const bounds = getViewportBounds(width, height);
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, pos.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, pos.y)),
  };
}

function loadInitialPosition(): PillPosition {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const estWidth = Math.min(PILL_MAX_WIDTH, vw - 24);
  const fallback: PillPosition = {
    x: Math.max(PILL_MARGIN, Math.round((vw - estWidth) / 2)),
    y: Math.max(PILL_MARGIN, vh - PILL_HEIGHT - 88),
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(PILL_POS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PillPosition>;
    if (
      typeof parsed?.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed?.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return clampPosition({ x: parsed.x, y: parsed.y }, estWidth, PILL_HEIGHT);
    }
  } catch {}
  return fallback;
}

export const DraggablePiPWidget: React.FC = React.memo(() => {
  const focus = useFocusSession();
  const { activeTab, isSidebarCollapsed } = useAppSelector(
    s => ({
      activeTab: s.activeTab,
      isSidebarCollapsed: s.isSidebarCollapsed,
    }),
    shallowEqual
  );
  const { setActiveTab } = useAppActions();

  const { session } = focus;
  const isVisible =
    session.status !== 'idle' && activeTab !== 'focus' && isSidebarCollapsed;

  const [position, setPosition] = useState<PillPosition>(loadInitialPosition);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const pillRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Close menu if pill hides
  useEffect(() => {
    if (!isVisible && isMenuOpen) {
      setIsMenuOpen(false);
    }
  }, [isVisible, isMenuOpen]);

  // Clamp on resize using real rendered dimensions
  useEffect(() => {
    if (!isVisible) return;
    const handleResize = () => {
      const el = pillRef.current;
      const w = el?.offsetWidth || Math.min(PILL_MAX_WIDTH, window.innerWidth - 24);
      const h = el?.offsetHeight || PILL_HEIGHT;
      setPosition(prev => clampPosition(prev, w, h));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isVisible]);

  // 850ms fade while scrolling
  useEffect(() => {
    if (!isVisible) return;
    const onScroll = () => {
      setIsScrolling(true);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        setIsScrolling(false);
      }, SCROLL_FADE_MS);
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, [isVisible]);

  // Menu focus trap & Escape close
  useEffect(() => {
    if (!isMenuOpen) return;
    const container = menuRef.current;
    const prevFocused = document.activeElement as HTMLElement | null;
    const getItems = () =>
      container
        ? Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled])'))
        : [];
    const raf = window.requestAnimationFrame(() => {
      getItems()[0]?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsMenuOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !container) return;
      const items = getItems();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown, true);
      prevFocused?.focus?.();
    };
  }, [isMenuOpen]);

  const persistPosition = useCallback((pos: PillPosition) => {
    try {
      localStorage.setItem(PILL_POS_STORAGE_KEY, JSON.stringify(pos));
    } catch {}
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-pill-action="true"]')) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
    }
    if (!dragRef.current.moved) return;
    const el = pillRef.current;
    const w = el?.offsetWidth || Math.min(PILL_MAX_WIDTH, window.innerWidth - 24);
    const h = el?.offsetHeight || PILL_HEIGHT;
    setPosition(clampPosition({ x: dragRef.current.originX + dx, y: dragRef.current.originY + dy }, w, h));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (wasMoved) {
      persistPosition(position);
    }
  };

  const handleGoToItem = useCallback(() => {
    setIsMenuOpen(false);
    if (!session.itemType || !session.itemId) return;
    if (session.itemType === 'task') {
      setActiveTab('tasks');
      window.dispatchEvent(new CustomEvent('jivanos-jump-task', { detail: { id: session.itemId } }));
    } else if (session.itemType === 'habit') {
      setActiveTab('habits');
      window.dispatchEvent(new CustomEvent('jivanos-jump-habit', { detail: { id: session.itemId } }));
    } else if (session.itemType === 'goal') {
      setActiveTab('goals');
      window.dispatchEvent(new CustomEvent('jivanos-jump-goal', { detail: { id: session.itemId } }));
    }
  }, [session.itemType, session.itemId, setActiveTab]);

  if (!isVisible || typeof document === 'undefined') {
    return null;
  }

  const isPaused = session.status === 'paused';
  const isBreak = session.mode === 'break';
  const displayTitle = session.title || 'Free focus';
  const modeLabel = isBreak ? 'Break' : 'Focus';

  const playBgClass = isPaused
    ? 'bg-amber-500'
    : isBreak
    ? 'bg-emerald-600'
    : 'bg-indigo-600';

  const timeTextClass = isPaused
    ? 'text-amber-500'
    : isBreak
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-indigo-600 dark:text-indigo-400';

  const openMenuAbove =
    typeof window !== 'undefined' ? position.y > window.innerHeight / 2 : true;

  return createPortal(
    <div
      ref={pillRef}
      data-testid="focus-floating-pill"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
      }}
      className={`fixed z-[95] h-[48px] w-[min(320px,calc(100vw-24px))] rounded-[24px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg px-[8px] flex items-center gap-[8px] select-none touch-none transition-opacity duration-200 ${
        isScrolling && !isMenuOpen ? 'opacity-40' : 'opacity-100'
      }`}
    >
      {/* Play / Pause 32px circle */}
      <button
        type="button"
        data-pill-action="true"
        aria-label={isPaused ? 'Resume focus session' : 'Pause focus session'}
        onClick={e => {
          e.stopPropagation();
          if (isPaused) focus.resume();
          else focus.pause();
        }}
        className="relative w-[32px] h-[32px] shrink-0 rounded-full flex items-center justify-center text-white cursor-pointer after:content-[''] after:absolute after:-inset-[4px]"
      >
        <span className={`w-[32px] h-[32px] rounded-full flex items-center justify-center ${playBgClass}`}>
          {isPaused ? (
            <Play className="w-[14px] h-[14px] fill-current" />
          ) : (
            <Pause className="w-[14px] h-[14px] fill-current" />
          )}
        </span>
      </button>

      {/* Body -> opens Focus page */}
      <button
        type="button"
        aria-label={`Open focus page for ${displayTitle}`}
        onClick={() => {
          if (dragRef.current.moved) {
            dragRef.current.moved = false;
            return;
          }
          focus.openFocus();
        }}
        className="flex-1 min-w-0 h-[40px] flex flex-col items-start justify-center text-left cursor-pointer"
      >
        <span className="max-w-full truncate text-[12px] font-extrabold leading-[15px] text-zinc-900 dark:text-zinc-100">
          {displayTitle}
        </span>
        <span className="text-[11px] leading-[14px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
          <span className={`font-extrabold ${timeTextClass}`}>
            {formatTimer(session.remainingSec)}
          </span>
          {' · '}
          {modeLabel}
        </span>
      </button>

      {/* Finish 28px circle */}
      <button
        type="button"
        data-pill-action="true"
        aria-label="Finish focus session"
        onClick={e => {
          e.stopPropagation();
          focus.finish();
        }}
        className="relative w-[28px] h-[28px] shrink-0 rounded-full flex items-center justify-center cursor-pointer after:content-[''] after:absolute after:-inset-[6px]"
      >
        <span className="w-[28px] h-[28px] rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 flex items-center justify-center transition-colors">
          <Check className="w-[14px] h-[14px]" />
        </span>
      </button>

      {/* Menu 28px circle */}
      <div className="relative shrink-0" data-pill-action="true">
        <button
          type="button"
          data-pill-action="true"
          aria-label="Focus pill menu"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={e => {
            e.stopPropagation();
            setIsMenuOpen(prev => !prev);
          }}
          className="relative w-[28px] h-[28px] rounded-full flex items-center justify-center cursor-pointer after:content-[''] after:absolute after:-inset-[6px]"
        >
          <span className="w-[28px] h-[28px] rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center justify-center transition-colors">
            <MoreHorizontal className="w-[14px] h-[14px]" />
          </span>
        </button>

        <Presence
          show={isMenuOpen}
          preset="fadeScale"
          origin={openMenuAbove ? 'bottom right' : 'top right'}
          className={`absolute right-0 ${
            openMenuAbove ? 'bottom-[38px]' : 'top-[38px]'
          } z-[100]`}
        >
          <div
            ref={menuRef}
            role="menu"
            aria-label="Focus pill actions"
            style={{ contain: 'layout paint', touchAction: 'manipulation' }}
            className="w-[164px] rounded-[16px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg p-1.5 flex flex-col gap-0.5"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                focus.reset({ restart: false, clearItem: false });
              }}
              className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2 text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
            >
              <RotateCcw className="w-[14px] h-[14px] text-zinc-500" />
              <span>Reset</span>
            </button>

            {session.itemType && session.itemId && (
              <button
                type="button"
                role="menuitem"
                onClick={handleGoToItem}
                className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2 text-[12px] font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
              >
                <ArrowUpRight className="w-[14px] h-[14px] text-zinc-500" />
                <span>Go to item</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                focus.stop();
              }}
              className="w-full min-h-[40px] px-3 rounded-[10px] flex items-center gap-2 text-[12px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left cursor-pointer"
            >
              <Square className="w-[14px] h-[14px] text-zinc-500" />
              <span>Close</span>
            </button>
          </div>
        </Presence>
      </div>
    </div>,
    document.body
  );
});
