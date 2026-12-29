import React, { useEffect, useState } from 'react';
import { DevPerfSnapshot, subscribeDevPerf } from '../../utils/devPerfMetrics';

export const N22_DEV_PERF_MARKER = '__N22_DEV_PERF_MARKER__';

export const DevPerfOverlay: React.FC = () => {
  const [snap, setSnap] = useState<DevPerfSnapshot>({
    lastSearchMs: 0,
    lastSaveMs: 0,
    lastSaveBytes: 0,
    renderCount: 0,
  });

  useEffect(() => {
    return subscribeDevPerf(setSnap);
  }, []);

  return (
    <div
      data-dev-perf={N22_DEV_PERF_MARKER}
      className="fixed bottom-16 left-2 z-[9999] pointer-events-none rounded-lg bg-slate-900/90 text-slate-100 px-2 py-1 text-[10px] font-mono leading-tight shadow-md border border-slate-700/70"
    >
      <div>srch: {snap.lastSearchMs.toFixed(2)}ms</div>
      <div>
        save: {snap.lastSaveMs.toFixed(2)}ms ({(snap.lastSaveBytes / 1024).toFixed(1)}KB)
      </div>
      <div>rndr: {snap.renderCount}</div>
    </div>
  );
};
