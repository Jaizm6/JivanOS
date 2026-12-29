import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUNDLE_BUDGETS,
  evaluateBundleBudgets,
  measureDistBundles,
} from '../../../scripts/checkBundleBudget.mjs';

const DIST_ASSETS_DIR = path.resolve(process.cwd(), 'dist/assets');

describe('Production Bundle Budget Guard (HOTFIX N+23)', () => {
  it('keeps entry, initial total, largest lazy chunk, and precache within tightened budgets', () => {
    if (!fs.existsSync(DIST_ASSETS_DIR)) {
      return;
    }

    const metrics = measureDistBundles();
    const failures = evaluateBundleBudgets(metrics);

    expect(metrics.entryRawKB, `Main entry raw ${metrics.entryRawKB.toFixed(2)} KiB exceeded ${BUNDLE_BUDGETS.entryRawKB} KiB`).toBeLessThanOrEqual(BUNDLE_BUDGETS.entryRawKB);
    expect(metrics.entryGzipKB, `Main entry gzip ${metrics.entryGzipKB.toFixed(2)} KiB exceeded ${BUNDLE_BUDGETS.entryGzipKB} KiB`).toBeLessThanOrEqual(BUNDLE_BUDGETS.entryGzipKB);
    expect(metrics.initialTotalGzipKB, `Initial JS+CSS gzip ${metrics.initialTotalGzipKB.toFixed(2)} KiB exceeded ${BUNDLE_BUDGETS.initialTotalGzipKB} KiB`).toBeLessThanOrEqual(BUNDLE_BUDGETS.initialTotalGzipKB);
    expect(metrics.largestLazyGzipKB, `Largest lazy chunk gzip ${metrics.largestLazyGzipKB.toFixed(2)} KiB exceeded ${BUNDLE_BUDGETS.largestLazyGzipKB} KiB`).toBeLessThanOrEqual(BUNDLE_BUDGETS.largestLazyGzipKB);
    expect(metrics.precacheRawKB, `Precache raw ${metrics.precacheRawKB.toFixed(2)} KiB exceeded ${BUNDLE_BUDGETS.precacheRawKB} KiB`).toBeLessThanOrEqual(BUNDLE_BUDGETS.precacheRawKB);

    // Ensure empty placeholder vendor shells do not creep back
    for (const f of metrics.allAssetFiles) {
      if (/^vendor-(charts|motion)-.*\.js$/.test(f)) {
        const size = fs.statSync(path.join(DIST_ASSETS_DIR, f)).size;
        expect(size, `Unexpected tiny vendor shell ${f} (${size} bytes)`).toBeGreaterThan(2048);
      }
    }

    expect(failures, failures.join('\n')).toEqual([]);
  });
});
