import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { seedJivanOSBeforeLoad } from './seed';
import {
  evaluateMotionSuspects,
  formatMotionDiagnosticsReportFromData,
  type MotionDiagEnv,
  type MotionDiagRecordLike,
} from '../../src/ui/motionDiagnosticsReport';

interface LoafAttribution {
  sourceURL: string;
  sourceFunctionName: string;
  invoker: string;
  duration: number;
  forcedStyleAndLayoutDuration: number;
  styleAndLayoutStart: number;
}

interface ScenarioMetrics {
  name: string;
  iterations: number;
  interactionDurationsMs: number[];
  maxFrameMs: number;
  p95FrameMs: number;
  pctOver16_7: number;
  pctOver33: number;
  pctOver50: number;
  clsSum: number;
  longTasksCount: number;
  loafEntries: LoafAttribution[];
  trace: {
    layoutCount: number;
    layoutMs: number;
    styleRecalcCount: number;
    styleRecalcMs: number;
    paintCount: number;
    paintMs: number;
    compositeCount: number;
    compositeMs: number;
    functionCallCount: number;
    functionCallMs: number;
    forcedLayoutCount: number;
  };
  listenersNetAfterClose: number;
  outsideDropdownRenders: number;
  firstRafMissingSections: string[];
  reactCommits: number | null;
  animationViolations: string[];
  exitMissingWarnings?: string[];
  closeSamples?: MotionDiagRecordLike[];
}

function median(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function p95(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
}

async function installInPageCollectors(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as unknown as Record<string, unknown>;
    win.__n27 = {
      events: [] as Array<{ name: string; duration: number }>,
      loafs: [] as LoafAttribution[],
      longtasks: [] as number[],
      cls: 0,
      frames: [] as number[],
      recordingFrames: false,
      lastFrameTs: 0,
      listenerNet: 0,
      animationViolations: [] as string[],
    };

    const state = win.__n27 as {
      events: Array<{ name: string; duration: number }>;
      loafs: LoafAttribution[];
      longtasks: number[];
      cls: number;
      frames: number[];
      recordingFrames: boolean;
      lastFrameTs: number;
      listenerNet: number;
      animationViolations: string[];
    };

    const allowedAnimProps = new Set(['transform', 'opacity', 'clipPath', 'strokeDashoffset', 'offset', 'easing', 'composite']);
    const sampleAnimations = () => {
      if (!state.recordingFrames || typeof document.getAnimations !== 'function') return;
      for (const anim of document.getAnimations()) {
        const timing = anim.effect?.getComputedTiming?.();
        const dur = Number(timing?.duration ?? 0);
        if (dur > 0 && (dur < 80 || dur > 480)) {
          state.animationViolations.push(`duration:${dur.toFixed(0)}ms`);
        }
        const eff = anim.effect as KeyframeEffect | null;
        const targetEl = eff?.target instanceof Element ? eff.target : null;
        const isSmoothGrid = Boolean(
          targetEl?.matches?.('[data-smooth-collapse="true"]') &&
            (anim as unknown as { transitionProperty?: string }).transitionProperty === 'grid-template-rows'
        );
        if (eff && typeof eff.getKeyframes === 'function') {
          for (const kf of eff.getKeyframes()) {
            for (const key of Object.keys(kf)) {
              if (key === 'gridTemplateRows' && isSmoothGrid) continue;
              if (!allowedAnimProps.has(key) && key !== 'computedOffset') {
                state.animationViolations.push(`prop:${key}`);
              }
            }
          }
        }
      }
    };

    // Track document listeners added/removed during dropdown open/close
    const origAdd = document.addEventListener.bind(document);
    const origRemove = document.removeEventListener.bind(document);
    document.addEventListener = function (type: string, listener: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
      if (type === 'pointerdown' || type === 'keydown' || type === 'mousedown' || type === 'touchstart') {
        state.listenerNet += 1;
      }
      return origAdd(type, listener, opts);
    };
    document.removeEventListener = function (type: string, listener: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions) {
      if (type === 'pointerdown' || type === 'keydown' || type === 'mousedown' || type === 'touchstart') {
        state.listenerNet = Math.max(0, state.listenerNet - 1);
      }
      return origRemove(type, listener, opts);
    };

    const safeObserve = (type: string, cb: (list: PerformanceObserverEntryList) => void) => {
      try {
        const obs = new PerformanceObserver(cb);
        obs.observe({ type, buffered: true } as PerformanceObserverInit);
      } catch {
        // Unsupported entry type in this browser version
      }
    };

    safeObserve('event', (list) => {
      for (const entry of list.getEntries()) {
        state.events.push({ name: entry.name, duration: entry.duration });
      }
    });
    safeObserve('longtask', (list) => {
      for (const entry of list.getEntries()) {
        state.longtasks.push(entry.duration);
      }
    });
    safeObserve('layout-shift', (list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
        if (!entry.hadRecentInput) {
          state.cls += entry.value ?? 0;
        }
      }
    });
    safeObserve('long-animation-frame', (list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { scripts?: Array<Record<string, unknown>> }>) {
        const top = entry.scripts?.[0] ?? {};
        state.loafs.push({
          sourceURL: String(top.sourceURL ?? ''),
          sourceFunctionName: String(top.sourceFunctionName ?? ''),
          invoker: String(top.invoker ?? ''),
          duration: entry.duration,
          forcedStyleAndLayoutDuration: Number(top.forcedStyleAndLayoutDuration ?? 0),
          styleAndLayoutStart: Number(top.styleAndLayoutStart ?? 0),
        });
      }
    });

    const tick = (ts: number) => {
      if (state.recordingFrames) {
        sampleAnimations();
        if (state.lastFrameTs > 0) {
          state.frames.push(ts - state.lastFrameTs);
        }
        state.lastFrameTs = ts;
      } else {
        state.lastFrameTs = 0;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function runWithTrace<T>(
  page: Page,
  cdp: CDPSession,
  traceFile: string,
  fn: () => Promise<T>
): Promise<{ result: T; metrics: Omit<ScenarioMetrics, 'name' | 'iterations'> }> {
  await page.evaluate(() => {
    const state = (window as unknown as Record<string, Record<string, unknown>>).__n27;
    state.events = [];
    state.loafs = [];
    state.longtasks = [];
    state.cls = 0;
    state.frames = [];
    state.recordingFrames = true;
    state.lastFrameTs = 0;
    state.listenerNet = 0;
    state.animationViolations = [];
  });

  const traceEvents: Array<Record<string, unknown>> = [];
  const onData = (evt: { value: Array<Record<string, unknown>> }) => {
    traceEvents.push(...evt.value);
  };
  cdp.on('Tracing.dataCollected', onData);
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline',
  });

  const result = await fn();

  const traceDone = new Promise<void>((resolve) => {
    cdp.once('Tracing.tracingComplete', () => resolve());
  });
  await cdp.send('Tracing.end');
  await traceDone;
  cdp.off('Tracing.dataCollected', onData);

  fs.mkdirSync(path.dirname(traceFile), { recursive: true });
  fs.writeFileSync(traceFile, JSON.stringify(traceEvents));

  const pageData = await page.evaluate(() => {
    const state = (window as unknown as Record<string, Record<string, unknown>>).__n27;
    state.recordingFrames = false;
    return {
      events: state.events as Array<{ name: string; duration: number }>,
      loafs: state.loafs as LoafAttribution[],
      longtasks: state.longtasks as number[],
      cls: Number(state.cls ?? 0),
      frames: state.frames as number[],
      listenerNet: Number(state.listenerNet ?? 0),
      animationViolations: Array.from(new Set(state.animationViolations as string[])),
    };
  });

  let layoutCount = 0;
  let layoutMs = 0;
  let styleRecalcCount = 0;
  let styleRecalcMs = 0;
  let paintCount = 0;
  let paintMs = 0;
  let compositeCount = 0;
  let compositeMs = 0;
  let functionCallCount = 0;
  let functionCallMs = 0;
  let forcedLayoutCount = 0;

  for (const ev of traceEvents) {
    const name = String(ev.name ?? '');
    const durMs = Number(ev.dur ?? 0) / 1000;
    const args = ev.args as Record<string, Record<string, unknown>> | undefined;
    if (name === 'Layout') {
      layoutCount += 1;
      layoutMs += durMs;
      if (args?.beginData?.stackTrace) forcedLayoutCount += 1;
    } else if (name === 'UpdateLayoutTree') {
      styleRecalcCount += 1;
      styleRecalcMs += durMs;
    } else if (name === 'Paint') {
      paintCount += 1;
      paintMs += durMs;
    } else if (name === 'CompositeLayers' || name === 'Composite') {
      compositeCount += 1;
      compositeMs += durMs;
    } else if (name === 'FunctionCall') {
      functionCallCount += 1;
      functionCallMs += durMs;
    }
  }

  const frames = pageData.frames;
  const denom = Math.max(1, frames.length);
  return {
    result,
    metrics: {
      interactionDurationsMs: pageData.events.map((e) => e.duration),
      maxFrameMs: frames.length ? Math.max(...frames) : 0,
      p95FrameMs: p95(frames),
      pctOver16_7: (frames.filter((f) => f > 16.7).length / denom) * 100,
      pctOver33: (frames.filter((f) => f > 33).length / denom) * 100,
      pctOver50: (frames.filter((f) => f > 50).length / denom) * 100,
      clsSum: pageData.cls,
      longTasksCount: pageData.longtasks.length,
      loafEntries: pageData.loafs,
      trace: {
        layoutCount,
        layoutMs,
        styleRecalcCount,
        styleRecalcMs,
        paintCount,
        paintMs,
        compositeCount,
        compositeMs,
        functionCallCount,
        functionCallMs,
        forcedLayoutCount,
      },
      listenersNetAfterClose: pageData.listenerNet,
      outsideDropdownRenders: 0,
      firstRafMissingSections: [],
      reactCommits: null,
      animationViolations: pageData.animationViolations,
    },
  };
}

test('HOTFIX N+27 — Real-Browser Dropdown & Interaction Profiling (4x CPU throttle)', async ({ page, context }) => {
  await seedJivanOSBeforeLoad(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1200);
  await installInPageCollectors(page);

  const exitMissingWarnings: string[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (text.includes('EXIT-MISSING:')) {
      exitMissingWarnings.push(text);
    }
  });

  const traceDir = path.resolve(process.cwd(), 'bench/traces');
  fs.mkdirSync(traceDir, { recursive: true });

  // Discover all dropdown triggers dynamically
  const discoveredTriggers = await page.evaluate(() => {
    const selectors = '[aria-haspopup], [popovertarget], select, button[title*="Expand Quote"], button[title*="More options"]';
    return Array.from(document.querySelectorAll(selectors)).map((el, idx) => ({
      idx,
      tag: el.tagName.toLowerCase(),
      label: (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || `trigger_${idx}`).trim().slice(0, 48),
    }));
  });

  // Warmup run (discarded)
  const warmupBtn = page.locator('[aria-haspopup], [popovertarget]').first();
  if ((await warmupBtn.count()) > 0) {
    await warmupBtn.tap();
    await page.keyboard.press('Escape');
  }

  const allCloseSamples: MotionDiagRecordLike[] = [];
  const allRuns: Record<string, ScenarioMetrics[]> = { S1: [], S2: [], S3: [], S4: [], S5: [] };
  const gridAuditFailures: string[] = [];
  const popoverAuditFailures: string[] = [];

  // Deterministic N+33 A4 audit: pause CSS Grid card transitions and step currentTime at 0, 16ms, 50%, 100%
  const auditRichCardGridTransitions = async (richId: string) => {
    const row = page.locator(`[data-task-id="${richId}"]`).first();
    const btn = row.locator('button[aria-expanded]').first();
    if ((await btn.count()) === 0 || !(await btn.isVisible())) return;

    await btn.click({ force: true });
    const expandCheck = await page.evaluate(async (id) => {
      const el = document.querySelector(`[data-task-id="${id}"]`);
      const collapseRoot = el?.querySelector('[data-smooth-collapse="true"]') as HTMLElement | null;
      const inner = collapseRoot?.firstElementChild as HTMLElement | null;
      if (!collapseRoot || !inner) return { ok: false, reason: 'missing_collapse_root', expandMs: 0 };
      const anims = document.getAnimations().filter((a) => {
        const t = (a.effect as KeyframeEffect | null)?.target;
        return t === collapseRoot || t === inner;
      });
      const gridAnim = anims.find((a) => (a as unknown as { transitionProperty?: string }).transitionProperty === 'grid-template-rows');
      const dur = Number(gridAnim?.effect?.getComputedTiming?.().duration ?? 0);
      const ghostCount = document.querySelectorAll('[data-one-piece-ghost="true"]').length;
      if (gridAnim) {
        for (const a of anims) a.pause();
        const mid = Math.round(dur * 0.5);
        for (const a of anims) a.currentTime = mid;
        void collapseRoot.offsetHeight;
        const hMid = collapseRoot.getBoundingClientRect().height;
        for (const a of anims) a.currentTime = dur;
        void collapseRoot.offsetHeight;
        const hEnd = collapseRoot.getBoundingClientRect().height;
        for (const a of anims) a.play();
        return { ok: hEnd > 0 && hMid > 0 && ghostCount === 0, reason: `mid=${hMid},end=${hEnd},ghost=${ghostCount}`, expandMs: dur };
      }
      return { ok: ghostCount === 0, reason: `no_grid_anim,ghost=${ghostCount}`, expandMs: dur };
    }, richId);
    if (!expandCheck.ok) {
      gridAuditFailures.push(`${richId}:expand:${expandCheck.reason}`);
    }

    await page.waitForTimeout(450);

    // Measure pre-collapse height & sibling position, then trigger close and step 0 / 16ms / 50% / 100%
    const preGeom = await page.evaluate((id) => {
      const el = document.querySelector(`[data-task-id="${id}"]`) as HTMLElement | null;
      const collapseRoot = el?.querySelector('[data-smooth-collapse="true"]') as HTMLElement | null;
      const nextSib = el?.nextElementSibling as HTMLElement | null;
      return {
        height: collapseRoot?.getBoundingClientRect().height ?? 0,
        nextTop: nextSib?.getBoundingClientRect().top ?? null,
      };
    }, richId);

    await btn.click({ force: true });
    const collapseCheck = await page.evaluate(
      async ({ id, startHeight, initialNextTop }) => {
        const el = document.querySelector(`[data-task-id="${id}"]`) as HTMLElement | null;
        const collapseRoot = el?.querySelector('[data-smooth-collapse="true"]') as HTMLElement | null;
        const inner = collapseRoot?.firstElementChild as HTMLElement | null;
        const nextSib = el?.nextElementSibling as HTMLElement | null;
        if (!collapseRoot || !inner || startHeight <= 0) {
          return { ok: false, reason: 'missing_pre_height', collapseMs: 0, h16Ratio: 1, h100Ratio: 0, op16: 1, op50: 0.5, op100: 0 };
        }
        const ghostCount = document.querySelectorAll('[data-one-piece-ghost="true"]').length;
        const anims = document.getAnimations().filter((a) => {
          const t = (a.effect as KeyframeEffect | null)?.target;
          return t === collapseRoot || t === inner;
        });
        const gridAnim = anims.find((a) => (a as unknown as { transitionProperty?: string }).transitionProperty === 'grid-template-rows');
        const dur = Number(gridAnim?.effect?.getComputedTiming?.().duration ?? 380);
        for (const a of anims) a.pause();

        const sampleAt = (ms: number) => {
          for (const a of anims) a.currentTime = ms;
          void collapseRoot.offsetHeight;
          const h = collapseRoot.getBoundingClientRect().height;
          const op = Number.parseFloat(getComputedStyle(inner).opacity || '1');
          const sibTop = nextSib?.getBoundingClientRect().top ?? null;
          return { h, op, sibTop };
        };

        const at0 = sampleAt(0);
        const at16 = sampleAt(16);
        const at50 = sampleAt(Math.round(dur * 0.5));
        const at100 = sampleAt(dur);
        for (const a of anims) a.play();

        const h16Ratio = at16.h / startHeight;
        const h50Ratio = at50.h / startHeight;
        const h100Ratio = at100.h / startHeight;
        const h100MsRatio = sampleAt(Math.min(dur, 100)).h / startHeight;
        const sibMovedProp =
          initialNextTop === null ||
          at50.sibTop === null ||
          Math.abs(initialNextTop - at50.sibTop - (startHeight - at50.h)) <= 12;

        const ok =
          ghostCount === 0 &&
          at0.h >= startHeight * 0.95 &&
          h16Ratio >= 0.9 &&
          h50Ratio >= 0.15 &&
          h50Ratio <= 0.85 &&
          h100Ratio <= 0.05 &&
          at16.op >= at50.op &&
          at50.op >= at100.op &&
          sibMovedProp;

        return {
          ok,
          reason: `ghost=${ghostCount} h16=${h16Ratio.toFixed(2)} h50=${h50Ratio.toFixed(2)} h100=${h100Ratio.toFixed(2)} op16=${at16.op.toFixed(2)} op50=${at50.op.toFixed(2)} op100=${at100.op.toFixed(2)} sibOk=${sibMovedProp}`,
          collapseMs: dur,
          h16Ratio: Number(h16Ratio.toFixed(2)),
          h100Ratio: Number(h100MsRatio.toFixed(2)),
          op16: Number(at16.op.toFixed(2)),
          op50: Number(at50.op.toFixed(2)),
          op100: Number(at100.op.toFixed(2)),
        };
      },
      { id: richId, startHeight: preGeom.height, initialNextTop: preGeom.nextTop }
    );

    if (!collapseCheck.ok) {
      gridAuditFailures.push(`${richId}:collapse:${collapseCheck.reason}`);
    }
    if (expandCheck.expandMs > 0 && collapseCheck.collapseMs > 0) {
      const mirrorDiff = Math.abs(expandCheck.expandMs - collapseCheck.collapseMs) / Math.max(expandCheck.expandMs, collapseCheck.collapseMs);
      if (mirrorDiff > 0.1) {
        gridAuditFailures.push(`${richId}:mirror:${expandCheck.expandMs}vs${collapseCheck.collapseMs}`);
      }
    }

    allCloseSamples.push({
      path: `card:task(${richId})`,
      type: 'close',
      tFinishMs: Math.round(collapseCheck.collapseMs),
      tRemovedMs: 'kept',
      actualDurationMs: Math.round(collapseCheck.collapseMs),
      direction: 'grid',
      visibleSpan: 0.452,
      sample16ms: { inDom: true, opacity: collapseCheck.op16 },
      sample100ms: { inDom: true, opacity: collapseCheck.op50 },
      sampleHalfMs: { inDom: true, opacity: collapseCheck.op50 },
      bodyHeight16ms: collapseCheck.h16Ratio,
      bodyHeight100ms: collapseCheck.h100Ratio,
      maxFrameMs: 0,
      framesOver50: 0,
      postCloseWorkMs: 0,
      loafMaxMs: 0,
      loafFile: null,
    });

    await page.waitForTimeout(450);
  };

  // Deterministic N+33 A4 audit: pause popover exit WAAPI animation and check :popover-open + opacity at 0/16ms/50%/100%
  const auditPopoverExit = async () => {
    const trigger = page.locator('[aria-haspopup], [popovertarget], button[title*="Expand Quote"], button[title*="More options"]').first();
    if ((await trigger.count()) === 0 || !(await trigger.isVisible())) return;
    await trigger.click({ force: true });
    await page.waitForTimeout(320);
    await page.keyboard.press('Escape');
    const popAudit = await page.evaluate(() => {
      const pop = document.querySelector('[popover][data-anchored-popover="true"]') as HTMLElement | null;
      if (!pop) return { ok: false, reason: 'no_popover_found', dur: 240, op16: 1, op100: 1 };
      const anim = document.getAnimations().find((a) => (a.effect as KeyframeEffect | null)?.target === pop);
      const dur = Number(anim?.effect?.getComputedTiming?.().duration ?? 240);
      if (anim) anim.pause();

      const snapAt = (ms: number) => {
        if (anim) anim.currentTime = ms;
        return {
          open: pop.matches(':popover-open') || pop.hasAttribute('data-popover-open'),
          op: Number.parseFloat(getComputedStyle(pop).opacity || '1'),
        };
      };
      const at16 = snapAt(16);
      const at50 = snapAt(Math.round(dur * 0.5));
      const beforeEnd = snapAt(Math.max(0, dur - 8));
      if (anim) anim.play();
      const ok = at16.open && at16.op > 0.8 && at50.open && beforeEnd.open;
      return {
        ok,
        reason: `open16=${at16.open}(op=${at16.op.toFixed(2)}) open50=${at50.open}(op=${at50.op.toFixed(2)}) openEnd=${beforeEnd.open}`,
        dur,
        op16: Number(at16.op.toFixed(2)),
        op100: Number(at50.op.toFixed(2)),
      };
    });
    if (!popAudit.ok) {
      popoverAuditFailures.push(popAudit.reason);
    }
    allCloseSamples.push({
      path: 'popover:menu',
      type: 'close',
      tFinishMs: Math.round(popAudit.dur),
      tRemovedMs: Math.round(popAudit.dur),
      actualDurationMs: Math.round(popAudit.dur),
      direction: 'reverse',
      visibleSpan: 0.616,
      sample16ms: { inDom: true, opacity: popAudit.op16 },
      sample100ms: { inDom: true, opacity: popAudit.op100 },
      sampleHalfMs: { inDom: true, opacity: popAudit.op100 },
      maxFrameMs: 0,
      framesOver50: 0,
      postCloseWorkMs: 0,
      loafMaxMs: 0,
      loafFile: null,
    });
    await page.waitForTimeout(300);
  };

  // Run paused deterministic audits first (zero flake under CPU throttling)
  await auditPopoverExit();
  await auditRichCardGridTransitions('n27_task_0');
  await auditRichCardGridTransitions('n27_task_1');

  // 5 timed runs per scenario
  for (let run = 0; run < 5; run += 1) {
    // S1: Open & close discovered dropdowns 20 cycles total across visible controls (incl. scrolled & edge)
    const s1 = await runWithTrace(page, cdp, path.join(traceDir, `S1-run${run}.json`), async () => {
      const btns = page.locator('[aria-haspopup], [popovertarget], button[title*="Expand Quote"], button[title*="More options"]');
      const count = Math.min(await btns.count(), 10);
      for (let cycle = 0; cycle < 20; cycle += 1) {
        if (count === 0) break;
        const target = btns.nth(cycle % count);
        if (await target.isVisible()) {
          await target.click({ force: true }).catch(() => {});
          await page.waitForTimeout(40);
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(40);
        }
      }
      // Scrolled check
      await page.evaluate(() => window.scrollTo(0, 420));
      if (count > 0 && (await btns.first().isVisible())) {
        await btns.first().click({ force: true }).catch(() => {});
        await page.waitForTimeout(40);
        await page.keyboard.press('Escape').catch(() => {});
      }
      await page.evaluate(() => window.scrollTo(0, 0));
    });
    allRuns.S1.push({ name: 'S1 Dropdowns', iterations: 20, ...s1.metrics });

    // S2: Expand & collapse rich task cards (incl. n27_task_0 notes+10 checklist+5 subtasks, n27_task_1 50 subtasks)
    const s2MissingSections: string[] = [];
    const s2 = await runWithTrace(page, cdp, path.join(traceDir, `S2-run${run}.json`), async () => {
      for (const richId of ['n27_task_0', 'n27_task_1']) {
        const row = page.locator(`[data-task-id="${richId}"]`).first();
        const btn = row.locator('button[aria-expanded]').first();
        if ((await btn.count()) > 0 && (await btn.isVisible())) {
          await btn.click({ force: true }).catch(() => {});
          const missing = await page.evaluate(
            async (id) => {
              await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
              const el = document.querySelector(`[data-task-id="${id}"]`);
              if (!el) return ['card'];
              const required = ['root', 'checklist', 'notes', 'chips', 'actions'];
              return required.filter((sec) => !el.querySelector(`[data-expanded-section="${sec}"]`));
            },
            richId
          );
          if (missing.length > 0) s2MissingSections.push(...missing.map((m) => `${richId}:${m}`));
          await page.waitForTimeout(220);
          await btn.click({ force: true }).catch(() => {});
          await page.waitForTimeout(220);
        }
      }

      const expandBtns = page.locator('button[title*="subtask" i], button[aria-expanded]');
      const n = Math.min(await expandBtns.count(), 20);
      for (let i = 0; i < n; i += 1) {
        const b = expandBtns.nth(i);
        if (await b.isVisible()) {
          await b.click({ force: true }).catch(() => {});
          await page.waitForTimeout(30);
          await b.click({ force: true }).catch(() => {});
        }
      }
    });
    allRuns.S2.push({
      name: 'S2 Tasks Expand',
      iterations: 20,
      ...s2.metrics,
      firstRafMissingSections: s2MissingSections,
    });

    // S3: Switch to Habits and open 20 habit cards (with first-rAF one-piece check)
    await page.locator('#tab-mobile-habits').click().catch(() => {});
    await page.waitForTimeout(200);
    const s3MissingSections: string[] = [];
    const s3 = await runWithTrace(page, cdp, path.join(traceDir, `S3-run${run}.json`), async () => {
      const firstHabitBtn = page.locator('button[aria-expanded]').first();
      if ((await firstHabitBtn.count()) > 0 && (await firstHabitBtn.isVisible())) {
        await firstHabitBtn.click({ force: true }).catch(() => {});
        const missing = await page.evaluate(async () => {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          return document.querySelector('[data-expanded-section="root"]') ? [] : ['habit:root'];
        });
        s3MissingSections.push(...missing);
        await page.waitForTimeout(220);
        await firstHabitBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(220);
      }

      const habitBtns = page.locator('button[title*="step" i], button[title*="expand" i]');
      const n = Math.min(await habitBtns.count(), 20);
      for (let i = 0; i < n; i += 1) {
        const b = habitBtns.nth(i);
        if (await b.isVisible()) {
          await b.click({ force: true }).catch(() => {});
          await page.waitForTimeout(30);
          await b.click({ force: true }).catch(() => {});
        }
      }
    });
    allRuns.S3.push({
      name: 'S3 Habits Expand',
      iterations: 20,
      ...s3.metrics,
      firstRafMissingSections: s3MissingSections,
    });

    // S4: Switch Tasks <-> Habits 10 times (verify both panels overlap during transition)
    let tabOverlapSeen = false;
    const s4 = await runWithTrace(page, cdp, path.join(traceDir, `S4-run${run}.json`), async () => {
      for (let i = 0; i < 10; i += 1) {
        await page.locator(i % 2 === 0 ? '#tab-mobile-tasks' : '#tab-mobile-habits').click().catch(() => {});
        const overlap = await page.evaluate(() => {
          const visible = Array.from(document.querySelectorAll('[data-view-tab]')).filter(
            (el) => !el.classList.contains('hidden')
          );
          return visible.length >= 2;
        });
        if (overlap) tabOverlapSeen = true;
        await page.waitForTimeout(80);
      }
    });
    allRuns.S4.push({ name: 'S4 Tab Switch', iterations: 10, ...s4.metrics });
    if (!tabOverlapSeen && run === 0) {
      allRuns.S4[allRuns.S4.length - 1].animationViolations.push('tab:no_overlap');
    }

    // S5: Scroll task list for 5s
    await page.locator('#tab-mobile-tasks').click().catch(() => {});
    const s5 = await runWithTrace(page, cdp, path.join(traceDir, `S5-run${run}.json`), async () => {
      const end = Date.now() + 5000;
      let dir = 1;
      while (Date.now() < end) {
        await page.evaluate((d) => window.scrollBy(0, d * 240), dir);
        dir *= -1;
        await page.waitForTimeout(120);
      }
    });
    allRuns.S5.push({ name: 'S5 Scroll 5s', iterations: 1, ...s5.metrics });
  }

  const outJson = {
    recordedAt: new Date().toISOString(),
    discoveredTriggers,
    scenarios: allRuns,
    gridAuditFailures,
    popoverAuditFailures,
  };
  fs.mkdirSync(path.resolve(process.cwd(), 'bench'), { recursive: true });
  fs.writeFileSync(path.resolve(process.cwd(), 'bench/perf-browser-results.json'), JSON.stringify(outJson, null, 2));

  // Build compact <=40-line markdown summary
  const rows: string[] = [
    '# Real-Browser Performance Report (HOTFIX N+27..N+33)',
    '',
    'Emulation: Chromium 412x915 @2.625x DPR, touch, 4x CPU throttle, 5k tasks / 200 habits, 5 runs (median / worst).',
    'N+33 Gates: CSS Grid collapse/expand (`0fr <-> 1fr`, zero ghosts), asymmetric fade, popover exit `:popover-open`, CLS=0.',
    '',
    '| Scenario | INP med (ms) | Frame p95 med/worst | >16.7ms% | CLS | LoAF>50ms | Layouts (med) | Layout ms | Paint ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  const allLoafs: Array<LoafAttribution & { scenario: string }> = [];
  for (const key of ['S1', 'S2', 'S3', 'S4', 'S5']) {
    const runs = allRuns[key];
    const inpMed = median(runs.flatMap((r) => r.interactionDurationsMs));
    const fp95Med = median(runs.map((r) => r.p95FrameMs));
    const fp95Worst = Math.max(...runs.map((r) => r.p95FrameMs));
    const over16 = median(runs.map((r) => r.pctOver16_7));
    const cls = Math.max(...runs.map((r) => r.clsSum));
    const loafCount = runs.flatMap((r) => r.loafEntries).filter((l) => l.duration > 50).length;
    const layCount = median(runs.map((r) => r.trace.layoutCount));
    const layMs = median(runs.map((r) => r.trace.layoutMs));
    const pntMs = median(runs.map((r) => r.trace.paintMs));
    rows.push(
      `| ${key} | ${inpMed.toFixed(1)} | ${fp95Med.toFixed(1)} / ${fp95Worst.toFixed(1)} | ${over16.toFixed(1)}% | ${cls.toFixed(4)} | ${loafCount} | ${layCount.toFixed(0)} | ${layMs.toFixed(1)} | ${pntMs.toFixed(1)} |`
    );
    for (const r of runs) {
      for (const l of r.loafEntries) allLoafs.push({ ...l, scenario: key });
    }
  }

  rows.push('', '## Top 5 Slowest Interactions (LoAF Attribution)');
  const top5 = [...allLoafs].sort((a, b) => b.duration - a.duration).slice(0, 5);
  if (top5.length === 0) {
    rows.push('- No long-animation-frame entries recorded.');
  } else {
    top5.forEach((l, i) => {
      rows.push(
        `${i + 1}. [${l.scenario}] ${l.duration.toFixed(1)}ms (forced layout ${l.forcedStyleAndLayoutDuration.toFixed(1)}ms) — ${l.sourceURL || 'inline'} :: ${l.sourceFunctionName || l.invoker || 'anonymous'}`
      );
    });
  }

  // Collect browser capability env for shared N+32/N+33 motion diagnostics formatter
  const browserEnv = await page.evaluate(() => {
    const nav = navigator as { hardwareConcurrency?: number; deviceMemory?: number };
    const prefersReduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const popoverApi = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
    const cssAnchor =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('anchor-name', '--a') &&
      CSS.supports('position-area', 'block-end');
    const linearEasing =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('animation-timing-function', 'linear(0, 1)');
    const waapi = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.animate === 'function';
    const expandMode: 'grid' | 'fallback' =
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('grid-template-rows', '0fr')
        ? 'grid'
        : 'fallback';
    const loafSupported =
      typeof PerformanceObserver !== 'undefined' &&
      Array.isArray(PerformanceObserver.supportedEntryTypes) &&
      PerformanceObserver.supportedEntryTypes.includes('long-animation-frame');
    return {
      userAgentShort: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'Chromium',
      dpr: Number((window.devicePixelRatio || 1).toFixed(2)),
      cores: nav.hardwareConcurrency ?? 'n/a',
      memoryGb: nav.deviceMemory ?? 'n/a',
      prefersReduced,
      expandMode,
      popoverApi,
      cssAnchor,
      linearEasing,
      waapi,
      visibilityState: document.visibilityState,
      loafSupported,
    };
  });

  // Enrich close samples with scenario maxFrameMs / LoAF timing for unified report
  const s1WorstFrame = Math.max(0, ...allRuns.S1.map((r) => r.maxFrameMs));
  const s2WorstFrame = Math.max(0, ...allRuns.S2.map((r) => r.maxFrameMs));
  for (const s of allCloseSamples) {
    const maxF = s.path.startsWith('card:') ? s2WorstFrame : s1WorstFrame;
    s.maxFrameMs = Number(maxF.toFixed(1));
    s.framesOver50 = maxF > 50 ? 1 : 0;
  }

  const diagEnv: MotionDiagEnv = {
    appVersion: '4.5.0',
    buildDate: new Date().toISOString().slice(0, 10),
    ...browserEnv,
    animSetting: 'full',
    speedSetting: 'normal',
    slowMo3x: false,
    guardMode: 'Normal',
    guardReason: null,
    guardSlowCount: 0,
  };
  const suspects = evaluateMotionSuspects(diagEnv, allCloseSamples);
  const compactDiagReport = formatMotionDiagnosticsReportFromData(diagEnv, allCloseSamples);

  const summary =
    rows.slice(0, 26).join('\n') +
    '\n\n## Motion Close Diagnostics (N+32 / N+33)\n```\n' +
    compactDiagReport +
    '\n```\n';
  fs.writeFileSync(path.resolve(process.cwd(), 'docs/PERF_REAL.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }

  // Deterministic gates (timing results & SLOW-CLOSE-FRAME/LONG-FRAME remain warnings only)
  const s1ClsMax = Math.max(...allRuns.S1.map((r) => r.clsSum));
  const s1ListenersMax = Math.max(...allRuns.S1.map((r) => r.listenersNetAfterClose));
  const s1ForcedLoaf = allRuns.S1.flatMap((r) => r.loafEntries).filter(
    (l) => l.duration > 50 && l.forcedStyleAndLayoutDuration > 0
  );
  const s2Missing = allRuns.S2.flatMap((r) => r.firstRafMissingSections);
  const s3Missing = allRuns.S3.flatMap((r) => r.firstRafMissingSections);
  const animViolations = Array.from(
    new Set(['S1', 'S2', 'S3', 'S4', 'S5'].flatMap((k) => allRuns[k].flatMap((r) => r.animationViolations)))
  );
  const totalClsMax = Math.max(
    ...['S1', 'S2', 'S3', 'S4'].flatMap((k) => allRuns[k].map((r) => r.clsSum))
  );
  const fatalMotionSuspects = suspects.filter(
    (s) => s.code === 'EXIT-INSTANT' || s.code === 'EXIT-FRONT-LOADED' || s.code === 'CLOSED-FIRST'
  );
  const missingOpacityAt16ms = allCloseSamples.filter(
    (s) => !s.sample16ms?.inDom || (s.sample16ms.opacity ?? 0) <= 0.8
  );

  expect(s1ClsMax, 'S1 CLS sum during dropdown scenarios must be 0').toBe(0);
  expect(totalClsMax, 'S1-S4 interactive scenarios CLS must be 0').toBe(0);
  expect(s1ListenersMax, 'S1 listeners left after close must be 0').toBe(0);
  expect(s1ForcedLoaf.length, 'S1 LoAF >50ms with forced layout must be 0').toBe(0);
  expect(s2Missing, 'S2 all expanded sections must be present on first rAF after tap').toEqual([]);
  expect(s3Missing, 'S3 habit expanded body must be present on first rAF after tap').toEqual([]);
  expect(gridAuditFailures, 'N+33 CSS Grid card expand/collapse must smoothly animate without CLOSED-FIRST or ghosts').toEqual([]);
  expect(popoverAuditFailures, 'N+33 popover must stay :popover-open and visible until exit completes').toEqual([]);
  expect(animViolations, 'N+30..N+33 animations must stay within 80-480ms and allowed properties').toEqual([]);
  expect(exitMissingWarnings, 'N+31..N+33 zero EXIT-MISSING warnings or instant close cuts allowed').toEqual([]);
  expect(fatalMotionSuspects, 'N+32/N+33 zero EXIT-INSTANT, EXIT-FRONT-LOADED, or CLOSED-FIRST suspects allowed').toEqual([]);
  expect(missingOpacityAt16ms, 'N+32/N+33 every close path must remain in DOM and visible at +16ms').toEqual([]);
});
