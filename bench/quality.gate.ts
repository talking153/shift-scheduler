// E01 quality gate (story 1.10, R10): `npm run bench:gate`. Runs the real pipeline (toInstance -> buildModel -> race
// with polish) on the 10 frozen held-out weeks and fails on any gate:
//   OKR-1  first result <= 1 s and final <= 10 s (desktop profile = this machine, Node; medians and max reported)
//   OKR-7  pass @5% (relative gap <= 5% OR absolute gap <= 1,000 points) on >= 9 of 10 held-out weeks, against the
//          best known bound per week (bench/reference.json, taken from the ADR-001 benchmark)
//   INV-8  the same week gives an identical final schedule x5
//   INV-1  zero validator violations; explanations honest on every week (R3, honesty = 100%)
// Budgets can be lowered with env vars (GATE_ITERS, GATE_NODES) to check that the gate does fail.
// Run it alone: other CPU work on the machine skews the OKR-1 times.
// Timing mode (the project owner 2026-12-05): this gate is run manually, not by the CI workflow. With CI set (or GATE_TIMING=report) the OKR-1
// times are reported only, and a 5x safety threshold catches a hang. GATE_TIMING=strict (the local default) gates.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { solveExact } from '../packages/engine/src/highs-entry';
import { buildModel, explain, runRace, scheduleHash, toInstance, validate } from '../packages/engine/src/index';
import { benchmarkWeeks } from './spike-weeks';

const REF = JSON.parse(fs.readFileSync(new URL('./reference.json', import.meta.url), 'utf8')) as { bestBound: Record<string, number> };
const OPTS = { iterations: Number(process.env.GATE_ITERS ?? 1_000_000), nodeLimit: Number(process.env.GATE_NODES ?? 50), timeLimitSec: 300 };
const TIMING = process.env.GATE_TIMING ?? (process.env.CI ? 'report' : 'strict');
const SLACK = TIMING === 'strict' ? 1 : 5;
const GATES = { firstMs: 1000 * SLACK, finalMs: 10_000 * SLACK, rel: 0.05, absFloor: 1000, passWeeks: 9, timing: TIMING };

describe('E01 quality gate (held-out)', () => {
  const weeks = benchmarkWeeks().filter((w) => w.set === 'heldout');
  const rows: Record<string, unknown>[] = [];

  it('meets OKR-1, OKR-7, INV-1 and R3 on the held-out weeks', async () => {
    expect(weeks).toHaveLength(10);
    for (const w of weeks) {
      const t0 = performance.now();
      let firstMs = 0;
      const inst = toInstance(w.input);
      const model = buildModel(inst);
      const final = await runRace(inst, model, solveExact, (e) => { if (e.type === 'draft') firstMs = performance.now() - t0; }, OPTS);
      const x = explain(inst, model, final.assignments);
      const finalMs = performance.now() - t0; // includes explanations (OKR-1 definition)
      const bound = REF.bestBound[w.id];
      if (bound === undefined) throw new Error(`no reference bound for ${w.id}`);
      const abs = final.objective - bound;
      const rel = final.objective > 0 ? abs / final.objective : 0;
      rows.push({ week: w.id, firstMs: Math.round(firstMs), finalMs: Math.round(finalMs), winner: final.winner, objective: final.objective, bound, rel: +rel.toFixed(4), abs,
        pass: rel <= GATES.rel || abs <= GATES.absFloor, violations: validate(inst, final.assignments).length, honesty: x.honesty,
        unfilledWithoutFix: x.unfilled.filter((u) => !u.fixes.length).length });
    }
    console.table(rows);
    fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
    fs.writeFileSync(new URL('./results/gate.json', import.meta.url), JSON.stringify({ date: new Date().toISOString(), options: OPTS, gates: GATES, rows }, null, 2) + '\n');
    const failures: string[] = [];
    for (const r of rows as any[]) {
      if (r.firstMs > GATES.firstMs) failures.push(`OKR-1 first ${r.firstMs} ms on ${r.week}`);
      if (r.finalMs > GATES.finalMs) failures.push(`OKR-1 final ${r.finalMs} ms on ${r.week}`);
      if (r.violations) failures.push(`INV-1 ${r.violations} violations on ${r.week}`);
      if (r.honesty !== 1) failures.push(`R3 honesty ${r.honesty} on ${r.week}`);
      if (r.unfilledWithoutFix) failures.push(`R3 ${r.unfilledWithoutFix} unfilled slots without a fix hint on ${r.week}`);
    }
    const passed = (rows as any[]).filter((r) => r.pass).length;
    if (passed < GATES.passWeeks) failures.push(`OKR-7 pass @5% on ${passed}/10 held-out weeks (need ${GATES.passWeeks})`);
    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('INV-8: the same week gives an identical final schedule x5', async () => {
    const w = weeks[0]!;
    const hashes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const inst = toInstance(w.input);
      hashes.push(scheduleHash((await runRace(inst, buildModel(inst), solveExact, () => {}, OPTS)).assignments));
    }
    expect(new Set(hashes).size, hashes.join(' ')).toBe(1);
  });
});
