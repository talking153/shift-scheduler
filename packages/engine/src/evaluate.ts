// Shared objective and OKR-3 fairness metrics. Every solver's output is scored here, so numbers are comparable.
import type { Model } from './model';
import type { Assignment } from './validate';

export interface Evaluation {
  objective: number;
  components: { unfilledLead: number; unfilledOther: number; fairWeekend: number; fairClosing: number; avoid: number; preferMissed: number };
  avoidHit: number; preferMissedCount: number;
  unfilled: number; unfilledLead: number;
  unfilledList: { demand: number; shift: number; role: string; missing: number }[];
  weekendSpread: number; closingSpread: number; // OKR-3, in FTE-normalized shifts
  preferHonored: number; avoidRespected: number;
  weekendCounts: number[]; closingCounts: number[]; minutes: number[]; shiftsPer: number[];
  assigned: number;
}

export function evaluate(model: Model, assignments: readonly Assignment[]): Evaluation {
  const W = model.weights;
  const n = model.nEmp;
  const filled = new Map<string, number>();
  const works = new Set<string>();
  const wk = new Array<number>(n).fill(0), cl = new Array<number>(n).fill(0), minutes = new Array<number>(n).fill(0), shiftsPer = new Array<number>(n).fill(0);
  const isW = new Set(model.weekend), isC = new Set(model.closing);
  for (const a of assignments) {
    const key = `${a.s}|${a.role}`;
    filled.set(key, (filled.get(key) ?? 0) + 1);
    works.add(`${a.e}|${a.s}`);
    if (isW.has(a.s)) wk[a.e]!++;
    if (isC.has(a.s)) cl[a.e]!++;
    minutes[a.e]! += model.shifts[a.s]!.dur;
    shiftsPer[a.e]!++;
  }
  let unfilled = 0, unfilledLead = 0, cost = 0, costUnfilled = 0, costUnfilledLead = 0;
  const unfilledList: Evaluation['unfilledList'] = [];
  for (const d of model.demands) {
    const miss = Math.max(0, d.count - (filled.get(`${d.shift}|${d.role}`) ?? 0));
    const lead = d.weight === W.unfilledLead;
    if (miss) { unfilledList.push({ demand: d.id, shift: d.shift, role: d.role, missing: miss }); unfilled += miss; if (lead) unfilledLead += miss; }
    cost += miss * d.weight;
    if (lead) costUnfilledLead += miss * d.weight; else costUnfilled += miss * d.weight;
  }
  const spread = (elig: number[], counts: number[], hist: number[]) => {
    if (!elig.length) return 0;
    const vals = elig.map((e) => model.coef[e]! * (hist[e]! + counts[e]!));
    return Math.max(...vals) - Math.min(...vals);
  };
  const fw = spread(model.eligibleWeekend, wk, model.histWeekend);
  const fc = spread(model.eligibleClosing, cl, model.histClosing);
  cost += W.fairWeekend * fw + W.fairClosing * fc;
  const avoidHit = model.avoidPairs.filter(([e, s]) => works.has(`${e}|${s}`)).length;
  const preferHit = model.preferPairs.filter(([e, s]) => works.has(`${e}|${s}`)).length;
  cost += W.avoid * avoidHit + W.preferMissed * (model.preferPairs.length - preferHit);
  return {
    objective: cost,
    components: {
      unfilledLead: costUnfilledLead, unfilledOther: costUnfilled,
      fairWeekend: W.fairWeekend * fw, fairClosing: W.fairClosing * fc,
      avoid: W.avoid * avoidHit, preferMissed: W.preferMissed * (model.preferPairs.length - preferHit),
    },
    avoidHit, preferMissedCount: model.preferPairs.length - preferHit,
    unfilled, unfilledLead, unfilledList,
    weekendSpread: fw / 100, closingSpread: fc / 100,
    preferHonored: model.preferPairs.length ? preferHit / model.preferPairs.length : 1,
    avoidRespected: model.avoidPairs.length ? 1 - avoidHit / model.avoidPairs.length : 1,
    weekendCounts: wk, closingCounts: cl, minutes, shiftsPer,
    assigned: assignments.length,
  };
}
