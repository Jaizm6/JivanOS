import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { useVisualEffects } from '../../utils/visualEffects';
import { haptics } from '../../utils/haptics';
import { useMotionProfile } from '../../utils/motion';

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

function getCollapseAnchorElement(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const prev = root.previousElementSibling;
  if (prev instanceof HTMLElement) return prev;
  return root;
}

/**
 * ============================================================================
 * 1. SMOOTH COLLAPSE (BOTTOM-EDGE COLLAPSE + SCROLL-ANCHORED STABILITY)
 * ============================================================================
 * Uses native CSS Grid 0fr <-> 1fr interpolation (zero height:'auto' layout
 * thrashing) anchored strictly at the top edge:
 * - No negative translateY pull on close (shrinks cleanly bottom-edge upward)
 * - Disables browser CSS scroll-anchoring inside the collapsible wrapper
 * - Compensates scrollTop if closing ever shifts the toggle relative to viewport
 * - Mounts content synchronously on open so expanding starts cleanly on frame 1
 */
interface SmoothCollapseProps {
  isOpen: boolean;
  children: React.ReactNode;
  className?: string;
  innerClassName?: string;
  onClick?: (e: React.MouseEvent) => void;
  eager?: boolean;
}

export const SmoothCollapse: React.FC<SmoothCollapseProps> = ({
  isOpen,
  children,
  className = '',
  innerClassName = '',
  onClick,
  eager = false,
}) => {
  const { part2SpringPhysics } = useVisualEffects();
  const { reducedMotion, perfLite } = useMotionProfile();
  const [hasMounted, setHasMounted] = useState(isOpen || eager);
  const [isSettledOpen, setIsSettledOpen] = useState(isOpen);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const prevIsOpenRef = useRef<boolean>(isOpen);
  const hasMountedOnceRef = useRef<boolean>(false);
  const lastAnchorTopRef = useRef<number | null>(null);
  const compensationRafRef = useRef<number | null>(null);

  const settleDelayMs = reducedMotion ? 100 : perfLite ? 150 : part2SpringPhysics ? 220 : 160;
  const shouldRenderChildren = isOpen || hasMounted || eager;

  // Track the toggle/header viewport Y while open so closing never shifts it off-screen.
  // Skip all DOM/style reads when collapsed and not transitioning from open -> closed.
  useLayoutEffect(() => {
    const cancelCompensation = () => {
      if (compensationRafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(compensationRafRef.current);
        compensationRafRef.current = null;
      }
    };

    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (!isOpen && !wasOpen) {
      return cancelCompensation;
    }

    const root = rootRef.current;
    const anchor = getCollapseAnchorElement(root);
    if (!scrollerRef.current && root) {
      scrollerRef.current = findScrollableAncestor(root);
    }
    const scroller = scrollerRef.current;

    if (isOpen) {
      cancelCompensation();
      if (anchor && typeof anchor.getBoundingClientRect === 'function') {
        lastAnchorTopRef.current = anchor.getBoundingClientRect().top;
      }
      if (!scroller) return undefined;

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

    // Transitioning open -> closed: pin toggle element at its pre-close viewport Y
    if (wasOpen && !isOpen && scroller && anchor && typeof anchor.getBoundingClientRect === 'function') {
      const savedTop = lastAnchorTopRef.current;
      if (savedTop !== null) {
        const applyCompensation = () => {
          const currentTop = anchor.getBoundingClientRect().top;
          const delta = currentTop - savedTop;
          if (Math.abs(delta) > 0.5) {
            const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            const nextScrollTop = Math.min(maxScroll, Math.max(0, scroller.scrollTop + delta));
            scroller.scrollTop = nextScrollTop;
          }
        };

        applyCompensation();

        // Keep the toggle pinned across the collapse transition frames unless the user scrolls manually
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const stopOnUserInput = () => {
            cancelCompensation();
          };
          scroller.addEventListener('wheel', stopOnUserInput, { passive: true, once: true });
          scroller.addEventListener('touchmove', stopOnUserInput, { passive: true, once: true });

          const step = () => {
            applyCompensation();
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (now - startTime < settleDelayMs + 40) {
              compensationRafRef.current = window.requestAnimationFrame(step);
            } else {
              compensationRafRef.current = null;
              scroller.removeEventListener('wheel', stopOnUserInput);
              scroller.removeEventListener('touchmove', stopOnUserInput);
            }
          };
          compensationRafRef.current = window.requestAnimationFrame(step);

          return () => {
            cancelCompensation();
            scroller.removeEventListener('wheel', stopOnUserInput);
            scroller.removeEventListener('touchmove', stopOnUserInput);
          };
        }
      }
    }

    return cancelCompensation;
  }, [isOpen, settleDelayMs]);

  useEffect(() => {
    if (isOpen) {
      if (!hasMounted) setHasMounted(true);
      const settleTimer = window.setTimeout(
        () => setIsSettledOpen(true),
        settleDelayMs
      );
      return () => window.clearTimeout(settleTimer);
    }

    setIsSettledOpen(false);
    if (!eager && hasMounted) {
      const unmountTimer = window.setTimeout(
        () => setHasMounted(false),
        settleDelayMs
      );
      return () => window.clearTimeout(unmountTimer);
    }
    return undefined;
  }, [isOpen, eager, hasMounted, settleDelayMs]);

  useEffect(() => {
    if (!hasMountedOnceRef.current) {
      hasMountedOnceRef.current = true;
      return undefined;
    }
    setIsTransitioning(true);
    const transitionTimer = window.setTimeout(
      () => setIsTransitioning(false),
      settleDelayMs + 20
    );
    return () => window.clearTimeout(transitionTimer);
  }, [isOpen, settleDelayMs]);

  const rowTransitionClass = reducedMotion
    ? 'transition-opacity duration-[100ms] ease-linear'
    : perfLite
    ? 'transition-[grid-template-rows,opacity] duration-[150ms] ease-out'
    : part2SpringPhysics
    ? 'transition-[grid-template-rows,opacity] duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
    : 'transition-[grid-template-rows,opacity] duration-[160ms] ease-out';

  const willChangeClass = isTransitioning
    ? reducedMotion
      ? 'will-change-[opacity]'
      : 'will-change-[grid-template-rows,opacity]'
    : '';

  return (
    <div
      ref={rootRef}
      data-smooth-collapse="true"
      onClick={onClick}
      aria-hidden={!isOpen}
      className={`grid grid-cols-[minmax(0,1fr)] w-full min-w-0 overflow-anchor-none ${rowTransitionClass} ${willChangeClass} ${
        isOpen
          ? 'grid-rows-[1fr] opacity-100'
          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
      } ${className}`}
    >
      <div
        className={`${
          isSettledOpen && isOpen ? 'overflow-visible' : 'overflow-hidden'
        } min-h-0 min-w-0 w-full self-start translate-y-0 overflow-anchor-none ${innerClassName}`}
      >
        {shouldRenderChildren ? children : null}
      </div>
    </div>
  );
};

/**
 * Lightweight reactive media-query hook for Desktop (>=768px) 2-column Material 3 Expressive layouts
 * with zero duplicate DOM nodes.
 */
export function useIsDesktopMd(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

/**
 * Packs items or tag groups into 2 balanced independent vertical columns for desktop
 * Material 3 Expressive stacks (avoids row-stretching gaps when one card/section is taller).
 */
export function distributeIntoTwoColumns<T>(
  items: T[],
  getWeight?: (item: T) => number
): [T[], T[]] {
  const left: T[] = [];
  const right: T[] = [];
  if (!getWeight) {
    items.forEach((item, idx) => {
      if (idx % 2 === 0) left.push(item);
      else right.push(item);
    });
    return [left, right];
  }
  let leftWeight = 0;
  let rightWeight = 0;
  items.forEach(item => {
    const w = Math.max(1, getWeight(item));
    if (leftWeight <= rightWeight) {
      left.push(item);
      leftWeight += w;
    } else {
      right.push(item);
      rightWeight += w;
    }
  });
  return [left, right];
}

/**
 * ============================================================================
 * 2. OFFICIAL MATERIAL 3 EXPRESSIVE SHAPES (https://m3.material.io/)
 * ============================================================================
 * Canonical Material 3 Expressive (m3.material.io) shape library, corner scale,
 * tonal container roles, and spatial spring physics:
 * - Shapes: Circle, Squircle (Square), Cookie (9-sided & 12-sided), Flower,
 *   Sunny/Scallop, Clover4Leaf, Arch, Pill.
 * - Radii tokens: Extra Small (4px), Small (8px), Medium (12px),
 *   Large Expressive (20px), Extra Large (28px–32px), Full (9999px).
 * - Motion: Spatial spring cubic-bezier(0.34, 1.56, 0.64, 1) for shape/container
 *   transitions; Effects curve cubic-bezier(0.2, 0, 0, 1) for color/opacity.
 */
export type M3SettingsIconShape =
  | 'flower'
  | 'sunny'
  | 'verySunny'
  | 'clover8Leaf'
  | 'softBurst'
  | 'cookie6'
  | 'cookie7'
  | 'cookie9'
  | 'cookie12'
  | 'pixelCircle';

export type M3ExpressiveShapeMode = 'mixed' | M3SettingsIconShape;

export type PetalExpressiveShape =
  | M3SettingsIconShape
  | 'circle'   // Legacy M3 Circle (non-settings components)
  | 'squircle' // Fallback Rounded Square / Squircle when expressive shapes are off
  | 'scallop'  // Legacy alias -> maps to Sunny
  | 'clover'   // Legacy alias -> maps to Clover8Leaf
  | 'arch'     // Legacy M3 Arch (non-settings components)
  | 'pill';    // Legacy M3 Pill (non-settings components)

export interface M3SettingsShapeOption {
  id: M3SettingsIconShape;
  label: string;
  shortLabel: string;
}

export const M3_SETTINGS_SHAPE_OPTIONS: M3SettingsShapeOption[] = [
  { id: 'flower', label: 'Flower', shortLabel: 'Flower' },
  { id: 'sunny', label: 'Sunny', shortLabel: 'Sunny' },
  { id: 'verySunny', label: 'Very Sunny', shortLabel: 'Very Sunny' },
  { id: 'clover8Leaf', label: 'Clover 8-Leaf', shortLabel: 'Clover 8' },
  { id: 'softBurst', label: 'Soft Burst', shortLabel: 'Soft Burst' },
  { id: 'cookie6', label: 'Cookie 6-Sided', shortLabel: 'Cookie 6' },
  { id: 'cookie7', label: 'Cookie 7-Sided', shortLabel: 'Cookie 7' },
  { id: 'cookie9', label: 'Cookie 9-Sided', shortLabel: 'Cookie 9' },
  { id: 'cookie12', label: 'Cookie 12-Sided', shortLabel: 'Cookie 12' },
  { id: 'pixelCircle', label: 'Pixel Circle', shortLabel: 'Pixel' },
];

export const M3_EXPRESSIVE_ICON_SHAPES: M3SettingsIconShape[] =
  M3_SETTINGS_SHAPE_OPTIONS.map((opt) => opt.id);

/**
 * Generates an SVG path equivalent to Jetpack Compose's
 * `RoundedPolygon.star(...)` used by `MaterialShapes` on m3.material.io,
 * mathematically normalized so every shape renders at the exact same outer
 * diameter (`targetRadius * 2`) inside the 100x100 viewBox with balanced optical centering.
 */
function buildNormalizedRoundedStarPath(
  numLobes: number,
  innerRatio: number,
  outerRounding: number = 0.46,
  innerRounding: number = 0.36,
  rotationOffsetRad: number = -Math.PI / 2,
  targetRadius: number = 46.5,
  cx: number = 50,
  cy: number = 50
): string {
  const totalVerts = numLobes * 2;
  const rawPts: { x: number; y: number; isOuter: boolean }[] = [];

  for (let i = 0; i < totalVerts; i++) {
    const theta = rotationOffsetRad + (i * Math.PI) / numLobes;
    const isOuter = i % 2 === 0;
    const r = isOuter ? 1 : innerRatio;
    rawPts.push({
      x: r * Math.cos(theta),
      y: r * Math.sin(theta),
      isOuter,
    });
  }

  const segs: { ex: number; ey: number; cx: number; cy: number; xx: number; xy: number }[] = [];
  let maxRenderedR = 0;

  for (let i = 0; i < totalVerts; i++) {
    const prev = rawPts[(i - 1 + totalVerts) % totalVerts];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % totalVerts];
    const cut = curr.isOuter ? outerRounding : innerRounding;

    const ex = curr.x + (prev.x - curr.x) * cut;
    const ey = curr.y + (prev.y - curr.y) * cut;
    const xx = curr.x + (next.x - curr.x) * cut;
    const xy = curr.y + (next.y - curr.y) * cut;
    segs.push({ ex, ey, cx: curr.x, cy: curr.y, xx, xy });

    for (let s = 0; s <= 16; s++) {
      const t = s / 16;
      const mt = 1 - t;
      const bx = mt * mt * ex + 2 * mt * t * curr.x + t * t * xx;
      const by = mt * mt * ey + 2 * mt * t * curr.y + t * t * xy;
      const dist = Math.hypot(bx, by);
      if (dist > maxRenderedR) maxRenderedR = dist;
    }
  }

  const scale = targetRadius / (maxRenderedR || 1);

  // Compute rendered vertical/horizontal bounds so odd-sided shapes (Cookie7, Cookie9)
  // sit optically centered in the 100x100 frame without looking shifted.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const seg of segs) {
    for (let s = 0; s <= 12; s++) {
      const t = s / 12;
      const mt = 1 - t;
      const bx = scale * (mt * mt * seg.ex + 2 * mt * t * seg.cx + t * t * seg.xx);
      const by = scale * (mt * mt * seg.ey + 2 * mt * t * seg.cy + t * t * seg.xy);
      if (bx < minX) minX = bx;
      if (bx > maxX) maxX = bx;
      if (by < minY) minY = by;
      if (by > maxY) maxY = by;
    }
  }
  const offsetX = cx - (minX + maxX) / 2;
  const offsetY = cy - (minY + maxY) / 2;

  const commands: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const ex = offsetX + scale * seg.ex;
    const ey = offsetY + scale * seg.ey;
    const ctrlX = offsetX + scale * seg.cx;
    const ctrlY = offsetY + scale * seg.cy;
    const xx = offsetX + scale * seg.xx;
    const xy = offsetY + scale * seg.xy;

    if (i === 0) {
      commands.push(`M ${ex.toFixed(2)} ${ey.toFixed(2)}`);
    } else {
      commands.push(`L ${ex.toFixed(2)} ${ey.toFixed(2)}`);
    }
    commands.push(`Q ${ctrlX.toFixed(2)} ${ctrlY.toFixed(2)} ${xx.toFixed(2)} ${xy.toFixed(2)}`);
  }
  commands.push('Z');
  return commands.join(' ');
}

/**
 * Generates Material 3 Expressive `PixelCircle` (12x12 symmetric stepped grid)
 * scaled cleanly into the exact same visual footprint as the normalized M3 star shapes.
 */
function buildPixelCirclePath(minCoord: number = 5, maxCoord: number = 95): string {
  const step = (maxCoord - minCoord) / 12;
  const gridVerts: [number, number][] = [
    [4, 0], [8, 0],
    [8, 1], [10, 1],
    [10, 2], [11, 2],
    [11, 4], [12, 4],
    [12, 8], [11, 8],
    [11, 10], [10, 10],
    [10, 11], [8, 11],
    [8, 12], [4, 12],
    [4, 11], [2, 11],
    [2, 10], [1, 10],
    [1, 8], [0, 8],
    [0, 4], [1, 4],
    [1, 2], [2, 2],
    [2, 1], [4, 1],
  ];
  return (
    gridVerts
      .map(([gx, gy], idx) => {
        const x = (minCoord + gx * step).toFixed(2);
        const y = (minCoord + gy * step).toFixed(2);
        return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ') + ' Z'
  );
}

// All 10 canonical Material 3 Expressive Settings Shapes — normalized to identical size
const FLOWER_PATH = buildNormalizedRoundedStarPath(8, 0.70, 0.48, 0.26, -Math.PI / 2, 46.5);
const SUNNY_PATH = buildNormalizedRoundedStarPath(8, 0.80, 0.22, 0.16, -Math.PI / 2, 46.5);
const VERY_SUNNY_PATH = buildNormalizedRoundedStarPath(8, 0.68, 0.16, 0.12, -Math.PI / 2, 46.5);
const CLOVER_8_LEAF_PATH = buildNormalizedRoundedStarPath(8, 0.65, 0.50, 0.03, -Math.PI / 2, 46.5);
const SOFT_BURST_PATH = buildNormalizedRoundedStarPath(10, 0.72, 0.28, 0.28, -Math.PI / 2, 46.5);
const COOKIE_6_PATH = buildNormalizedRoundedStarPath(6, 0.78, 0.48, 0.46, -Math.PI / 2, 46.5);
const COOKIE_7_PATH = buildNormalizedRoundedStarPath(7, 0.79, 0.48, 0.46, -Math.PI / 2, 46.5);
const COOKIE_9_PATH = buildNormalizedRoundedStarPath(9, 0.81, 0.48, 0.46, -Math.PI / 2, 46.5);
const COOKIE_12_PATH = buildNormalizedRoundedStarPath(12, 0.83, 0.48, 0.46, -Math.PI / 2, 46.5);
const PIXEL_CIRCLE_PATH = buildPixelCirclePath(5, 95);

export function getHabitExpressiveShape(
  habitIdOrKey: string,
  index?: number
): M3SettingsIconShape {
  if (typeof index === 'number' && index >= 0) {
    return M3_EXPRESSIVE_ICON_SHAPES[index % M3_EXPRESSIVE_ICON_SHAPES.length];
  }
  let hash = 0;
  for (let i = 0; i < habitIdOrKey.length; i++) {
    hash = habitIdOrKey.charCodeAt(i) + ((hash << 5) - hash);
  }
  return M3_EXPRESSIVE_ICON_SHAPES[Math.abs(hash) % M3_EXPRESSIVE_ICON_SHAPES.length];
}

export function getPetalShapeSvgPath(shape: PetalExpressiveShape): string {
  switch (shape) {
    case 'flower':
      return FLOWER_PATH;
    case 'sunny':
    case 'scallop':
      return SUNNY_PATH;
    case 'verySunny':
      return VERY_SUNNY_PATH;
    case 'clover8Leaf':
    case 'clover':
      return CLOVER_8_LEAF_PATH;
    case 'softBurst':
      return SOFT_BURST_PATH;
    case 'cookie6':
      return COOKIE_6_PATH;
    case 'cookie7':
      return COOKIE_7_PATH;
    case 'cookie9':
      return COOKIE_9_PATH;
    case 'cookie12':
      return COOKIE_12_PATH;
    case 'pixelCircle':
      return PIXEL_CIRCLE_PATH;
    case 'circle':
      return 'M 50 3.5 A 46.5 46.5 0 1 0 50 96.5 A 46.5 46.5 0 1 0 50 3.5 Z';
    case 'arch':
      return 'M 10 50 A 40 40 0 0 1 90 50 L 90 84 Q 90 92 82 92 L 18 92 Q 10 92 10 84 Z';
    case 'pill':
      return 'M 22 14 L 78 14 A 36 36 0 0 1 78 86 L 22 86 A 36 36 0 0 1 22 14 Z';
    case 'squircle':
    default:
      return 'M 50 4 C 83.5 4 96 16.5 96 50 C 96 83.5 83.5 96 50 96 C 16.5 96 4 83.5 4 50 C 4 16.5 16.5 4 50 4 Z';
  }
}

/**
 * Material 3 Expressive Gear Icon (m3.material.io Sunny/Cookie12 container)
 */
export const MaterialGearIcon: React.FC<{
  className?: string;
  spinning?: boolean;
}> = ({ className = 'w-4 h-4', spinning = false }) => {
  const gearOuterPath = buildNormalizedRoundedStarPath(8, 0.74, 0.42, 0.32, -Math.PI / 2, 43.5);
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} ${spinning ? 'animate-spin' : ''}`}
    >
      <path
        d={gearOuterPath}
        stroke="currentColor"
        strokeWidth="8.5"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <circle
        cx="50"
        cy="50"
        r="15"
        stroke="currentColor"
        strokeWidth="8.5"
        fill="none"
      />
    </svg>
  );
};

/**
 * PetalShapeBadge: Material 3 Expressive Shape Container (m3.material.io)
 * Supports Circle, Squircle, Cookie9, Cookie12, Flower, Scallop, Clover, Arch & Pill
 * with tonal container fill and M3 Expressive spatial spring hover physics.
 */
interface PetalShapeBadgeProps {
  shape?: PetalExpressiveShape;
  children: React.ReactNode;
  fillClass?: string;
  strokeClass?: string;
  fillColor?: string;
  strokeColor?: string;
  sizeClass?: string;
  className?: string;
}

export const PetalShapeBadge: React.FC<PetalShapeBadgeProps> = ({
  shape = 'cookie12',
  children,
  fillClass = 'text-indigo-100 dark:text-indigo-950/80',
  strokeClass = 'text-indigo-300/60 dark:text-indigo-800/60',
  fillColor,
  strokeColor,
  sizeClass = 'w-10 h-10',
  className = '',
}) => {
  const [expressiveEnabled, setExpressiveEnabled] = useState<boolean>(() =>
    getSavedExpressiveShapes()
  );

  useEffect(() => {
    const handleShapeToggle = (e: Event) => {
      const customEv = e as CustomEvent<boolean>;
      if (typeof customEv.detail === 'boolean') {
        setExpressiveEnabled(customEv.detail);
      } else {
        setExpressiveEnabled(getSavedExpressiveShapes());
      }
    };
    window.addEventListener('jivanos-expressive-shapes-change', handleShapeToggle);
    return () => window.removeEventListener('jivanos-expressive-shapes-change', handleShapeToggle);
  }, []);

  const effectiveShape: PetalExpressiveShape = expressiveEnabled ? shape : 'squircle';
  const pathData = getPetalShapeSvgPath(effectiveShape);

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 select-none ${sizeClass} ${className}`}>
      <svg
        viewBox="0 0 100 100"
        className="
          absolute inset-0 w-full h-full pointer-events-none
          transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]
          group-hover:rotate-6 group-hover:scale-105
        "
      >
        <path
          d={pathData}
          className={fillColor ? undefined : `fill-current ${fillClass}`}
          style={fillColor ? { fill: fillColor } : undefined}
        />
        <path
          d={pathData}
          fill="none"
          strokeWidth="2.2"
          className={strokeColor ? undefined : `stroke-current ${strokeClass}`}
          style={strokeColor ? { stroke: strokeColor } : undefined}
        />
      </svg>
      <div className="relative z-10 flex items-center justify-center">
        {children}
      </div>
    </div>
  );
};

/**
 * ============================================================================
 * 3. PETAL GROUPED CONTAINMENT CARDS (PetalContainment.kt)
 * ============================================================================
 * Connected Material 3 card geometry:
 * - SINGLE: 24px all corners
 * - TOP:    24px top corners, 6px bottom corners
 * - MIDDLE: 6px all corners
 * - BOTTOM: 6px top corners, 24px bottom corners
 * Separated by a crisp 3px vertical gap (space-y-[3px]).
 */
export type PetalGroupPosition = 'SINGLE' | 'TOP' | 'MIDDLE' | 'BOTTOM';

export function getPetalPosition(index: number, count: number): PetalGroupPosition {
  if (count <= 1) return 'SINGLE';
  if (index === 0) return 'TOP';
  if (index === count - 1) return 'BOTTOM';
  return 'MIDDLE';
}

export function getPetalGroupRadiusClass(index: number, count: number, compact: boolean = true): string {
  const pos = getPetalPosition(index, count);
  if (compact) {
    switch (pos) {
      case 'SINGLE':
        return 'rounded-[20px]';
      case 'TOP':
        return 'rounded-t-[20px] rounded-b-[5px]';
      case 'BOTTOM':
        return 'rounded-t-[5px] rounded-b-[20px]';
      case 'MIDDLE':
      default:
        return 'rounded-[5px]';
    }
  }
  switch (pos) {
    case 'SINGLE':
      return 'rounded-[24px]';
    case 'TOP':
      return 'rounded-t-[24px] rounded-b-[6px]';
    case 'BOTTOM':
      return 'rounded-t-[6px] rounded-b-[24px]';
    case 'MIDDLE':
    default:
      return 'rounded-[6px]';
  }
}

/**
 * ============================================================================
 * 4. PETAL MATERIAL YOU 4-QUADRANT COLOR SWATCHES & COLOR STYLES
 * ============================================================================
 * Ported from Petal v4.4 AppearanceSettingsScreen.kt & ColorStyles.kt
 */
export interface PetalPaletteOption {
  id: string;
  name: string;
  accentTone?: 'indigo' | 'emerald' | 'violet' | 'rose' | 'amber' | 'cyan';
  paletteMode?: 'colorful' | 'mono_accent';
  primary: string;
  secondaryContainer: string;
  tertiaryContainer: string;
  surface: string;
}

export const PETAL_PALETTE_OPTIONS: PetalPaletteOption[] = [
  {
    id: 'indigo',
    name: 'Indigo Pulse',
    accentTone: 'indigo',
    paletteMode: 'colorful',
    primary: '#4f46e5',
    secondaryContainer: '#c7d2fe',
    tertiaryContainer: '#818cf8',
    surface: '#eef2ff',
  },
  {
    id: 'emerald',
    name: 'Emerald Forest',
    accentTone: 'emerald',
    paletteMode: 'colorful',
    primary: '#059669',
    secondaryContainer: '#a7f3d0',
    tertiaryContainer: '#34d399',
    surface: '#ecfdf5',
  },
  {
    id: 'violet',
    name: 'Violet Nebula',
    accentTone: 'violet',
    paletteMode: 'colorful',
    primary: '#7c3aed',
    secondaryContainer: '#ddd6fe',
    tertiaryContainer: '#a78bfa',
    surface: '#f5f3ff',
  },
  {
    id: 'rose',
    name: 'Rose Blossom',
    accentTone: 'rose',
    paletteMode: 'colorful',
    primary: '#e11d48',
    secondaryContainer: '#fecdd3',
    tertiaryContainer: '#fb7185',
    surface: '#fff1f2',
  },
  {
    id: 'amber',
    name: 'Amber Solar',
    accentTone: 'amber',
    paletteMode: 'colorful',
    primary: '#d97706',
    secondaryContainer: '#fde68a',
    tertiaryContainer: '#fbbf24',
    surface: '#fffbeb',
  },
  {
    id: 'cyan',
    name: 'Ocean Cyan',
    accentTone: 'cyan',
    paletteMode: 'colorful',
    primary: '#0284c7',
    secondaryContainer: '#bae6fd',
    tertiaryContainer: '#38bdf8',
    surface: '#f0f9ff',
  },
  {
    id: 'mono_accent',
    name: 'Mono + Multicolor',
    paletteMode: 'mono_accent',
    primary: '#18181b',
    secondaryContainer: '#6366f1',
    tertiaryContainer: '#10b981',
    surface: '#e4e4e7',
  },
];

export type PetalColorStyleId =
  | 'tonal_spot'
  | 'vibrant'
  | 'expressive'
  | 'fruit_salad'
  | 'neutral'
  | 'spritz';

export interface PetalColorStyleSpec {
  id: PetalColorStyleId;
  label: string;
  desc: string;
}

export const PETAL_COLOR_STYLES: PetalColorStyleSpec[] = [
  { id: 'tonal_spot', label: 'Tonal Spot', desc: 'Balanced default color harmony' },
  { id: 'vibrant', label: 'Vibrant', desc: 'Rich, high-chroma accents and lively containers' },
  { id: 'expressive', label: 'Expressive', desc: 'Bold tertiary shifts and playful contrast' },
  { id: 'fruit_salad', label: 'Fruit Salad', desc: 'Dual-tone energetic highlight harmony' },
  { id: 'neutral', label: 'Neutral', desc: 'Calm, low-saturation studio surfaces' },
  { id: 'spritz', label: 'Spritz', desc: 'Minimalist monochrome grayscale focus' },
];

const COLOR_STYLE_STORAGE_KEY = 'jivan_petal_color_style_v1';
const AMOLED_BLACK_STORAGE_KEY = 'jivan_petal_amoled_black_v1';
const EXPRESSIVE_SHAPES_STORAGE_KEY = 'jivan_petal_expressive_shapes_v1';
const EXPRESSIVE_SHAPE_MODE_STORAGE_KEY = 'jivan_petal_expressive_shape_mode_v1';

export function getSavedPetalColorStyle(): PetalColorStyleId {
  try {
    const saved = localStorage.getItem(COLOR_STYLE_STORAGE_KEY);
    if (
      saved === 'tonal_spot' ||
      saved === 'vibrant' ||
      saved === 'expressive' ||
      saved === 'fruit_salad' ||
      saved === 'neutral' ||
      saved === 'spritz'
    ) {
      return saved;
    }
    return 'tonal_spot';
  } catch {
    return 'tonal_spot';
  }
}

export function setSavedPetalColorStyle(style: PetalColorStyleId) {
  try {
    localStorage.setItem(COLOR_STYLE_STORAGE_KEY, style);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-color-style', style);
    }
    window.dispatchEvent(new CustomEvent('jivanos-petal-style-change', { detail: style }));
  } catch {}
}

export function getSavedAmoledBlack(): boolean {
  try {
    const val = localStorage.getItem(AMOLED_BLACK_STORAGE_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setSavedAmoledBlack(enabled: boolean) {
  try {
    localStorage.setItem(AMOLED_BLACK_STORAGE_KEY, String(enabled));
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-amoled', enabled ? 'true' : 'false');
    }
    window.dispatchEvent(new CustomEvent('jivanos-amoled-change', { detail: enabled }));
  } catch {}
}

export function getSavedExpressiveShapes(): boolean {
  try {
    const val = localStorage.getItem(EXPRESSIVE_SHAPES_STORAGE_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setSavedExpressiveShapes(enabled: boolean) {
  try {
    localStorage.setItem(EXPRESSIVE_SHAPES_STORAGE_KEY, String(enabled));
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-expressive-shapes', enabled ? 'true' : 'false');
    }
    window.dispatchEvent(new CustomEvent('jivanos-expressive-shapes-change', { detail: enabled }));
  } catch {}
}

export function getSavedExpressiveShapeMode(): M3ExpressiveShapeMode {
  try {
    const val = localStorage.getItem(EXPRESSIVE_SHAPE_MODE_STORAGE_KEY);
    if (val === 'mixed') return 'mixed';
    if (val && M3_EXPRESSIVE_ICON_SHAPES.includes(val as M3SettingsIconShape)) {
      return val as M3SettingsIconShape;
    }
    return 'mixed';
  } catch {
    return 'mixed';
  }
}

export function setSavedExpressiveShapeMode(mode: M3ExpressiveShapeMode) {
  try {
    localStorage.setItem(EXPRESSIVE_SHAPE_MODE_STORAGE_KEY, mode);
    window.dispatchEvent(new CustomEvent('jivanos-expressive-shape-mode-change', { detail: mode }));
  } catch {}
}

/**
 * PetalFourQuadrantSwatch: Material 3 Expressive 4-quadrant circular palette picker
 */
export const PetalFourQuadrantSwatch: React.FC<{
  option: PetalPaletteOption;
  selected: boolean;
  onSelect: () => void;
  size?: 'sm' | 'md';
}> = ({ option, selected, onSelect, size = 'md' }) => {
  const isSm = size === 'sm';
  return (
    <button
      type="button"
      onClick={onSelect}
      title={option.name}
      className={`group flex flex-col items-center gap-1.5 cursor-pointer select-none focus:outline-none ${
        isSm ? 'w-12' : 'w-15 sm:w-16'
      }`}
    >
      <div
        className={`relative rounded-2xl flex items-center justify-center transition-transform duration-[160ms] ${
          isSm ? 'w-11 h-11 p-1' : 'w-13 h-13 sm:w-14 sm:h-14 p-1.5'
        } ${
          selected
            ? 'bg-indigo-500/15 dark:bg-indigo-400/20 ring-2 ring-indigo-600 dark:ring-indigo-400 scale-105'
            : 'bg-slate-100/90 dark:bg-zinc-800/80 hover:bg-slate-200/80 dark:hover:bg-zinc-700/80 hover:scale-105'
        }`}
      >
        {/* 4-Quadrant Circle */}
        <div className="relative w-full h-full rounded-full overflow-hidden grid grid-cols-2 grid-rows-2 gap-[1.5px] bg-white/80 dark:bg-zinc-900/90 shadow-2xs">
          <div style={{ backgroundColor: option.primary }} />
          <div style={{ backgroundColor: option.secondaryContainer }} />
          <div style={{ backgroundColor: option.tertiaryContainer }} />
          <div style={{ backgroundColor: option.surface }} />
        </div>

        {/* Expressive Cookie/Gear Active Checkmark Overlay */}
        {selected && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none animate-nav-pill">
            <div className="w-6 h-6 relative flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full drop-shadow-xs">
                <path d={COOKIE_12_PATH} fill={option.primary} />
              </svg>
              <Check className="w-3.5 h-3.5 text-white stroke-[3] relative z-10" />
            </div>
          </div>
        )}
      </div>

      <span
        className={`text-[10px] leading-tight text-center truncate w-full transition-colors ${
          selected
            ? 'font-extrabold text-indigo-600 dark:text-indigo-400'
            : 'font-medium text-slate-600 dark:text-zinc-400'
        }`}
      >
        {option.name.split(' ')[0]}
      </span>
    </button>
  );
};

/**
 * ============================================================================
 * 5. COMPACT MATERIAL 4 / MATERIAL YOU CONTROLS (SWITCH, SEGMENTED, FILTER CHIP)
 * ============================================================================
 * Inspired by Seal, Read You, Lawnchair 14 & Android 16 Pixel Settings
 */
export const M3Switch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  id?: string;
}> = ({ checked, onChange, disabled = false, size = 'md', id }) => {
  const isSm = size === 'sm';
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) {
          haptics.select();
          onChange(!checked);
        }
      }}
      className={`relative inline-flex items-center rounded-full shrink-0 cursor-pointer select-none transition-colors duration-200 ease-[cubic-bezier(0.2,0,0,1)] ${
        isSm ? 'w-9 h-5' : 'w-11 h-6'
      } ${
        checked
          ? 'bg-indigo-600 border-2 border-indigo-600'
          : 'bg-slate-200 dark:bg-zinc-800 border-2 border-slate-400 dark:border-zinc-600'
      } ${disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
    >
      <span
        className={`rounded-full flex items-center justify-center transition-transform duration-[140ms] ease-[cubic-bezier(0.2,0,0,1)] ${
          isSm ? 'w-3.5 h-3.5' : 'w-4.5 h-4.5'
        } ${
          checked
            ? isSm
              ? 'translate-x-4 scale-100 bg-white text-indigo-700 shadow-2xs'
              : 'translate-x-5 scale-100 bg-white text-indigo-700 shadow-2xs'
            : isSm
            ? 'translate-x-0.5 scale-[0.72] bg-slate-500 dark:bg-zinc-400'
            : 'translate-x-0.5 scale-[0.78] bg-slate-500 dark:bg-zinc-400'
        }`}
      >
        {checked && <Check className={isSm ? 'w-2.5 h-2.5 stroke-[3.5]' : 'w-3 h-3 stroke-[3.5]'} />}
      </span>
    </button>
  );
};

export interface M3SegmentOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: number | string;
}

export function M3SegmentedGroup<T extends string>({
  options,
  value,
  onChange,
  showCheck = false,
  className = '',
}: {
  options: M3SegmentOption<T>[];
  value: T;
  onChange: (val: T) => void;
  showCheck?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex items-center gap-[2px] p-0.5 rounded-full bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 ${className}`}
    >
      {options.map((opt, idx) => {
        const isActive = value === opt.id;
        const isFirst = idx === 0;
        const isLast = idx === options.length - 1;
        const shapeClass = isActive
          ? 'rounded-full'
          : isFirst
          ? 'rounded-l-full rounded-r-[6px]'
          : isLast
          ? 'rounded-r-full rounded-l-[6px]'
          : 'rounded-[6px]';

        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`${shapeClass} px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-bold transition-[transform,background-color,color] duration-[160ms] ease-[cubic-bezier(0.2,0,0,1)] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer select-none ${
              isActive
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            {isActive && showCheck ? (
              <Check className="w-3 h-3 stroke-[3] shrink-0" />
            ) : (
              opt.icon && <span className="shrink-0">{opt.icon}</span>
            )}
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={`text-[10px] px-1.2 py-0.1 rounded-full font-mono ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/90 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                }`}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

