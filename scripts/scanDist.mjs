import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ALLOWLIST_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'scanDist.allow.json'
);

export const SCAN_PATTERNS = [
  {
    name: 'google_api_key',
    regex: /AIza[0-9A-Za-z_-]{35}/g,
  },
  {
    name: 'private_key_block',
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  },
  {
    name: 'client_secret_literal',
    regex: /client_secret/g,
  },
  {
    name: 'github_pat',
    regex: /ghp_[A-Za-z0-9]{36}/g,
  },
  {
    name: 'aws_access_key',
    regex: /AKIA[0-9A-Z]{16}/g,
  },
];

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.bmp',
  '.avif',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.wasm',
  '.pdf',
  '.zip',
  '.gz',
  '.br',
  '.mp3',
  '.wav',
  '.ogg',
  '.mp4',
  '.webm',
]);

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

export function sha256Hex(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/**
 * Loads and strictly validates scripts/scanDist.allow.json.
 * Fails closed (throws) on missing file, invalid JSON, or malformed schema.
 */
export function loadAllowlist(allowlistPath = DEFAULT_ALLOWLIST_PATH) {
  const resolved = path.resolve(allowlistPath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Allowlist file not found: ${resolved}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (err) {
    throw new Error(
      `Malformed allowlist JSON in ${resolved}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Malformed allowlist in ${resolved}: root must be a JSON object`);
  }

  if (!Array.isArray(parsed.allowedGoogleApiKeySha256)) {
    throw new Error(
      `Malformed allowlist in ${resolved}: "allowedGoogleApiKeySha256" must be an array`
    );
  }

  const allowedHashes = new Set();
  for (let i = 0; i < parsed.allowedGoogleApiKeySha256.length; i += 1) {
    const entry = parsed.allowedGoogleApiKeySha256[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Malformed allowlist entry at index ${i} in ${resolved}: expected object`);
    }
    if (entry.kind !== 'firebase_web_api_key') {
      throw new Error(
        `Malformed allowlist entry at index ${i} in ${resolved}: kind must be "firebase_web_api_key"`
      );
    }
    if (typeof entry.sha256 !== 'string' || !SHA256_HEX_RE.test(entry.sha256)) {
      throw new Error(
        `Malformed allowlist entry at index ${i} in ${resolved}: sha256 must be a 64-char hex digest`
      );
    }
    allowedHashes.add(entry.sha256.toLowerCase());
  }

  return allowedHashes;
}

/**
 * Scans a single text string for forbidden secret patterns.
 * Only google_api_key matches whose SHA-256 hash is in allowedGoogleApiKeySha256 are exempted.
 * Returns only metadata (file, rule, line, column) — never the matched secret value.
 */
export function scanContent(content, filePath = '<memory>', options = {}) {
  const findings = [];
  if (typeof content !== 'string' || !content) return findings;

  const allowedHashes =
    options.allowedGoogleApiKeySha256 instanceof Set
      ? options.allowedGoogleApiKeySha256
      : new Set(
          Array.isArray(options.allowedGoogleApiKeySha256)
            ? options.allowedGoogleApiKeySha256.map((h) => String(h).toLowerCase())
            : []
        );

  for (const pattern of SCAN_PATTERNS) {
    const re = new RegExp(pattern.regex.source, pattern.regex.flags);
    let match;
    while ((match = re.exec(content)) !== null) {
      if (pattern.name === 'google_api_key' && allowedHashes.size > 0) {
        const digest = sha256Hex(match[0]);
        if (allowedHashes.has(digest)) {
          continue;
        }
      }
      const idx = match.index;
      const before = content.slice(0, idx);
      const line = before.split('\n').length;
      const lastNl = before.lastIndexOf('\n');
      const column = idx - lastNl;
      findings.push({
        file: filePath,
        rule: pattern.name,
        line,
        column,
      });
    }
  }
  return findings;
}

function collectFiles(rootDir, currentDir = rootDir, out = []) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rootDir, fullPath, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!BINARY_EXTENSIONS.has(ext)) {
        out.push(fullPath);
      }
    }
  }
  return out;
}

/**
 * Scans all non-binary files inside distDir using the SHA-256 Firebase web key allowlist.
 * Fails closed if distDir is missing or the allowlist file is missing/malformed.
 */
export function scanDistDir(distDir, options = {}) {
  const resolved = path.resolve(distDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`dist directory not found: ${resolved}`);
  }

  const allowedHashes =
    options.allowedGoogleApiKeySha256 instanceof Set
      ? options.allowedGoogleApiKeySha256
      : loadAllowlist(options.allowlistPath || DEFAULT_ALLOWLIST_PATH);

  const files = collectFiles(resolved);
  const findings = [];
  for (const filePath of files) {
    const rel = path.relative(resolved, filePath).split(path.sep).join('/');
    const text = fs.readFileSync(filePath, 'utf8');
    findings.push(...scanContent(text, rel, { allowedGoogleApiKeySha256: allowedHashes }));
  }
  return {
    scannedFiles: files.length,
    findings,
  };
}

function runCli() {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(process.cwd(), 'dist');
  const allowlistPath = process.argv[3] ? path.resolve(process.argv[3]) : DEFAULT_ALLOWLIST_PATH;
  let result;
  try {
    result = scanDistDir(targetDir, { allowlistPath });
  } catch (err) {
    console.error(`[scanDist] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }

  if (result.findings.length > 0) {
    console.error(`[scanDist] FAILED: found ${result.findings.length} secret pattern match(es) in ${targetDir}:`);
    for (const f of result.findings) {
      console.error(`  - ${f.file}:${f.line}:${f.column} (${f.rule})`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(`[scanDist] OK: scanned ${result.scannedFiles} file(s) in ${targetDir} — zero non-allowlisted secret patterns found.`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  runCli();
}
