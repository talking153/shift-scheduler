// Shared explainer (AD-5): the same code explains every solver's output. Output is codes + parameters only
// (INV-7); the UI renders text per locale. Ported from spikes/solver/src/explain.js.
import type { FixCode } from '@shift-scheduler/shared';
import type { Instance } from './instance';
import { evaluate } from './evaluate';
import { shiftsConflict, staticBlock, type Block, type Model } from './model';
import type { Assignment } from './validate';

type ByEmp = Map<number, Assignment[]>;
export interface Reason { code: string; [k: string]: unknown }
export interface Fix { code: FixCode; [k: string]: unknown }
export interface AssignmentExplanation {
  e: number; s: number; role: string; reasons: Reason[];
  alternatives: ({ e: number; blockedBy: Block } | { e: number; swapDelta: number })[];
}
export interface UnfilledExplanation {
  shift: number; role: string; missing: number;
  summary: { code: 'ONLY_K_OF_N_AVAILABLE'; k: number; n: number };
  candidates: { e: number; blockedBy: Block }[];
  fixes: Fix[];
}
export interface Explanations {
  assignments: AssignmentExplanation[];
  unfilled: UnfilledExplanation[];
  honesty: number; // share of assignments that no single feasible replacement improves
  coverage: { assignmentsExplained: number; unfilledExplained: number; unfilledUnits: number };
}

function dynamicBlock(inst: Instance, current: ByEmp, eid: number, sid: number): Block | null {
  const s = inst.shifts[sid]!;
  const mine = current.get(eid) ?? [];
  if (mine.some((x) => x.s === sid)) return { code: 'ALREADY_ON_SHIFT' };
  const minor = inst.employees[eid]!.age < 18;
  for (const x of mine) {
    const o = inst.shifts[x.s]!;
    if (shiftsConflict(inst, s, o)) {
      return o.day === s.day && inst.rules.onePerDay
        ? { code: 'SAME_DAY', withShift: x.s, withRole: x.role }
        : { code: 'REST_LT_MIN', rule: minor ? 'Y10' : 'A1', withShift: x.s, withRole: x.role };
    }
  }
  const e = inst.employees[eid]!;
  const R = inst.rules;
  const today = mine.filter((x) => inst.shifts[x.s]!.day === s.day).reduce((t, x) => t + inst.shifts[x.s]!.end - inst.shifts[x.s]!.start, 0) + s.end - s.start;
  if (today > (minor ? R.minorMaxDayMin : R.adultMaxDayMin)) return minor ? { code: 'MINOR_DAY_MAX', rule: 'Y2', dayMin: today } : { code: 'DAY_MAX', rule: 'A6', dayMin: today };
  if (s.day === Math.floor(R.shabbatWindow.start / 1440) && today > (minor ? R.minorDayBeforeRestMaxMin : R.adultEveOfRestMaxMin)) {
    return minor ? { code: 'MINOR_DAY_BEFORE_REST', rule: 'Y3', dayMin: today } : { code: 'EVE_OF_REST_MAX', rule: 'A4', dayMin: today };
  }
  const used = mine.reduce((t, x) => t + inst.shifts[x.s]!.end - inst.shifts[x.s]!.start, 0);
  if (used + s.end - s.start > e.maxWeekMin) return { code: 'HOURS_CAP', rule: e.maxWeekRule, usedMin: used, maxMin: e.maxWeekMin };
  const list = [...mine.map((x) => inst.shifts[x.s]!), s].sort((a, b) => a.start - b.start);
  let prev = 0, best = 0;
  for (const t of list) { best = Math.max(best, t.start - prev); prev = Math.max(prev, t.end); }
  best = Math.max(best, inst.horizon - prev);
  if (best < inst.rules.weeklyRestMin) return { code: 'WEEKLY_REST', rule: minor ? 'Y7' : 'A2', longestGapMin: best };
  return null;
}

export const blockOf = (inst: Instance, current: ByEmp, eid: number, sid: number): Block | null =>
  staticBlock(inst, inst.employees[eid]!, inst.shifts[sid]!) ?? dynamicBlock(inst, current, eid, sid);

export function groupByEmp(assignments: readonly Assignment[]): ByEmp {
  const m: ByEmp = new Map();
  for (const a of assignments) { if (!m.has(a.e)) m.set(a.e, []); m.get(a.e)!.push(a); }
  return m;
}

export function explain(inst: Instance, model: Model, assignments: readonly Assignment[]): Explanations {
  const base = evaluate(model, assignments).objective;
  const current = groupByEmp(assignments);
  const prefer = new Set(inst.employees.flatMap((e) => e.prefer.map((s) => `${e.id}|${s}`)));
  const avoid = new Set(inst.employees.flatMap((e) => e.avoid.map((s) => `${e.id}|${s}`)));
  const locked = new Set(inst.locks.map((l) => `${l.e}|${l.s}|${l.role}`));
  const out: AssignmentExplanation[] = [];
  let honest = 0;
  for (let i = 0; i < assignments.length; i++) {
    const a = assignments[i]!;
    const reasons: Reason[] = [{ code: 'HAS_ROLE', role: a.role }, { code: 'AVAILABLE' }, { code: 'RULES_OK' }];
    if (locked.has(`${a.e}|${a.s}|${a.role}`)) reasons.push({ code: 'LOCKED' });
    if (prefer.has(`${a.e}|${a.s}`)) reasons.push({ code: 'PREFERRED' });
    if (avoid.has(`${a.e}|${a.s}`)) reasons.push({ code: 'ASSIGNED_DESPITE_AVOID' });
    const without = assignments.filter((_, j) => j !== i);
    const curWithout = groupByEmp(without);
    const alternatives: AssignmentExplanation['alternatives'] = [];
    let improving = false;
    for (const e2 of inst.employees) {
      if (e2.id === a.e || !e2.roles.includes(a.role)) continue;
      const b = blockOf(inst, curWithout, e2.id, a.s);
      if (b) { alternatives.push({ e: e2.id, blockedBy: b }); continue; }
      const delta = evaluate(model, [...without, { e: e2.id, s: a.s, role: a.role }]).objective - base;
      alternatives.push({ e: e2.id, swapDelta: delta });
      if (delta < -1e-6) improving = true;
    }
    if (!improving) honest++;
    out.push({ e: a.e, s: a.s, role: a.role, reasons, alternatives });
  }

  const ev = evaluate(model, assignments);
  const unfilled = ev.unfilledList.map((u): UnfilledExplanation => {
    const candidates: UnfilledExplanation['candidates'] = [];
    const fixes: Fix[] = [];
    let available = 0;
    const shift = inst.shifts[u.shift]!;
    for (const e of inst.employees) {
      if (!e.roles.includes(u.role)) continue;
      const b = blockOf(inst, current, e.id, u.shift);
      if (!b || b.code !== 'UNAVAILABLE') available++;
      candidates.push({ e: e.id, blockedBy: b ?? { code: 'NOT_CHOSEN' } });
      if (!b) continue;
      if (b.code === 'UNAVAILABLE') fixes.push({ code: 'ASK_TO_FREE_SHIFT', e: e.id });
      else if (b.code === 'HOURS_CAP' && b.rule === 'CONTRACT') fixes.push({ code: 'RAISE_HOURS_CAP', e: e.id, byMin: (b.usedMin as number) + shift.end - shift.start - (b.maxMin as number) });
      else if (b.code === 'SAME_DAY' || b.code === 'REST_LT_MIN') {
        // Ejection hint: free e from the blocking shift if someone else can cover it.
        const cur2 = groupByEmp(assignments.filter((x) => !(x.e === e.id && x.s === b.withShift)));
        const cover = inst.employees.find((c) => c.id !== e.id && c.roles.includes(b.withRole as string) && !blockOf(inst, cur2, c.id, b.withShift as number));
        if (cover) fixes.push({ code: 'MOVE_AND_COVER', e: e.id, fromShift: b.withShift, coverBy: cover.id });
      }
    }
    for (const e of inst.employees) {
      if (e.roles.includes(u.role)) continue;
      if (!blockOf(inst, current, e.id, u.shift)) fixes.push({ code: 'ADD_ROLE', e: e.id, role: u.role });
    }
    if (!fixes.length) fixes.push({ code: 'ADD_STAFF', role: u.role }); // nobody on the team can take it: hire or train
    const holders = inst.employees.filter((e) => e.roles.includes(u.role)).length;
    return { shift: u.shift, role: u.role, missing: u.missing, summary: { code: 'ONLY_K_OF_N_AVAILABLE', k: available, n: holders }, candidates, fixes };
  });
  return {
    assignments: out, unfilled,
    honesty: assignments.length ? honest / assignments.length : 1,
    coverage: { assignmentsExplained: out.length, unfilledExplained: unfilled.length, unfilledUnits: ev.unfilled },
  };
}
