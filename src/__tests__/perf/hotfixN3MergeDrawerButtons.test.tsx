import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIChatDrawer } from '../../components/ai/AIChatDrawer';
import { AppProvider } from '../../context/AppContext';
import { installMockIndexedDb, MockIndexedDbControls } from '../mockIndexedDb';

function installShims() {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  if (typeof globalThis.ResizeObserver === 'undefined') {
    (globalThis as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof globalThis.IntersectionObserver === 'undefined') {
    (globalThis as any).IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  }
}

describe('HOTFIX N+3 — Merged AIChatDrawer model & API settings toggle', () => {
  let root: Root;
  let container: HTMLDivElement;
  let idb: MockIndexedDbControls;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    installShims();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0, 0));
    localStorage.clear();
    idb = installMockIndexedDb();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    idb.uninstall();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function renderDrawer(onClose = vi.fn()) {
    act(() => {
      root.render(
        <AppProvider>
          <AIChatDrawer isOpen={true} onClose={onClose} />
        </AppProvider>
      );
      vi.advanceTimersByTime(300);
    });
  }

  it('replaces the two duplicate header toggle buttons with one accessible 44px button', () => {
    renderDrawer();

    // Old duplicate controls must be gone
    expect(container.querySelector('button[title="Change AI model"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Model settings"]')).toBeNull();

    const configButtons = container.querySelectorAll('button[aria-controls="ai-model-config-panel"]');
    expect(configButtons.length).toBe(1);

    const toggleBtn = configButtons[0] as HTMLButtonElement;
    expect(toggleBtn.id).toBe('btn-ai-model-config');
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-label')).toContain('Model and API settings');
    expect(toggleBtn.className).toContain('min-h-[44px]');
    expect(toggleBtn.className).toContain('min-w-[44px]');
  });

  it('keeps both model switching and API config reachable with icon state transitions and persistence', () => {
    renderDrawer();
    const toggleBtn = container.querySelector('#btn-ai-model-config') as HTMLButtonElement;
    const collapse = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    expect(collapse.getAttribute('aria-hidden')).toBe('true');

    // Open
    act(() => {
      toggleBtn.click();
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.getAttribute('aria-label')).toContain('Hide model and API settings');
    expect(collapse.getAttribute('aria-hidden')).toBe('false');
    expect(container.querySelector('#ai-model-config-panel')).toBeTruthy();

    // Smooth icon transition classes update when open
    const svgs = toggleBtn.querySelectorAll('svg');
    expect(svgs.length).toBe(2);
    expect(svgs[0].getAttribute('class') || '').toContain('rotate-90');
    expect(svgs[1].getAttribute('class') || '').toContain('rotate-180');

    // Model switching + Apply persistence still work
    const openAiBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'OpenAI'
    ) as HTMLButtonElement;
    expect(openAiBtn).toBeTruthy();
    act(() => {
      openAiBtn.click();
    });

    const gpt4oBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'GPT-4o'
    ) as HTMLButtonElement;
    expect(gpt4oBtn).toBeTruthy();
    act(() => {
      gpt4oBtn.click();
    });

    const applyBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Apply'
    ) as HTMLButtonElement;
    expect(applyBtn).toBeTruthy();
    act(() => {
      applyBtn.click();
    });

    expect(localStorage.getItem('jivanos_ai_provider')).toBe('openai');
    expect(localStorage.getItem('jivanos_ai_model')).toBe('gpt-4o');
    expect(toggleBtn.textContent).toContain('GPT-4o');

    // Close again via same single button
    act(() => {
      toggleBtn.click();
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(collapse.getAttribute('aria-hidden')).toBe('true');
    expect(svgs[1].getAttribute('class') || '').not.toContain('rotate-180');
  });

  it('supports native button keyboard activation via focusable button semantics', () => {
    renderDrawer();
    const toggleBtn = container.querySelector('#btn-ai-model-config') as HTMLButtonElement;
    expect(toggleBtn.tagName).toBe('BUTTON');
    expect(toggleBtn.type).toBe('button');
    expect(toggleBtn.className).toContain('focus-visible:ring-2');
    expect(toggleBtn.disabled).toBe(false);
  });

  it('reclaims header space and keeps API key, visibility toggle, and base URL reachable', () => {
    renderDrawer();
    const toggleBtn = container.querySelector('#btn-ai-model-config') as HTMLButtonElement;
    const header = toggleBtn.closest('div.border-b') as HTMLElement;
    expect(header).toBeTruthy();

    // Freed right-hand control group has no duplicate model/settings toggle
    const rightGroup = header.lastElementChild as HTMLElement;
    expect(rightGroup.querySelector('#btn-ai-model-config')).toBeNull();
    expect(rightGroup.querySelector('button[aria-controls="ai-model-config-panel"]')).toBeNull();
    expect(rightGroup.querySelectorAll('button').length).toBeLessThanOrEqual(2); // Expand (sm+) + Close when empty

    // Label truncates cleanly inside reclaimed flex-1 min-w-0 space
    expect(toggleBtn.parentElement?.className).toContain('min-w-0');
    expect(toggleBtn.parentElement?.className).toContain('flex-1');
    expect(toggleBtn.querySelector('span')?.className).toContain('truncate');

    // API key input, visibility toggle, and custom endpoint URL stay reachable
    act(() => {
      toggleBtn.click();
    });
    const keyInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const visBtn = container.querySelector('button[aria-label="Toggle API key visibility"]') as HTMLButtonElement;
    const urlInput = container.querySelector('input[placeholder="Custom endpoint URL (optional)"]') as HTMLInputElement;
    expect(keyInput).toBeTruthy();
    expect(visBtn).toBeTruthy();
    expect(urlInput).toBeTruthy();

    act(() => {
      visBtn.click();
    });
    expect(keyInput.type).toBe('text');
  });

  it('preserves N+2 bottom-edge collapse and fixed toggle stability when opening and closing', () => {
    renderDrawer();
    const toggleBtn = container.querySelector('#btn-ai-model-config') as HTMLButtonElement;
    const header = toggleBtn.closest('div.border-b') as HTMLElement;
    const collapse = container.querySelector('[data-smooth-collapse="true"]') as HTMLElement;
    const inner = collapse.firstElementChild as HTMLElement;
    const conversationScroller = collapse.nextElementSibling as HTMLElement;

    // Header stays shrink-0 above the overflow-anchor-none scroller
    expect(header.className).toContain('shrink-0');
    expect(collapse.className).toContain('shrink-0');
    expect(collapse.className).toContain('overflow-anchor-none');
    expect(conversationScroller.className).toContain('overflow-anchor-none');

    // Initial closed state
    expect(collapse.className).toContain('grid-rows-[0fr]');
    expect(collapse.className).toContain('opacity-0');
    expect(inner.className).toContain('self-start');
    expect(inner.className).toContain('translate-y-0');
    expect(inner.className).not.toContain('-translate-y-');

    // Open synchronously on frame 1
    act(() => {
      toggleBtn.click();
    });
    expect(collapse.className).toContain('grid-rows-[1fr]');
    expect(collapse.className).toContain('opacity-100');
    expect(container.querySelector('#ai-model-config-panel')).toBeTruthy();

    // Close from bottom edge upward (no negative translateY pull, overflow clipped)
    act(() => {
      toggleBtn.click();
    });
    expect(collapse.className).toContain('grid-rows-[0fr]');
    expect(collapse.className).toContain('opacity-0');
    expect(inner.className).toContain('overflow-hidden');
    expect(inner.className).toContain('translate-y-0');
    expect(inner.className).not.toContain('-translate-y-');
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
  });
});

