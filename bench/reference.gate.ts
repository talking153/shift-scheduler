// Regenerates bench/reference.json (OKR-7 best known bound per held-out week) for the engine's CURRENT objective:
// `npm run bench:reference` (REF_TIME seconds per week, default 600). Needed whenever the objective changes, e.g. the
// OKR-3 fairness term (story 1.8). One long single-threaded HiGHS run per week; the bound is HiGHS's dual bound, and
// the best schedule found is recorded next to it. Slow: run it alone.
import fs from 'node:fs';
import { it } from 'vitest';
import { solveExact } from '../packages/engine/src/highs-entry';
import { buildModel, evaluate, toInstance } from '../packages/engine/src/index';
import { FAIRNESS_DEFAULT } from '../packages/engine/src/model';
import { benchmarkWeeks } from './spike-weeks';

it('reference bounds for the held-out weeks', async () => {
  const T = Number(process.env.REF_TIME ?? 600);
  const bestBound: Record<string, number> = {}, bestObjective: Record<string, number> = {}, status: Record<string, string> = {};
  for (const w of benchmarkWeeks().filter((x) => x.set === 'heldout')) {
    const inst = toInstance(w.input);
    const model = buildModel(inst);
    const r = await solveExact(model, { seed: 1, nodeLimit: 1e9, timeLimitSec: T });
    bestBound[w.id] = Math.round(r.bound * 1000) / 1000;
    if (r.assignments.length) bestObjective[w.id] = evaluate(model, r.assignments).objective;
    status[w.id] = r.status;
    fs.writeFileSync(new URL('./reference.json', import.meta.url), JSON.stringify({
      generatedFrom: `bench/reference.gate.ts: one HiGHS run per held-out week, ${T} s, objective = engine default (fairness ${FAIRNESS_DEFAULT.fairness}, shareSum ${FAIRNESS_DEFAULT.shareSum}); ${new Date().toISOString().slice(0, 10)}`,
      bestBound, bestObjective, status,
    }, null, 2) + '\n');
  }
}, 4 * 3600_000);
