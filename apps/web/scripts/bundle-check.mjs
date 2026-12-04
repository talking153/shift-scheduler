// Bundle test for AD-15 (the project owner, 2026-12-04): HiGHS is lazy and manager-only.
// Reads dist/.vite/manifest.json after `vite build` and checks:
//  1. The landing entry and every employee route chunk never reach highs, its .wasm or the solver worker:
//     not through static imports, imported assets/CSS, or a file name referenced in their code (new URL(...)).
//  2. The manager board reaches the solver worker, and only as a lazy (dynamic) route chunk.
// Usage: node apps/web/scripts/bundle-check.mjs  (exit 1 on any violation)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const manifest = JSON.parse(fs.readFileSync(path.join(DIST, '.vite', 'manifest.json'), 'utf8'));

// Screens an employee or a cold visitor loads. Add every new employee route here.
const NON_MANAGER = ['index.html', 'src/routes/EmployeeAvailability.tsx'];
const MANAGER_BOARD = 'src/routes/WeekBoard.tsx';
const FORBIDDEN = /highs|solver\.worker|\.wasm$/i;

const forbiddenFiles = new Set();
for (const [key, chunk] of Object.entries(manifest)) {
  if (FORBIDDEN.test(key) || FORBIDDEN.test(chunk.file)) forbiddenFiles.add(path.basename(chunk.file));
  for (const a of chunk.assets ?? []) if (FORBIDDEN.test(a)) forbiddenFiles.add(path.basename(a));
}
if (forbiddenFiles.size === 0) fail('no HiGHS/worker files found in the build at all: the check would pass vacuously');

// Static closure: what the browser loads when this chunk loads (static imports + their assets/CSS).
function closure(key, seen = new Set()) {
  if (seen.has(key)) return seen;
  const chunk = manifest[key];
  if (!chunk) fail(`manifest has no entry ${key}`);
  seen.add(key);
  for (const k of chunk.imports ?? []) closure(k, seen);
  return seen;
}
function filesOf(keys) {
  const files = [];
  for (const k of keys) {
    const c = manifest[k];
    files.push(c.file, ...(c.css ?? []), ...(c.assets ?? []));
  }
  return files;
}

const errors = [];
for (const route of NON_MANAGER) {
  const keys = closure(route);
  for (const f of filesOf(keys)) {
    if (forbiddenFiles.has(path.basename(f))) errors.push(`${route} loads ${f}`);
    if (f.endsWith('.js')) {
      const code = fs.readFileSync(path.join(DIST, f), 'utf8');
      for (const ff of forbiddenFiles) if (code.includes(ff)) errors.push(`${route}: ${f} references ${ff}`);
      if (/['"]highs['"]/.test(code)) errors.push(`${route}: ${f} mentions the highs module`);
    }
  }
}

// Manager board: lazy, and it does reach the worker.
const board = manifest[MANAGER_BOARD];
if (!board?.isDynamicEntry) errors.push(`${MANAGER_BOARD} is not a lazy (dynamic) chunk`);
for (const route of NON_MANAGER) if (closure(route).has(MANAGER_BOARD)) errors.push(`${route} statically imports the manager board`);
const boardCode = board ? fs.readFileSync(path.join(DIST, board.file), 'utf8') : '';
if (![...forbiddenFiles].some((ff) => ff.startsWith('solver.worker') && boardCode.includes(ff))) errors.push(`${MANAGER_BOARD} does not reference the solver worker`);

if (errors.length) fail(errors.join('\n'));
console.log(`bundle-check ok: ${NON_MANAGER.length} non-manager entries never reach ${[...forbiddenFiles].join(', ')}; the manager board loads the worker lazily.`);

function fail(msg) {
  console.error(`bundle-check FAILED (AD-15):\n${msg}`);
  process.exit(1);
}
