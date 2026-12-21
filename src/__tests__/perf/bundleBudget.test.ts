import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';

const DIST_ASSETS_DIR = path.resolve(process.cwd(), 'dist/assets');

describe('Production Bundle Budget Guard', () => {
  it('keeps main entry chunk within budget and lazy modules split out', () => {
    if (!fs.existsSync(DIST_ASSETS_DIR)) {
      return;
    }

    const files = fs.readdirSync(DIST_ASSETS_DIR);
    const indexChunk = files.find(f => /^index-.*\.js$/.test(f));
    expect(indexChunk, 'Expected dist/assets/index-*.js to exist').toBeTruthy();

    const indexPath = path.join(DIST_ASSETS_DIR, indexChunk!);
    const rawBuf = fs.readFileSync(indexPath);
    const gzipBuf = zlib.gzipSync(rawBuf);
    const rawKB = rawBuf.byteLength / 1024;
    const gzipKB = gzipBuf.byteLength / 1024;

    // Permanent budget (BEFORE Speed Pass: 2,944.8 kB raw / 669.3 kB gzip)
    expect(rawKB, `Main entry raw size ${rawKB.toFixed(1)} kB exceeded 1600 kB`).toBeLessThanOrEqual(1600);
    expect(gzipKB, `Main entry gzip size ${gzipKB.toFixed(1)} kB exceeded 400 kB`).toBeLessThanOrEqual(400);

    // Ensure heavy lazy routes & modals stay emitted as separate split chunks
    for (const expectedPrefix of [
      'SettingsManager-',
      'NotificationDrawer-',
      'TaskFormModal-',
      'ActivityManager-',
      'ScheduleEventModal-',
      'vendor-react-',
      'vendor-icons-',
      'vendor-firebase-',
    ]) {
      expect(
        files.some(f => f.startsWith(expectedPrefix) && f.endsWith('.js')),
        `Expected split chunk starting with ${expectedPrefix}`
      ).toBe(true);
    }

    // Ensure empty placeholder vendor shells do not creep back
    for (const f of files) {
      if (/^vendor-(charts|motion)-.*\.js$/.test(f)) {
        const size = fs.statSync(path.join(DIST_ASSETS_DIR, f)).size;
        expect(size, `Unexpected tiny vendor shell ${f} (${size} bytes)`).toBeGreaterThan(2048);
      }
    }

    // Ensure heavy non-eager libraries never leak into main entry chunk
    const indexCode = rawBuf.toString('utf8');
    for (const forbidden of ['recharts', 'megajs', '@google/genai', 'sampleData', 'BackupSyncScreen']) {
      expect(indexCode.includes(forbidden), `Forbidden token "${forbidden}" leaked into ${indexChunk}`).toBe(false);
    }
  });
});
