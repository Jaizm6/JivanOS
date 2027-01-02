import React, {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { centralScheduler } from '../../utils/centralScheduler';
import {
  MOTION_KIT_TOKENS,
  closingRegistry,
  computeKeyframeOpacityVisibleSpan,
  deferAfterExit,
  enter as motionEnter,
  exit as motionExit,
  finishClosing,
  getEffectiveAnimationMode,
  getExitEasing,
  markExitStarted,
  registerClosing,
  registerOpenPopover,
  scaleMotionDuration,
  unregisterOpenPopover,
} from '../../ui/motion';

const PORTAL_ROOT_ID = 'jivanos-popover-root';
const VIEWPORT_PADDING = 8;

const POPOVER_ENTER_FRAMES: Keyframe[] = [
  { opacity: 0, transform: 'scale(0.96)', offset: 0 },
  { opacity: 0.55, transform: 'scale(0.976)', offset: 0.2 },
  { opacity: 0.94, transform: 'scale(0.994)', offset: 0.78 },
  { opacity: 1, transform: 'scale(1)', offset: 1 },
];

const POPOVER_EXIT_FRAMES: Keyframe[] = [
  { opacity: 1, transform: 'scale(1)', offset: 0 },
  { opacity: 0.94, transform: 'scale(0.994)', offset: 0.22 },
  { opacity: 0.55, transform: 'scale(0.976)', offset: 0.8 },
  { opacity: 0, transform: 'scale(0.96)', offset: 1 },
];

export const POPOVER_EXIT_VISIBLE_SPAN = computeKeyframeOpacityVisibleSpan(
  POPOVER_EXIT_FRAMES,
  MOTION_KIT_TOKENS.popoverEasing
);

const FrozenPopoverContent = React.memo<{
  frozen: boolean;
  children: React.ReactNode;
}>(
  ({ children }) => <>{children}</>,
  (_prev, next) => next.frozen
);

// Only one AnchoredPopover may remain open at a time; opening another closes the previous with its exit running in parallel.
let activePopoverClose: (() => void) | null = null;
let activePopoverId: string | null = null;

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
 * Commit a selected value via closingRegistry (runs once after close settles or 70% elapsed)
 * so heavy list re-renders/re-sorts never block closing frames, while immediate trigger state stays instant.
 */
export function commitSelectionAfterClose(closeFn: () => void, commitFn: () => void, path = 'popover:select'): void {
  const exitMs = scaleMotionDuration(MOTION_KIT_TOKENS.popoverExit, 'exit');
  closeFn();
  if (closingRegistry.isAnyClosing()) {
    closingRegistry.queue(commitFn, { path });
    return;
  }
  void deferAfterExit(exitMs, [commitFn], path);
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
  /** Optional extra element refs whose pointerdowns should NOT dismiss the popover */
  ignoreRefs?: Array<React.RefObject<HTMLElement | null>>;
  role?: React.AriaRole;
  ariaLabel?: string;
  onOpenChange?: (open: boolean) => void;
  /** Stable diagnostic path name (never user text), e.g. "popover:goal" */
  path?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Shared dropdown/popover primitive (HOTFIX N+27 / N+31 / N+33 A3):
 * - Native Popover API (`popover="manual"`) top-layer stacking so browser light-dismiss
 *   NEVER kills the exit animation before it runs.
 * - `280ms` enter / `240ms` exit (`fade + scale(0.96)` toward trigger) with
 *   `cubic-bezier(0.4, 0, 0.2, 1)` and visible span >= 0.55.
 * - Freezes option subtree snapshot during exit in BOTH controlled AND imperative modes.
 * - Registers with `closingRegistry` & open-popover registry so collapsing an ancestor card
 *   begins closing any child popover BEFORE setting `inert`.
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
      path = 'popover:menu',
      className = '',
      style,
      children,
    },
    ref
  ) => {
    const reactId = useId().replace(/:/g, '');
    const anchorName = `--jivan-anchor-${reactId}`;
    const closeRegId = `popover:${reactId}`;
    const panelRef = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const onOpenChangeRef = useRef(onOpenChange);
    onOpenChangeRef.current = onOpenChange;
    const ignoreRefsRef = useRef(ignoreRefs);
    ignoreRefsRef.current = ignoreRefs;

    const interactionHeldRef = useRef(false);
    const imperativeOpenRef = useRef(false);
    const isExitingRef = useRef(false);
    const exitTokenRef = useRef(0);
    const dismissCleanupRef = useRef<(() => void) | null>(null);

    const nativePopover = supportsNativePopover();
    const cssAnchor = nativePopover && supportsCssAnchorPositioning();
    const isControlled = isOpen !== undefined;

    const acquireInteraction = () => {
      if (interactionHeldRef.current) return;
      interactionHeldRef.current = true;
      centralScheduler.beginInteraction(
        scaleMotionDuration(MOTION_KIT_TOKENS.popoverExit, 'exit') + MOTION_KIT_TOKENS.animationWindowPadMs
      );
    };

    const releaseInteraction = () => {
      if (!interactionHeldRef.current) return;
      interactionHeldRef.current = false;
      centralScheduler.endInteraction(
        scaleMotionDuration(MOTION_KIT_TOKENS.popoverExit, 'exit') + MOTION_KIT_TOKENS.animationWindowPadMs
      );
    };

    // Lazy mount children on first open (stays mounted after first open in imperative mode)
    const [hasEverOpened, setHasEverOpened] = useState(Boolean(isOpen));
    const [controlledMounted, setControlledMounted] = useState(Boolean(isOpen));
    const snapshotRef = useRef<React.ReactNode>(children);

    const isOpenForSnapshot = isControlled ? Boolean(isOpen) : imperativeOpenRef.current;
    if (isOpenForSnapshot && children !== null && children !== undefined && children !== false) {
      snapshotRef.current = children;
    }

    useEffect(() => {
      if (isOpen && !hasEverOpened) setHasEverOpened(true);
    }, [isOpen, hasEverOpened]);

    const placeFallback = (panel: HTMLDivElement) => {
      const anchor = anchorRef.current;
      if (!anchor) return;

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

      panel.style.maxHeight = `${Math.round(availableHeight)}px`;
      panel.style.transformOrigin = `${placeTop ? 'bottom' : 'top'} ${alignEnd ? 'right' : 'left'}`;
      panel.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      panel.style.opacity = '1';
      panel.dataset.side = placeTop ? 'top' : 'bottom';
    };

    const detachDismiss = () => {
      if (dismissCleanupRef.current) {
        dismissCleanupRef.current();
        dismissCleanupRef.current = null;
      }
    };

    const closeWithExit = (notifyClose: boolean, restoreFocus = false, onFinished?: () => void) => {
      const panel = panelRef.current;
      imperativeOpenRef.current = false;
      detachDismiss();
      unregisterOpenPopover(reactId);
      if (activePopoverId === reactId) {
        activePopoverId = null;
        activePopoverClose = null;
      }
      anchorRef.current?.setAttribute('aria-expanded', 'false');
      if (restoreFocus) {
        anchorRef.current?.focus?.();
      }
      if (notifyClose) {
        onCloseRef.current?.();
      }
      onOpenChangeRef.current?.(false);

      if (!panel) {
        isExitingRef.current = false;
        finishClosing(closeRegId);
        releaseInteraction();
        onFinished?.();
        return;
      }

      const token = ++exitTokenRef.current;
      isExitingRef.current = true;
      panel.dataset.open = 'false';
      panel.setAttribute('inert', '');
      panel.setAttribute('aria-hidden', 'true');
      panel.style.pointerEvents = 'none';
      panel.style.willChange = 'transform, opacity';

      const finishHide = () => {
        if (exitTokenRef.current !== token) return;
        isExitingRef.current = false;
        panel.style.willChange = 'auto';
        panel.style.opacity = '0';
        if (nativePopover) {
          try {
            if (panel.matches(':popover-open')) {
              panel.hidePopover();
            }
          } catch {
            // Ignore if already hidden or detached
          }
        }
        finishClosing(closeRegId);
        releaseInteraction();
        onFinished?.();
      };

      const mode = getEffectiveAnimationMode();
      if (mode === 'off' || typeof panel.animate !== 'function') {
        finishHide();
        return;
      }

      const exitDur =
        mode === 'reduced'
          ? MOTION_KIT_TOKENS.reducedFade
          : scaleMotionDuration(MOTION_KIT_TOKENS.popoverExit, 'exit');
      registerClosing(closeRegId, exitDur, path);
      markExitStarted(panel);

      void motionExit(panel, 'fadeScale', {
        duration: MOTION_KIT_TOKENS.popoverExit,
        easing: mode === 'reduced' ? getExitEasing() : MOTION_KIT_TOKENS.popoverEasing,
        framesOverride: POPOVER_EXIT_FRAMES,
        visibleSpanOverride: POPOVER_EXIT_VISIBLE_SPAN,
        origin: panel.style.transformOrigin || placementToTransformOrigin(placement),
        path,
      }).then(finishHide);
    };

    const attachDismiss = () => {
      detachDismiss();
      const handlePointerDown = (e: Event) => {
        const target = e.target as Node | null;
        if (!target) return;
        if (panelRef.current?.contains(target)) return;
        if (anchorRef.current?.contains(target)) return;
        if (ignoreRefsRef.current?.some((r) => r.current?.contains(target))) return;
        closeWithExit(true, false);
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          closeWithExit(true, true);
        }
      };
      document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
      document.addEventListener('keydown', handleKeyDown, { capture: true, passive: true });
      dismissCleanupRef.current = () => {
        document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
        document.removeEventListener('keydown', handleKeyDown, { capture: true });
      };
    };

    const registerActiveOpen = (closeCb: () => void) => {
      if (activePopoverId && activePopoverId !== reactId && activePopoverClose) {
        activePopoverClose();
      }
      activePopoverId = reactId;
      activePopoverClose = closeCb;
      registerOpenPopover(reactId, () => anchorRef.current, closeCb);
    };

    const showImperative = () => {
      const panel = panelRef.current;
      const anchor = anchorRef.current;
      if (!panel) return;

      registerActiveOpen(() => closeWithExit(true, false));

      exitTokenRef.current += 1;
      isExitingRef.current = false;
      finishClosing(closeRegId);
      imperativeOpenRef.current = true;
      if (!hasEverOpened) setHasEverOpened(true);

      acquireInteraction();
      panel.removeAttribute('inert');
      panel.removeAttribute('aria-hidden');
      panel.style.willChange = 'transform, opacity';
      panel.style.pointerEvents = 'auto';

      const origin = placementToTransformOrigin(placement);
      panel.style.transformOrigin = origin;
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
      }
      if (!cssAnchor) {
        placeFallback(panel);
      }
      attachDismiss();
      panel.dataset.open = 'true';
      anchor?.setAttribute('aria-expanded', 'true');
      onOpenChangeRef.current?.(true);

      const mode = getEffectiveAnimationMode();
      if (mode !== 'off') {
        motionEnter(panel, 'fadeScale', {
          duration: MOTION_KIT_TOKENS.popoverEnter,
          easing: mode === 'reduced' ? getExitEasing() : MOTION_KIT_TOKENS.popoverEasing,
          framesOverride: POPOVER_ENTER_FRAMES,
          origin: panel.style.transformOrigin || origin,
          path,
        });
      } else {
        panel.style.opacity = '1';
      }
    };

    const hideImperative = () => {
      closeWithExit(false, false);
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
        detachDismiss();
        unregisterOpenPopover(reactId);
        finishClosing(closeRegId);
        if (activePopoverId === reactId) {
          activePopoverId = null;
          activePopoverClose = null;
        }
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
        const currentlyOpen = imperativeOpenRef.current || panel.dataset.open === 'true';
        if (currentlyOpen) hideImperative();
        else showImperative();
      },
      isOpen: () => {
        const panel = panelRef.current;
        if (!panel) return false;
        return imperativeOpenRef.current || panel.dataset.open === 'true';
      },
    }));

    // Controlled mode open/close synchronization (keeps DOM alive until exit completes)
    useLayoutEffect(() => {
      if (!isControlled) return;
      const panel = panelRef.current;

      if (isOpen) {
        if (!controlledMounted) {
          setControlledMounted(true);
          return;
        }
        if (!panel) return;
        registerActiveOpen(() => closeWithExit(true, false));

        exitTokenRef.current += 1;
        isExitingRef.current = false;
        finishClosing(closeRegId);
        acquireInteraction();
        panel.removeAttribute('inert');
        panel.removeAttribute('aria-hidden');
        panel.style.willChange = 'transform, opacity';
        panel.style.pointerEvents = 'auto';

        const origin = placementToTransformOrigin(placement);
        panel.style.transformOrigin = origin;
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
        attachDismiss();

        const mode = getEffectiveAnimationMode();
        if (mode !== 'off') {
          motionEnter(panel, 'fadeScale', {
            duration: MOTION_KIT_TOKENS.popoverEnter,
            easing: mode === 'reduced' ? getExitEasing() : MOTION_KIT_TOKENS.popoverEasing,
            framesOverride: POPOVER_ENTER_FRAMES,
            origin: panel.style.transformOrigin || origin,
            path,
          });
        } else {
          panel.style.opacity = '1';
        }

        let rafId: number | null = null;
        const handleResize = () => {
          if (cssAnchor || rafId !== null) return;
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            if (panelRef.current) placeFallback(panelRef.current);
          });
        };
        window.addEventListener('resize', handleResize, { passive: true });
        return () => {
          window.removeEventListener('resize', handleResize);
          if (rafId !== null) window.cancelAnimationFrame(rafId);
        };
      }

      if (controlledMounted) {
        closeWithExit(false, false, () => {
          setControlledMounted(false);
        });
      }
      return undefined;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isControlled, isOpen, controlledMounted, anchorRef, placement, offset, maxHeight, nativePopover, cssAnchor, anchorName]);

    // Controlled fallback mode mounts 0 DOM nodes once exit completes
    if (isControlled && !controlledMounted && !isOpen && !nativePopover) {
      return null;
    }

    const isCurrentlyClosing = !isOpenForSnapshot && isExitingRef.current;
    const rawContent = isControlled
      ? controlledMounted
        ? isOpen
          ? children
          : snapshotRef.current
        : null
      : hasEverOpened
      ? isCurrentlyClosing
        ? snapshotRef.current
        : children
      : null;

    const panelNode = (
      <div
        ref={panelRef}
        {...(nativePopover ? { popover: 'manual' as const } : {})}
        role={role}
        aria-label={ariaLabel}
        data-anchored-popover="true"
        data-open={isOpenForSnapshot ? 'true' : 'false'}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          ...(cssAnchor
            ? { inset: 'auto' }
            : { top: 0, left: 0, transform: 'translate3d(0, 0, 0)' }),
          ...(hasEverOpened || isControlled ? {} : { opacity: 0 }),
          maxHeight: `${maxHeight}px`,
          overflowY: 'auto',
          contain: 'layout paint style',
          touchAction: 'manipulation',
          pointerEvents: isOpenForSnapshot ? 'auto' : 'none',
          ...(nativePopover ? {} : { zIndex: 9999 }),
          ...style,
        }}
        className={className}
      >
        {rawContent !== null ? (
          <FrozenPopoverContent frozen={isCurrentlyClosing}>{rawContent}</FrozenPopoverContent>
        ) : null}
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
