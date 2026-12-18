import React from 'react';
import { useVisualEffects } from '../../utils/visualEffects';
import { useUiMode } from '../../ui/uiMode';

/**
 * Zero-blur-cost GPU-composited ambient shader aura inspired by PixiJS & VFX-js.
 * Uses pre-feathered soft CSS radial gradients (no expensive filter: blur passes)
 * so frosted translucent cards refract luminous color fields at a locked 120fps.
 */
export const AmbientShaderCanvas: React.FC = () => {
  const { part3PixiGlassGlow } = useVisualEffects();
  const { isMinimal } = useUiMode();

  if (isMinimal || !part3PixiGlassGlow) return null;

  return (
    <div
      aria-hidden="true"
      data-ambient-shader="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
    >
      <div className="jivan-shader-orb jivan-shader-orb-1 absolute -top-36 -left-32 w-[520px] h-[520px] sm:w-[680px] sm:h-[680px] rounded-full" />
      <div className="jivan-shader-orb jivan-shader-orb-2 absolute top-12 -right-36 w-[460px] h-[460px] sm:w-[620px] sm:h-[620px] rounded-full" />
      <div className="jivan-shader-orb jivan-shader-orb-3 absolute -bottom-40 left-1/2 -translate-x-1/2 w-[560px] h-[460px] sm:w-[740px] sm:h-[540px] rounded-full" />
    </div>
  );
};
