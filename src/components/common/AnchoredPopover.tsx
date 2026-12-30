import React, {
  forwardRef,
  startTransition,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { centralScheduler } from '../../utils/centralScheduler';

const PORTAL_ROOT_ID = 'jivanos-popover-root';
const VIEWPORT_PADDING = 8;

export function supportsNativePopover(): boolean {
  return (
    typeof HTMLElement !== 'undefined' &&
    typeof HTMLElement.prototype.showPopover === 'function' &&
    typeof HTMLElement.prototype.hidePopover === 'function'
  );
}

export function supportsCssAnchorPositioning(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('anchor-name', '--a') &&
    CSS.supports('position-area', 'block-end')
  );
}

/**
 * Commit a selected value AFTER closing the popover so the heavy React tree
 * re-render never blocks the popover close animation.
 */
export function commitSelectionAfterClose(closeFn: () => void, commitFn: () => void): void {
  centralScheduler.beginInteraction(200);
  closeFn();
  startTransition(() => {
    commitFn();
  });
  centralScheduler.endInteraction(200);
}

/** Returns the single stable portal root on document.body (fallback when Popover API unsupported). */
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

function placementToPositionArea(placement: PopoverPlacement): string {
  switch (placement) {
    case 'bottom-start':
      return 'block-end span-inline-end';
    case 'bottom-end':
      return 'block-end span-inline-start';
    case 'top-start':
      return 'block-start span-inline-end';
    case 'top-end':
    default:
      return 'block-start span-inline-start';
  }
}

function placementToTransformOrigin(placement: PopoverPlacement): string {
  switch (placement) {
    case 'bottom-start':
      return 'top left';
    case 'bottom-end':
      return 'top right';
    case 'top-start':
      return 'bottom left';
    case 'top-end':
    default:
      return 'bottom right';
  }
}

export interface AnchoredPopoverHandle {
  show: () => void;
  hide: () => void;
  toggle: () => void;
  isOpen: () => boolean;
}

export interface AnchoredPopoverProps {
  /** Optional controlled open flag (legacy callers). Omit when driving via imperative ref for zero React renders on open/close. */
  isOpen?: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose?: () => void;
  placement?: PopoverPlacement;
  offset?: number;
  maxHeight?: number;
  /** Optional extra element refs whose pointerdowns should NOT dismiss the popover (fallback mode) */
  ignoreRefs?: Array<React.RefObject<HTMLElement | null>>;
  role?: React.AriaRole;
  ariaLabel?: string;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Shared dropdown/popover primitive (HOTFIX N+27):
 * - Native Popover API (`popover="auto"`) top-layer stacking + light dismiss (0 extra global listeners).
 * - CSS Anchor Positioning (`position-anchor` / `position-area` / flip fallbacks) on Chrome 125+.
 * - Fallback where unsupported: single batched read -> single `translate3d` write per open, edge flip/clamp.
 * - Imperative handle (`show`/`hide`/`toggle`) opens & closes with ZERO React state renders after first open.
 * - Pauses `centralScheduler` during interaction + 200ms cooldown (strictly paired 1:1).
 * - Animates transform/opacity only (140ms ease-out), `will-change` only during transition, `contain: layout paint style`.
 */
export const AnchoredPopover = forwardRef<AnchoredPopoverHandle, AnchoredPopoverProps>(
  (
    {
      isOpen,
      anchorRef,
      onClose,
      onOpenChange,
      placement = 'bottom-end',
      offset = 6,
      maxHeight = 320,
      ignoreRefs,
      role,
      ariaLabel,
      className = '',
      style,
      children,
    },
    ref
  ) => {
    const reactId = useId().replace(/:/g, '');
    const anchorName = `--jivan-anchor-${reactId}`;
    const panelRef = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const onOpenChangeRef = useRef(onOpenChange);
    onOpenChangeRef.current = onOpenChange;
    const ignoreRefsRef = useRef(ignoreRefs);
    ignoreRefsRef.current = ignoreRefs;

    const interactionHeldRef = useRef(false);
    const imperativeOpenRef = useRef(false);
    const fallbackDismissCleanupRef = useRef<(() => void) | null>(null);

    const nativePopover = supportsNativePopover();
    const cssAnchor = nativePopover && supportsCssAnchorPositioning();
    const isControlled = isOpen !== undefined;

    const acquireInteraction = () => {
      if (interactionHeldRef.current) return;
      interactionHeldRef.current = true;
      centralScheduler.beginInteraction(290);
    };

    const releaseInteraction = () => {
      if (!interactionHeldRef.current) return;
      interactionHeldRef.current = false;
      centralScheduler.endInteraction(290);
    };

    // Lazy mount children on first open (stays mounted after first open in imperative mode)
    const [hasEverOpened, setHasEverOpened] = useState(Boolean(isOpen));
    useEffect(() => {
      if (isOpen && !hasEverOpened) setHasEverOpened(true);
    }, [isOpen, hasEverOpened]);

    const placeFallback = (panel: HTMLDivElement) => {
      const anchor = anchorRef.current;
      if (!anchor) return;

      // Batch ALL reads first
      const vw = typeof window !== 'undefined' ? window.innerWidth || 1024 : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight || 768 : 768;
      const rect = anchor.getBoundingClientRect();
      const panelWidth = panel.offsetWidth || 200;
      const naturalHeight = Math.min(panel.scrollHeight || panel.offsetHeight || 160, maxHeight);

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

      // Single GPU transform write (no top/left reflow)
      panel.style.maxHeight = `${Math.round(availableHeight)}px`;
      panel.style.transformOrigin = `${placeTop ? 'bottom' : 'top'} ${alignEnd ? 'right' : 'left'}`;
      panel.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      panel.style.opacity = '1';
      panel.dataset.side = placeTop ? 'top' : 'bottom';
    };

    const detachFallbackDismiss = () => {
      if (fallbackDismissCleanupRef.current) {
        fallbackDismissCleanupRef.current();
        fallbackDismissCleanupRef.current = null;
      }
    };

    const attachFallbackDismiss = () => {
      detachFallbackDismiss();
      if (nativePopover) return;
      const handlePointerDown = (e: Event) => {
        const target = e.target as Node | null;
        if (!target) return;
        if (panelRef.current?.contains(target)) return;
        if (anchorRef.current?.contains(target)) return;
        if (ignoreRefsRef.current?.some((r) => r.current?.contains(target))) return;
        hideImperative();
        onCloseRef.current?.();
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          hideImperative();
          onCloseRef.current?.();
          anchorRef.current?.focus?.();
        }
      };
      document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
      document.addEventListener('keydown', handleKeyDown);
      fallbackDismissCleanupRef.current = () => {
        document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
        document.removeEventListener('keydown', handleKeyDown);
      };
    };

    const showImperative = () => {
      const panel = panelRef.current;
      const anchor = anchorRef.current;
      if (!panel) return;
      imperativeOpenRef.current = true;
      if (!hasEverOpened) setHasEverOpened(true);

      acquireInteraction();
      panel.style.willChange = 'transform, opacity';
      panel.style.pointerEvents = 'auto';

      panel.style.transformOrigin = placementToTransformOrigin(placement);
      if (cssAnchor && anchor) {
        anchor.style.setProperty('anchor-name', anchorName);
        panel.style.setProperty('position-anchor', anchorName);
        panel.style.setProperty('position-area', placementToPositionArea(placement));
        panel.style.setProperty('position-try-fallbacks', 'flip-block, flip-inline');
        panel.style.setProperty('margin', `${offset}px`);
        panel.style.opacity = '1';
      }

      if (nativePopover) {
        try {
          if (!panel.matches(':popover-open')) {
            panel.showPopover();
          }
        } catch {
          // Ignore if already open or detached
        }
      } else {
        attachFallbackDismiss();
      }
      if (!cssAnchor) {
        placeFallback(panel);
      }
      panel.dataset.open = 'true';
      anchor?.setAttribute('aria-expanded', 'true');
      onOpenChangeRef.current?.(true);
    };

    const hideImperative = () => {
      const panel = panelRef.current;
      imperativeOpenRef.current = false;
      detachFallbackDismiss();
      if (!panel) return;
      panel.style.willChange = 'transform, opacity';
      panel.dataset.open = 'false';
      panel.style.opacity = '0';
      if (!nativePopover) {
        panel.style.pointerEvents = 'none';
      }
      anchorRef.current?.setAttribute('aria-expanded', 'false');
      if (nativePopover) {
        try {
          if (panel.matches(':popover-open')) {
            panel.hidePopover();
          }
        } catch {
          // Ignore if already hidden
        }
      }
      releaseInteraction();
      onOpenChangeRef.current?.(false);
    };

    // Re-place once after the very first lazy mount in imperative fallback mode
    useLayoutEffect(() => {
      if (isControlled || !hasEverOpened || !imperativeOpenRef.current || cssAnchor) return;
      if (panelRef.current) placeFallback(panelRef.current);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasEverOpened]);

    // Ensure listeners & interaction lock are released on unmount
    useEffect(() => {
      return () => {
        detachFallbackDismiss();
        releaseInteraction();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useImperativeHandle(ref, () => ({
      show: showImperative,
      hide: hideImperative,
      toggle: () => {
        const panel = panelRef.current;
        if (!panel) return;
        const currentlyOpen = nativePopover
          ? panel.matches(':popover-open')
          : panel.dataset.open === 'true';
        if (currentlyOpen) hideImperative();
        else showImperative();
      },
      isOpen: () => {
        const panel = panelRef.current;
        if (!panel) return false;
        return nativePopover ? panel.matches(':popover-open') : panel.dataset.open === 'true';
      },
    }));

    // Keep native popover toggle event synced with interaction pause & optional callbacks
    useEffect(() => {
      const panel = panelRef.current;
      if (!panel || !nativePopover) return;
      const handleToggle = (e: Event) => {
        const toggleEvt = e as Event & { newState?: 'open' | 'closed' };
        if (toggleEvt.newState === 'open') {
          imperativeOpenRef.current = true;
          acquireInteraction();
          panel.dataset.open = 'true';
          anchorRef.current?.setAttribute('aria-expanded', 'true');
          if (cssAnchor) {
            panel.style.opacity = '1';
          } else {
            placeFallback(panel);
          }
          onOpenChangeRef.current?.(true);
        } else if (toggleEvt.newState === 'closed') {
          imperativeOpenRef.current = false;
          panel.dataset.open = 'false';
          panel.style.opacity = '0';
          anchorRef.current?.setAttribute('aria-expanded', 'false');
          releaseInteraction();
          onOpenChangeRef.current?.(false);
          onCloseRef.current?.();
        }
      };
      const handleTransitionEnd = () => {
        panel.style.willChange = 'auto';
      };
      panel.addEventListener('toggle', handleToggle);
      panel.addEventListener('transitionend', handleTransitionEnd);
      return () => {
        panel.removeEventListener('toggle', handleToggle);
        panel.removeEventListener('transitionend', handleTransitionEnd);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nativePopover, cssAnchor]);

    // Controlled mode positioning & native open/close synchronization
    useLayoutEffect(() => {
      if (!isControlled) return;
      const panel = panelRef.current;
      if (isOpen && panel) {
        acquireInteraction();
        panel.style.willChange = 'transform, opacity';
        panel.style.pointerEvents = 'auto';

        if (cssAnchor && anchorRef.current) {
          anchorRef.current.style.setProperty('anchor-name', anchorName);
          panel.style.setProperty('position-anchor', anchorName);
          panel.style.setProperty('position-area', placementToPositionArea(placement));
          panel.style.setProperty('position-try-fallbacks', 'flip-block, flip-inline');
          panel.style.setProperty('margin', `${offset}px`);
          panel.style.opacity = '1';
        }

        if (nativePopover) {
          try {
            if (!panel.matches(':popover-open')) panel.showPopover();
          } catch {
            // Ignore detached error
          }
        }
        if (!cssAnchor) {
          placeFallback(panel);
        }
        panel.dataset.open = 'true';

        let rafId: number | null = null;
        const handleResize = () => {
          if (cssAnchor || rafId !== null) return;
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            if (panelRef.current) placeFallback(panelRef.current);
          });
        };
        const handleTransitionEnd = () => {
          if (panelRef.current) panelRef.current.style.willChange = 'auto';
        };
        window.addEventListener('resize', handleResize, { passive: true });
        panel.addEventListener('transitionend', handleTransitionEnd);
        return () => {
          window.removeEventListener('resize', handleResize);
          panel.removeEventListener('transitionend', handleTransitionEnd);
          if (rafId !== null) window.cancelAnimationFrame(rafId);
          releaseInteraction();
        };
      }
      if (!isOpen && panel && nativePopover) {
        try {
          if (panel.matches(':popover-open')) panel.hidePopover();
        } catch {
          // Ignore
        }
      }
      return undefined;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isControlled, isOpen, anchorRef, placement, offset, maxHeight, nativePopover, cssAnchor, anchorName]);

    // Fallback outside-tap + Escape listeners ONLY when native Popover API is NOT supported and controlled
    useEffect(() => {
      if (nativePopover || !isControlled || !isOpen) return;

      const handlePointerDown = (e: Event) => {
        const target = e.target as Node | null;
        if (!target) return;
        if (panelRef.current?.contains(target)) return;
        if (anchorRef.current?.contains(target)) return;
        if (ignoreRefs?.some((r) => r.current?.contains(target))) return;
        onCloseRef.current?.();
      };

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCloseRef.current?.();
          anchorRef.current?.focus?.();
        }
      };

      document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
        document.removeEventListener('keydown', handleKeyDown);
      };
    }, [nativePopover, isControlled, isOpen, anchorRef, ignoreRefs]);

    // Controlled fallback mode mounts 0 DOM nodes when closed
    if (isControlled && !isOpen && !nativePopover) {
      return null;
    }

    const panelNode = (
      <div
        ref={panelRef}
        {...(nativePopover ? { popover: 'auto' as const } : {})}
        role={role}
        aria-label={ariaLabel}
        data-anchored-popover="true"
        data-open={isOpen ? 'true' : 'false'}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          ...(cssAnchor
            ? { inset: 'auto' }
            : { top: 0, left: 0, transform: 'translate3d(0, 0, 0)' }),
          opacity: isOpen ? 1 : 0,
          maxHeight: `${maxHeight}px`,
          overflowY: 'auto',
          contain: 'layout paint style',
          touchAction: 'manipulation',
          pointerEvents: isOpen ? 'auto' : 'none',
          ...(nativePopover ? {} : { zIndex: 9999 }),
          ...style,
        }}
        className={`transition-[transform,opacity] duration-[140ms] ease-out ${className}`}
      >
        {isControlled ? (isOpen ? children : null) : hasEverOpened ? children : null}
      </div>
    );

    // Native Popover API renders directly in browser top layer (no portal or z-index needed)
    if (nativePopover) {
      return panelNode;
    }

    const portalRoot = getPopoverPortalRoot();
    if (!portalRoot) return null;
    return createPortal(panelNode, portalRoot);
  }
);

AnchoredPopover.displayName = 'AnchoredPopover';

/**
 * Windows option lists above 50 items so opening large dropdowns stays instant.
 */
export function WindowedPopoverList<T>({
  items,
  itemHeight = 36,
  maxVisible = 50,
  containerHeight = 240,
  renderItem,
  className = '',
}: {
  items: readonly T[];
  itemHeight?: number;
  maxVisible?: number;
  containerHeight?: number;
  renderItem: (item: T, index: number) => React.ReactNode;
  className?: string;
}) {
  const [scrollTop, setScrollTop] = useState(0);

  if (items.length <= maxVisible) {
    return <div className={className}>{items.map((item, idx) => renderItem(item, idx))}</div>;
  }

  const overscan = 4;
  const startIdx = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const visibleCount = Math.ceil(containerHeight / itemHeight) + overscan * 2;
  const endIdx = Math.min(items.length, startIdx + visibleCount);
  const totalHeight = items.length * itemHeight;

  return (
    <div
      className={className}
      style={{ maxHeight: `${containerHeight}px`, overflowY: 'auto', contain: 'layout paint style' }}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
        <div style={{ transform: `translate3d(0, ${startIdx * itemHeight}px, 0)` }}>
          {items.slice(startIdx, endIdx).map((item, offsetIdx) => renderItem(item, startIdx + offsetIdx))}
        </div>
      </div>
    </div>
  );
}
