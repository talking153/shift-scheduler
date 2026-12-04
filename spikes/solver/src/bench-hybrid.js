// Hybrid candidates (ADR-001 options 3 and 4) on the tuning set AND the held-out set, one fresh process per solve
// (same as bench.js). Gaps use the best bound known for each week: results.json bounds plus the hybrids' own HiGHS
// bounds. Also checks INV-8 (5 identical non-empty runs) for each hybrid.
// Usage: node src/bench-hybrid.js   (run after bench.js; reads results/results.json and results/instances/*.model.json)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { generateInstance, buildModel } from './generate.js';
import { validate } from './validate.js';
import { evaluate } from './evaluate.js';
import { HELDOUT } from './heldout.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const NODES = Number(process.env.HIGHS_NODES || 50);
const ITERS = Number(process.env.HEUR_ITERS || 1000000);
const MODES = ['hybrid-race', 'hybrid-warm'];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'results/results.json'), 'utf8'));

const weeks = [
  ...Array.from({ length: 20 }, (_, i) => ({ seed: i + 1, variant: 'standard', set: 'tuning' })),
  ...[1, 2, 3].map((seed) => ({ seed, variant: 'tight', set: 'tuning' })),
  ...HELDOUT.map((w) => ({ ...w, set: 'heldout' })),
];
const dir = path.join(ROOT, 'results', 'instances', 'hybrid');
fs.mkdirSync(dir, { recursive: true });
const run = (mode, mf, extra = []) => {
  const of = path.join(os.tmpdir(), `hyb-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  const t = performance.now();
  const p = spawnSync(process.execPath, [path.join(ROOT, 'src/run-one.js'), mode, mf, of, '--time', '60', '--nodes', String(NODES), '--iters', String(ITERS), ...extra], { encoding: 'utf8' });
  const wallMs = performance.now() - t;
  if (p.status !== 0) throw new Error(`${mode} failed: ${p.stderr}`);
  const r = JSON.parse(fs.readFileSync(of, 'utf8'));
  fs.rmSync(of, { force: true });
  return { ...r, wallMs };
};
const canon = (r) => createHash('sha256').update(JSON.stringify(r.assignments.map((x) => `${x.e}|${x.s}|${x.role}`).sort())).digest('hex').slice(0, 16);

const out = { meta: { date: new Date().toISOString(), cpu: os.cpus()[0].model, nodes: NODES, iters: ITERS }, runs: [], determinism: {} };
for (const w of weeks) {
  const inst = generateInstance(w);
  const model = buildModel(inst);
  const mf = path.join(dir, `${inst.id}.model.json`);
  fs.writeFileSync(mf, JSON.stringify(model));
  for (const mode of MODES) {
    const r = run(mode, mf);
    const ev = evaluate(model, r.assignments);
    const row = {
      solver: mode, instance: inst.id, set: w.set, objective: ev.objective, components: ev.components, selfBound: r.bound,
      firstObjective: r.first.objective, firstMs: r.first.ms, improved: r.stats.improved, warmStart: r.stats.warmStart ?? null,
      wallMs: r.wallMs, solveMs: r.stats.solveMs, highsMs: r.stats.highsMs, loadMs: r.stats.loadMs, nodes: r.stats.nodes, status: r.status,
      violations: validate(inst, r.assignments).length, assigned: r.assignments.length, unfilled: ev.unfilled,
    };
    out.runs.push(row);
    log(inst.id, mode, `first=${row.firstObjective} (${row.firstMs.toFixed(0)}ms) final=${row.objective} bound=${row.selfBound?.toFixed(0)} improved=${row.improved} wall=${row.wallMs.toFixed(0)}ms viol=${row.violations}`);
  }
}
// Best bound per week: max over results.json exact runs and the hybrids' HiGHS bounds.
const bb = {};
for (const r of [...R.runs, ...out.runs]) if (r.selfBound != null && (r.week || 1) === 1) bb[r.instance] = Math.max(bb[r.instance] ?? -Infinity, r.selfBound);
for (const r of out.runs) {
  r.bestBound = bb[r.instance] ?? null;
  r.gap = r.bestBound != null ? (r.objective - r.bestBound) / Math.max(1, r.objective) : null;
  r.absGap = r.bestBound != null ? r.objective - r.bestBound : null;
  r.firstGap = r.bestBound != null ? (r.firstObjective - r.bestBound) / Math.max(1, r.firstObjective) : null;
  r.firstAbsGap = r.bestBound != null ? r.firstObjective - r.bestBound : null;
}
out.bestBound = bb;
// INV-8 for the hybrids: same instance + seed, 5 runs -> identical non-empty output.
const detFile = path.join(dir, 'standard-s1.model.json');
for (const mode of MODES) {
  const hs = [], n = [];
  for (let i = 0; i < 5; i++) { const r = run(mode, detFile); hs.push(canon(r)); n.push(r.assignments.length); }
  out.determinism[mode] = { identical5: n.every((x) => x > 0) && new Set(hs).size === 1, nonEmpty: n.every((x) => x > 0), hashes: hs, assigned: n };
  log('determinism', mode, JSON.stringify(out.determinism[mode]));
}
fs.writeFileSync(path.join(ROOT, 'results', 'hybrid-results.json'), JSON.stringify(out, null, 1));
log('done');
