import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

export const BUNDLE_BUDGETS = {
  entryRawKB: 988, // measured 897.29 KiB + 10%
  entryGzipKB: 272, // measured 247.24 KiB + 10%
  initialTotalGzipKB: 434, // measured 394.03 KiB + 10%
  largestLazyGzipKB: 131, // measured 118.46 KiB + 10%
  precacheRawKB: 48, // measured 43.57 KiB + 10%
};

export const FORBIDDEN_ENTRY_TOKENS = [
  'recharts',
  'megajs',
  '@google/genai',
  'sampleData',
  'BackupSyncScreen',
  'DevPerfOverlay',
  'identitytoolkit.googleapis.com',
  '@firebase/auth',
  'firebase/auth',
];

export const FORBIDDEN_ENTRY_MODULES = [
  'quotesData.json',
  'node_modules/firebase',
  'node_modules/megajs',
  'MEGASyncProvider.ts',
  'GoogleDriveProvider.ts',
  'DropboxProvider.ts',
  'BackupSyncScreen.tsx',
  'sampleData.ts',
  'DevPerfOverlay.tsx',
];

export const REQUIRED_SPLIT_PREFIXES = [
  'SettingsManager-',
  'NotificationDrawer-',
  'TaskFormModal-',
  'ActivityManager-',
  'ScheduleEventModal-',
  'vendor-react-',
  'vendor-icons-',
  'vendor-firebase-',
  'GoogleDriveProvider-',
  'DropboxProvider-',
  'MEGASyncProvider-',
  'quotesData-',
];

export function measureDistBundles(rootDir = process.cwd()) {
  const distDir = path.resolve(rootDir, 'dist');
  const assetsDir = path.join(distDir, 'assets');
  const htmlPath = path.join(distDir, 'index.html');
  const swPath = path.resolve(rootDir, 'public/sw.js');

  if (!fs.existsSync(assetsDir) || !fs.existsSync(htmlPath)) {
    throw new Error('dist/ build output not found. Run production vite build first.');
  }

  const html = fs.readFileSync(htmlPath, 'utf8');
  const initialRefs = new Set();
  for (const m of html.matchAll(/(?:src|href)="\/?(assets\/[^"]+)"/g)) {
    initialRefs.add(m[1]);
  }

  const initialAssets = [];
  let initialTotalRawBytes = 0;
  let initialTotalGzipBytes = 0;
  for (const rel of [...initialRefs].sort()) {
    const abs = path.join(distDir, rel);
    if (!fs.existsSync(abs)) continue;
    const buf = fs.readFileSync(abs);
    const gz = zlib.gzipSync(buf).byteLength;
    initialAssets.push({ file: rel, rawBytes: buf.byteLength, gzipBytes: gz });
    initialTotalRawBytes += buf.byteLength;
    initialTotalGzipBytes += gz;
  }

  const files = fs.readdirSync(assetsDir);
  const entryChunk = files.find(f => /^index-.*\.js$/.test(f));
  if (!entryChunk) {
    throw new Error('Expected dist/assets/index-*.js to exist.');
  }
  const entryBuf = fs.readFileSync(path.join(assetsDir, entryChunk));
  const entryRawBytes = entryBuf.byteLength;
  const entryGzipBytes = zlib.gzipSync(entryBuf).byteLength;
  const entryCode = entryBuf.toString('utf8');

  let largestLazy = { file: '', rawBytes: 0, gzipBytes: 0 };
  for (const f of files) {
    if (!f.endsWith('.js') || initialRefs.has(`assets/${f}`)) continue;
    const buf = fs.readFileSync(path.join(assetsDir, f));
    const gz = zlib.gzipSync(buf).byteLength;
    if (gz > largestLazy.gzipBytes) {
      largestLazy = { file: `assets/${f}`, rawBytes: buf.byteLength, gzipBytes: gz };
    }
  }

  let precacheRawBytes = 0;
  const precacheFiles = [];
  if (fs.existsSync(swPath)) {
    const swText = fs.readFileSync(swPath, 'utf8');
    const blockMatch = swText.match(/const PRECACHE_ASSETS = \[([\s\S]*?)\];/);
    if (blockMatch) {
      const entries = [...blockMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map(m => m[1]);
      for (const entry of entries) {
        if (entry === '/') continue;
        const abs = path.join(distDir, entry.replace(/^\//, ''));
        if (fs.existsSync(abs)) {
          const size = fs.statSync(abs).size;
          precacheRawBytes += size;
          precacheFiles.push({ file: entry, rawBytes: size });
        }
      }
    }
  }

  return {
    entryChunk,
    entryRawBytes,
    entryGzipBytes,
    entryRawKB: entryRawBytes / 1024,
    entryGzipKB: entryGzipBytes / 1024,
    initialAssets,
    initialRefs: [...initialRefs].sort(),
    initialTotalRawBytes,
    initialTotalGzipBytes,
    initialTotalGzipKB: initialTotalGzipBytes / 1024,
    largestLazy,
    largestLazyGzipKB: largestLazy.gzipBytes / 1024,
    precacheFiles,
    precacheRawBytes,
    precacheRawKB: precacheRawBytes / 1024,
    allAssetFiles: files,
    entryCode,
  };
}

export function evaluateBundleBudgets(metrics) {
  const failures = [];
  if (metrics.entryRawKB > BUNDLE_BUDGETS.entryRawKB) {
    failures.push(`Entry raw ${metrics.entryRawKB.toFixed(2)} KiB > ${BUNDLE_BUDGETS.entryRawKB} KiB`);
  }
  if (metrics.entryGzipKB > BUNDLE_BUDGETS.entryGzipKB) {
    failures.push(`Entry gzip ${metrics.entryGzipKB.toFixed(2)} KiB > ${BUNDLE_BUDGETS.entryGzipKB} KiB`);
  }
  if (metrics.initialTotalGzipKB > BUNDLE_BUDGETS.initialTotalGzipKB) {
    failures.push(`Initial JS+CSS gzip ${metrics.initialTotalGzipKB.toFixed(2)} KiB > ${BUNDLE_BUDGETS.initialTotalGzipKB} KiB`);
  }
  if (metrics.largestLazyGzipKB > BUNDLE_BUDGETS.largestLazyGzipKB) {
    failures.push(`Largest lazy chunk gzip ${metrics.largestLazyGzipKB.toFixed(2)} KiB (${metrics.largestLazy.file}) > ${BUNDLE_BUDGETS.largestLazyGzipKB} KiB`);
  }
  if (metrics.precacheRawKB > BUNDLE_BUDGETS.precacheRawKB) {
    failures.push(`Precache raw ${metrics.precacheRawKB.toFixed(2)} KiB > ${BUNDLE_BUDGETS.precacheRawKB} KiB`);
  }
  for (const prefix of REQUIRED_SPLIT_PREFIXES) {
    if (!metrics.allAssetFiles.some(f => f.startsWith(prefix) && f.endsWith('.js'))) {
      failures.push(`Missing required split chunk starting with ${prefix}`);
    }
  }
  for (const ref of metrics.initialRefs) {
    if (/vendor-firebase-|quotesData-|MEGASyncProvider-|main\.browser-es-/.test(ref)) {
      failures.push(`Lazy chunk ${ref} must NOT be preloaded in dist/index.html`);
    }
  }
  for (const token of FORBIDDEN_ENTRY_TOKENS) {
    if (metrics.entryCode.includes(token)) {
      failures.push(`Forbidden token "${token}" leaked into ${metrics.entryChunk}`);
    }
  }
  const reportPath = path.resolve(process.cwd(), 'docs/BUNDLE_REPORT.md');
  if (fs.existsSync(reportPath)) {
    const report = fs.readFileSync(reportPath, 'utf8');
    const header = `### \`assets/${metrics.entryChunk}\``;
    const startIdx = report.indexOf(header);
    if (startIdx >= 0) {
      const rest = report.slice(startIdx + header.length);
      const nextHeading = rest.indexOf('\n### ');
      const section = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest;
      for (const mod of FORBIDDEN_ENTRY_MODULES) {
        if (section.includes(mod)) {
          failures.push(`Forbidden module "${mod}" appears in entry chunk report for ${metrics.entryChunk}`);
        }
      }
    }
  }
  return failures;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const metrics = measureDistBundles();
  const failures = evaluateBundleBudgets(metrics);
  console.log(
    [
      'Bundle Budget Check (binary KiB = 1024 B):',
      `  Entry raw:           ${metrics.entryRawKB.toFixed(2)} / ${BUNDLE_BUDGETS.entryRawKB} KiB (${metrics.entryChunk})`,
      `  Entry gzip:          ${metrics.entryGzipKB.toFixed(2)} / ${BUNDLE_BUDGETS.entryGzipKB} KiB`,
      `  Initial JS+CSS gzip: ${metrics.initialTotalGzipKB.toFixed(2)} / ${BUNDLE_BUDGETS.initialTotalGzipKB} KiB`,
      `  Largest lazy gzip:   ${metrics.largestLazyGzipKB.toFixed(2)} / ${BUNDLE_BUDGETS.largestLazyGzipKB} KiB (${metrics.largestLazy.file})`,
      `  Precache raw:        ${metrics.precacheRawKB.toFixed(2)} / ${BUNDLE_BUDGETS.precacheRawKB} KiB`,
    ].join('\n')
  );
  if (failures.length > 0) {
    console.error('\nBUNDLE BUDGET FAILED:\n' + failures.map(f => `  - ${f}`).join('\n'));
    process.exit(1);
  }
  console.log('\nPASS: All bundle byte budgets and lazy-split guards satisfied.');
}
