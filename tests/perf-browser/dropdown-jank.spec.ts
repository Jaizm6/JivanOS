import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { seedJivanOSBeforeLoad } from './seed';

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
        if (eff && typeof eff.getKeyframes === 'function') {
          for (const kf of eff.getKeyframes()) {
            for (const key of Object.keys(kf)) {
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

  const allRuns: Record<string, ScenarioMetrics[]> = { S1: [], S2: [], S3: [], S4: [], S5: [] };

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
      // Deterministic first-rAF check on first rich card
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

    // S5: Scroll task list for 5s (reduced to 2s on warmup-free repeats? Keep full 5s on run 0..4)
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
  };
  fs.mkdirSync(path.resolve(process.cwd(), 'bench'), { recursive: true });
  fs.writeFileSync(path.resolve(process.cwd(), 'bench/perf-browser-results.json'), JSON.stringify(outJson, null, 2));

  // Build compact <=40-line markdown summary
  const rows: string[] = [
    '# Real-Browser Performance Report (HOTFIX N+27 / N+28 / N+29 / N+30)',
    '',
    'Emulation: Chromium 412x915 @2.625x DPR, touch, 4x CPU throttle, 5k tasks / 200 habits, 5 runs (median / worst).',
    'N+30 Gates: compositor-only Web Animations (transform/opacity/clip-path/stroke-dashoffset), 80-480ms (enter 200-480ms), overlapping tab panels, CLS=0.',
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

  const summary = rows.slice(0, 40).join('\n') + '\n';
  fs.writeFileSync(path.resolve(process.cwd(), 'docs/PERF_REAL.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }

  // Deterministic gates (timing results remain warnings only)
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

  expect(s1ClsMax, 'S1 CLS sum during dropdown scenarios must be 0').toBe(0);
  expect(totalClsMax, 'S1-S4 interactive scenarios CLS must be 0').toBe(0);
  expect(s1ListenersMax, 'S1 listeners left after close must be 0').toBe(0);
  expect(s1ForcedLoaf.length, 'S1 LoAF >50ms with forced layout must be 0').toBe(0);
  expect(s2Missing, 'S2 all expanded sections must be present on first rAF after tap').toEqual([]);
  expect(s3Missing, 'S3 habit expanded body must be present on first rAF after tap').toEqual([]);
  expect(animViolations, 'N+30 animations must be compositor-only, 80-480ms, and overlap tab switches').toEqual([]);
});
