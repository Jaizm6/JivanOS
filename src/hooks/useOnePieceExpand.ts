import { useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react';
import {
  MOTION_KIT_TOKENS,
  acquireAnimationLock,
  finishClosing,
  getEffectiveAnimationMode,
  getExitEasing,
  isSlowMo3xEnabled,
  markExitStarted,
  notifyDiagnosticAnimFinish,
  notifyDiagnosticAnimStart,
  registerClosing,
  releaseAnimationLock,
  requestClosePopoversWithin,
  scaleCardDuration,
  scaleMotionDuration,
} from '../ui/motion';

export const ONE_PIECE_MAX_WARM_ROWS = 10;
export const ONE_PIECE_EXPAND_MS = MOTION_KIT_TOKENS.cardExpand;
export const ONE_PIECE_COLLAPSE_MS = MOTION_KIT_TOKENS.cardCollapse;
export const ONE_PIECE_EASING = MOTION_KIT_TOKENS.cardEasing;

export type ExpandMode = 'grid' | 'fallback';

let expandModeOverride: ExpandMode | null = null;
let cachedExpandMode: ExpandMode | null = null;

/**
 * Startup feature-detection for CSS Grid `grid-template-rows` transitions.
 * Evaluated once per session (unless overridden in tests).
 */
export function detectExpandMode(): ExpandMode {
  if (typeof document === 'undefined' || !document.documentElement) return 'grid';
  const hasProp = 'gridTemplateRows' in document.documentElement.style;
  if (!hasProp) return 'fallback';
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isDomShim = /HappyDOM|jsdom/i.test(ua);
    try {
      if (!isDomShim && !CSS.supports('grid-template-rows', '0fr')) {
        return 'fallback';
      }
    } catch {
      return 'fallback';
    }
  }
  return 'grid';
}

export function getExpandMode(): ExpandMode {
  if (expandModeOverride !== null) return expandModeOverride;
  if (cachedExpandMode === null) {
    cachedExpandMode = detectExpandMode();
  }
  return cachedExpandMode;
}

export function setExpandModeForTest(mode: ExpandMode | null): void {
  expandModeOverride = mode;
  cachedExpandMode = mode;
}

// Shared LRU registry capping warmed expandable bodies near the viewport
const warmRegistry = new Map<string, () => void>();

export function registerWarmExpandable(id: string, evict: () => void): void {
  if (warmRegistry.has(id)) {
    warmRegistry.delete(id);
  }
  warmRegistry.set(id, evict);
  while (warmRegistry.size > ONE_PIECE_MAX_WARM_ROWS) {
    const oldestKey = warmRegistry.keys().next().value;
    if (oldestKey === undefined) break;
    const evictOldest = warmRegistry.get(oldestKey);
    warmRegistry.delete(oldestKey);
    try {
      evictOldest?.();
    } catch {
      // Never block warming another row
    }
  }
}

export function unregisterWarmExpandable(id: string): void {
  warmRegistry.delete(id);
}

export function getWarmExpandableCount(): number {
  return warmRegistry.size;
}

export function clearAllWarmExpandablesForTest(): void {
  warmRegistry.clear();
}

// Track active scrolling without per-frame layout reads
let globalIsScrolling = false;
let globalScrollTimer: ReturnType<typeof setTimeout> | null = null;
let scrollTrackerRefCount = 0;

const markScrolling = () => {
  globalIsScrolling = true;
  if (globalScrollTimer !== null) {
    clearTimeout(globalScrollTimer);
  }
  globalScrollTimer = setTimeout(() => {
    globalIsScrolling = false;
    globalScrollTimer = null;
  }, 120);
};

function acquireScrollTracker(): () => void {
  if (typeof window === 'undefined') return () => {};
  scrollTrackerRefCount += 1;
  if (scrollTrackerRefCount === 1) {
    window.addEventListener('scroll', markScrolling, { capture: true, passive: true });
  }
  return () => {
    scrollTrackerRefCount = Math.max(0, scrollTrackerRefCount - 1);
    if (scrollTrackerRefCount === 0) {
      window.removeEventListener('scroll', markScrolling, { capture: true });
      if (globalScrollTimer !== null) {
        clearTimeout(globalScrollTimer);
        globalScrollTimer = null;
      }
      globalIsScrolling = false;
    }
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body && node !== document.documentElement) {
    const inlineOverflowY = node.style?.overflowY;
    let computedOverflowY = '';
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        computedOverflowY = window.getComputedStyle(node).overflowY;
      } catch {
        computedOverflowY = '';
      }
    }
    const overflowY = inlineOverflowY || computedOverflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function getAnchorElement(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const prev = root.previousElementSibling;
  if (prev instanceof HTMLElement) return prev;
  return root;
}

function collectVisibleSiblingRowsBelow(cardEl: HTMLElement | null, viewportHeight: number): HTMLElement[] {
  if (!cardEl || !cardEl.parentElement) return [];
  const limitBottom = viewportHeight * 2;
  const result: HTMLElement[] = [];
  let sib = cardEl.nextElementSibling;
  let inspected = 0;
  while (sib && inspected < 40) {
    inspected += 1;
    if (sib instanceof HTMLElement) {
      const rect = sib.getBoundingClientRect();
      if (rect.top > limitBottom) break;
      result.push(sib);
    }
    sib = sib.nextElementSibling;
  }
  return result;
}

function pinToggleScrollAnchor(
  scroller: HTMLElement | null,
  anchor: HTMLElement | null,
  savedTop: number | null
): number | null {
  if (!scroller || !anchor || typeof anchor.getBoundingClientRect !== 'function') return savedTop;
  const currentTop = anchor.getBoundingClientRect().top;
  if (savedTop !== null) {
    const scrollDelta = currentTop - savedTop;
    if (Math.abs(scrollDelta) > 0.5) {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.min(maxScroll, Math.max(0, scroller.scrollTop + scrollDelta));
      return savedTop;
    }
  }
  return currentTop;
}

export interface UseOnePieceExpandOptions {
  /** Controlled expanded state */
  isOpen: boolean;
  /** Optional stable row ID for LRU pre-tap warming cap (max 10 rows) */
  warmId?: string;
  /** Optional callback to discard a warm hidden body when scrolled far away or evicted */
  onWarmEvict?: () => void;
  /** Disable sibling FLIP slide on fallback path (Grid path never uses sibling FLIP) */
  disableSiblingSlide?: boolean;
  /** Optional override for reduced motion (tests) */
  reducedMotionOverride?: boolean;
  /** Stable diagnostic path name (e.g. "card:task", "card:habit") */
  path?: string;
  /** Invoked once when an active collapse settles (transitionend / cancel / fallback timer) or instantly in Off mode */
  onCloseSettled?: () => void;
}

export interface UseOnePieceExpandResult {
  rootRef: React.RefObject<HTMLDivElement | null>;
  innerRef: React.RefObject<HTMLDivElement | null>;
  /** Attach to row pointerdown/touchstart to snapshot pre-change geometry cleanly */
  capturePreChangeGeometry: () => void;
  /** Cancel any active transitions/animations immediately */
  cancelActiveAnimation: () => void;
}

/**
 * Shared ONE-PIECE expand/collapse hook (HOTFIX N+33 — REAL CSS GRID HEIGHT TRANSITION):
 * - Primary `'grid'` path: real in-flow `display: grid; grid-template-rows: 1fr <-> 0fr`
 *   transition (`380ms` Normal, floored `300ms`, capped `480ms`, `220ms` in Reduced; ONLY `Off` is instant)
 *   with inner `{ overflow: hidden; min-height: 0; contain: layout paint style }` and asymmetric opacity:
 *   - Collapse: opacity `1 -> 0` over first `55%` (`0ms` delay) so content fades out while space closes.
 *   - Expand: opacity `0 -> 1` over last `70%` (`30%` delay) so space opens smoothly before content reveals.
 *   - Zero ghost clones, zero sibling FLIP slides, zero per-frame layout reads.
 *   - Registers closes in `closingRegistry` so list-level re-sorts/re-filters/flushes queue cleanly.
 *   - Re-opening mid-close retargets seamlessly on the same DOM node without duplicating bodies.
 *   - Collapsed initial mounts perform ZERO `getComputedStyle`/`getBoundingClientRect` calls.
 * - Legacy `'fallback'` path (only when CSS Grid row transition is unsupported): preserves N+28 ghost fallback.
 */
export function useOnePieceExpand({
  isOpen,
  warmId,
  onWarmEvict,
  disableSiblingSlide = false,
  reducedMotionOverride,
  path,
  onCloseSettled,
}: UseOnePieceExpandOptions): UseOnePieceExpandResult {
  const reactId = useId();
  const closeRegId = `expand:${reactId}`;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);

  const isInitialMountRef = useRef<boolean>(true);
  const prevOpenRef = useRef<boolean>(isOpen);
  const phaseRef = useRef<'idle' | 'opening' | 'closing'>('idle');

  const lastAnchorTopRef = useRef<number | null>(null);
  const lastOpenHeightRef = useRef<number>(0);
  const lastOpenRectRef = useRef<DOMRect | null>(null);
  const lastGhostNodeRef = useRef<HTMLElement | null>(null);
  const preChangeSnapshotRef = useRef<HTMLElement | null>(null);

  // Fallback WAAPI state
  const activeAnimationsRef = useRef<Animation[]>([]);
  const activeAnimatedElsRef = useRef<HTMLElement[]>([]);
  const activeGhostRef = useRef<HTMLElement | null>(null);

  // Grid CSS transition state
  const gridCleanupRef = useRef<(() => void) | null>(null);
  const lockHeldRef = useRef<boolean>(false);

  const onWarmEvictRef = useRef(onWarmEvict);
  onWarmEvictRef.current = onWarmEvict;
  const onCloseSettledRef = useRef(onCloseSettled);
  onCloseSettledRef.current = onCloseSettled;

  const clearAnimatedStyles = useCallback((els: HTMLElement[]) => {
    for (const el of els) {
      el.style.willChange = '';
      el.style.overflowAnchor = '';
    }
  }, []);

  const removeActiveGhost = useCallback(() => {
    const ghost = activeGhostRef.current;
    if (ghost) {
      ghost.remove();
      activeGhostRef.current = null;
    }
  }, []);

  const cancelGridTransition = useCallback((clearProps = true) => {
    if (gridCleanupRef.current) {
      const clean = gridCleanupRef.current;
      gridCleanupRef.current = null;
      clean();
    }
    if (clearProps) {
      const root = rootRef.current;
      const inner = innerRef.current;
      if (root) {
        root.style.transition = '';
        root.style.willChange = '';
        root.style.overflowAnchor = '';
      }
      if (inner) {
        inner.style.transition = '';
        inner.style.willChange = '';
      }
    }
  }, []);

  const cancelActiveAnimation = useCallback(() => {
    cancelGridTransition(true);
    const anims = activeAnimationsRef.current;
    activeAnimationsRef.current = [];
    for (const anim of anims) {
      try {
        anim.onfinish = null;
        anim.oncancel = null;
        anim.finished?.catch?.(() => {});
        anim.cancel();
      } catch {
        // Already finished or detached
      }
    }
    const els = activeAnimatedElsRef.current;
    activeAnimatedElsRef.current = [];
    clearAnimatedStyles(els);
    removeActiveGhost();
    finishClosing(closeRegId);
    if (lockHeldRef.current) {
      lockHeldRef.current = false;
      releaseAnimationLock();
    }
    phaseRef.current = 'idle';
  }, [cancelGridTransition, clearAnimatedStyles, closeRegId, removeActiveGhost]);

  const capturePreChangeGeometry = useCallback(() => {
    const root = rootRef.current;
    const inner = innerRef.current;
    if (!root) return;
    const anchor = getAnchorElement(root);
    if (anchor && typeof anchor.getBoundingClientRect === 'function') {
      lastAnchorTopRef.current = anchor.getBoundingClientRect().top;
    }
    if (isOpen && inner && typeof inner.getBoundingClientRect === 'function') {
      const rect = inner.getBoundingClientRect();
      lastOpenHeightRef.current = rect.height || inner.scrollHeight || 0;
      lastOpenRectRef.current = rect;
      if (getExpandMode() === 'fallback' && typeof inner.cloneNode === 'function') {
        preChangeSnapshotRef.current = inner.cloneNode(true) as HTMLElement;
      }
    }
  }, [isOpen]);

  // Global passive scroll activity tracker (shared across all rows)
  useEffect(() => acquireScrollTracker(), []);

  // Evict warm body when row scrolls far outside viewport (margin: 100% 0px)
  useEffect(() => {
    if (!warmId || !onWarmEvictRef.current) return undefined;
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return undefined;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting && !prevOpenRef.current && phaseRef.current === 'idle') {
            unregisterWarmExpandable(warmId);
            onWarmEvictRef.current?.();
          }
        }
      },
      { rootMargin: '100% 0px 100% 0px' }
    );
    io.observe(root);
    return () => {
      io.disconnect();
      unregisterWarmExpandable(warmId);
    };
  }, [warmId]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const wasOpenOnUnmount = prevOpenRef.current;
      const savedRect = lastOpenRectRef.current;
      const savedHeight = lastOpenHeightRef.current;
      const snap = preChangeSnapshotRef.current || lastGhostNodeRef.current;
      const mode = getEffectiveAnimationMode();
      const reduced = reducedMotionOverride ?? (prefersReducedMotion() || mode === 'reduced');
      const expandMode = getExpandMode();

      cancelActiveAnimation();
      preChangeSnapshotRef.current = null;
      lastGhostNodeRef.current = null;
      if (warmId) unregisterWarmExpandable(warmId);

      // Only spawn detached fallback ghost if CSS Grid transitions are unsupported
      if (
        expandMode === 'fallback' &&
        wasOpenOnUnmount &&
        mode !== 'off' &&
        snap &&
        savedRect &&
        savedHeight > 0 &&
        typeof document !== 'undefined' &&
        document.body &&
        typeof document.body.animate === 'function'
      ) {
        try {
          const ghost = snap.cloneNode(true) as HTMLElement;
          ghost.setAttribute('data-one-piece-ghost', 'true');
          ghost.setAttribute('aria-hidden', 'true');
          ghost.setAttribute('inert', '');
          ghost.removeAttribute('hidden');
          ghost.style.position = 'fixed';
          ghost.style.left = `${Math.round(savedRect.left)}px`;
          ghost.style.top = `${Math.round(savedRect.top)}px`;
          ghost.style.width = `${Math.round(savedRect.width)}px`;
          ghost.style.height = `${Math.round(savedHeight)}px`;
          ghost.style.pointerEvents = 'none';
          ghost.style.overflow = 'hidden';
          ghost.style.zIndex = '60';
          ghost.style.willChange = reduced ? 'opacity' : 'clip-path, opacity';
          document.body.appendChild(ghost);
          markExitStarted(ghost);
          acquireAnimationLock();
          const collapseMs = reduced
            ? isSlowMo3xEnabled()
              ? Math.round(MOTION_KIT_TOKENS.reducedFade * 3)
              : MOTION_KIT_TOKENS.reducedFade
            : scaleMotionDuration(ONE_PIECE_COLLAPSE_MS, 'exit');
          const frames: Keyframe[] = reduced
            ? [{ opacity: 1 }, { opacity: 0 }]
            : [
                { clipPath: 'inset(0 0 0% 0)', opacity: 1 },
                { clipPath: 'inset(0 0 100% 0)', opacity: 0 },
              ];
          const easing = getExitEasing();
          const anim = ghost.animate(frames, {
            duration: collapseMs,
            easing,
            fill: 'both',
          });
          anim.finished?.catch?.(() => {});
          const diagPath =
            path || (warmId?.startsWith('habit_') ? 'card:habit' : warmId?.startsWith('task_') ? 'card:task' : 'card:section');
          const diagId = notifyDiagnosticAnimStart(diagPath, 'close', ghost, anim, ONE_PIECE_COLLAPSE_MS, collapseMs, easing, 'reverse');
          let cleaned = false;
          const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            notifyDiagnosticAnimFinish(diagId, ghost, true);
            ghost.remove();
            releaseAnimationLock();
          };
          anim.onfinish = cleanup;
          anim.oncancel = cleanup;
        } catch {
          // Never block unmount
        }
      }
    };
  }, [cancelActiveAnimation, path, reducedMotionOverride, warmId]);

  useLayoutEffect(() => {
    const isInitialMount = isInitialMountRef.current;
    isInitialMountRef.current = false;

    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;

    const root = rootRef.current;
    const inner = innerRef.current;
    if (!root) return undefined;

    const expandMode = getExpandMode();

    // Collapsed initial mount: ZERO getComputedStyle / getBoundingClientRect calls (N+26 budget!)
    if (!isOpen && !wasOpen) {
      if (expandMode === 'grid') {
        root.style.gridTemplateRows = '0fr';
        if (inner) {
          inner.style.opacity = '0';
          inner.style.contain = 'layout paint style';
        }
      }
      return undefined;
    }

    const mode = getEffectiveAnimationMode();
    const reduced = reducedMotionOverride ?? (prefersReducedMotion() || mode === 'reduced');
    const diagPath =
      path || (warmId?.startsWith('habit_') ? 'card:habit' : warmId?.startsWith('task_') ? 'card:task' : 'card:section');
    const anchor = getAnchorElement(root);
    const cardEl = root.parentElement instanceof HTMLElement ? root.parentElement : null;

    if (expandMode === 'grid') {
      if (!scrollerRef.current) {
        scrollerRef.current = findScrollableAncestor(root);
      }
      const scroller = scrollerRef.current;

      // Already open on initial mount -> static open state without initial mount animation
      if (isInitialMount && isOpen) {
        root.removeAttribute('inert');
        root.setAttribute('aria-hidden', 'false');
        root.style.pointerEvents = '';
        root.style.gridTemplateRows = '1fr';
        root.style.transition = '';
        root.style.willChange = '';
        root.style.overflowAnchor = '';
        if (inner) {
          inner.removeAttribute('hidden');
          inner.style.contentVisibility = 'visible';
          inner.style.contain = 'layout paint style';
          inner.style.opacity = '1';
          inner.style.transition = '';
          inner.style.willChange = '';
        }
        if (scroller && anchor) {
          const recordAnchorTop = () => {
            if (anchor && typeof anchor.getBoundingClientRect === 'function') {
              lastAnchorTopRef.current = anchor.getBoundingClientRect().top;
            }
          };
          scroller.addEventListener('scroll', recordAnchorTop, { passive: true });
          scroller.addEventListener('pointerdown', recordAnchorTop, { passive: true, capture: true });
          return () => {
            scroller.removeEventListener('scroll', recordAnchorTop);
            scroller.removeEventListener('pointerdown', recordAnchorTop, { capture: true });
          };
        }
        return undefined;
      }

      const easing = MOTION_KIT_TOKENS.cardEasing;
      const dur =
        mode === 'off'
          ? 0
          : reduced
          ? isSlowMo3xEnabled()
            ? Math.round(MOTION_KIT_TOKENS.reducedFade * 3)
            : MOTION_KIT_TOKENS.reducedFade
          : scaleCardDuration(isOpen ? ONE_PIECE_EXPAND_MS : ONE_PIECE_COLLAPSE_MS);

      if (isOpen) {
        const wasClosing = phaseRef.current === 'closing';

        // Cancel only listeners/timers from an in-flight transition; preserve live grid-template-rows when reversing mid-close
        cancelGridTransition(false);
        finishClosing(closeRegId);

        root.removeAttribute('inert');
        root.setAttribute('aria-hidden', 'false');
        root.style.pointerEvents = '';
        if (inner) {
          inner.removeAttribute('hidden');
          inner.style.contentVisibility = 'visible';
          inner.style.contain = 'layout paint style';
        }

        // Single batched start read
        if (anchor && typeof anchor.getBoundingClientRect === 'function') {
          lastAnchorTopRef.current = anchor.getBoundingClientRect().top;
        }
        const rootRect = root.getBoundingClientRect?.();
        const delta = rootRect?.height || inner?.scrollHeight || 0;
        if (delta > 0) {
          lastOpenHeightRef.current = delta;
          lastOpenRectRef.current = rootRect ?? null;
        }

        if (dur <= 0) {
          phaseRef.current = 'idle';
          root.style.transition = '';
          root.style.willChange = '';
          root.style.overflowAnchor = '';
          root.style.gridTemplateRows = '1fr';
          if (inner) {
            inner.style.transition = '';
            inner.style.willChange = '';
            inner.style.opacity = '1';
          }
          if (lockHeldRef.current) {
            lockHeldRef.current = false;
            releaseAnimationLock();
          }
        } else {
          phaseRef.current = 'opening';
          if (!wasClosing) {
            root.style.transition = 'none';
            root.style.gridTemplateRows = '0fr';
            if (inner) {
              inner.style.transition = 'none';
              inner.style.opacity = '0';
            }
            // Single layout flush so 0fr -> 1fr CSS transition triggers from frame 0
            void root.offsetHeight;
          }

          const fadeDelayMs = reduced ? 0 : Math.round(dur * 0.3);
          const fadeDurMs = Math.max(1, dur - fadeDelayMs);

          root.style.willChange = 'grid-template-rows';
          root.style.overflowAnchor = 'none';
          root.style.transition = `grid-template-rows ${dur}ms ${easing}`;
          root.style.gridTemplateRows = '1fr';
          if (inner) {
            inner.style.willChange = 'opacity';
            inner.style.transition = `opacity ${fadeDurMs}ms ${easing} ${fadeDelayMs}ms`;
            inner.style.opacity = '1';
          }

          if (!lockHeldRef.current) {
            lockHeldRef.current = true;
            acquireAnimationLock();
          }
          const diagId = notifyDiagnosticAnimStart(
            diagPath,
            'open',
            inner || root,
            null,
            ONE_PIECE_EXPAND_MS,
            dur,
            easing,
            'grid'
          );

          let settled = false;
          let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
          const finishOpen = (completed: boolean) => {
            if (settled) return;
            settled = true;
            if (fallbackTimer !== null) {
              clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            root.removeEventListener('transitionend', onTransitionEnd);
            root.removeEventListener('transitioncancel', onTransitionCancel);
            if (completed) {
              phaseRef.current = 'idle';
              root.style.transition = '';
              root.style.willChange = '';
              root.style.overflowAnchor = '';
              if (inner) {
                inner.style.transition = '';
                inner.style.willChange = '';
              }
              if (lockHeldRef.current) {
                lockHeldRef.current = false;
                releaseAnimationLock();
              }
            }
            notifyDiagnosticAnimFinish(diagId, inner || root, false);
          };
          const onTransitionEnd = (e: Event) => {
            if (e.target !== root) return;
            const prop = (e as TransitionEvent).propertyName;
            if (prop && prop !== 'grid-template-rows') return;
            finishOpen(true);
          };
          const onTransitionCancel = (e: Event) => {
            if (e.target !== root) return;
            finishOpen(true);
          };
          root.addEventListener('transitionend', onTransitionEnd);
          root.addEventListener('transitioncancel', onTransitionCancel);
          fallbackTimer = setTimeout(() => finishOpen(true), dur + 100);
          gridCleanupRef.current = () => finishOpen(false);
        }

        // Keep anchor tracking + bring expanded card into view smoothly after opening begins
        const viewportHeight = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
        if (cardEl && typeof cardEl.scrollIntoView === 'function') {
          const cardRect = cardEl.getBoundingClientRect?.();
          if (cardRect && cardRect.bottom > viewportHeight) {
            try {
              cardEl.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
            } catch {
              // Older browsers
            }
          }
        }
        if (scroller && anchor) {
          const recordAnchorTop = () => {
            if (anchor && typeof anchor.getBoundingClientRect === 'function') {
              lastAnchorTopRef.current = anchor.getBoundingClientRect().top;
            }
          };
          scroller.addEventListener('scroll', recordAnchorTop, { passive: true });
          scroller.addEventListener('pointerdown', recordAnchorTop, { passive: true, capture: true });
          return () => {
            scroller.removeEventListener('scroll', recordAnchorTop);
            scroller.removeEventListener('pointerdown', recordAnchorTop, { capture: true });
          };
        }
        return undefined;
      }

      // Transitioning open -> closed on Grid path
      const wasOpening = phaseRef.current === 'opening';
      cancelGridTransition(false);

      // 1) Child popovers begin closing BEFORE the card marks itself inert
      requestClosePopoversWithin(cardEl || root);
      markExitStarted(root);

      // 2) Immediately disable interactivity on closing card body
      root.setAttribute('inert', '');
      root.setAttribute('aria-hidden', 'true');
      root.style.pointerEvents = 'none';
      if (inner) {
        inner.removeAttribute('hidden');
        inner.style.contentVisibility = 'visible';
        inner.style.contain = 'layout paint style';
      }

      // Single batched start read: capture initial height & compensate immediate anchor shift if needed
      const startHeight =
        inner?.getBoundingClientRect?.().height ||
        root.getBoundingClientRect?.().height ||
        lastOpenHeightRef.current ||
        0;
      if (startHeight > 0) {
        lastOpenHeightRef.current = startHeight;
      }
      if (scroller && anchor && lastAnchorTopRef.current !== null) {
        pinToggleScrollAnchor(scroller, anchor, lastAnchorTopRef.current);
      }

      if (dur <= 0) {
        phaseRef.current = 'idle';
        root.style.transition = '';
        root.style.willChange = '';
        root.style.overflowAnchor = '';
        root.style.gridTemplateRows = '0fr';
        if (inner) {
          inner.style.transition = '';
          inner.style.willChange = '';
          inner.style.opacity = '0';
        }
        finishClosing(closeRegId);
        if (lockHeldRef.current) {
          lockHeldRef.current = false;
          releaseAnimationLock();
        }
        onCloseSettledRef.current?.();
        return undefined;
      }

      phaseRef.current = 'closing';
      registerClosing(closeRegId, dur, diagPath);

      if (!wasOpening && root.style.gridTemplateRows !== '1fr') {
        root.style.transition = 'none';
        root.style.gridTemplateRows = '1fr';
        if (inner) {
          inner.style.transition = 'none';
          inner.style.opacity = '1';
        }
        void root.offsetHeight;
      }

      const fadeDurMs = Math.max(1, Math.round(dur * 0.55));
      root.style.willChange = 'grid-template-rows';
      root.style.overflowAnchor = 'none';
      root.style.transition = `grid-template-rows ${dur}ms ${easing}`;
      root.style.gridTemplateRows = '0fr';
      if (inner) {
        inner.style.willChange = 'opacity';
        inner.style.transition = `opacity ${fadeDurMs}ms ${easing} 0ms`;
        inner.style.opacity = '0';
      }

      if (!lockHeldRef.current) {
        lockHeldRef.current = true;
        acquireAnimationLock();
      }
      const diagId = notifyDiagnosticAnimStart(
        diagPath,
        'close',
        inner || root,
        null,
        ONE_PIECE_COLLAPSE_MS,
        dur,
        easing,
        'grid',
        undefined,
        startHeight
      );

      let settled = false;
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
      const finishClose = (completed: boolean) => {
        if (settled) return;
        settled = true;
        if (fallbackTimer !== null) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        root.removeEventListener('transitionend', onTransitionEnd);
        root.removeEventListener('transitioncancel', onTransitionCancel);
        notifyDiagnosticAnimFinish(diagId, inner || root, false);

        if (completed) {
          phaseRef.current = 'idle';
          root.style.transition = '';
          root.style.willChange = '';
          root.style.overflowAnchor = '';
          if (inner) {
            inner.style.transition = '';
            inner.style.willChange = '';
          }
          // Single end read for N+2 toggle-pin stability
          if (scroller && anchor && lastAnchorTopRef.current !== null) {
            pinToggleScrollAnchor(scroller, anchor, lastAnchorTopRef.current);
          }
          finishClosing(closeRegId);
          if (lockHeldRef.current) {
            lockHeldRef.current = false;
            releaseAnimationLock();
          }
          onCloseSettledRef.current?.();
        }
      };
      const onTransitionEnd = (e: Event) => {
        if (e.target !== root) return;
        const prop = (e as TransitionEvent).propertyName;
        if (prop && prop !== 'grid-template-rows') return;
        finishClose(true);
      };
      const onTransitionCancel = (e: Event) => {
        if (e.target !== root) return;
        finishClose(true);
      };
      root.addEventListener('transitionend', onTransitionEnd);
      root.addEventListener('transitioncancel', onTransitionCancel);
      fallbackTimer = setTimeout(() => finishClose(true), dur + 100);
      gridCleanupRef.current = () => finishClose(false);

      return undefined;
    }

    // Legacy `'fallback'` path (only when CSS Grid row transition is unsupported)
    cancelActiveAnimation();

    if (!scrollerRef.current) {
      scrollerRef.current = findScrollableAncestor(root);
    }
    const scroller = scrollerRef.current;
    const canAnimate = typeof root.animate === 'function' && mode !== 'off';
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;

    if (isOpen) {
      root.removeAttribute('inert');
      root.setAttribute('aria-hidden', 'false');
      if (inner) {
        inner.removeAttribute('hidden');
        inner.style.contentVisibility = 'visible';
      }

      const anchorTop = anchor?.getBoundingClientRect?.().top ?? null;
      if (anchorTop !== null) {
        lastAnchorTopRef.current = anchorTop;
      }
      const rootRect = root.getBoundingClientRect?.();
      const delta = rootRect?.height || inner?.scrollHeight || 0;
      lastOpenHeightRef.current = delta;
      lastOpenRectRef.current = rootRect ?? null;
      if (inner && typeof inner.cloneNode === 'function') {
        lastGhostNodeRef.current = inner.cloneNode(true) as HTMLElement;
      }

      if (canAnimate) {
        const skipSlide = reduced || disableSiblingSlide || delta <= 0 || delta > viewportHeight || globalIsScrolling;
        const siblings = skipSlide ? [] : collectVisibleSiblingRowsBelow(cardEl, viewportHeight);
        const animatedEls: HTMLElement[] = [root, ...siblings];
        activeAnimatedElsRef.current = animatedEls;

        const expandMs = reduced
          ? isSlowMo3xEnabled()
            ? Math.round(MOTION_KIT_TOKENS.reducedFade * 3)
            : MOTION_KIT_TOKENS.reducedFade
          : scaleCardDuration(ONE_PIECE_EXPAND_MS);
        const expandEase = reduced ? getExitEasing() : MOTION_KIT_TOKENS.cardEasing;
        root.style.willChange = reduced ? 'opacity' : 'clip-path, opacity';
        root.style.overflowAnchor = 'none';
        if (!lockHeldRef.current) {
          lockHeldRef.current = true;
          acquireAnimationLock();
        }
        const bodyAnim = root.animate(
          reduced
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [
                { clipPath: 'inset(0 0 100% 0)', opacity: 0.6 },
                { clipPath: 'inset(0 0 0% 0)', opacity: 1 },
              ],
          { duration: expandMs, easing: expandEase, fill: 'both' }
        );
        bodyAnim.finished?.catch?.(() => {});
        const diagId = notifyDiagnosticAnimStart(diagPath, 'open', root, bodyAnim, ONE_PIECE_EXPAND_MS, expandMs, expandEase, 'normal');
        const anims: Animation[] = [bodyAnim];
        for (const sib of siblings) {
          sib.style.willChange = 'transform';
          sib.style.overflowAnchor = 'none';
          const sibAnim = sib.animate(
            [
              { transform: `translateY(${Math.round(-delta)}px)` },
              { transform: 'translateY(0)' },
            ],
            { duration: expandMs, easing: expandEase, fill: 'both' }
          );
          sibAnim.finished?.catch?.(() => {});
          anims.push(sibAnim);
        }
        activeAnimationsRef.current = anims;
        const onDone = () => {
          if (activeAnimationsRef.current !== anims) return;
          activeAnimationsRef.current = [];
          notifyDiagnosticAnimFinish(diagId, root, false);
          clearAnimatedStyles(animatedEls);
          activeAnimatedElsRef.current = [];
          if (lockHeldRef.current) {
            lockHeldRef.current = false;
            releaseAnimationLock();
          }
        };
        bodyAnim.onfinish = onDone;
        bodyAnim.oncancel = onDone;
      }

      if (scroller && anchor) {
        const recordAnchorTop = () => {
          if (anchor && typeof anchor.getBoundingClientRect === 'function') {
            lastAnchorTopRef.current = anchor.getBoundingClientRect().top;
          }
        };
        scroller.addEventListener('scroll', recordAnchorTop, { passive: true });
        scroller.addEventListener('pointerdown', recordAnchorTop, { passive: true, capture: true });

        if (cardEl && typeof cardEl.scrollIntoView === 'function') {
          const cardRect = cardEl.getBoundingClientRect?.();
          if (cardRect && cardRect.bottom > viewportHeight) {
            try {
              cardEl.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
            } catch {
              // Older browsers
            }
          }
        }

        return () => {
          scroller.removeEventListener('scroll', recordAnchorTop);
          scroller.removeEventListener('pointerdown', recordAnchorTop, { capture: true });
        };
      }
      return undefined;
    }

    // Fallback collapse
    requestClosePopoversWithin(cardEl || root);
    root.setAttribute('inert', '');
    root.setAttribute('aria-hidden', 'true');
    if (inner) {
      inner.style.contentVisibility = '';
    }

    if (scroller && anchor && lastAnchorTopRef.current !== null) {
      pinToggleScrollAnchor(scroller, anchor, lastAnchorTopRef.current);
    }

    const delta = lastOpenHeightRef.current;
    const savedRect = lastOpenRectRef.current;
    const canCollapseAnimate = typeof root.animate === 'function' && mode !== 'off';
    if (canCollapseAnimate && cardEl && delta > 0) {
      const cloneSource =
        preChangeSnapshotRef.current ||
        lastGhostNodeRef.current ||
        (inner && typeof inner.cloneNode === 'function' ? (inner.cloneNode(true) as HTMLElement) : null);

      preChangeSnapshotRef.current = null;

      if (cloneSource) {
        let restoreCardPosition = false;
        const prevCardPosition = cardEl.style.position;
        if (
          typeof window !== 'undefined' &&
          typeof window.getComputedStyle === 'function' &&
          window.getComputedStyle(cardEl).position === 'static'
        ) {
          cardEl.style.position = 'relative';
          restoreCardPosition = true;
        }

        const ghost = cloneSource.cloneNode(true) as HTMLElement;
        ghost.setAttribute('data-one-piece-ghost', 'true');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.setAttribute('inert', '');
        ghost.removeAttribute('hidden');
        ghost.style.position = 'absolute';
        ghost.style.left = '0';
        ghost.style.right = '0';
        ghost.style.top = `${Math.round(
          savedRect && cardEl.getBoundingClientRect
            ? savedRect.top - cardEl.getBoundingClientRect().top
            : anchor?.offsetHeight || 0
        )}px`;
        ghost.style.height = `${Math.round(delta)}px`;
        ghost.style.pointerEvents = 'none';
        ghost.style.overflow = 'hidden';
        ghost.style.zIndex = '2';
        ghost.style.willChange = reduced ? 'opacity' : 'clip-path, opacity';
        ghost.style.overflowAnchor = 'none';
        cardEl.appendChild(ghost);
        activeGhostRef.current = ghost;
        markExitStarted(root);
        markExitStarted(ghost);

        const skipSlide = reduced || disableSiblingSlide || delta > viewportHeight || globalIsScrolling;
        const siblings = skipSlide ? [] : collectVisibleSiblingRowsBelow(cardEl, viewportHeight);
        const animatedEls: HTMLElement[] = [ghost, ...siblings];
        activeAnimatedElsRef.current = animatedEls;

        const collapseMs = reduced
          ? isSlowMo3xEnabled()
            ? Math.round(MOTION_KIT_TOKENS.reducedFade * 3)
            : MOTION_KIT_TOKENS.reducedFade
          : scaleCardDuration(ONE_PIECE_COLLAPSE_MS);
        const collapseEase = getExitEasing();
        registerClosing(closeRegId, collapseMs, diagPath);
        if (!lockHeldRef.current) {
          lockHeldRef.current = true;
          acquireAnimationLock();
        }
        const ghostAnim = ghost.animate(
          reduced
            ? [{ opacity: 1 }, { opacity: 0 }]
            : [
                { clipPath: 'inset(0 0 0% 0)', opacity: 1 },
                { clipPath: 'inset(0 0 100% 0)', opacity: 0 },
              ],
          { duration: collapseMs, easing: collapseEase, fill: 'both' }
        );
        ghostAnim.finished?.catch?.(() => {});
        const diagId = notifyDiagnosticAnimStart(diagPath, 'close', ghost, ghostAnim, ONE_PIECE_COLLAPSE_MS, collapseMs, collapseEase, 'reverse');
        const anims: Animation[] = [ghostAnim];

        for (const sib of siblings) {
          sib.style.willChange = 'transform';
          sib.style.overflowAnchor = 'none';
          const sibAnim = sib.animate(
            [
              { transform: `translateY(${Math.round(delta)}px)` },
              { transform: 'translateY(0)' },
            ],
            { duration: collapseMs, easing: collapseEase, fill: 'both' }
          );
          sibAnim.finished?.catch?.(() => {});
          anims.push(sibAnim);
        }

        activeAnimationsRef.current = anims;
        const finishCollapse = () => {
          if (activeAnimationsRef.current !== anims) return;
          activeAnimationsRef.current = [];
          notifyDiagnosticAnimFinish(diagId, ghost, true);
          removeActiveGhost();
          clearAnimatedStyles(animatedEls);
          activeAnimatedElsRef.current = [];
          if (restoreCardPosition) {
            cardEl.style.position = prevCardPosition;
          }
          finishClosing(closeRegId);
          if (lockHeldRef.current) {
            lockHeldRef.current = false;
            releaseAnimationLock();
          }
          onCloseSettledRef.current?.();
        };
        ghostAnim.onfinish = finishCollapse;
        ghostAnim.oncancel = finishCollapse;
        return undefined;
      }
    }

    finishClosing(closeRegId);
    onCloseSettledRef.current?.();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, disableSiblingSlide, reducedMotionOverride, cancelActiveAnimation, clearAnimatedStyles, removeActiveGhost]);

  return {
    rootRef,
    innerRef,
    capturePreChangeGeometry,
    cancelActiveAnimation,
  };
}
