import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const PORTAL_ROOT_ID = 'jivanos-popover-root';
const VIEWPORT_PADDING = 8;

/** Returns the single stable portal root on document.body (created once). */
export function getPopoverPortalRoot(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let root = document.getElementById(PORTAL_ROOT_ID);
  if (!root) {
    root = document.createElement('div');
    root.id = PORTAL_ROOT_ID;
    root.style.position = 'fixed';
    root.style.top = '0';
    root.style.left = '0';
    root.style.width = '0';
    root.style.height = '0';
    root.style.zIndex = '9999';
    root.style.pointerEvents = 'none';
    document.body.appendChild(root);
  }
  return root;
}

export type PopoverPlacement =
  | 'bottom-start'
  | 'bottom-end'
  | 'top-start'
  | 'top-end';

export interface AnchoredPopoverProps {
  isOpen: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  placement?: PopoverPlacement;
  offset?: number;
  maxHeight?: number;
  /** Optional extra element refs whose pointerdowns should NOT dismiss the popover */
  ignoreRefs?: Array<React.RefObject<HTMLElement | null>>;
  role?: React.AriaRole;
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Shared portal dropdown/popover primitive:
 * - Mounts panel/options ONLY when open (0 nodes when closed).
 * - Computes position once per open (batched reads before writes), flipping/shifting at viewport edges.
 * - Single pointerdown + single keydown listener added on open and removed on close.
 * - Compositor-friendly transform/opacity only, contain: layout paint, touch-action: manipulation, zero blur.
 */
export const AnchoredPopover: React.FC<AnchoredPopoverProps> = ({
  isOpen,
  anchorRef,
  onClose,
  placement = 'bottom-end',
  offset = 6,
  maxHeight = 320,
  ignoreRefs,
  role,
  ariaLabel,
  className = '',
  style,
  children,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Batched read -> single transform write on open (zero per-frame polling)
  useLayoutEffect(() => {
    if (!isOpen) return;
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;

    const place = () => {
      const a = anchorRef.current;
      const p = panelRef.current;
      if (!a || !p) return;

      // Batch ALL reads first
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1024 : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight || 768 : 768;
      const rect = a.getBoundingClientRect();
      const panelWidth = p.offsetWidth || 200;
      const naturalHeight = Math.min(p.scrollHeight || p.offsetHeight || 160, maxHeight);

      const spaceBelow = vh - rect.bottom - offset - VIEWPORT_PADDING;
      const spaceAbove = rect.top - offset - VIEWPORT_PADDING;
      const preferTop = placement.startsWith('top');
      const alignEnd = placement.endsWith('end');

      const placeTop = preferTop
        ? spaceAbove >= Math.min(naturalHeight, 120) || spaceAbove >= spaceBelow
        : spaceBelow < Math.min(naturalHeight, 160) && spaceAbove > spaceBelow;

      const availableHeight = Math.max(80, Math.min(maxHeight, placeTop ? spaceAbove : spaceBelow));
      const renderedHeight = Math.min(naturalHeight, availableHeight);

      let y = placeTop ? rect.top - offset - renderedHeight : rect.bottom + offset;
      y = Math.max(VIEWPORT_PADDING, Math.min(vh - VIEWPORT_PADDING - renderedHeight, y));

      let x = alignEnd ? rect.right - panelWidth : rect.left;
      x = Math.max(VIEWPORT_PADDING, Math.min(vw - VIEWPORT_PADDING - panelWidth, x));

      // Write once (GPU transform only — no top/left reflow)
      p.style.maxHeight = `${Math.round(availableHeight)}px`;
      p.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      p.style.opacity = '1';
      p.dataset.side = placeTop ? 'top' : 'bottom';
    };

    place();

    // Reposition only on resize (passive, rAF-throttled)
    let rafId: number | null = null;
    const handleResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        place();
      });
    };

    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [isOpen, anchorRef, placement, offset, maxHeight]);

  // ONE outside-tap listener + ONE Escape key listener added on open & removed on close
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      if (ignoreRefs?.some((ref) => ref.current?.contains(target))) return;
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        anchorRef.current?.focus?.();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, anchorRef, ignoreRefs]);

  if (!isOpen) return null;
  const portalRoot = getPopoverPortalRoot();
  if (!portalRoot) return null;

  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      data-anchored-popover="true"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        opacity: 0,
        transform: 'translate3d(0, 0, 0)',
        maxHeight: `${maxHeight}px`,
        overflowY: 'auto',
        contain: 'layout paint',
        touchAction: 'manipulation',
        pointerEvents: 'auto',
        zIndex: 9999,
        ...style,
      }}
      className={`transition-[transform,opacity] duration-150 ease-out ${className}`}
    >
      {children}
    </div>,
    portalRoot
  );
};
