// Story 1.4: the heuristic is legal on random instances (INV-1, OKR-2) and deterministic (INV-8).
import fc from 'fast-check';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-ignore spike code is plain JS without types
import { buildModel as spikeModel, generateInstance } from '../../../spikes/solver/src/generate.js';
// @ts-ignore
import { solveHeuristic as spikeHeuristic } from '../../../spikes/solver/src/solvers/heuristic.js';
import { buildModel, explain, polish, solveHeuristic, toInstance, validate } from '../src/index';
import { fromSpike } from './fixtures';
import { weekInputArb } from './arbitraries';

const hash = (asg: { e: number; s: number; role: string }[]) =>
  createHash('sha256').update(JSON.stringify(asg.map((a) => `${a.e}|${a.s}|${a.role}`).sort())).digest('hex');

describe('heuristic (story 1.4)', () => {
  it('returns the spike heuristic schedule exactly (same seed, same budget)', () => {
    for (const inst of [generateInstance({ seed: 1 }), generateInstance({ seed: 7 }), generateInstance({ seed: 2, variant: 'tight' })]) {
      const ours = solveHeuristic(buildModel(fromSpike(inst), { fairness: 'spread' }), { seed: 3, iterations: 30000 });
      const theirs = spikeHeuristic(spikeModel(inst), { seed: 3, iterations: 30000 });
      expect(ours.assignments, inst.id).toEqual(theirs.assignments);
      expect(ours.objective).toBe(theirs.objective);
    }
  });

  it('never produces a validator violation on 1,000 random café weeks (OKR-2)', () => {
    let nonEmpty = 0;
    fc.assert(fc.property(weekInputArb, fc.integer({ min: 1, max: 1e6 }), (input, seed) => {
      const inst = toInstance(input);
      const r = solveHeuristic(buildModel(inst), { seed, iterations: 1500 });
      if (r.assignments.length) nonEmpty++;
      const v = validate(inst, r.assignments);
      if (v.length) throw new Error(`${v.length} violations, first ${JSON.stringify(v[0])}`);
    }), { numRuns: 1000, seed: 20261204 });
    expect(nonEmpty).toBeGreaterThan(500); // the property is not passing on empty schedules
  }, 120_000);

  it('is deterministic: the same instance and seed give an identical schedule x5 (INV-8)', () => {
    const inst = toInstance(fc.sample(weekInputArb, { numRuns: 1, seed: 7 })[0]!);
    const spikeWeek = fromSpike(generateInstance({ seed: 11 }));
    for (const i of [inst, spikeWeek]) {
      const m = buildModel(i);
      const hashes = Array.from({ length: 5 }, () => hash(solveHeuristic(m, { seed: 42, iterations: 20000 }).assignments));
      expect(new Set(hashes).size, i.id).toBe(1);
    }
  });
});

describe('explanation polish (story 1.7)', () => {
  it('keeps schedules legal, never worsens them, and makes every explanation honest (300 random weeks)', () => {
    fc.assert(fc.property(weekInputArb, fc.integer({ min: 1, max: 1e6 }), (input, seed) => {
      const inst = toInstance(input);
      const model = buildModel(inst);
      const r = solveHeuristic(model, { seed, iterations: 300 }); // a weak start leaves room to polish
      const p = polish(inst, model, r.assignments);
      if (p.objective > r.objective + 1e-6) throw new Error('polish made it worse');
      const v = validate(inst, p.assignments);
      if (v.length) throw new Error(`violation ${JSON.stringify(v[0])}`);
      const x = explain(inst, model, p.assignments);
      if (x.honesty !== 1) throw new Error(`honesty ${x.honesty}`);
      for (const u of x.unfilled) if (!u.fixes.length) throw new Error('unfilled slot without a fix hint');
    }), { numRuns: 300, seed: 20261205 });
  }, 120_000);
});
