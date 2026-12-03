// Shared explainer: the same code explains the output of every solver (explanations are solver-agnostic).
// Output is reason codes + parameters only (INV-7: text is rendered later per locale).
import { staticBlock, shiftsConflict } from './generate.js';
import { evaluate } from './evaluate.js';

function dynamicBlock(inst, current, eid, sid) {
  const s = inst.shifts[sid];
  const mine = current.get(eid) || [];
  if (mine.some((x) => x.s === sid)) return { code: 'ALREADY_ON_SHIFT' };
  for (const x of mine) {
    const o = inst.shifts[x.s];
    if (shiftsConflict(inst, s, o)) return { code: o.day === s.day && inst.rules.onePerDay ? 'SAME_DAY' : 'REST_LT_MIN', withShift: x.s, withRole: x.role };
  }
  const e = inst.employees[eid];
  const used = mine.reduce((t, x) => t + inst.shifts[x.s].end - inst.shifts[x.s].start, 0);
  if (used + s.end - s.start > e.maxWeekMin) return { code: 'HOURS_CAP', usedMin: used, maxMin: e.maxWeekMin };
  const list = [...mine.map((x) => inst.shifts[x.s]), s].sort((a, b) => a.start - b.start);
  let prev = 0, best = 0;
  for (const t of list) { best = Math.max(best, t.start - prev); prev = Math.max(prev, t.end); }
  best = Math.max(best, inst.horizon - prev);
  if (best < inst.rules.weeklyRestMin) return { code: 'WEEKLY_REST', longestGapMin: best };
  return null;
}

const blockOf = (inst, current, eid, sid) => {
  const st = staticBlock(inst, inst.employees[eid], inst.shifts[sid]);
  return st ? { code: st } : dynamicBlock(inst, current, eid, sid);
};

function groupByEmp(assignments) {
  const m = new Map();
  for (const a of assignments) { if (!m.has(a.e)) m.set(a.e, []); m.get(a.e).push(a); }
  return m;
}

export function explain(inst, model, assignments) {
  const base = evaluate(model, assignments).objective;
  const current = groupByEmp(assignments);
  const prefer = new Set(inst.employees.flatMap((e) => e.prefer.map((s) => `${e.id}|${s}`)));
  const avoid = new Set(inst.employees.flatMap((e) => e.avoid.map((s) => `${e.id}|${s}`)));
  const assignmentExpl = [];
  let honest = 0;
  for (let i = 0; i < assignments.length; i++) {
    const a = assignments[i];
    const reasons = [{ code: 'HAS_ROLE', role: a.role }, { code: 'AVAILABLE' }, { code: 'RULES_OK' }];
    if (prefer.has(`${a.e}|${a.s}`)) reasons.push({ code: 'PREFERRED' });
    if (avoid.has(`${a.e}|${a.s}`)) reasons.push({ code: 'ASSIGNED_DESPITE_AVOID' });
    // Alternatives: every other holder of the role, with what blocks them or what swapping them in would cost.
    const without = assignments.filter((_, j) => j !== i);
    const curWithout = groupByEmp(without);
    const alternatives = [];
    let improving = false;
    for (const e2 of inst.employees) {
      if (e2.id === a.e || !e2.roles.includes(a.role)) continue;
      const b = blockOf(inst, curWithout, e2.id, a.s);
      if (b) { alternatives.push({ e: e2.id, blockedBy: b }); continue; }
      const delta = evaluate(model, [...without, { e: e2.id, s: a.s, role: a.role }]).objective - base;
      alternatives.push({ e: e2.id, swapDelta: delta });
      if (delta < 0) improving = true;
    }
    if (!improving) honest++;
    assignmentExpl.push({ e: a.e, s: a.s, role: a.role, reasons, alternatives });
  }

  const ev = evaluate(model, assignments);
  const unfilledExpl = ev.unfilledList.map((u) => {
    const candidates = [];
    const fixes = [];
    let available = 0;
    for (const e of inst.employees) {
      if (!e.roles.includes(u.role)) continue;
      const b = blockOf(inst, current, e.id, u.shift);
      if (!b || b.code !== 'UNAVAILABLE') available++;
      candidates.push({ e: e.id, blockedBy: b || { code: 'NOT_CHOSEN' } });
      if (!b) continue;
      if (b.code === 'UNAVAILABLE') fixes.push({ code: 'ASK_TO_FREE_SHIFT', e: e.id });
      else if (b.code === 'HOURS_CAP') fixes.push({ code: 'RAISE_HOURS_CAP', e: e.id, byMin: b.usedMin + inst.shifts[u.shift].end - inst.shifts[u.shift].start - b.maxMin });
      else if (b.code === 'SAME_DAY' || b.code === 'REST_LT_MIN') {
        // Ejection hint: free e from the blocking shift if someone else can cover it.
        const cur2 = groupByEmp(assignments.filter((x) => !(x.e === e.id && x.s === b.withShift)));
        const cover = inst.employees.find((c) => c.id !== e.id && c.roles.includes(b.withRole) && !blockOf(inst, cur2, c.id, b.withShift));
        if (cover) fixes.push({ code: 'MOVE_AND_COVER', e: e.id, fromShift: b.withShift, coverBy: cover.id });
      }
    }
    // Available but missing the role: training suggestion.
    for (const e of inst.employees) {
      if (e.roles.includes(u.role)) continue;
      if (!blockOf(inst, current, e.id, u.shift)) fixes.push({ code: 'ADD_ROLE', e: e.id, role: u.role });
    }
    const holders = inst.employees.filter((e) => e.roles.includes(u.role)).length;
    return { shift: u.shift, role: u.role, missing: u.missing, summary: { code: 'ONLY_K_OF_N_AVAILABLE', k: available, n: holders }, candidates, fixes };
  });
  return {
    assignments: assignmentExpl, unfilled: unfilledExpl,
    honesty: assignments.length ? honest / assignments.length : 1,
    coverage: { assignmentsExplained: assignmentExpl.length, unfilledExplained: unfilledExpl.length, unfilledUnits: ev.unfilled },
  };
}
