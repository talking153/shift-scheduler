// OKR-3 runner (story 1.8), shared by the gate and diagnostics. Kept apart from fairness.gate.ts so importing it never
// collects the held-out gate (that happened once: see docs/case-study-notes.md).
// Each sequence is solved week by week with the full race; each week's weekend / closing counts go into the ledger
// (WeekInput.history) for the next week, so the solver balances the rolling 4-week totals. Measured as the PRD defines
// OKR-3, over the 4 weeks: spread = max - min of (shifts / FTE share) among ELIGIBLE employees, per metric; eligible =
// legally available for at least one such shift in the 4 weeks; preference shares = "prefer" honored, "prefer not" respected.
import type { WeekInput } from '@shift-scheduler/shared';
import { solveExact } from '../packages/engine/src/highs-entry';
import { buildModel, runRace, toInstance, validate, type RaceOptions } from '../packages/engine/src/index';
import { FAIRNESS_DEFAULT, type FairnessMode } from '../packages/engine/src/model';

/** Engine fairness term for the benchmark (env FAIRNESS overrides, for comparisons on the tuning set). */
export const FAIRNESS = (process.env.FAIRNESS ?? FAIRNESS_DEFAULT.fairness) as FairnessMode;
export const SHARE_SUM = Number(process.env.SHARE_SUM ?? (FAIRNESS === 'share' ? FAIRNESS_DEFAULT.shareSum : 0));
import { sequenceWeeks } from './fairness-sequences';

/** Old OKR-3 metric (PRD v1): max - min of FTE-normalized counts among eligible employees. Kept for transparency. */
export function spreadMetric(cnt: number[], elig: Set<number>, fte: number[]) {
  const v = [...elig].map((i) => cnt[i]! / fte[i]!);
  return v.length ? +(Math.max(...v) - Math.min(...v)).toFixed(3) : 0;
}
/**
 * OKR-3 metric (option A, the project owner 2026-12-05): the largest deviation, in whole shifts, of any eligible employee's count from
 * their FTE-proportional fair share. Fair share_i = (FTE_i / sum of eligible FTE) x (shifts worked by eligible employees).
 */
export function shareDevMetric(cnt: number[], elig: Set<number>, fte: number[]) {
  const E = [...elig];
  const total = E.reduce((t, i) => t + cnt[i]!, 0), F = E.reduce((t, i) => t + fte[i]!, 0);
  return E.length ? +Math.max(...E.map((i) => Math.abs(cnt[i]! - (total * fte[i]!) / F))).toFixed(3) : 0;
}

export async function runSequence(seed: number, { raceOpts = () => ({}), ledger = true, fairness = FAIRNESS }: { raceOpts?: (week: number) => RaceOptions; ledger?: boolean; fairness?: FairnessMode } = {}) {
  const weeks = sequenceWeeks(seed);
  const history: WeekInput['history'] = [];
  const emp = weeks[0]!.employees;
  const wk = new Array(emp.length).fill(0), cl = new Array(emp.length).fill(0);
  const eligW = new Set<number>(), eligC = new Set<number>();
  const owedW = new Array(emp.length).fill(0), owedC = new Array(emp.length).fill(0); // availability-aware fair share
  let prefer = 0, preferHit = 0, avoid = 0, avoidHit = 0, violations = 0, unfilled = 0;
  const perWeek: Record<string, unknown>[] = [];
  for (const w of weeks) {
    const input: WeekInput = { ...w, history: ledger ? [...history] : [] }; // ledger=false: baseline without the fairness ledger
    const inst = toInstance(input);
    const model = buildModel(inst, { fairness, shareSum: SHARE_SUM, ...(process.env.FAIR_WEIGHT ? { fairWeight: Number(process.env.FAIR_WEIGHT) } : {}) });
    const final = await runRace(inst, model, solveExact, () => {}, raceOpts(weeks.indexOf(w)));
    // Engine indices follow the employee list (all active here); keep the mapping explicit anyway.
    const idx = inst.employees.map((e) => emp.findIndex((x) => x.id === e.key));
    const W = new Set(model.weekend), C = new Set(model.closing);
    const cw = new Array(emp.length).fill(0), cc = new Array(emp.length).fill(0);
    for (const a of final.assignments) { const i = idx[a.e]!; if (W.has(a.s)) cw[i]++; if (C.has(a.s)) cc[i]++; }
    const owe = (elig: number[], cnt: number[], owed: number[]) => {
      const I = elig.map((e) => idx[e]!), F = I.reduce((t, i) => t + emp[i]!.fte, 0), T = I.reduce((t, i) => t + cnt[i]!, 0);
      for (const i of I) owed[i] = owed[i]! + (emp[i]!.fte * T) / F;
    };
    owe(model.eligibleWeekend, cw, owedW); owe(model.eligibleClosing, cc, owedC);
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
  const fte = emp.map((x) => x.fte);
  return {
    seed, weekendSpread: spreadMetric(wk, eligW, fte), closingSpread: spreadMetric(cl, eligC, fte),
    weekendShareDev: shareDevMetric(wk, eligW, fte), closingShareDev: shareDevMetric(cl, eligC, fte),
    // Reported only: share owed per week the employee was eligible (sum over weeks of FTE fraction x that week's shifts).
    weekendAvailDev: +Math.max(0, ...[...eligW].map((i) => Math.abs(wk[i]! - owedW[i]!))).toFixed(3),
    closingAvailDev: +Math.max(0, ...[...eligC].map((i) => Math.abs(cl[i]! - owedC[i]!))).toFixed(3),
    preferHonored: +(preferHit / Math.max(1, prefer)).toFixed(3), avoidRespected: +(avoidHit / Math.max(1, avoid)).toFixed(3),
    eligibleWeekend: eligW.size, eligibleClosing: eligC.size, violations, unfilled, perWeek,
    counts: emp.map((x, i) => ({ id: x.id, fte: x.fte, weekend: wk[i], closing: cl[i], eligW: eligW.has(i), eligC: eligC.has(i) })),
  };
}
