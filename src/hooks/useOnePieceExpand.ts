import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import {
  MOTION_KIT_TOKENS,
  acquireAnimationLock,
  getEffectiveAnimationMode,
  getExitEasing,
  getSpringEasing,
  releaseAnimationLock,
  scaleMotionDuration,
} from '../ui/motion';

export const ONE_PIECE_MAX_WARM_ROWS = 10;
export const ONE_PIECE_EXPAND_MS = MOTION_KIT_TOKENS.cardExpand;
export const ONE_PIECE_COLLAPSE_MS = MOTION_KIT_TOKENS.cardCollapse;
export const ONE_PIECE_EASING = MOTION_KIT_TOKENS.fallbackEnter;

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
  const limitBottom = viewportHeight * 2; // viewport + one screen below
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

export interface UseOnePieceExpandOptions {
  /** Controlled expanded state */
  isOpen: boolean;
  /** Optional stable row ID for LRU pre-tap warming cap (max 10 rows) */
  warmId?: string;
  /** Optional callback to discard a warm hidden body when scrolled far away or evicted */
  onWarmEvict?: () => void;
  /** Disable sibling FLIP slide (e.g. drawer accordions where single-anchor pin is sufficient) */
  disableSiblingSlide?: boolean;
  /** Optional override for reduced motion (tests) */
  reducedMotionOverride?: boolean;
}

export interface UseOnePieceExpandResult {
  rootRef: React.RefObject<HTMLDivElement | null>;
  innerRef: React.RefObject<HTMLDivElement | null>;
  /** Attach to row pointerdown/touchstart to snapshot pre-change geometry cleanly */
  capturePreChangeGeometry: () => void;
  /** Cancel any active WAAPI animations and remove any ghost overlay immediately */
  cancelActiveAnimation: () => void;
}

/**
 * Shared ONE-PIECE expand/collapse hook (HOTFIX N+28):
 * - Zero internal React state updates during open or close (1 commit per toggle).
 * - Applies final layout immediately, then runs compositor-only WAAPI animations:
 *   - Expand: `clip-path: inset(0 0 100% 0) -> inset(0 0 0% 0)` + `opacity: 0.6 -> 1`
 *     and slides visible sibling rows below via `translateY(-delta) -> 0`.
 *   - Collapse: clones the old body into a non-interactive ghost overlay clipped
 *     bottom-up (`inset(0 0 0% 0) -> inset(0 0 100% 0)` + `opacity: 1 -> 0`) while
 *     visible sibling rows slide `translateY(+delta) -> 0`.
 * - Enforces limits: skips sibling slide if delta > viewport height or scrolling;
 *   cancels cleanly on rapid re-tap; removes ghost on finish AND cancel; respects
 *   `prefers-reduced-motion`; sets `will-change` & `overflow-anchor: none` only
 *   while animating.
 * - Preserves HOTFIX N+2 toggle-anchor `scrollTop` delta compensation in a single
 *   synchronous write (zero per-frame rAF layout polling).
 */
export function useOnePieceExpand({
  isOpen,
  warmId,
  onWarmEvict,
  disableSiblingSlide = false,
  reducedMotionOverride,
}: UseOnePieceExpandOptions): UseOnePieceExpandResult {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);

  const prevOpenRef = useRef<boolean>(isOpen);
  const lastAnchorTopRef = useRef<number | null>(null);
  const lastOpenHeightRef = useRef<number>(0);
  const lastOpenRectRef = useRef<DOMRect | null>(null);
  const lastGhostNodeRef = useRef<HTMLElement | null>(null);
  const preChangeSnapshotRef = useRef<HTMLElement | null>(null);

  const activeAnimationsRef = useRef<Animation[]>([]);
  const activeAnimatedElsRef = useRef<HTMLElement[]>([]);
  const activeGhostRef = useRef<HTMLElement | null>(null);
  const lockHeldRef = useRef<boolean>(false);

  const onWarmEvictRef = useRef(onWarmEvict);
  onWarmEvictRef.current = onWarmEvict;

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

  const cancelActiveAnimation = useCallback(() => {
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
    if (lockHeldRef.current) {
      lockHeldRef.current = false;
      releaseAnimationLock();
    }
  }, [clearAnimatedStyles, removeActiveGhost]);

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
      if (typeof inner.cloneNode === 'function') {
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
          if (!entry.isIntersecting && !prevOpenRef.current) {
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

  // Clean up all animations, ghosts, and warm entries on unmount
  useEffect(() => {
    return () => {
      cancelActiveAnimation();
      preChangeSnapshotRef.current = null;
      lastGhostNodeRef.current = null;
      if (warmId) unregisterWarmExpandable(warmId);
    };
  }, [cancelActiveAnimation, warmId]);

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;

    // Collapsed mount: ZERO getComputedStyle / getBoundingClientRect calls (HOTFIX N+26 budget!)
    if (!isOpen && !wasOpen) {
      return undefined;
    }

    const root = rootRef.current;
    const inner = innerRef.current;
    if (!root) return undefined;

    // Always cancel any in-flight animation before starting a new transition (handles rapid double-tap)
    cancelActiveAnimation();

    const anchor = getAnchorElement(root);
    const cardEl = root.parentElement instanceof HTMLElement ? root.parentElement : null;
    if (!scrollerRef.current) {
      scrollerRef.current = findScrollableAncestor(root);
    }
    const scroller = scrollerRef.current;
    const mode = getEffectiveAnimationMode();
    const reduced = reducedMotionOverride ?? (prefersReducedMotion() || mode === 'reduced');
    const canAnimate = typeof root.animate === 'function' && mode !== 'off' && !reduced;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;

    if (isOpen) {
      // Remove inert/hidden immediately on expand so all body sections are live on frame 1
      root.removeAttribute('inert');
      if (inner) {
        inner.removeAttribute('hidden');
        inner.style.contentVisibility = 'visible';
      }

      // Single batched geometry read after final expanded layout is committed
      const anchorTop = anchor?.getBoundingClientRect?.().top ?? null;
      if (anchorTop !== null) {
        lastAnchorTopRef.current = anchorTop;
      }
      const rootRect = root.getBoundingClientRect?.();
      const delta = rootRect?.height || inner?.scrollHeight || 0;
      lastOpenHeightRef.current = delta;
      lastOpenRectRef.current = rootRect ?? null;

      if (canAnimate) {
        const skipSlide = disableSiblingSlide || delta <= 0 || delta > viewportHeight || globalIsScrolling;
        const siblings = skipSlide ? [] : collectVisibleSiblingRowsBelow(cardEl, viewportHeight);
        const animatedEls: HTMLElement[] = [root, ...siblings];
        activeAnimatedElsRef.current = animatedEls;

        const expandMs = scaleMotionDuration(ONE_PIECE_EXPAND_MS, 'enter');
        const expandEase = getSpringEasing('card');
        root.style.willChange = 'clip-path, opacity';
        root.style.overflowAnchor = 'none';
        if (!lockHeldRef.current) {
          lockHeldRef.current = true;
          acquireAnimationLock();
        }
        const bodyAnim = root.animate(
          [
            { clipPath: 'inset(0 0 100% 0)', opacity: 0.6 },
            { clipPath: 'inset(0 0 0% 0)', opacity: 1 },
          ],
          { duration: expandMs, easing: expandEase, fill: 'both' }
        );
        bodyAnim.finished?.catch?.(() => {});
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

        // Scroll card into view smoothly AFTER starting animation if partly below viewport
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

    // Transitioning open -> closed
    // 1) Mark real body inert right away and release inline contentVisibility so React controls warm hiding
    root.setAttribute('inert', '');
    if (inner) {
      inner.style.contentVisibility = '';
    }

    // 2) Single synchronous N+2 toggle-anchor scrollTop delta compensation (zero rAF loop)
    if (scroller && anchor && typeof anchor.getBoundingClientRect === 'function') {
      const savedTop = lastAnchorTopRef.current;
      if (savedTop !== null) {
        const currentTop = anchor.getBoundingClientRect().top;
        const scrollDelta = currentTop - savedTop;
        if (Math.abs(scrollDelta) > 0.5) {
          const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
          scroller.scrollTop = Math.min(maxScroll, Math.max(0, scroller.scrollTop + scrollDelta));
        }
      }
    }

    // 3) Run non-interactive ghost clip-up + sibling FLIP slide
    const delta = lastOpenHeightRef.current;
    const savedRect = lastOpenRectRef.current;
    if (canAnimate && cardEl && delta > 0) {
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
        ghost.style.willChange = 'clip-path, opacity';
        ghost.style.overflowAnchor = 'none';
        cardEl.appendChild(ghost);
        activeGhostRef.current = ghost;

        const skipSlide = disableSiblingSlide || delta > viewportHeight || globalIsScrolling;
        const siblings = skipSlide ? [] : collectVisibleSiblingRowsBelow(cardEl, viewportHeight);
        const animatedEls: HTMLElement[] = [ghost, ...siblings];
        activeAnimatedElsRef.current = animatedEls;

        const collapseMs = scaleMotionDuration(ONE_PIECE_COLLAPSE_MS, 'exit');
        const collapseEase = getExitEasing();
        if (!lockHeldRef.current) {
          lockHeldRef.current = true;
          acquireAnimationLock();
        }
        const ghostAnim = ghost.animate(
          [
            { clipPath: 'inset(0 0 0% 0)', opacity: 1 },
            { clipPath: 'inset(0 0 100% 0)', opacity: 0 },
          ],
          { duration: collapseMs, easing: collapseEase, fill: 'both' }
        );
        ghostAnim.finished?.catch?.(() => {});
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
          removeActiveGhost();
          clearAnimatedStyles(animatedEls);
          activeAnimatedElsRef.current = [];
          if (restoreCardPosition) {
            cardEl.style.position = prevCardPosition;
          }
          if (lockHeldRef.current) {
            lockHeldRef.current = false;
            releaseAnimationLock();
          }
        };
        ghostAnim.onfinish = finishCollapse;
        ghostAnim.oncancel = finishCollapse;
      }
    }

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
