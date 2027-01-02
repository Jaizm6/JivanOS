import { getEffectiveAnimationMode, wasExitStartedFor } from './motion';

export const EXIT_SAFETY_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [popover], [data-sheet], [data-toast], [data-card-body], [data-panel]';

function getMatchedSelector(el: Element): string | null {
  for (const sel of [
    '[role="dialog"]',
    '[role="menu"]',
    '[role="listbox"]',
    '[popover]',
    '[data-sheet]',
    '[data-toast]',
    '[data-card-body]',
    '[data-panel]',
  ]) {
    try {
      if (el.matches(sel)) return sel;
    } catch {
      // Ignore invalid selector
    }
  }
  return null;
}

/**
 * Dev / test / CI-only MutationObserver safety net (HOTFIX N+31).
 * Logs "EXIT-MISSING: <selector> removed without an exit animation" when a tracked
 * surface leaves the DOM without an exit animation started beforehand.
 * Stripped completely from production builds via `import.meta.env.PROD`.
 */
export function startExitSafetyNet(root?: ParentNode): () => void {
  if (import.meta.env.PROD) {
    return () => {};
  }
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const target = root ?? document.body;
  if (!target) return () => {};

  const observer = new MutationObserver((mutations) => {
    const mode = getEffectiveAnimationMode();
    if (mode === 'off') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    for (const m of mutations) {
      m.removedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        const matched = getMatchedSelector(node);
        if (matched && !wasExitStartedFor(node)) {
          console.warn(`EXIT-MISSING: ${matched} removed without an exit animation`);
        }
        if (typeof node.querySelectorAll === 'function') {
          node.querySelectorAll(EXIT_SAFETY_SELECTOR).forEach((child) => {
            if (!wasExitStartedFor(child)) {
              const childSel = getMatchedSelector(child);
              if (childSel) {
                console.warn(`EXIT-MISSING: ${childSel} removed without an exit animation`);
              }
            }
          });
        }
      });
    }
  });

  observer.observe(target, { childList: true, subtree: true });
  return () => observer.disconnect();
}
