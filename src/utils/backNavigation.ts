import { useEffect, useRef } from 'react';

export const BACK_PRIORITY = {
  SUBVIEW: 20,
  MODAL: 30,
  SUB_MODAL: 40,
} as const;

export interface BackHandlerOptions {
  /** Higher priority handlers intercept Back first (default: SUBVIEW = 20) */
  priority?: number;
  /**
   * Set true when the active subview renders its own inline `<-` back header bar
   * so the top Navbar avoids rendering a duplicate `<-` button directly above it.
   */
  hasInlineBackHeader?: boolean;
}

interface BackHandlerEntry {
  id: number;
  priority: number;
  hasInlineBackHeader: boolean;
  handler: () => void;
}

export interface BackStackSnapshot {
  count: number;
  hasInlineBackHeader: boolean;
}

let nextHandlerId = 1;
const stack: BackHandlerEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors
    }
  });
}

/**
 * Registers a back-navigation handler into the global LIFO priority stack.
 * Returns an unregister cleanup function.
 */
export function registerBackHandler(
  handler: () => void,
  options?: BackHandlerOptions
): () => void {
  const id = nextHandlerId++;
  const entry: BackHandlerEntry = {
    id,
    priority: options?.priority ?? BACK_PRIORITY.SUBVIEW,
    hasInlineBackHeader: Boolean(options?.hasInlineBackHeader),
    handler,
  };
  stack.push(entry);
  notifyListeners();

  return () => {
    const idx = stack.findIndex((item) => item.id === id);
    if (idx !== -1) {
      stack.splice(idx, 1);
      notifyListeners();
    }
  };
}

/**
 * Consumes the highest-priority, most-recently-registered back handler.
 * Returns true if a handler was invoked, or false if the stack is empty.
 */
export function consumeBackHandler(): boolean {
  if (stack.length === 0) return false;

  // Pick the highest priority entry; break ties by LIFO (most recently pushed)
  let bestIdx = stack.length - 1;
  for (let i = stack.length - 2; i >= 0; i--) {
    if (stack[i].priority > stack[bestIdx].priority) {
      bestIdx = i;
    }
  }

  const target = stack[bestIdx];
  if (!target) return false;

  try {
    target.handler();
  } catch {
    // Ensure failed handler does not crash navigation
  }
  return true;
}

export function getBackStackSnapshot(): BackStackSnapshot {
  return {
    count: stack.length,
    hasInlineBackHeader: stack.some((item) => item.hasInlineBackHeader),
  };
}

export function subscribeBackStack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook that registers an active modal, drawer, or in-page subview
 * into JivanOS's systematic back navigation stack.
 */
export function useBackHandler(
  active: boolean,
  onBack: () => void,
  options?: BackHandlerOptions
): void {
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  const priority = options?.priority ?? BACK_PRIORITY.SUBVIEW;
  const hasInlineBackHeader = Boolean(options?.hasInlineBackHeader);

  useEffect(() => {
    if (!active) return;
    return registerBackHandler(() => handlerRef.current(), {
      priority,
      hasInlineBackHeader,
    });
  }, [active, priority, hasInlineBackHeader]);
}
