// E01 spike benchmark: CP-SAT (Python) vs JS heuristic vs HiGHS MILP (WASM), 30 employees x 3 shifts x 7 days.
// Every solve runs in its own child process: wall time includes process start + library load (cold start).
// Usage: node src/bench.js [--quick]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { generateInstance, buildModel } from './generate.js';
import { validate } from './validate.js';
import { evaluate } from './evaluate.js';
import { explain } from './explain.js';
import { HELDOUT } from './heldout.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'results');
const INST = path.join(OUT, 'instances');
fs.mkdirSync(INST, { recursive: true });
const PY = path.join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const QUICK = process.argv.includes('--quick');
// Deterministic budgets (INV-8), calibrated to land at <= ~5 s on the dev machine; the wall-clock
// limit (SAFETY s) is only a safety net and every row records whether it was hit.
const SAFETY = 60;
const CPSAT_DTIME = Number(process.env.CPSAT_DTIME || 2);
const HIGHS_NODES = Number(process.env.HIGHS_NODES || 50);
const HEUR_ITERS = Number(process.env.HEUR_ITERS || 1000000);
const TIME = 5; // wall-clock budget of the non-deterministic configs (determinism demo)
const REF_TIME = 20; // 8-worker CP-SAT reference: best bound per instance (not a candidate config)

const SOLVERS = {
  cpsat: (m, o, extra = []) => [PY, ['-I', path.join(ROOT, 'python', 'cpsat.py'), m, o, '--time', String(SAFETY), '--workers', '1', '--lin', '2', '--dtime', String(CPSAT_DTIME), ...extra]],
  heuristic: (m, o, extra = []) => [process.execPath, [path.join(ROOT, 'src', 'run-one.js'), 'heuristic', m, o, '--iters', String(HEUR_ITERS), ...extra]],
  highs: (m, o, extra = []) => [process.execPath, [path.join(ROOT, 'src', 'run-one.js'), 'highs', m, o, '--time', String(SAFETY), '--nodes', String(HIGHS_NODES), ...extra]],
};
// Wall-clock-limited variants, used only to show what time limits do to determinism and as the
// multi-core reference that proves optima.
const RAW = {
  'cpsat-wall': (m, o) => [PY, ['-I', path.join(ROOT, 'python', 'cpsat.py'), m, o, '--time', String(TIME), '--workers', '1', '--lin', '2']],
  'highs-wall': (m, o) => [process.execPath, [path.join(ROOT, 'src', 'run-one.js'), 'highs', m, o, '--time', String(TIME)]],
};

function run(solver, modelPath, extra = []) {
  const outPath = path.join(os.tmpdir(), `spike-${solver}-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  const [cmd, args] = (SOLVERS[solver] || RAW[solver])(modelPath, outPath, extra);
  const t = process.hrtime.bigint();
  const p = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  const wallMs = Number(process.hrtime.bigint() - t) / 1e6;
  if (p.status !== 0) throw new Error(`${solver} failed: ${p.stderr?.slice(0, 800)}`);
  const res = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  fs.unlinkSync(outPath);
  return { ...res, wallMs };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };

function writeInstance(inst) {
  const model = buildModel(inst);
  const p = path.join(INST, `${inst.id}${inst.week ? '-w' + inst.week : ''}.json`);
  fs.writeFileSync(p, JSON.stringify(model));
  return { model, p };
}

function score(solver, inst, model, r) {
  const viol = validate(inst, r.assignments);
  const ev = evaluate(model, r.assignments);
  const t = performance.now();
  const ex = explain(inst, model, r.assignments);
  const explainMs = performance.now() - t;
  return {
    solver, instance: inst.id, set: inst.set || 'tuning', week: inst.week || 1, status: r.status,
    wallMs: r.wallMs, solveMs: r.stats.solveMs, loadMs: r.stats.loadMs, explainMs,
    totalMs: r.wallMs + explainMs, peakRssKb: r.peakRssKb,
    selfObjective: r.objective, objective: ev.objective, selfBound: r.bound,
    objectiveMatches: r.objective == null ? false : Math.abs(r.objective - ev.objective) < 1e-6 * Math.max(1, ev.objective) + 1e-6,
    violations: viol.length, violationCodes: [...new Set(viol.map((v) => v.code))],
    unfilled: ev.unfilled, unfilledLead: ev.unfilledLead, components: ev.components,
    weekendSpread: ev.weekendSpread, closingSpread: ev.closingSpread,
    preferHonored: ev.preferHonored, avoidRespected: ev.avoidRespected,
    honesty: ex.honesty, explained: ex.coverage, assigned: ev.assigned,
    weekendCounts: ev.weekendCounts, closingCounts: ev.closingCounts,
    wallLimitHit: !!(r.stats && r.stats.wallLimitHit),
    stats: r.stats,
  };
}

const SWEEP_ONLY = !!process.env.SWEEP_ONLY; // re-run only section 5 on top of an existing results.json
const results = SWEEP_ONLY ? JSON.parse(fs.readFileSync(path.join(OUT, 'results.json'), 'utf8')) : { meta: { date: new Date().toISOString(), node: process.version, platform: `${os.platform()} ${os.release()}`, cpu: os.cpus()[0].model, cores: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30), budgets: { cpsatDeterministicTime: CPSAT_DTIME, highsNodes: HIGHS_NODES, heuristicIterations: HEUR_ITERS, safetyWallSec: SAFETY, referenceWallSec: TIME } }, cold: {}, runs: [], determinism: {}, sims: [] };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// 1) Cold start: library load only (no model), 5 runs each.
if (!SWEEP_ONLY) for (const s of Object.keys(SOLVERS)) {
  const rs = [];
  for (let i = 0; i < (QUICK ? 2 : 6); i++) rs.push(run(s, 'none', ['--ready-only']));
  // run 1 = first launch after other work (OS file cache may be cold); later runs = warm file cache
  results.cold[s] = { firstRunWallMs: rs[0].wallMs, wallMsMedian: median(rs.slice(1).map((r) => r.wallMs)), wallMs: rs.map((r) => r.wallMs), loadMsMedian: median(rs.map((r) => r.loadMs)), peakRssKbMedian: median(rs.map((r) => r.peakRssKb)) };
  log('cold', s, JSON.stringify(results.cold[s]));
}

// 2) Single-week instances: 20 standard + 3 tight (forced unfilled slots).
const insts = [];
for (let seed = 1; seed <= (QUICK ? 2 : 20); seed++) insts.push(generateInstance({ seed, variant: 'standard' }));
for (let seed = 1; seed <= (QUICK ? 1 : 3); seed++) insts.push(generateInstance({ seed, variant: 'tight' }));
// 2b) Held-out weeks (src/heldout.js): same treatment, tagged set='heldout'. Used ONLY here, never in sections 3-5.
const heldout = QUICK ? [] : HELDOUT.map((w) => ({ ...generateInstance(w), set: 'heldout' }));
if (!SWEEP_ONLY) for (const inst of [...insts, ...heldout]) {
  const { model, p } = writeInstance(inst);
  for (const s of Object.keys(SOLVERS)) {
    const row = score(s, inst, model, run(s, p));
    results.runs.push(row);
    log(inst.id, s, `wall=${row.wallMs.toFixed(0)}ms obj=${row.objective} bound=${row.selfBound} unfilled=${row.unfilled} viol=${row.violations} explain=${row.explainMs.toFixed(0)}ms`);
  }
  // Reference: CP-SAT with 8 workers on every instance (multi-core dev box, not a free tier): gives proven optima.
  {
    const r = run('cpsat', p, ['--workers', '8', '--lin', '1', '--time', String(REF_TIME), '--dtime', '1e9']);
    const row = score('cpsat-8w', inst, model, r);
    results.runs.push(row);
    log(inst.id, 'cpsat-8w', `obj=${row.objective} bound=${row.selfBound}`);
  }
}

// 3) Determinism (INV-8): same instance + seed, 5 solves each -> sha256 of the canonical output
//    (sorted assignments + objective + bound + status). Wall-clock configs run under varying CPU load
//    (busy-loop processes on runs 3-5) to show the dependency on machine load.
if (!SWEEP_ONLY) {
  const { createHash } = await import('node:crypto');
  const { spawn } = await import('node:child_process');
  const canon = (r) => createHash('sha256').update(JSON.stringify({
    a: r.assignments.map((x) => `${x.e}|${x.s}|${x.role}`).sort(), obj: r.objective, bound: r.bound, status: r.status,
  })).digest('hex').slice(0, 16);
  const inst = insts[0];
  const p = path.join(INST, `${inst.id}.json`);
  const burn = () => Array.from({ length: Math.max(1, os.cpus().length - 1) }, () => spawn(process.execPath, ['-e', 'for(;;){}']));
  for (const s of [...Object.keys(SOLVERS), ...Object.keys(RAW)]) {
    const hashes = [], assigned = [];
    for (let i = 0; i < 5; i++) {
      const load = i >= 2 ? burn() : [];
      try { const r = run(s, p); hashes.push(canon(r)); assigned.push(r.assignments.length); } finally { for (const b of load) b.kill(); }
    }
    // Identical outputs only count if every output is a non-empty schedule (two empty outputs must never "match").
    const nonEmpty = assigned.every((n) => n > 0);
    results.determinism[s] = { identical5: nonEmpty && new Set(hashes).size === 1, nonEmpty, assigned, distinctOutputs: new Set(hashes).size, hashes, loadOnRuns: [3, 4, 5] };
    log('determinism', s, JSON.stringify(results.determinism[s]));
  }
}

// 4) Multi-week fairness: 3 simulations x 4 weeks; history carries forward per solver.
if (!SWEEP_ONLY) for (let sim = 1; sim <= (QUICK ? 1 : 3); sim++) {
  for (const s of Object.keys(SOLVERS)) {
    let history = null;
    const weeks = [];
    for (let w = 1; w <= 4; w++) {
      const inst = generateInstance({ seed: 1000 * sim + w, variant: 'standard', history });
      inst.id = `sim${sim}-${s}`; inst.week = w;
      const { model, p } = writeInstance(inst);
      const row = score(s, inst, model, run(s, p));
      weeks.push(row);
      history = inst.employees.map((e, i) => ({ weekend: inst.history[i].weekend + row.weekendCounts[i], closing: inst.history[i].closing + row.closingCounts[i] }));
    }
    const last = weeks[weeks.length - 1];
    results.sims.push({ sim, solver: s, weeks: weeks.map((r) => ({ week: r.week, wallMs: r.wallMs, objective: r.objective, unfilled: r.unfilled, violations: r.violations, weekendSpread: r.weekendSpread, closingSpread: r.closingSpread, preferHonored: r.preferHonored, avoidRespected: r.avoidRespected })), cumulativeWeekendSpread: last.weekendSpread, cumulativeClosingSpread: last.closingSpread });
    log('sim', sim, s, `cumW=${last.weekendSpread} cumC=${last.closingSpread}`);
  }
}

// 5) Budget sweep: quality vs deterministic budget (does a much smaller budget lose quality?).
results.sweep = [];
for (const inst of insts.filter((i) => i.variant === 'tight' || i.seed <= (QUICK ? 1 : 8))) {
  const p = path.join(INST, `${inst.id}.json`);
  const model = buildModel(inst);
  for (const n of [10, 25, 50, 100, 200, 1000]) {
    const r = run('highs', p, ['--nodes', String(n)]);
    results.sweep.push({ instance: inst.id, solver: 'highs', budget: n, unit: 'nodes', objective: evaluate(model, r.assignments).objective, bound: r.bound, solveMs: r.stats.solveMs, wallMs: r.wallMs });
  }
  for (const it of [30000, 100000, 300000, 1000000, 3000000]) {
    const r = run('heuristic', p, ['--iters', String(it)]);
    results.sweep.push({ instance: inst.id, solver: 'heuristic', budget: it, unit: 'iterations', objective: evaluate(model, r.assignments).objective, solveMs: r.stats.solveMs, wallMs: r.wallMs });
  }
  for (const dt of [0.5, 1, 2, 4]) {
    const r = run('cpsat', p, ['--dtime', String(dt)]);
    results.sweep.push({ instance: inst.id, solver: 'cpsat', budget: dt, unit: 'dtime', objective: r.assignments.length ? evaluate(model, r.assignments).objective : null, bound: r.bound, solveMs: r.stats.solveMs, wallMs: r.wallMs });
  }
  log('sweep', inst.id);
}

// Best known bound per instance (max over every bound reported by an exact solver) -> gap for every candidate.
const bestBound = {};
for (const r of results.runs) if (r.selfBound != null) bestBound[r.instance] = Math.max(bestBound[r.instance] ?? -Infinity, r.selfBound);
const bestObj = {};
for (const r of results.runs) if (r.violations === 0) bestObj[r.instance] = Math.min(bestObj[r.instance] ?? Infinity, r.objective);
for (const r of results.runs) {
  const b = bestBound[r.instance];
  r.bestBound = b ?? null;
  r.gap = b != null ? (r.objective - b) / Math.max(1, r.objective) : null;
  r.absGap = b != null ? r.objective - b : null; // OKR-7 absolute gap, objective points
  r.gapVsBestFound = (r.objective - bestObj[r.instance]) / Math.max(1, r.objective);
  r.absGapVsBestFound = r.objective - bestObj[r.instance];
}
fs.writeFileSync(path.join(OUT, QUICK ? 'results-quick.json' : 'results.json'), JSON.stringify(results, null, 1));

// Summary
const summary = {};
for (const s of [...Object.keys(SOLVERS), 'cpsat-8w']) {
  const rs = results.runs.filter((r) => r.solver === s && r.set !== 'heldout');
  const std = rs.filter((r) => r.instance.startsWith('standard'));
  if (!rs.length) continue;
  summary[s] = {
    n: rs.length,
    wallMsMedian: median(rs.map((r) => r.wallMs)), wallMsP95: pct(rs.map((r) => r.wallMs), 0.95), wallMsMax: Math.max(...rs.map((r) => r.wallMs)),
    totalMsMax: Math.max(...rs.map((r) => r.totalMs)),
    explainMsMedian: median(rs.map((r) => r.explainMs)),
    peakRssMbMedian: median(rs.map((r) => r.peakRssKb)) / 1024,
    violations: rs.reduce((t, r) => t + r.violations, 0),
    objectiveMismatches: rs.filter((r) => !r.objectiveMatches).length,
    gapMedian: median(std.map((r) => r.gap)), gapMax: Math.max(...std.map((r) => r.gap)),
    gapVsBestFoundMedian: median(rs.map((r) => r.gapVsBestFound)),
    wallLimitHits: rs.filter((r) => r.wallLimitHit).length,
    provenOptimal: rs.filter((r) => r.status === 'OPTIMAL' || r.status === 'Optimal').length,
    unfilledTotal: rs.reduce((t, r) => t + r.unfilled, 0),
    weekendSpreadMedian: median(std.map((r) => r.weekendSpread)), closingSpreadMedian: median(std.map((r) => r.closingSpread)),
    preferHonoredMedian: median(std.map((r) => r.preferHonored)), avoidRespectedMedian: median(std.map((r) => r.avoidRespected)),
    honestyMin: Math.min(...rs.map((r) => r.honesty)), honestyMedian: median(rs.map((r) => r.honesty)),
  };
}
results.summary = summary;
fs.writeFileSync(path.join(OUT, QUICK ? 'results-quick.json' : 'results.json'), JSON.stringify(results, null, 1));
log('summary', JSON.stringify(summary, null, 1));
