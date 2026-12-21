import React, { useEffect, useRef } from 'react';

interface ListWindowSentinelProps {
  remaining: number;
  step: number;
  onLoadMore: () => void;
}

/**
 * Lightweight zero-dependency progressive windowing sentinel.
 * Automatically expands large lists as the user scrolls near the bottom via
 * IntersectionObserver, with a clickable fallback button for instant expansion.
 */
export const ListWindowSentinel: React.FC<ListWindowSentinelProps> = React.memo(({
  remaining,
  step,
  onLoadMore,
}) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || remaining <= 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          onLoadMoreRef.current();
        }
      },
      { rootMargin: '280px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [remaining]);

  if (remaining <= 0) return null;

  const nextBatch = Math.min(remaining, step);

  return (
    <div ref={sentinelRef} className="pt-1.5 flex justify-center">
      <button
        type="button"
        onClick={onLoadMore}
        className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800/70 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 border border-slate-200/70 dark:border-slate-700/70 transition cursor-pointer"
      >
        Show {nextBatch} more ({remaining} remaining)
      </button>
    </div>
  );
});
