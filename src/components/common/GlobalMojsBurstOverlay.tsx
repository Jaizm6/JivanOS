import React, { useEffect, useRef, useState } from 'react';
import {
  MOJS_BURST_EVENT,
  MojsBurstEventDetail,
  MojsBurstVariant,
  useVisualEffects,
} from '../../utils/visualEffects';
import { useUiMode } from '../../ui/uiMode';
import { MOTION_TOKENS, useMotionProfile } from '../../utils/motion';

interface ActiveBurst {
  id: number;
  x: number;
  y: number;
  variant: MojsBurstVariant;
}

const VARIANT_PALETTES: Record<MojsBurstVariant, string[]> = {
  task: ['#10b981', '#6366f1', '#f59e0b', '#ec4899', '#38bdf8', '#a855f7'],
  subtask: ['#10b981', '#38bdf8', '#818cf8', '#34d399', '#fbbf24', '#f472b6'],
  habit: ['#ff6b00', '#f59e0b', '#fb7185', '#facc15', '#34d399', '#a855f7'],
  bill: ['#10b981', '#facc15', '#34d399', '#fbbf24', '#38bdf8', '#22c55e'],
  med: ['#14b8a6', '#f43f5e', '#38bdf8', '#34d399', '#a78bfa', '#fb7185'],
  water: ['#0ea5e9', '#38bdf8', '#06b6d4', '#67e8f9', '#818cf8', '#22d3ee'],
  goal: ['#f59e0b', '#a855f7', '#ec4899', '#10b981', '#38bdf8', '#facc15'],
};

const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315]; // 8 rays + 10 confetti = 18 particles (<= 20 max)
const PARTICLE_SPECS = [
  { angle: 12, dist: 46, size: 7, shape: 'circle' as const },
  { angle: 48, dist: 56, size: 8, shape: 'star' as const },
  { angle: 84, dist: 44, size: 6, shape: 'diamond' as const },
  { angle: 118, dist: 58, size: 7, shape: 'circle' as const },
  { angle: 152, dist: 48, size: 8, shape: 'star' as const },
  { angle: 190, dist: 54, size: 6, shape: 'diamond' as const },
  { angle: 226, dist: 46, size: 7, shape: 'circle' as const },
  { angle: 262, dist: 60, size: 8, shape: 'star' as const },
  { angle: 298, dist: 48, size: 6, shape: 'diamond' as const },
  { angle: 334, dist: 54, size: 7, shape: 'circle' as const },
];

/**
 * Global Viewport-Fixed Mo.js Particle & Ray Burst Overlay.
 * Renders above all cards and overflow-hidden containers so celebratory bursts
 * are NEVER clipped and fire consistently across Tasks, Subtasks, Timeline,
 * Habits, Routines, Medications, Hydration, Bills, and Goals.
 */
export const GlobalMojsBurstOverlay: React.FC = () => {
  const { part1MojsBurst } = useVisualEffects();
  const [bursts, setBursts] = useState<ActiveBurst[]>([]);
  const lastPointerRef = useRef<{ x: number; y: number }>({
    x: typeof window !== 'undefined' ? window.innerWidth / 2 : 300,
    y: typeof window !== 'undefined' ? window.innerHeight / 2 : 300,
  });
  const idCounterRef = useRef(1);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const trackPointer = (e: PointerEvent) => {
      if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const handleBurst = (e: Event) => {
      const detail = (e as CustomEvent<MojsBurstEventDetail>).detail || {};
      const x = typeof detail.x === 'number' ? detail.x : lastPointerRef.current.x;
      const y = typeof detail.y === 'number' ? detail.y : lastPointerRef.current.y;
      const variant: MojsBurstVariant = detail.variant || 'task';
      const id = idCounterRef.current++;

      setBursts((prev) => [...prev.slice(-5), { id, x, y, variant }]);

      window.setTimeout(() => {
        setBursts((prev) => prev.filter((b) => b.id !== id));
      }, MOTION_TOKENS.durations.burst);
    };

    window.addEventListener('pointerdown', trackPointer, { capture: true, passive: true });
    window.addEventListener(MOJS_BURST_EVENT, handleBurst);

    return () => {
      window.removeEventListener('pointerdown', trackPointer, { capture: true });
      window.removeEventListener(MOJS_BURST_EVENT, handleBurst);
    };
  }, []);

  const { isMinimal } = useUiMode();
  const { allowParticles } = useMotionProfile();
  if (isMinimal || !allowParticles || !part1MojsBurst || bursts.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[999999] pointer-events-none overflow-hidden select-none"
    >
      {bursts.map((burst) => {
        const palette = VARIANT_PALETTES[burst.variant] || VARIANT_PALETTES.task;
        const ringColor = palette[0];
        const ringColor2 = palette[1];
        const isSmall = burst.variant === 'subtask';
        const scaleFactor = isSmall ? 0.72 : 1;

        return (
          <div
            key={burst.id}
            style={{
              left: `${burst.x}px`,
              top: `${burst.y}px`,
              transform: `translate3d(-50%, -50%, 0) scale(${scaleFactor})`,
            }}
            className="fixed w-0 h-0 overflow-visible"
          >
            {/* Expanding Mo.js Primary Shockwave Ring */}
            <span
              className="jivan-mojs-ring"
              style={{ borderColor: ringColor }}
            />
            {/* Secondary Delayed Halo Ring */}
            <span
              className="jivan-mojs-ring jivan-mojs-ring-2"
              style={{ borderColor: ringColor2 }}
            />

            {/* 12 Crisp Radial Tapered Rays (Signature Mo.js Burst Geometry) */}
            {RAY_ANGLES.map((deg, idx) => (
              <span
                key={`ray-${idx}`}
                className="jivan-mojs-ray"
                style={
                  {
                    '--ray-angle': `${deg}deg`,
                    backgroundColor: palette[idx % palette.length],
                  } as React.CSSProperties
                }
              />
            ))}

            {/* 10 Multi-Shape Geometric Confetti Particles (Circles, Diamonds, Stars) */}
            {PARTICLE_SPECS.map((spec, idx) => {
              const rad = (spec.angle * Math.PI) / 180;
              const tx = Math.cos(rad) * spec.dist;
              const ty = Math.sin(rad) * spec.dist;
              const color = palette[idx % palette.length];

              return (
                <span
                  key={`pt-${idx}`}
                  className={`jivan-mojs-particle jivan-mojs-shape-${spec.shape}`}
                  style={
                    {
                      '--tx': `${tx.toFixed(1)}px`,
                      '--ty': `${ty.toFixed(1)}px`,
                      width: `${spec.size}px`,
                      height: `${spec.size}px`,
                      backgroundColor: color,
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
