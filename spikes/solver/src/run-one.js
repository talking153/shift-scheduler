// Child process for ONE solve of a JS candidate, so that cold start and peak memory are per-solve.
// Usage: node src/run-one.js <heuristic|highs|hybrid-race|hybrid-warm> <model.json> <out.json> [--ready-only] [--seed n] [--time s]
import fs from 'node:fs';

const [solver, modelPath, outPath] = process.argv.slice(2);
const argv = process.argv;
const opt = (k, d) => (argv.includes(k) ? argv[argv.lastIndexOf(k) + 1] : d); // last occurrence wins (callers append overrides)
const seed = Number(opt('--seed', 1));
const timeLimitSec = Number(opt('--time', 5));
const iterations = Number(opt('--iters', 1000000));
const nodeLimit = opt('--nodes', null) == null ? null : Number(opt('--nodes', null));

const tl0 = performance.now();
const isHybrid = solver.startsWith('hybrid');
const mod = solver === 'highs' ? await import('./solvers/highs.js') : isHybrid ? await import('./solvers/hybrid.js') : await import('./solvers/heuristic.js');
if (solver === 'highs' || isHybrid) await (await import('./solvers/highs.js')).loadHighs(); // WASM instantiate is part of cold start
const loadMs = performance.now() - tl0;
const peakRssKb = () => process.resourceUsage().maxRSS; // KB; on Windows = peak working set

if (argv.includes('--ready-only')) {
  fs.writeFileSync(outPath, JSON.stringify({ ready: true, loadMs, sinceProcessStartMs: performance.now(), peakRssKb: peakRssKb() }));
} else {
  const model = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
  const res = solver === 'highs' ? await mod.solveHighs(model, { timeLimitSec, seed, nodeLimit })
    : isHybrid ? await mod.solveHybrid(model, { mode: solver === 'hybrid-race' ? 'race' : 'warm', seed, iterations, nodeLimit: nodeLimit ?? 50, timeLimitSec })
    : mod.solveHeuristic(model, { seed, iterations });
  res.stats = { ...res.stats, loadMs, sinceProcessStartMs: performance.now() };
  res.peakRssKb = peakRssKb();
  fs.writeFileSync(outPath, JSON.stringify(res));
}
