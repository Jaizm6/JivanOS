export const MAX_DIAG_RECORDS = 40;
export const MAX_REPORT_LINES = 45;

export interface OpacitySample {
  inDom: boolean;
  opacity: number | null;
}

export interface MotionDiagRecordLike {
  path: string;
  type: 'open' | 'close';
  tFinishMs: number | null;
  tRemovedMs: number | 'kept' | null;
  actualDurationMs: number;
  direction: string;
  visibleSpan: number;
  sample16ms: OpacitySample | null;
  sample100ms: OpacitySample | null;
  sampleHalfMs: OpacitySample | null;
  startHeightPx?: number;
  bodyHeight16ms?: number | null;
  bodyHeight100ms?: number | null;
  nextRowDelta16ms?: number | null;
  maxFrameMs: number;
  framesOver50: number;
  postCloseWorkMs: number;
  loafMaxMs: number;
  loafFile: string | null;
  _first100MaxMs?: number;
}

export interface DiagnosticSuspect {
  code:
    | 'EXIT-INSTANT'
    | 'EXIT-FRONT-LOADED'
    | 'CLOSED-FIRST'
    | 'REDUCED-MODE-ACTIVE'
    | 'SLOW-CLOSE-FRAME'
    | 'LONG-FRAME';
  message: string;
  path?: string;
}

export interface MotionDiagEnv {
  appVersion: string;
  buildDate: string;
  userAgentShort: string;
  dpr: number;
  cores: number | string;
  memoryGb: number | string;
  prefersReduced: boolean;
  animSetting: string;
  speedSetting: string;
  slowMo3x: boolean;
  guardMode: 'Normal' | 'Reduced';
  guardReason: string | null;
  guardSlowCount: number;
  expandMode?: 'grid' | 'fallback';
  popoverApi: boolean;
  cssAnchor: boolean;
  linearEasing: boolean;
  waapi: boolean;
  visibilityState: string;
  loafSupported: boolean;
}

/**
 * Pure suspect rule engine shared by the in-app diagnostics screen and the
 * real-browser Playwright harness (`tests/perf-browser/dropdown-jank.spec.ts`).
 */
export function evaluateMotionSuspects(
  env: Pick<MotionDiagEnv, 'prefersReduced' | 'guardMode' | 'guardReason'>,
  items: ReadonlyArray<
    Pick<
      MotionDiagRecordLike,
      | 'path'
      | 'type'
      | 'tFinishMs'
      | 'tRemovedMs'
      | 'actualDurationMs'
      | 'visibleSpan'
      | 'sample16ms'
      | 'postCloseWorkMs'
      | 'maxFrameMs'
      | 'framesOver50'
      | '_first100MaxMs'
    > & { direction?: string; bodyHeight16ms?: number | null }
  >
): DiagnosticSuspect[] {
  const suspects: DiagnosticSuspect[] = [];
  const seen = new Set<string>();
  const pushOnce = (s: DiagnosticSuspect) => {
    const key = `${s.code}:${s.path ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    suspects.push(s);
  };

  if (env.prefersReduced || env.guardMode === 'Reduced') {
    pushOnce({
      code: 'REDUCED-MODE-ACTIVE',
      message: `prefers-reduced-motion=${env.prefersReduced} guard=${env.guardMode}${env.guardReason ? ` (${env.guardReason})` : ''}`,
    });
  }

  for (const r of items) {
    if (r.type === 'close') {
      const removedEarly =
        (typeof r.tRemovedMs === 'number' &&
          r.actualDurationMs > 0 &&
          r.tRemovedMs < r.actualDurationMs * 0.8) ||
        (r.sample16ms !== null && !r.sample16ms.inDom);
      if (removedEarly) {
        pushOnce({
          code: 'EXIT-INSTANT',
          path: r.path,
          message: `EXIT-INSTANT: ${r.path} removed before animation finished`,
        });
      }
      if (typeof r.bodyHeight16ms === 'number' && r.bodyHeight16ms < 0.9) {
        pushOnce({
          code: 'CLOSED-FIRST',
          path: r.path,
          message: `CLOSED-FIRST: ${r.path} height ${(r.bodyHeight16ms * 100).toFixed(0)}% at +16ms (<90%)`,
        });
      }
      // CSS Grid row transitions use Material standard (0.4,0,0.2,1 -> span 0.452); WAAPI exits must remain >= 0.55
      const minSpan = r.direction === 'grid' ? 0.45 : 0.55;
      if (r.visibleSpan < minSpan) {
        pushOnce({
          code: 'EXIT-FRONT-LOADED',
          path: r.path,
          message: `EXIT-FRONT-LOADED: ${r.path} visible span ${r.visibleSpan.toFixed(2)} below ${minSpan.toFixed(2)}`,
        });
      }
      if (r.postCloseWorkMs > 8 || ((r._first100MaxMs ?? 0) > 8 && r.postCloseWorkMs > 0)) {
        const workMs = Math.max(r.postCloseWorkMs, r._first100MaxMs ?? 0);
        if (workMs > 8) {
          pushOnce({
            code: 'SLOW-CLOSE-FRAME',
            path: r.path,
            message: `SLOW-CLOSE-FRAME: ${r.path} work ${workMs.toFixed(1)}ms (>8ms in first 100ms)`,
          });
        }
      }
      if (r.framesOver50 > 0 || r.maxFrameMs > 50) {
        pushOnce({
          code: 'LONG-FRAME',
          path: r.path,
          message: `LONG-FRAME: ${r.path} max frame ${r.maxFrameMs.toFixed(1)}ms (>50ms during exit)`,
        });
      }
    }
  }
  return suspects;
}

/**
 * Formats the compact <= 45-line monospace report.
 * Strictly zero user text — only path names, numbers, environment caps, and flags.
 */
export function formatMotionDiagnosticsReportFromData(
  env: MotionDiagEnv,
  items: ReadonlyArray<MotionDiagRecordLike>
): string {
  const suspects = evaluateMotionSuspects(env, items);
  const expandLabel = env.expandMode ?? 'grid';
  const headerLines = [
    `JivanOS Motion Diag v${env.appVersion} (${env.buildDate}) ${env.userAgentShort}`,
    `dev: dpr=${env.dpr} cores=${env.cores} mem=${env.memoryGb}GB vis=${env.visibilityState}`,
    `cfg: prm=${env.prefersReduced} anim=${env.animSetting} spd=${env.speedSetting} slow3x=${env.slowMo3x}`,
    `grd: ${env.guardMode} slow=${env.guardSlowCount}${env.guardReason ? ` r=${env.guardReason}` : ''}`,
    `cap: pop=${env.popoverApi ? 1 : 0} anc=${env.cssAnchor ? 1 : 0} lin=${env.linearEasing ? 1 : 0} waa=${env.waapi ? 1 : 0} exp=${expandLabel} ${env.loafSupported ? 'LoAF=1' : 'LoAF unsupported'}`,
    `--- recent (${items.length}/${MAX_DIAG_RECORDS}) ---`,
  ];

  const suspectHeader = `--- suspects (${suspects.length}) ---`;
  const maxSuspectLines = Math.min(suspects.length, 6);
  const suspectLines =
    suspects.length === 0
      ? ['none']
      : suspects
          .slice(0, maxSuspectLines)
          .map((s) => `${s.code}: ${s.message.replace(`${s.code}: `, '')}`);

  const availableForRows = Math.max(
    1,
    MAX_REPORT_LINES - headerLines.length - 1 - Math.max(1, suspectLines.length)
  );
  const visibleItems = items.slice(-availableForRows);

  const rowLines =
    visibleItems.length === 0
      ? ['(no interactions recorded)']
      : visibleItems.map((r) => {
          const s16 = r.sample16ms ? `${r.sample16ms.inDom ? 1 : 0}/${r.sample16ms.opacity ?? '-'}` : '-';
          const s100 = r.sample100ms
            ? `${r.sample100ms.inDom ? 1 : 0}/${r.sample100ms.opacity ?? '-'}`
            : '-';
          const sH = r.sampleHalfMs
            ? `${r.sampleHalfMs.inDom ? 1 : 0}/${r.sampleHalfMs.opacity ?? '-'}`
            : '-';
          const h16 = typeof r.bodyHeight16ms === 'number' ? ` h16=${r.bodyHeight16ms.toFixed(2)}` : '';
          const h100 = typeof r.bodyHeight100ms === 'number' ? ` h100=${r.bodyHeight100ms.toFixed(2)}` : '';
          const rem = r.tRemovedMs === null ? '-' : r.tRemovedMs === 'kept' ? 'kept' : `${r.tRemovedMs}ms`;
          const loaf = r.loafMaxMs > 0 ? ` L=${r.loafMaxMs}${r.loafFile ? `@${r.loafFile}` : ''}` : '';
          const work = r.postCloseWorkMs > 0 ? ` w=${r.postCloseWorkMs}` : '';
          return `${r.type === 'close' ? 'X' : 'O'} ${r.path} ${r.actualDurationMs}ms(${r.direction}) sp=${r.visibleSpan.toFixed(2)} f=${r.tFinishMs ?? '-'} r=${rem} o16=${s16} o100=${s100} oH=${sH}${h16}${h100} mx=${r.maxFrameMs}${work}${loaf}`;
        });

  return [...headerLines, ...rowLines, suspectHeader, ...suspectLines]
    .slice(0, MAX_REPORT_LINES)
    .join('\n');
}
