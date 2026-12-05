// OKR-3 fairness ledger and report (story 1.8; the project owner 2026-12-05: ONE availability-aware definition everywhere).
// The solver objective (fairnessValue in model.ts), the ledger written after each week (ledgerEntries), the benchmark
// metric (windowDeviation) and the manager-facing explanation (fairnessReport) all use the same numbers:
//   owed this week  = FTE / (total FTE of employees eligible this week) x this week's shifts, if eligible this week, else 0
//   deviation       = worked in the 4-week window - owed in the window
// Eligible this week = legally available for at least one weekend (resp. closing) shift this week.
import type { Instance } from './instance';
import { fairParts, type FairMetric, type Model } from './model';
import type { Assignment } from './validate';

export interface LedgerEntry {
  employeeId: string; weekStart: string;
  weekend: number; closing: number; weekendOwed: number; closingOwed: number; weekendEligible: boolean; closingEligible: boolean;
}

const countsOf = (model: Model, assignments: readonly Assignment[], m: FairMetric) => {
  const set = new Set(m === 'W' ? model.weekend : model.closing);
  const c = new Array<number>(model.nEmp).fill(0);
  for (const a of assignments) if (set.has(a.s)) c[a.e]!++;
  return c;
};
const owedThisWeek = (model: Model, m: FairMetric, counts: number[]) => {
  const { elig, mask } = fairParts(model, m);
  let F = 0, T = 0;
  for (const e of elig) { F += model.fte[e]!; T += counts[e]!; }
  return counts.map((_, e) => (mask[e] ? (model.fte[e]! * T) / F : 0));
};

/** The ledger rows to store for this week once it is published (one per active employee). */
export function ledgerEntries(inst: Instance, model: Model, assignments: readonly Assignment[]): LedgerEntry[] {
  const cw = countsOf(model, assignments, 'W'), cc = countsOf(model, assignments, 'C');
  const ow = owedThisWeek(model, 'W', cw), oc = owedThisWeek(model, 'C', cc);
  return inst.employees.map((e) => ({
    employeeId: e.key, weekStart: inst.weekStart, weekend: cw[e.id]!, closing: cc[e.id]!,
    weekendOwed: ow[e.id]!, closingOwed: oc[e.id]!, weekendEligible: model.eligMaskWeekend[e.id] === 1, closingEligible: model.eligMaskClosing[e.id] === 1,
  }));
}

/** OKR-3 metric over a window of ledger entries: the largest |worked - owed| among employees eligible in any week. */
export function windowDeviation(entries: readonly LedgerEntry[]) {
  const acc = new Map<string, { w: number; ow: number; ew: boolean; c: number; oc: number; ec: boolean }>();
  for (const x of entries) {
    const a = acc.get(x.employeeId) ?? { w: 0, ow: 0, ew: false, c: 0, oc: 0, ec: false };
    a.w += x.weekend; a.ow += x.weekendOwed; a.ew ||= x.weekendEligible; a.c += x.closing; a.oc += x.closingOwed; a.ec ||= x.closingEligible;
    acc.set(x.employeeId, a);
  }
  let weekend = 0, closing = 0;
  for (const a of acc.values()) {
    if (a.ew) weekend = Math.max(weekend, Math.abs(a.w - a.ow));
    if (a.ec) closing = Math.max(closing, Math.abs(a.c - a.oc));
  }
  return { weekend, closing };
}

/** Per employee and metric, for the explanation UI (codes + params only, INV-7). */
export interface FairnessLine {
  e: number; metric: 'weekend' | 'closing';
  code: 'FAIR_SHARE' | 'FAIR_SHARE_REDUCED_BY_AVAILABILITY';
  worked: number; share: number; deviation: number; availableWeeks: number; weeks: number;
}

/** What the manager sees: each employee's worked vs fair share over the window, and when availability reduced the share. */
export function fairnessReport(inst: Instance, model: Model, assignments: readonly Assignment[]): FairnessLine[] {
  const out: FairnessLine[] = [];
  const weeks = inst.ledgerWeeks + 1;
  for (const [m, metric] of [['W', 'weekend'], ['C', 'closing']] as const) {
    const { set, hist, owed, mask } = fairParts(model, m);
    const counts = countsOf(model, assignments, m);
    const now = owedThisWeek(model, m, counts);
    for (const e of set) {
      const worked = hist[e]! + counts[e]!, share = owed[e]! + now[e]!;
      const availableWeeks = (m === 'W' ? inst.history[e]!.weekendWeeks : inst.history[e]!.closingWeeks) + (mask[e] ? 1 : 0);
      out.push({
        e, metric, code: availableWeeks < weeks ? 'FAIR_SHARE_REDUCED_BY_AVAILABILITY' : 'FAIR_SHARE',
        worked, share: Math.round(share * 100) / 100, deviation: Math.round((worked - share) * 100) / 100, availableWeeks, weeks,
      });
    }
  }
  return out;
}
