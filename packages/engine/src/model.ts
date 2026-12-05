// The precomputed constraint model shared by every solver (ported from spikes/solver/src/generate.js).
import type { BlockCode } from '@shift-scheduler/shared';
import { nightRuleFor, type Employee, type Instance, type Rules, type Shift } from './instance';
import { DAY, overlaps } from './time';
import { checkLocks, type LockReport } from './locks';

// Objective weights (integers; minimize). Fairness spread is in 1/100 of an FTE-normalized shift.
export const WEIGHTS = { unfilled: 100000, unfilledLead: 150000, fairWeekend: 30, fairClosing: 30, avoid: 500, preferMissed: 200 } as const;
export type Weights = { -readonly [K in keyof typeof WEIGHTS]: number };

export interface Block { code: BlockCode; rule?: string; [k: string]: unknown }

export const isWeekend = (s: Pick<Shift, 'day' | 'start'>, rules: Rules) => s.day === 6 || (s.day === 5 && s.start - 5 * DAY >= rules.weekendFriFromMin);
const restDay = (rules: Rules) => Math.floor(rules.shabbatWindow.start / DAY);

/** Minors' night window hit by [start, end), as the rule id that forbids it, or null. */
export function minorNightRule(rules: Rules, e: Pick<Employee, 'age' | 'compulsoryEducation'>, start: number, end: number): string | null {
  const n = nightRuleFor(rules, e);
  for (let d = -1; d <= 8; d++) if (overlaps(start, end, d * DAY + n.from, (d + 1) * DAY + n.to)) return n.rule;
  return null;
}

/** Static legality of (employee, shift): everything that does not depend on other assignments. */
export function staticBlock(inst: Instance, e: Employee, s: Shift): Block | null {
  const R = inst.rules;
  const W = R.shabbatWindow;
  const dur = s.end - s.start;
  for (const [u0, u1] of e.unavailable) if (overlaps(s.start, s.end, u0, u1)) return { code: 'UNAVAILABLE' };
  if (dur > e.maxWeekMin) return { code: 'HOURS_CAP', rule: e.maxWeekRule };
  if (e.age < 18) {
    if (dur > R.minorMaxDayMin) return { code: 'MINOR_DAY_MAX', rule: 'Y2' };
    const night = minorNightRule(R, e, s.start, s.end);
    if (night) return { code: 'MINOR_NIGHT', rule: night };
    if (overlaps(s.start, s.end, W.start, W.end)) return { code: 'MINOR_WEEKLY_REST', rule: 'Y7' };
    if (s.day === restDay(R) && dur > R.minorDayBeforeRestMaxMin) return { code: 'MINOR_DAY_BEFORE_REST', rule: 'Y3' };
  } else {
    if (dur > R.adultMaxDayMin) return { code: 'DAY_MAX', rule: 'A6' };
    if (s.day === restDay(R) && dur > R.adultEveOfRestMaxMin) return { code: 'EVE_OF_REST_MAX', rule: 'A4' };
    if (!inst.business.operatesOnWeeklyRestDay && overlaps(s.start, s.end, W.start, W.end)) return { code: 'REST_DAY_NO_PERMIT', rule: 'A2P' };
  }
  return null;
}

/** Two shifts the same person can never both work: same start day, overlap, or rest gap below the minimum. */
export function shiftsConflict(inst: Instance, a: Shift, b: Shift): boolean {
  if (a.id === b.id) return true;
  if (inst.rules.onePerDay && a.day === b.day) return true;
  if (overlaps(a.start, a.end, b.start, b.end)) return true;
  const gap = a.end <= b.start ? b.start - a.end : a.start - b.end;
  return gap < inst.rules.minRestBetweenShiftsMin;
}

export interface Model {
  nEmp: number;
  horizon: number; weeklyRestMin: number;
  shifts: { id: number; start: number; end: number; dur: number; day: number }[];
  demands: { id: number; shift: number; role: string; count: number; weight: number }[];
  maxWeekMin: number[];
  dayMaxMin: number[]; eveMaxMin: number[]; restDay: number; // per-day totals (A6/Y2, A4/Y3) when onePerDay is off
  legal: [number, number][]; // [employee, demand]
  conflicts: [number, number][]; // shift pairs
  windows: { start: number; shifts: number[] }[]; // candidate weekly-rest windows
  weekend: number[]; closing: number[]; coef: number[]; fte: number[];
  /** Fairness term: 'spread' = max - min of FTE-normalized counts (ADR-001 spike); 'share' = largest deviation from the
   *  FTE-proportional fair share over the ledger window (OKR-3 option A). Both in 1/100 shift, so the weights carry over. */
  fairness: FairnessMode;
  /** 'share' only: weight of the total deviation next to the largest one (gives every employee a gradient; the max alone plateaus). */
  shareSum: number;
  eligibleWeekend: number[]; eligibleClosing: number[];
  histWeekend: number[]; histClosing: number[];
  /** Availability-aware share owed in the prior ledger weeks, and who is in the fairness set (eligible this week or in
   *  any prior window week). In the set but not eligible this week = a fixed deviation the solver can't change. */
  owedWeekend: number[]; owedClosing: number[];
  fairSetWeekend: number[]; fairSetClosing: number[];
  eligMaskWeekend: number[]; eligMaskClosing: number[];
  preferPairs: [number, number][]; avoidPairs: [number, number][];
  locks: { e: number; d: number }[]; // accepted locks, fixed in every solver (INV-9)
  lockReport: LockReport;
  weights: Weights;
}

export type FairnessMode = 'spread' | 'share';

export type FairMetric = 'W' | 'C';
export const fairParts = (model: Model, m: FairMetric) => m === 'W'
  ? { elig: model.eligibleWeekend, set: model.fairSetWeekend, hist: model.histWeekend, owed: model.owedWeekend, mask: model.eligMaskWeekend }
  : { elig: model.eligibleClosing, set: model.fairSetClosing, hist: model.histClosing, owed: model.owedClosing, mask: model.eligMaskClosing };

/**
 * The fairness term, in 1/100 shift (shared by the evaluator and both solvers: one definition, AD-5).
 * 'share' (OKR-3, the project owner 2026-12-05): for everyone in the fairness set, deviation = (worked in the window) - (availability-
 * aware share owed in the window); this week's owed share is FTE / (eligible FTE) x this week's shifts, for employees
 * eligible this week only. Value = largest |deviation| + shareSum x total |deviation|.
 */
export function fairnessValue(model: Model, m: FairMetric, counts: ArrayLike<number>): number {
  const { elig, set, hist, owed, mask } = fairParts(model, m);
  if (model.fairness === 'share') {
    let F = 0, T = 0;
    for (const e of elig) { F += model.fte[e]!; T += counts[e]!; }
    let worst = 0, sum = 0;
    for (const e of set) {
      const d = Math.abs(hist[e]! + counts[e]! - owed[e]! - (mask[e] ? (model.fte[e]! * T) / F : 0));
      sum += d; if (d > worst) worst = d;
    }
    return 100 * (worst + model.shareSum * sum);
  }
  if (!elig.length) return 0;
  {
    let mx = -Infinity, mn = Infinity;
    for (const e of elig) { const v = model.coef[e]! * (hist[e]! + counts[e]!); if (v > mx) mx = v; if (v < mn) mn = v; }
    return mx - mn;
  }
}

/** Engine default (story 1.8, OKR-3 option A): deviation from fair share + 0.1 x total deviation, chosen on the tuning
 *  sequences only. 'spread' remains for parity with the ADR-001 spike. */
export const FAIRNESS_DEFAULT = { fairness: 'share' as FairnessMode, shareSum: 0.1 };

export function buildModel(inst: Instance, opts: { fairness?: FairnessMode; shareSum?: number; fairWeight?: number } = {}): Model {
  const { shifts, demands, employees, rules } = inst;
  const lockReport = checkLocks(inst);
  const legal: [number, number][] = [];
  const legalByEmp = employees.map(() => new Set<number>());
  for (const e of employees) {
    for (const d of demands) {
      if (!e.roles.includes(d.role)) continue;
      if (staticBlock(inst, e, shifts[d.shift]!)) continue;
      legal.push([e.id, d.id]);
      legalByEmp[e.id]!.add(d.shift);
    }
  }
  const conflicts: [number, number][] = [];
  for (let i = 0; i < shifts.length; i++) for (let j = i + 1; j < shifts.length; j++) if (shiftsConflict(inst, shifts[i]!, shifts[j]!)) conflicts.push([i, j]);

  // Weekly-rest windows: a window of weeklyRestMin starting at 0 or at any shift end, fully inside the week.
  const starts = [...new Set([0, ...shifts.map((s) => s.end)])].filter((t) => t + rules.weeklyRestMin <= inst.horizon).sort((a, b) => a - b);
  const windows = starts.map((t) => ({ start: t, shifts: shifts.filter((s) => overlaps(s.start, s.end, t, t + rules.weeklyRestMin)).map((s) => s.id) }));

  const weekend = shifts.filter((s) => isWeekend(s, rules)).map((s) => s.id);
  const closing = shifts.filter((s) => s.closing).map((s) => s.id);
  const coef = employees.map((e) => Math.round(100 / e.fte)); // FTE normalization, x100 for integers
  const eligibleWeekend = employees.filter((e) => weekend.some((s) => legalByEmp[e.id]!.has(s))).map((e) => e.id);
  const eligibleClosing = employees.filter((e) => closing.some((s) => legalByEmp[e.id]!.has(s))).map((e) => e.id);
  const preferPairs: [number, number][] = [];
  const avoidPairs: [number, number][] = [];
  for (const e of employees) {
    for (const s of e.prefer) if (legalByEmp[e.id]!.has(s)) preferPairs.push([e.id, s]);
    for (const s of e.avoid) if (legalByEmp[e.id]!.has(s)) avoidPairs.push([e.id, s]);
  }
  return {
    nEmp: employees.length, horizon: inst.horizon, weeklyRestMin: rules.weeklyRestMin,
    shifts: shifts.map((s) => ({ id: s.id, start: s.start, end: s.end, dur: s.end - s.start, day: s.day })),
    demands: demands.map((d) => ({ id: d.id, shift: d.shift, role: d.role, count: d.count, weight: d.lead ? WEIGHTS.unfilledLead : WEIGHTS.unfilled })),
    maxWeekMin: employees.map((e) => e.maxWeekMin),
    dayMaxMin: employees.map((e) => (e.age < 18 ? rules.minorMaxDayMin : rules.adultMaxDayMin)),
    eveMaxMin: employees.map((e) => (e.age < 18 ? rules.minorDayBeforeRestMaxMin : rules.adultEveOfRestMaxMin)),
    restDay: restDay(rules),
    legal, conflicts, windows, weekend, closing, coef, fte: employees.map((e) => e.fte), fairness: opts.fairness ?? FAIRNESS_DEFAULT.fairness, shareSum: opts.shareSum ?? FAIRNESS_DEFAULT.shareSum, eligibleWeekend, eligibleClosing,
    histWeekend: inst.history.map((h) => h.weekend), histClosing: inst.history.map((h) => h.closing),
    owedWeekend: inst.history.map((h) => h.weekendOwed), owedClosing: inst.history.map((h) => h.closingOwed),
    fairSetWeekend: employees.filter((e) => eligibleWeekend.includes(e.id) || inst.history[e.id]!.weekendWeeks > 0).map((e) => e.id),
    fairSetClosing: employees.filter((e) => eligibleClosing.includes(e.id) || inst.history[e.id]!.closingWeeks > 0).map((e) => e.id),
    eligMaskWeekend: employees.map((e) => (eligibleWeekend.includes(e.id) ? 1 : 0)), eligMaskClosing: employees.map((e) => (eligibleClosing.includes(e.id) ? 1 : 0)),
    preferPairs, avoidPairs, locks: lockReport.accepted.map((l) => ({ e: l.e, d: l.d })), lockReport, weights: opts.fairWeight ? { ...WEIGHTS, fairWeekend: opts.fairWeight, fairClosing: opts.fairWeight } : WEIGHTS,
  };
}
