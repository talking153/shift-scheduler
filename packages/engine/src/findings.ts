// Board-level view of `validate` (E04): each violation tied to the person and shifts involved, and whether a manager may
// knowingly override it. The API gate (AD-4) and the board's live warnings use this one function, so they can't disagree.
import type { Instance } from './instance';
import { validate, type Violation } from './validate';

/** Adults' rules a manager may knowingly break (flagged override, INV-9). Structure and minors' rules never. */
export const OVERRIDABLE = new Set(['UNAVAILABLE', 'REST', 'SAME_DAY', 'DAY_MAX', 'EVE_OF_REST_MAX', 'HOURS_CAP', 'WEEKLY_REST', 'REST_DAY_NO_PERMIT']);

export interface Placed { shift: string; role: string; employeeId: string }
/** `role` when the rule is about one; `size` is how far the rule is broken (people, minutes), to tell "worse" from "same". */
export interface Found { code: string; rule?: string; employeeId?: string; role?: string; size?: number; shifts: string[]; overridable: boolean }

/** Broken structure (not a labour rule): a later change in setup can cause it in a week that was valid when it was saved. */
const STRUCTURAL = new Set(['ROLE', 'OVERFILL', 'DOUBLE_BOOKED', 'OVERLAP']);
/** Minors' rules (and references to nothing) are refused whenever they are present, however they came to be; the API lets only a pure removal through. */
export const neverKept = (f: Found) => !f.overridable && !STRUCTURAL.has(f.code);

const same = (a: Found, b: Found) => a.code === b.code && a.rule === b.rule && a.employeeId === b.employeeId && a.role === b.role && [...a.shifts].sort().join() === [...b.shifts].sort().join();
/** What `after` breaks that `before` did not, or breaks further. The board's warnings and the API's save gate both use it. */
export const addedViolations = (before: readonly Found[], after: readonly Found[]): Found[] =>
  after.filter((f) => !before.some((b) => same(b, f) && (f.size ?? 0) <= (b.size ?? 0)));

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
    const size = [v.n, v.total, v.m].find((x) => typeof x === 'number') as number | undefined ?? (typeof (v.gap ?? v.longestGap) === 'number' ? -((v.gap ?? v.longestGap) as number) : undefined);
    out.push({ code: v.code, ...(v.rule ? { rule: v.rule } : {}), ...(e ? { employeeId: e.key } : {}), ...(typeof v.role === 'string' ? { role: v.role } : {}), ...(size !== undefined ? { size } : {}), shifts: ss.map((s) => shiftKeyOf(inst.shifts[s]!)), overridable: OVERRIDABLE.has(v.code) && !minor });
  }
  return out;
}
