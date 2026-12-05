// OKR-3 gate (story 1.8): `npm run bench:fairness` (held-out sequences) or FAIR_SET=tuning. Runner: fairness-run.ts.
// OKR-3 (option A, the project owner 2026-12-05): largest deviation from the FTE-proportional fair share, in whole shifts, among eligible
// employees, per metric (weekend, closing), over 4 weeks. Passable <= 2 shifts, Good <= 1.5, Excellent within 0.5 of the
// perfect-foresight oracle on the same sequence (bench/results/fairness-oracle.json). The old spread metric is reported too.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXPOSED_HELDOUT_SEQUENCES, HELDOUT_SEQUENCES, HELDOUT_V3_SEQUENCES, TUNING_EXTRA_SEQUENCES, TUNING_SEQUENCES } from './fairness-sequences';
import { runSequence } from './fairness-run';

const SET = (process.env.FAIR_SET ?? 'heldout') as 'tuning' | 'tuning-extra' | 'heldout' | 'heldout-v3' | 'exposed';
const PASSABLE = 2;

describe(`OKR-3 fairness over 4 weeks (${SET})`, () => {
  it(`weekend and closing deviation from fair share <= ${PASSABLE} shifts on every ${SET} sequence`, async () => {
    const seeds = { tuning: TUNING_SEQUENCES, 'tuning-extra': TUNING_EXTRA_SEQUENCES, heldout: HELDOUT_SEQUENCES, 'heldout-v3': HELDOUT_V3_SEQUENCES, exposed: EXPOSED_HELDOUT_SEQUENCES }[SET];
    const rows = [];
    for (const s of seeds) rows.push(await runSequence(s));
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(new URL(`./results/fairness-${SET}.json`, import.meta.url), JSON.stringify({ date: new Date().toISOString(), set: SET, passable: PASSABLE, rows }, null, 2) + '\n');
    console.table(rows.map(({ perWeek, counts, ...r }) => r));
    const failures = rows.flatMap((r) => [
      ...(r.weekendShareDev > PASSABLE ? [`seq ${r.seed}: weekend deviation ${r.weekendShareDev} shifts`] : []),
      ...(r.closingShareDev > PASSABLE ? [`seq ${r.seed}: closing deviation ${r.closingShareDev} shifts`] : []),
      ...(r.violations ? [`seq ${r.seed}: ${r.violations} violations`] : []),
    ]);
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
