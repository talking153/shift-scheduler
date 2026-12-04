// Explanation polish (AD-5, story 1.7): a 1-replacement local search to a fixpoint, run on every schedule before it
// is explained. Afterwards "no single replacement improves this assignment" is true for every assignment, so the
// explanation's alternatives are honest (honesty = 100%). Deterministic: a fixed scan order, best move per pass,
// ties broken by the lowest (assignment index, employee id). Locked assignments are never moved (INV-9).
import { evaluate } from './evaluate';
import { blockOf, groupByEmp } from './explain';
import type { Instance } from './instance';
import type { Model } from './model';
import type { Assignment } from './validate';

export interface PolishResult { assignments: Assignment[]; objective: number; moves: number }

export function polish(inst: Instance, model: Model, start: readonly Assignment[], maxPasses = 500): PolishResult {
  let cur = start.map((a) => ({ ...a }));
  let obj = evaluate(model, cur).objective;
  const locked = new Set(inst.locks.map((l) => `${l.e}|${l.s}|${l.role}`));
  let moves = 0;
  for (let pass = 0; pass < maxPasses; pass++) {
    let best: { i: number; e: number; obj: number } | null = null;
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i]!;
      if (locked.has(`${a.e}|${a.s}|${a.role}`)) continue;
      const without = cur.filter((_, j) => j !== i);
      const byEmp = groupByEmp(without);
      for (const e2 of inst.employees) {
        if (e2.id === a.e || !e2.roles.includes(a.role)) continue;
        if (blockOf(inst, byEmp, e2.id, a.s)) continue;
        const o = evaluate(model, [...without, { e: e2.id, s: a.s, role: a.role }]).objective;
        if (o < obj - 1e-6 && (!best || o < best.obj - 1e-6)) best = { i, e: e2.id, obj: o };
      }
    }
    if (!best) break;
    cur = cur.map((a, j) => (j === best!.i ? { ...a, e: best!.e } : a));
    obj = best.obj;
    moves++;
  }
  return { assignments: cur, objective: obj, moves };
}
