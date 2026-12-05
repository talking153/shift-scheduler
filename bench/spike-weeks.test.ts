// The converted spike weeks build exactly the spike's model, so gate numbers compare with the ADR-001 benchmark.
import { describe, expect, it } from 'vitest';
// @ts-ignore spike code is plain JS without types
import { buildModel as spikeModel } from '../spikes/solver/src/generate.js';
import { WeekInput } from '../packages/shared/src/index';
import { buildModel, toInstance } from '../packages/engine/src/index';
import { benchmarkWeeks } from './spike-weeks';

const KEYS = ['nEmp', 'shifts', 'demands', 'maxWeekMin', 'legal', 'conflicts', 'windows', 'weekend', 'closing', 'coef',
  'eligibleWeekend', 'eligibleClosing', 'histWeekend', 'histClosing', 'preferPairs', 'avoidPairs', 'weights'] as const;

describe('benchmark weeks as stored data', () => {
  it('validate against the schemas and build the spike model exactly (33 weeks)', () => {
    for (const w of benchmarkWeeks()) {
      const parsed = WeekInput.safeParse(w.input);
      expect(parsed.success, `${w.id}: ${parsed.success ? '' : parsed.error.issues[0]?.message}`).toBe(true);
      const ours = buildModel(toInstance(w.input), { fairness: 'spread' }) as any;
      const theirs = spikeModel(w.spike);
      for (const k of KEYS) expect(ours[k], `${w.id}.${k}`).toEqual(theirs[k]);
    }
  });
});
