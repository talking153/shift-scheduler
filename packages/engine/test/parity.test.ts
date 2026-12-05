// The port must behave exactly like the spike it came from (the spike's numbers back ADR-001).
import { describe, expect, it } from 'vitest';
// @ts-ignore spike code is plain JS without types
import { buildModel as spikeModel, generateInstance } from '../../../spikes/solver/src/generate.js';
// @ts-ignore
import { validate as spikeValidate } from '../../../spikes/solver/src/validate.js';
// @ts-ignore
import { evaluate as spikeEvaluate } from '../../../spikes/solver/src/evaluate.js';
// @ts-ignore
import { explain as spikeExplain } from '../../../spikes/solver/src/explain.js';
// @ts-ignore
import { solveHeuristic } from '../../../spikes/solver/src/solvers/heuristic.js';
// @ts-ignore
import { mulberry32 } from '../../../spikes/solver/src/rng.js';
import { buildModel, evaluate, explain, validate } from '../src/index';
import { fromSpike } from './fixtures';

const weeks = [
  ...Array.from({ length: 12 }, (_, i) => generateInstance({ seed: i + 1 })),
  ...[1, 2].map((seed) => generateInstance({ seed, variant: 'tight' })),
  generateInstance({ seed: 4, operatesOnWeeklyRestDay: false }),
  generateInstance({ seed: 5, weekStartDate: '2027-06-20' }),
];
const MODEL_KEYS = ['nEmp', 'shifts', 'demands', 'maxWeekMin', 'legal', 'conflicts', 'windows', 'weekend', 'closing', 'coef',
  'eligibleWeekend', 'eligibleClosing', 'histWeekend', 'histClosing', 'preferPairs', 'avoidPairs', 'weights'] as const;
// The engine names a minor's per-day overrun MINOR_DAY_MAX (Y2); the spike called it DAY_MAX for everyone.
// EVE_OF_REST_MAX (A4) is new in the engine; the spike did not check it.
const codes = (v: { code: string; e?: unknown }[], inst: any) => v.filter((x) => x.code !== 'EVE_OF_REST_MAX').map((x) => (x.code === 'DAY_MAX' && inst.employees[x.e as number].age < 18 ? 'MINOR_DAY_MAX' : x.code)).sort();

describe('engine = spike on spike instances', () => {
  it('builds the same constraint model', () => {
    for (const inst of weeks) {
      const a = buildModel(fromSpike(inst), { fairness: 'spread' }) as any;
      const b = spikeModel(inst);
      for (const k of MODEL_KEYS) expect(a[k], `${inst.id}.${k}`).toEqual(b[k]);
    }
  });

  it('validates, scores and explains the spike heuristic schedules the same way', () => {
    for (const inst of weeks.slice(0, 8)) {
      const m = spikeModel(inst);
      const r = solveHeuristic(m, { seed: 1, iterations: 20000 });
      const ei = fromSpike(inst);
      const em = buildModel(ei, { fairness: 'spread' });
      expect(validate(ei, r.assignments), inst.id).toEqual([]);
      expect(spikeValidate(inst, r.assignments)).toEqual([]);
      expect(evaluate(em, r.assignments).objective, inst.id).toBe(spikeEvaluate(m, r.assignments).objective);
      const x = explain(ei, em, r.assignments);
      const y = spikeExplain(inst, m, r.assignments);
      expect(x.honesty, inst.id).toBe(y.honesty);
      expect(x.coverage, inst.id).toEqual(y.coverage);
      expect(x.unfilled.map((u) => u.summary), inst.id).toEqual(y.unfilled.map((u: any) => u.summary));
    }
  });

  it('flags the same violations on random (mostly illegal) schedules', () => {
    for (const inst of weeks) {
      const rand = mulberry32(inst.seed * 31 + 7);
      const asg = Array.from({ length: 60 }, () => {
        const d = inst.demands[Math.floor(rand() * inst.demands.length)];
        const e = inst.employees[Math.floor(rand() * inst.employees.length)];
        return { e: e.id, s: d.shift, role: rand() < 0.8 ? d.role : e.roles[0] };
      });
      const ei = fromSpike(inst);
      expect(codes(validate(ei, asg), inst), inst.id).toEqual(codes(spikeValidate(inst, asg), inst));
    }
  });
});
