import React from 'react';
import { WifiOff } from 'lucide-react';
import { useAppSelector } from '../../context/AppContext';
import { Presence } from '../../ui/MotionPrimitives';
import { MOTION_KIT_TOKENS } from '../../ui/motion';

export const OfflineIndicator: React.FC = React.memo(() => {
  const isOnline = useAppSelector(s => s.isOnline);

  return (
    <Presence
      show={!isOnline}
      preset="fadeRise"
      duration={MOTION_KIT_TOKENS.toastEnter}
      className="fixed bottom-20 left-4 z-50 select-none"
    >
      <div
        role="status"
        aria-live="polite"
        data-toast="true"
        className="flex items-center gap-2 rounded-2xl bg-slate-900/95 dark:bg-slate-950/95 border border-amber-500/50 px-3.5 py-2 text-xs font-semibold text-white shadow-2xl"
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
        </span>
        <WifiOff className="w-3.5 h-3.5 text-amber-400" />
        <span className="tracking-tight">
          Offline Mode &bull; All data saved locally
        </span>
      </div>
    </Presence>
  );
});
