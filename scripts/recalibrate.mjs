#!/usr/bin/env node
/**
 * Minimal-Token Project Landscape Scanner (Zero Dependencies)
 * Usage: node scripts/recalibrate.mjs [--out .recalibrate.txt]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const IGNORE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.wrangler', '.vite', '.next', 'coverage', '.cache'
]);
const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.sql', '.css', '.json']);
const IGNORE_FILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);

function sh(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'n/a';
  }
}

function shortHash(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 6);
}

function extractSymbols(content, ext) {
  if (ext === '.json' || ext === '.css' || ext === '.sql') return [];
  const syms = new Set();
  const patterns = [
    /export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|type|interface|enum)\s+([A-Za-z0-9_]+)/g,
    /export\s*\{([^}]+)\}/g
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(content)) !== null) {
      m[1].split(',').forEach((s) => {
        const clean = s.trim().split(/\s+as\s+/)[0].trim();
        if (clean && clean.length <= 36) syms.add(clean);
      });
    }
  }
  return [...syms].slice(0, 12);
}

function extractMarkers(content) {
  const markers = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/\/\/\s*(TODO|FIXME|BUG|ANCHOR):\s*(.+)/i);
    if (m) markers.push(`L${i + 1}:${m[1].toUpperCase()}:${m[2].trim().slice(0, 60)}`);
  }
  return markers.slice(0, 5);
}

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name) || IGNORE_FILES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else {
      const ext = path.extname(entry.name);
      if (!CODE_EXTS.has(ext)) continue;
      const rel = path.relative(ROOT, full).replace(/\\/g, '/');
      const raw = fs.readFileSync(full);
      const text = raw.toString('utf8');
      const lines = text.split('\n').length;
      const syms = extractSymbols(text, ext);
      const todos = extractMarkers(text);
      results.push({ rel, lines, hash: shortHash(raw), syms, todos });
    }
  }
  return results;
}

function getPkgSummary() {
  const pkgPath = path.join(ROOT, 'package.json');
  if (!fs.existsSync(pkgPath)) return 'none';
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const deps = Object.keys(pkg.dependencies || {});
    const dev = Object.keys(pkg.devDependencies || {});
    return `deps=[${deps.join(',')}] dev=[${dev.join(',')}]`;
  } catch {
    return 'parse_err';
  }
}

function buildSnapshot() {
  const branch = sh('git rev-parse --abbrev-ref HEAD');
  const head = sh('git log -1 --format="%h %s"');
  const dirty = sh('git status --short').split('\n').filter(Boolean).map((l) => l.trim()).join('; ') || 'clean';
  const files = walk(ROOT).sort((a, b) => a.rel.localeCompare(b.rel));
  const totalLines = files.reduce((acc, f) => acc + f.lines, 0);

  const out = [
    `[LANDSCAPE_SCAN | files:${files.length} | loc:${totalLines}]`,
    `GIT: ${branch} @ ${head} | dirty: ${dirty}`,
    `PKG: ${getPkgSummary()}`,
    `FILES (path | loc | sha6 | exports):`
  ];

  const allTodos = [];
  for (const f of files) {
    const symStr = f.syms.length ? ` | exp:[${f.syms.join(',')}]` : '';
    out.push(`- ${f.rel} (${f.lines}L,${f.hash})${symStr}`);
    for (const t of f.todos) allTodos.push(`- ${f.rel} ${t}`);
  }

  if (allTodos.length) {
    out.push(`MARKERS:`);
    out.push(...allTodos);
  }
  return out.join('\n');
}

const snapshot = buildSnapshot();
const outIdx = process.argv.indexOf('--out');
if (outIdx !== -1 && process.argv[outIdx + 1]) {
  fs.writeFileSync(path.resolve(ROOT, process.argv[outIdx + 1]), snapshot, 'utf8');
  console.log(`Saved landscape snapshot (${snapshot.length} chars) to ${process.argv[outIdx + 1]}`);
} else {
  console.log(snapshot);
}