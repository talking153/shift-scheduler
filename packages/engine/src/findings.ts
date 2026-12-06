// Board-level view of `validate` (E04): each violation tied to the person and shifts involved, and whether a manager may
// knowingly override it. The API gate (AD-4) and the board's live warnings use this one function, so they can't disagree.
import type { Instance } from './instance';
import { validate, type Violation } from './validate';

/** Adults' rules a manager may knowingly break (flagged override, INV-9). Structure and minors' rules never. */
export const OVERRIDABLE = new Set(['UNAVAILABLE', 'REST', 'SAME_DAY', 'DAY_MAX', 'EVE_OF_REST_MAX', 'HOURS_CAP', 'WEEKLY_REST', 'REST_DAY_NO_PERMIT']);

export interface Placed { shift: string; role: string; employeeId: string }
export interface Found { code: string; rule?: string; employeeId?: string; shifts: string[]; overridable: boolean }

export const shiftKeyOf = (s: { day: number; templateId: string }) => `${s.day}:${s.templateId}`;

export function findViolations(inst: Instance, placed: readonly Placed[]): Found[] {
  const eIdx = new Map(inst.employees.map((e) => [e.key, e.id]));
  const sIdx = new Map(inst.shifts.map((s) => [shiftKeyOf(s), s.id]));
  const out: Found[] = [];
  const engine: { e: number; s: number; role: string }[] = [];
  for (const a of placed) {
    const e = eIdx.get(a.employeeId), s = sIdx.get(a.shift);
    if (e === undefined || s === undefined) { out.push({ code: 'BAD_REF', employeeId: a.employeeId, shifts: [a.shift], overridable: false }); continue; }
    engine.push({ e, s, role: a.role });
  }
  for (const v of validate(inst, engine) as Violation[]) {
    const e = typeof v.e === 'number' ? inst.employees[v.e] : undefined;
    const ss = (Array.isArray(v.s) ? v.s : typeof v.s === 'number' ? [v.s] : typeof v.day === 'number' ? inst.shifts.filter((x) => x.day === v.day).map((x) => x.id) : []) as number[];
    const minor = (e !== undefined && e.age < 18) || String(v.rule ?? '').startsWith('Y') || v.code.startsWith('MINOR_');
    out.push({ code: v.code, ...(v.rule ? { rule: v.rule } : {}), ...(e ? { employeeId: e.key } : {}), shifts: ss.map((s) => shiftKeyOf(inst.shifts[s]!)), overridable: OVERRIDABLE.has(v.code) && !minor });
  }
  return out;
}
