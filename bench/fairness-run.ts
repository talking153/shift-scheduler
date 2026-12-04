// OKR-3 runner (story 1.8), shared by the gate and diagnostics. Kept apart from fairness.gate.ts so importing it never
// collects the held-out gate (that happened once: see docs/case-study-notes.md).
// Each sequence is solved week by week with the full race; each week's weekend / closing counts go into the ledger
// (WeekInput.history) for the next week, so the solver balances the rolling 4-week totals. Measured as the PRD defines
// OKR-3, over the 4 weeks: spread = max - min of (shifts / FTE share) among ELIGIBLE employees, per metric; eligible =
// legally available for at least one such shift in the 4 weeks; preference shares = "prefer" honored, "prefer not" respected.
import type { WeekInput } from '@shift-scheduler/shared';
import { solveExact } from '../packages/engine/src/highs-entry';
import { buildModel, runRace, toInstance, validate, type RaceOptions } from '../packages/engine/src/index';
import { sequenceWeeks } from './fairness-sequences';

export async function runSequence(seed: number, { raceOpts = () => ({}), ledger = true }: { raceOpts?: (week: number) => RaceOptions; ledger?: boolean } = {}) {
  const weeks = sequenceWeeks(seed);
  const history: WeekInput['history'] = [];
  const emp = weeks[0]!.employees;
  const wk = new Array(emp.length).fill(0), cl = new Array(emp.length).fill(0);
  const eligW = new Set<number>(), eligC = new Set<number>();
  let prefer = 0, preferHit = 0, avoid = 0, avoidHit = 0, violations = 0, unfilled = 0;
  const perWeek: Record<string, unknown>[] = [];
  for (const w of weeks) {
    const input: WeekInput = { ...w, history: ledger ? [...history] : [] }; // ledger=false: baseline without the fairness ledger
    const inst = toInstance(input);
    const model = buildModel(inst);
    const final = await runRace(inst, model, solveExact, () => {}, raceOpts(weeks.indexOf(w)));
    // Engine indices follow the employee list (all active here); keep the mapping explicit anyway.
    const idx = inst.employees.map((e) => emp.findIndex((x) => x.id === e.key));
    const W = new Set(model.weekend), C = new Set(model.closing);
    const cw = new Array(emp.length).fill(0), cc = new Array(emp.length).fill(0);
    for (const a of final.assignments) { const i = idx[a.e]!; if (W.has(a.s)) cw[i]++; if (C.has(a.s)) cc[i]++; }
    for (const e of model.eligibleWeekend) eligW.add(idx[e]!);
    for (const e of model.eligibleClosing) eligC.add(idx[e]!);
    const on = new Set(final.assignments.map((a) => `${a.e}|${a.s}`));
    for (const [e, s] of model.preferPairs) { prefer++; if (on.has(`${e}|${s}`)) preferHit++; }
    for (const [e, s] of model.avoidPairs) { avoid++; if (!on.has(`${e}|${s}`)) avoidHit++; }
    violations += validate(inst, final.assignments).length;
    const filled = final.assignments.length, needed = model.demands.reduce((t, d) => t + d.count, 0);
    unfilled += needed - filled;
    emp.forEach((x, i) => { wk[i] += cw[i]; cl[i] += cc[i]; history.push({ employeeId: x.id, weekStart: w.week.weekStart, weekend: cw[i], closing: cc[i] }); });
    perWeek.push({ week: w.week.weekStart, winner: final.winner, objective: final.objective });
  }
  const spread = (cnt: number[], elig: Set<number>) => {
    const v = [...elig].map((i) => cnt[i]! / emp[i]!.fte);
    return v.length ? +(Math.max(...v) - Math.min(...v)).toFixed(3) : 0;
  };
  return {
    seed, weekendSpread: spread(wk, eligW), closingSpread: spread(cl, eligC),
    preferHonored: +(preferHit / Math.max(1, prefer)).toFixed(3), avoidRespected: +(avoidHit / Math.max(1, avoid)).toFixed(3),
    eligibleWeekend: eligW.size, eligibleClosing: eligC.size, violations, unfilled, perWeek,
    counts: emp.map((x, i) => ({ id: x.id, fte: x.fte, weekend: wk[i], closing: cl[i], eligW: eligW.has(i), eligC: eligC.has(i) })),
  };
}
