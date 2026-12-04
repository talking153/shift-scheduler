// OKR-3 gate (story 1.8): `npm run bench:fairness` (held-out sequences) or FAIR_SET=tuning. Runner: fairness-run.ts.
// Passable: weekend and closing spreads <= 2 on every sequence. Good: <= 1. Excellent: <= 1 and both preference shares >= 80%.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELDOUT_SEQUENCES, TUNING_SEQUENCES } from './fairness-sequences';
import { runSequence } from './fairness-run';

const SET = (process.env.FAIR_SET ?? 'heldout') as 'tuning' | 'heldout';
const PASSABLE = 2;

describe(`OKR-3 fairness over 4 weeks (${SET})`, () => {
  it(`weekend and closing spreads <= ${PASSABLE} on every ${SET} sequence`, async () => {
    const seeds = SET === 'tuning' ? TUNING_SEQUENCES : HELDOUT_SEQUENCES;
    const rows = [];
    for (const s of seeds) rows.push(await runSequence(s));
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(new URL(`./results/fairness-${SET}.json`, import.meta.url), JSON.stringify({ date: new Date().toISOString(), set: SET, passable: PASSABLE, rows }, null, 2) + '\n');
    console.table(rows.map(({ perWeek, ...r }) => r));
    const failures = rows.flatMap((r) => [
      ...(r.weekendSpread > PASSABLE ? [`seq ${r.seed}: weekend spread ${r.weekendSpread}`] : []),
      ...(r.closingSpread > PASSABLE ? [`seq ${r.seed}: closing spread ${r.closingSpread}`] : []),
      ...(r.violations ? [`seq ${r.seed}: ${r.violations} violations`] : []),
    ]);
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
