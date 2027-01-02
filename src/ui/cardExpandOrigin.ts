import {
  MOTION_KIT_TOKENS,
  acquireAnimationLock,
  getEffectiveAnimationMode,
  getExitEasing,
  getSpringEasing,
  markExitStarted,
  notifyDiagnosticAnimFinish,
  notifyDiagnosticAnimStart,
  releaseAnimationLock,
  scaleCardDuration,
  scaleMotionDuration,
} from './motion';

export interface CardExpandRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CardExpandOrigin {
  rect: CardExpandRect;
  borderRadius: number;
  itemId?: string;
  capturedAt: number;
}

const ORIGIN_TTL_MS = 900;
let pendingOrigin: CardExpandOrigin | null = null;

/**
 * Floating centered container & rounded-[28px] expanded card shell matching the
 * reference Today-card expansion over a dimmed backdrop on both mobile and desktop.
 */
export const HERO_CARD_POSITION_CLASS =
  'fixed inset-0 z-[200] h-[100dvh] w-full flex items-center justify-center p-2.5 sm:p-5 pt-[max(0.625rem,env(safe-area-inset-top,0px))] pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] overflow-hidden touch-none overscroll-none';

export const HERO_CARD_SHELL_CLASS =
  'relative z-10 w-full sm:max-w-lg h-[min(86dvh,760px)] max-h-[calc(var(--app-height,100dvh)-env(safe-area-inset-top,0px)-1.25rem)] sm:h-[min(88dvh,780px)] sm:max-h-[90dvh] min-h-0 bg-[#f6f8fc] dark:bg-[#0d0d11] text-zinc-900 dark:text-zinc-100 rounded-[28px] ring-1 ring-black/[0.08] dark:ring-white/[0.1] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.45)] flex flex-col overflow-hidden touch-auto';

const CARD_SELECTOR = [
  '[data-task-id]',
  '[data-habit-id]',
  '[data-bill-id]',
  '[data-goal-id]',
  '[data-med-id]',
  '[data-deeplink-id]',
  '[id^="bill-card-"]',
  '[data-m3-tonal-card]',
  '.ui-list-card',
].join(',');

export function findEnclosingCardElement(
  target: HTMLElement | null | undefined
): HTMLElement | null {
  if (!target) return null;
  const closest = target.closest(CARD_SELECTOR) as HTMLElement | null;
  return closest || target;
}

export function captureCardExpandOrigin(
  target: HTMLElement | null | undefined,
  itemId?: string
): CardExpandOrigin | null {
  if (!target || typeof target.getBoundingClientRect !== 'function') {
    pendingOrigin = null;
    return null;
  }
  const cardEl = findEnclosingCardElement(target);
  if (!cardEl || typeof cardEl.getBoundingClientRect !== 'function') {
    pendingOrigin = null;
    return null;
  }
  const rect = cardEl.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    pendingOrigin = null;
    return null;
  }

  let borderRadius = 22;
  try {
    const computed = window.getComputedStyle(cardEl);
    const parsed = Number.parseFloat(computed.borderTopLeftRadius || computed.borderRadius || '22');
    if (Number.isFinite(parsed) && parsed >= 0) {
      borderRadius = parsed;
    }
  } catch {
    // Default 22px radius
  }

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  pendingOrigin = {
    rect: {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    },
    borderRadius,
    itemId,
    capturedAt: now,
  };
  return pendingOrigin;
}

export function peekCardExpandOrigin(expectedId?: string): CardExpandOrigin | null {
  if (!pendingOrigin) return null;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - pendingOrigin.capturedAt > ORIGIN_TTL_MS) {
    pendingOrigin = null;
    return null;
  }
  if (expectedId && pendingOrigin.itemId && pendingOrigin.itemId !== expectedId) {
    return null;
  }
  return pendingOrigin;
}

export function consumeCardExpandOrigin(expectedId?: string): CardExpandOrigin | null {
  const origin = peekCardExpandOrigin(expectedId);
  if (origin) {
    pendingOrigin = null;
  }
  return origin;
}

export function clearCardExpandOrigin(): void {
  pendingOrigin = null;
}

interface HeroFlipPair {
  collapsedFrame: Keyframe;
  expandedFrame: Keyframe;
}

function computeHeroFlipFrames(
  cardEl: HTMLElement,
  origin: CardExpandOrigin | null
): HeroFlipPair {
  const expandedFrame: Keyframe = {
    transform: 'translate3d(0px, 0px, 0) scale(1)',
    clipPath: 'inset(0px 0px 0px 0px round 28px)',
    opacity: 1,
  };

  if (
    !origin ||
    origin.rect.width <= 0 ||
    origin.rect.height <= 0 ||
    typeof cardEl.getBoundingClientRect !== 'function'
  ) {
    return {
      collapsedFrame: {
        transform: 'translate3d(0px, 14px, 0) scale(0.92)',
        clipPath: 'inset(0px 0px 0px 0px round 28px)',
        opacity: 0.05,
      },
      expandedFrame,
    };
  }

  const targetRect = cardEl.getBoundingClientRect();
  if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
    return {
      collapsedFrame: {
        transform: 'translate3d(0px, 14px, 0) scale(0.92)',
        clipPath: 'inset(0px 0px 0px 0px round 28px)',
        opacity: 0.05,
      },
      expandedFrame,
    };
  }

  // Uniform scale matches width cleanly; vertical crop uses clipPath inset so inner text never squashes
  const rawScale = origin.rect.width / Math.max(1, targetRect.width);
  const uScale = Math.max(0.54, Math.min(0.96, rawScale));
  const scaledHeight = targetRect.height * uScale;
  const clipBottomPx = Math.max(0, Math.round(targetRect.height - origin.rect.height / uScale));
  const scaledRadius = Math.max(12, Math.min(36, Math.round(origin.borderRadius / uScale)));

  const sourceCenterX = origin.rect.left + origin.rect.width / 2;
  const targetCenterX = targetRect.left + targetRect.width / 2;
  const dx = sourceCenterX - targetCenterX;

  const targetCenterY = targetRect.top + targetRect.height / 2;
  const scaledTopY = targetCenterY - scaledHeight / 2;
  const dy = origin.rect.top - scaledTopY;

  return {
    collapsedFrame: {
      transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${uScale.toFixed(4)})`,
      clipPath: `inset(0px 0px ${clipBottomPx}px 0px round ${scaledRadius}px)`,
      opacity: 0.72,
    },
    expandedFrame,
  };
}

export interface HeroMotionHandle {
  cancel: () => void;
}

export function runHeroCardEnter(
  cardEl: HTMLElement | null,
  scrimEl: HTMLElement | null,
  origin: CardExpandOrigin | null,
  path = 'card:hero-expand'
): HeroMotionHandle {
  const mode = getEffectiveAnimationMode();
  if (!cardEl || mode === 'off' || typeof cardEl.animate !== 'function') {
    if (cardEl) {
      cardEl.style.opacity = '1';
      cardEl.style.transform = '';
      cardEl.style.clipPath = '';
    }
    if (scrimEl) {
      scrimEl.style.opacity = '1';
    }
    return { cancel: () => {} };
  }

  const isReduced = mode === 'reduced';
  const duration = isReduced
    ? scaleMotionDuration(MOTION_KIT_TOKENS.reducedFade, 'enter')
    : scaleCardDuration(MOTION_KIT_TOKENS.cardExpand);
  const easing = isReduced ? getExitEasing() : getSpringEasing('card');

  const { collapsedFrame, expandedFrame } = computeHeroFlipFrames(cardEl, origin);
  const cardFrames: Keyframe[] = isReduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [collapsedFrame, expandedFrame];

  const prevWillChange = cardEl.style.willChange;
  cardEl.style.willChange = isReduced ? 'opacity' : 'transform, opacity, clip-path';

  acquireAnimationLock();
  let cardAnim: Animation | null = null;
  let scrimAnim: Animation | null = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cardEl.style.willChange = prevWillChange;
    releaseAnimationLock();
  };

  try {
    cardAnim = cardEl.animate(cardFrames, {
      duration,
      easing,
      fill: 'both',
    });
    const diagId = notifyDiagnosticAnimStart(
      path,
      'open',
      cardEl,
      cardAnim,
      duration,
      duration,
      easing,
      'normal'
    );
    const finishAll = () => {
      try {
        cardAnim?.commitStyles?.();
      } catch {
        // Ignore commitStyles errors in non-visual DOMs
      }
      try {
        cardAnim?.cancel();
      } catch {}
      cardEl.style.opacity = '1';
      cardEl.style.transform = '';
      cardEl.style.clipPath = '';
      notifyDiagnosticAnimFinish(diagId, cardEl, false);
      cleanup();
    };
    cardAnim.onfinish = finishAll;
    cardAnim.oncancel = cleanup;
    Promise.resolve(cardAnim.finished).catch(() => {});

    if (scrimEl && typeof scrimEl.animate === 'function') {
      scrimAnim = scrimEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: Math.max(180, Math.round(duration * 0.78)),
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both',
      });
      scrimAnim.onfinish = () => {
        try {
          scrimAnim?.cancel();
        } catch {}
        if (scrimEl) scrimEl.style.opacity = '1';
      };
      Promise.resolve(scrimAnim.finished).catch(() => {});
    }
  } catch {
    cleanup();
  }

  return {
    cancel: () => {
      try {
        cardAnim?.cancel();
      } catch {}
      try {
        scrimAnim?.cancel();
      } catch {}
      cleanup();
    },
  };
}

export function runHeroCardExit(
  cardEl: HTMLElement | null,
  scrimEl: HTMLElement | null,
  origin: CardExpandOrigin | null,
  onDone: () => void,
  path = 'card:hero-collapse'
): HeroMotionHandle {
  markExitStarted(cardEl);
  markExitStarted(scrimEl);

  const mode = getEffectiveAnimationMode();
  if (!cardEl || mode === 'off' || typeof cardEl.animate !== 'function') {
    onDone();
    return { cancel: () => {} };
  }

  const isReduced = mode === 'reduced';
  const duration = isReduced
    ? scaleMotionDuration(MOTION_KIT_TOKENS.reducedFade, 'exit')
    : scaleCardDuration(MOTION_KIT_TOKENS.cardCollapse);
  const easing = getExitEasing();

  const { collapsedFrame, expandedFrame } = computeHeroFlipFrames(cardEl, origin);
  const cardFrames: Keyframe[] = isReduced
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [expandedFrame, collapsedFrame];

  const prevWillChange = cardEl.style.willChange;
  cardEl.style.willChange = isReduced ? 'opacity' : 'transform, opacity, clip-path';

  acquireAnimationLock();
  let cardAnim: Animation | null = null;
  let scrimAnim: Animation | null = null;
  let finished = false;
  let fallbackTimer: number | null = null;

  const finishOnce = (wasCancelled = false) => {
    if (finished) return;
    finished = true;
    if (fallbackTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    cardEl.style.willChange = prevWillChange;
    releaseAnimationLock();
    if (!wasCancelled) {
      onDone();
    }
  };

  try {
    cardAnim = cardEl.animate(cardFrames, {
      duration,
      easing,
      fill: 'forwards',
    });
    const diagId = notifyDiagnosticAnimStart(
      path,
      'close',
      cardEl,
      cardAnim,
      duration,
      duration,
      easing,
      'reverse'
    );
    cardAnim.onfinish = () => {
      notifyDiagnosticAnimFinish(diagId, cardEl, true);
      finishOnce(false);
    };
    cardAnim.oncancel = () => {
      notifyDiagnosticAnimFinish(diagId, cardEl, true);
      finishOnce(true);
    };
    Promise.resolve(cardAnim.finished).catch(() => {});

    if (scrimEl && typeof scrimEl.animate === 'function') {
      scrimAnim = scrimEl.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration,
        easing,
        fill: 'forwards',
      });
      Promise.resolve(scrimAnim.finished).catch(() => {});
    }

    if (typeof window !== 'undefined') {
      fallbackTimer = window.setTimeout(() => {
        notifyDiagnosticAnimFinish(diagId, cardEl, true);
        finishOnce(false);
      }, duration + 80);
    }
  } catch {
    finishOnce(false);
  }

  return {
    cancel: () => {
      try {
        cardAnim?.cancel();
      } catch {}
      try {
        scrimAnim?.cancel();
      } catch {}
      finishOnce(true);
    },
  };
}
