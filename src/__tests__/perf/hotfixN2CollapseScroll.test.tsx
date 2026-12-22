import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SmoothCollapse } from '../../components/common/PetalExpressive';
import { SoundHapticsSettingsSection } from '../../components/settings/SoundHapticsSettingsSection';
import { UniversalExportHub } from '../../components/settings/UniversalExportHub';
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

describe('HOTFIX N+2 — SmoothCollapse Direction & Scroll Stability', () => {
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

  it('closes from the bottom edge upward without pulling content upward via negative translateY or letting scroll anchoring shift the toggle', () => {
    const Harness: React.FC = () => {
      const [open, setOpen] = useState(true);
      return (
        <div
          data-testid="drawer-scroll"
          style={{ height: '300px', overflowY: 'auto' }}
        >
          <div style={{ height: '400px' }}>Spacer above</div>
          <button type="button" data-testid="toggle" onClick={() => setOpen(v => !v)}>
            Section Header
          </button>
          <SmoothCollapse isOpen={open}>
            <div data-testid="body" style={{ height: '500px' }}>
              Long collapsible body
            </div>
          </SmoothCollapse>
          <div style={{ height: '400px' }}>Spacer below</div>
        </div>
      );
    };

    act(() => {
      root.render(<Harness />);
      vi.advanceTimersByTime(300);
    });

    const toggle = container.querySelector('[data-testid="toggle"]') as HTMLButtonElement;
    const collapseRoot = toggle.nextElementSibling as HTMLElement;
    const inner = collapseRoot.firstElementChild as HTMLElement;
    expect(collapseRoot.getAttribute('aria-hidden')).toBe('false');
    expect(collapseRoot.className).toContain('grid-rows-[1fr]');

    // Scroll anchoring must be disabled on the collapsible wrapper so browser doesn't yank scrollTop on close
    expect(collapseRoot.className).toContain('overflow-anchor-none');

    // Close the collapsible
    act(() => {
      toggle.click();
    });

    expect(collapseRoot.getAttribute('aria-hidden')).toBe('true');
    expect(collapseRoot.className).toContain('grid-rows-[0fr]');
    // Inner content must NOT translate upward behind the header (-translate-y-*)
    expect(inner.className).not.toContain('-translate-y-');
    // Unmounts content only after transition settles
    expect(container.querySelector('[data-testid="body"]')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(container.querySelector('[data-testid="body"]')).toBeNull();
  });

  it('mounts content synchronously on open so opening expands smoothly downward with no empty-frame jump', () => {
    const Harness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" data-testid="toggle" onClick={() => setOpen(v => !v)}>
            Toggle
          </button>
          <SmoothCollapse isOpen={open}>
            <div data-testid="panel-body">Content</div>
          </SmoothCollapse>
        </div>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    expect(container.querySelector('[data-testid="panel-body"]')).toBeNull();
    const toggle = container.querySelector('[data-testid="toggle"]') as HTMLButtonElement;
    const collapseRoot = toggle.nextElementSibling as HTMLElement;

    act(() => {
      toggle.click();
    });

    expect(collapseRoot.getAttribute('aria-hidden')).toBe('false');
    expect(collapseRoot.className).toContain('grid-rows-[1fr]');
    expect(container.querySelector('[data-testid="panel-body"]')).toBeTruthy();
    // Overflow must stay hidden during open transition so expanding content clips cleanly from bottom edge
    const inner = collapseRoot.firstElementChild as HTMLElement;
    expect(inner.className).toContain('overflow-hidden');
  });

  it('supports default state, multiple independent sections, nested collapsibles, and drawer reopen state', () => {
    const Harness: React.FC = () => {
      const [drawerOpen, setDrawerOpen] = useState(true);
      const [secA, setSecA] = useState(false);
      const [secB, setSecB] = useState(true);
      const [nested, setNested] = useState(false);
      return (
        <div>
          <button type="button" data-testid="drawer-toggle" onClick={() => setDrawerOpen(v => !v)}>
            Drawer
          </button>
          {drawerOpen && (
            <div data-testid="drawer">
              <button type="button" data-testid="btn-a" onClick={() => setSecA(v => !v)}>A</button>
              <SmoothCollapse isOpen={secA}>
                <div data-testid="body-a">
                  Outer A
                  <button type="button" data-testid="btn-nested" onClick={() => setNested(v => !v)}>N</button>
                  <SmoothCollapse isOpen={nested}>
                    <div data-testid="body-nested">Nested Body</div>
                  </SmoothCollapse>
                </div>
              </SmoothCollapse>
              <button type="button" data-testid="btn-b" onClick={() => setSecB(v => !v)}>B</button>
              <SmoothCollapse isOpen={secB}>
                <div data-testid="body-b">Outer B</div>
              </SmoothCollapse>
            </div>
          )}
        </div>
      );
    };

    act(() => {
      root.render(<Harness />);
      vi.advanceTimersByTime(300);
    });

    // Defaults
    expect(container.querySelector('[data-testid="body-a"]')).toBeNull();
    expect(container.querySelector('[data-testid="body-b"]')).toBeTruthy();

    // Open A and nested inside A without affecting B
    act(() => {
      (container.querySelector('[data-testid="btn-a"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="body-a"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="body-nested"]')).toBeNull();
    expect(container.querySelector('[data-testid="body-b"]')).toBeTruthy();

    act(() => {
      (container.querySelector('[data-testid="btn-nested"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="body-nested"]')).toBeTruthy();

    // Close & reopen drawer preserves controlled state cleanly
    act(() => {
      (container.querySelector('[data-testid="drawer-toggle"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="drawer"]')).toBeNull();
    act(() => {
      (container.querySelector('[data-testid="drawer-toggle"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="body-a"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="body-nested"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="body-b"]')).toBeTruthy();
  });

  it('compensates scrollTop whenever closing shifts the toggle element relative to the viewport', () => {
    let toggleTop = 12;
    let simulatedScrollTop = 380;

    const Harness: React.FC = () => {
      const [open, setOpen] = useState(true);
      return (
        <div
          data-testid="scroller"
          style={{ height: '300px', overflowY: 'auto' }}
        >
          <button
            type="button"
            data-testid="anchor-btn"
            onClick={() => {
              // Simulate a browser scroll-anchoring jump when closing
              toggleTop = -48;
              setOpen(v => !v);
            }}
          >
            Header
          </button>
          <SmoothCollapse isOpen={open}>
            <div data-testid="long-body" style={{ height: '420px' }}>Long Content</div>
          </SmoothCollapse>
        </div>
      );
    };

    act(() => {
      root.render(<Harness />);
      vi.advanceTimersByTime(300);
    });

    const scroller = container.querySelector('[data-testid="scroller"]') as HTMLElement;
    const toggle = container.querySelector('[data-testid="anchor-btn"]') as HTMLButtonElement;

    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => simulatedScrollTop,
      set: (v: number) => {
        simulatedScrollTop = v;
      },
    });
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => 1200 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 300 });
    toggle.getBoundingClientRect = () =>
      ({
        top: toggleTop,
        bottom: toggleTop + 44,
        left: 0,
        right: 320,
        width: 320,
        height: 44,
        x: 0,
        y: toggleTop,
        toJSON: () => {},
      }) as DOMRect;
    const collapseRoot = toggle.nextElementSibling as HTMLElement;
    collapseRoot.getBoundingClientRect = () =>
      ({
        top: toggleTop + 44,
        bottom: toggleTop + 464,
        left: 0,
        right: 320,
        width: 320,
        height: 420,
        x: 0,
        y: toggleTop + 44,
        toJSON: () => {},
      }) as DOMRect;

    // Simulate the user having scrolled the drawer to this position before tapping to close
    act(() => {
      scroller.dispatchEvent(new Event('scroll'));
    });

    act(() => {
      toggle.click();
    });

    // Delta was -48 - 12 = -60, so scrollTop must be adjusted by -60 (to 320) to keep toggle pinned at top=12
    expect(simulatedScrollTop).toBe(320);
  });

  it('uses shared SmoothCollapse for SoundHapticsSettingsSection drawers and UniversalExportHub guide accordion', () => {
    act(() => {
      root.render(
        <AppProvider>
          <div>
            <SoundHapticsSettingsSection />
            <UniversalExportHub />
          </div>
        </AppProvider>
      );
      vi.advanceTimersByTime(50);
    });

    // All 4 sound settings drawers + native guide accordion must use SmoothCollapse (grid + overflow-anchor-none)
    const collapseNodes = container.querySelectorAll('[data-smooth-collapse="true"]');
    expect(collapseNodes.length).toBeGreaterThanOrEqual(5);
  });
});
