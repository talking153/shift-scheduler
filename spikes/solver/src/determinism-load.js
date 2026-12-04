// INV-8 under CPU load for the race hybrid (ADR-001 option 3): the final schedule must be identical across runs
// whether the machine is idle or saturated, because the winner is chosen by objective (pickFinal) from two
// budget-bounded, deterministic solvers, never by which one finished first.
// Per instance: 1 run idle (reference), then 5 runs with every core busy (LOAD_FACTOR x cores spinning processes).
// Instances: s1 (HiGHS wins), s5 / s503 / s505 (heuristic kept: tie or heuristic better).
// Usage: node src/determinism-load.js   -> results/determinism-load.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const INSTANCES = (process.env.DET_INSTANCES || 'standard-s1,standard-s5,standard-s503,standard-s505').split(',');
const RUNS = Number(process.env.DET_RUNS || 5);
const LOAD_FACTOR = Number(process.env.LOAD_FACTOR || 1.5);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const canon = (r) => createHash('sha256').update(JSON.stringify(r.assignments.map((x) => `${x.e}|${x.s}|${x.role}`).sort())).digest('hex').slice(0, 16);
const run = (mf) => {
  const of = path.join(os.tmpdir(), `det-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  const t = performance.now();
  const p = spawnSync(process.execPath, [path.join(ROOT, 'src/run-one.js'), 'hybrid-race', mf, of, '--time', '60', '--nodes', '50', '--iters', '1000000'], { encoding: 'utf8' });
  if (p.status !== 0) throw new Error(`hybrid-race failed: ${p.stderr}`);
  const r = JSON.parse(fs.readFileSync(of, 'utf8'));
  fs.rmSync(of, { force: true });
  return { hash: canon(r), objective: r.objective, firstObjective: r.first?.objective, highsObjective: r.stats?.highsObjective ?? null,
    winner: r.stats?.winner, reason: r.stats?.reason, status: r.status, wallLimitHit: !!r.stats?.wallLimitHit,
    wallMs: Math.round(performance.now() - t), firstMs: Math.round(r.stats?.firstMs ?? 0), highsMs: Math.round(r.stats?.highsMs ?? 0) };
};

const hogs = [];
const startLoad = () => { const n = Math.ceil(os.cpus().length * LOAD_FACTOR); for (let i = 0; i < n; i++) hogs.push(spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' })); return n; };
const stopLoad = () => { for (const h of hogs.splice(0)) h.kill('SIGKILL'); };
for (const sig of ['SIGINT', 'SIGTERM', 'exit']) process.on(sig, () => { stopLoad(); if (sig !== 'exit') process.exit(130); });

const out = { meta: { date: new Date().toISOString(), cpu: os.cpus()[0].model.trim(), cores: os.cpus().length, loadFactor: LOAD_FACTOR, runs: RUNS }, instances: {} };
for (const id of INSTANCES) {
  const mf = path.join(ROOT, 'results', 'instances', 'hybrid', `${id}.model.json`);
  const idle = run(mf);
  log(id, 'idle', JSON.stringify(idle));
  const n = startLoad();
  await new Promise((r) => setTimeout(r, 1500));
  const loaded = [];
  for (let i = 0; i < RUNS; i++) { loaded.push(run(mf)); log(id, `load x${n} run ${i + 1}`, JSON.stringify(loaded.at(-1))); }
  stopLoad();
  const hashes = new Set([idle.hash, ...loaded.map((r) => r.hash)]);
  out.instances[id] = { identical: hashes.size === 1, hashes: [...hashes], idle, loaded, hogProcesses: n,
    slowdown: +(loaded.reduce((a, r) => a + r.wallMs, 0) / loaded.length / idle.wallMs).toFixed(2), anyTimeout: [idle, ...loaded].some((r) => r.wallLimitHit) };
  log(id, 'identical =', out.instances[id].identical, 'slowdown x', out.instances[id].slowdown);
}
out.allIdentical = Object.values(out.instances).every((x) => x.identical);
fs.writeFileSync(path.join(ROOT, 'results', 'determinism-load.json'), JSON.stringify(out, null, 1));
log('allIdentical =', out.allIdentical);
process.exit(out.allIdentical ? 0 : 1);
