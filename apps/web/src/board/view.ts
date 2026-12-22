// Pure read model of the week board (E04): the engine instance for the week as it stands, who sits where, and the
// what-if check behind every drag. No React, no worker: only the engine core, which never imports HiGHS (AD-15).
import { addedViolations, buildModel, evaluate, findViolations, shiftKeyOf, toInstance, type Explanations, type Found, type Instance, type Model } from '@shift-scheduler/engine';
import type { Assignment, WeekInput } from '@shift-scheduler/shared';

export type Placed = Pick<Assignment, 'shift' | 'role' | 'employeeId' | 'locked'>;
export type Kind = 'morning' | 'afternoon' | 'closing';
export interface Slot { role: string; lead: boolean; need: number; chips: Placed[] }
export interface Ticket { key: string; shiftId: number; day: number; templateId: string; start: number; end: number; kind: Kind; slots: Slot[]; missing: number }
export interface BoardView {
  inst: Instance; model: Model; tickets: Ticket[]; byKey: Map<string, Ticket>; found: Found[];
  coverage: { filled: number; total: number }; unfilled: { shift: string; role: string; missing: number }[];
}

export const assignKey = (a: Pick<Placed, 'shift' | 'role' | 'employeeId'>) => `${a.shift}|${a.role}|${a.employeeId}`;
const kindOf = (closing: boolean, start: number): Kind => (closing ? 'closing' : start < 12 * 60 ? 'morning' : 'afternoon');

/** The input with these assignments (and the locked ones as locks) in place of whatever it carried. */
export function withPlaced(input: WeekInput, placed: readonly Placed[]): WeekInput {
  return { ...input, week: { ...input.week, assignments: placed.map((a) => ({ ...a })), locks: placed.filter((a) => a.locked).map((a) => ({ shift: a.shift, role: a.role, employeeId: a.employeeId })) } };
}

export function toEngine(inst: Instance, placed: readonly Placed[]) {
  const eIdx = new Map(inst.employees.map((e) => [e.key, e.id]));
  const sIdx = new Map(inst.shifts.map((s) => [shiftKeyOf(s), s.id]));
  return placed.flatMap((a) => { const e = eIdx.get(a.employeeId), s = sIdx.get(a.shift); return e === undefined || s === undefined ? [] : [{ e, s, role: a.role }]; });
}
export function fromEngine(inst: Instance, list: readonly { e: number; s: number; role: string }[], locked: ReadonlySet<string> = new Set()): Placed[] {
  return list.map((a) => { const p = { shift: shiftKeyOf(inst.shifts[a.s]!), role: a.role, employeeId: inst.employees[a.e]!.key }; return { ...p, locked: locked.has(assignKey(p)) }; });
}

export function buildView(input: WeekInput, placed: readonly Placed[]): BoardView {
  const inst = toInstance(withPlaced(input, placed));
  const model = buildModel(inst);
  const ev = evaluate(model, toEngine(inst, placed));
  const tickets: Ticket[] = inst.shifts.map((s) => {
    const key = shiftKeyOf(s);
    const mine = placed.filter((a) => a.shift === key);
    const slots: Slot[] = [];
    for (const d of inst.demands.filter((x) => x.shift === s.id)) {
      const ex = slots.find((x) => x.role === d.role);
      if (ex) { ex.need += d.count; ex.lead ||= d.lead; } else slots.push({ role: d.role, lead: d.lead, need: d.count, chips: [] });
    }
    slots.sort((a, b) => Number(b.lead) - Number(a.lead));
    // Extra people stay visible and are flagged, also in a role the shift no longer needs: hidden, they could not be removed.
    for (const a of mine) { let slot = slots.find((x) => x.role === a.role); if (!slot) slots.push(slot = { role: a.role, lead: false, need: 0, chips: [] }); slot.chips.push(a); }
    const tpl = input.templates.find((t) => t.id === s.templateId)!;
    return { key, shiftId: s.id, day: s.day, templateId: s.templateId, start: s.start - s.day * 1440, end: s.end - s.day * 1440, kind: kindOf(tpl.closing, s.start - s.day * 1440), slots, missing: slots.reduce((n, x) => n + Math.max(0, x.need - x.chips.length), 0) };
  });
  const total = inst.demands.reduce((n, d) => n + d.count, 0);
  return {
    inst, model, tickets, byKey: new Map(tickets.map((t) => [t.key, t])), found: findViolations(inst, placed),
    coverage: { filled: total - ev.unfilled, total },
    unfilled: ev.unfilledList.map((u) => ({ shift: shiftKeyOf(inst.shifts[u.shift]!), role: u.role, missing: u.missing })),
  };
}

/** A violation the manager already accepted as a manual exception (stored as a flagged override). */
export const isFlagged = (f: Found, overrideKeys: ReadonlySet<string>) =>
  f.overridable && f.employeeId !== undefined && [...overrideKeys].some((k) => k.endsWith(`|${f.employeeId}`) && (f.shifts.length === 0 || f.shifts.some((s) => k.startsWith(`${s}|`))));

/** What stands between this week and publishing: every violation that is not an accepted exception (the API refuses the same). */
export const publishBlockers = (view: BoardView, overrideKeys: ReadonlySet<string>): Found[] => view.found.filter((f) => !isFlagged(f, overrideKeys));

export type DropResult =
  | { kind: 'ok'; placed: Placed[]; touched: Placed[]; added: Found[] }
  | { kind: 'warn'; placed: Placed[]; touched: Placed[]; added: Found[] }
  | { kind: 'blocked'; reason: 'NO_SLOT' | 'SAME' | 'RULES' | 'ROLE'; added: Found[] };

/** What dropping a placement on a shift would do: the violations it adds (not the ones already there). */
export function tryMove(view: BoardView, placed: readonly Placed[], from: Placed, toShift: string): DropResult {
  if (from.shift === toShift) return { kind: 'blocked', reason: 'SAME', added: [] };
  const target = view.byKey.get(toShift);
  const slot = target?.slots.find((s) => s.role === from.role);
  if (!target || !slot || slot.chips.length >= slot.need) return { kind: 'blocked', reason: 'NO_SLOT', added: [] };
  const moved = { ...from, shift: toShift, locked: true };
  return judge(view, placed.filter((a) => assignKey(a) !== assignKey(from)).concat(moved), [moved]);
}

/** Two people on the same role trade shifts: the way to rearrange a week with no free slot. */
export function trySwap(view: BoardView, placed: readonly Placed[], a: Placed, b: Placed): DropResult {
  if (a.shift === b.shift) return { kind: 'blocked', reason: 'SAME', added: [] };
  if (a.role !== b.role) return { kind: 'blocked', reason: 'ROLE', added: [] };
  const na = { ...a, shift: b.shift, locked: true }, nb = { ...b, shift: a.shift, locked: true };
  return judge(view, placed.filter((x) => assignKey(x) !== assignKey(a) && assignKey(x) !== assignKey(b)).concat(na, nb), [na, nb]);
}

/** Adds a person to an open slot (the fill menu). */
export function tryFill(view: BoardView, placed: readonly Placed[], employeeId: string, role: string, shift: string): DropResult {
  const slot = view.byKey.get(shift)?.slots.find((s) => s.role === role);
  if (!slot || slot.chips.length >= slot.need) return { kind: 'blocked', reason: 'NO_SLOT', added: [] };
  const fresh = { shift, role, employeeId, locked: true };
  return judge(view, [...placed, fresh], [fresh]);
}

function judge(view: BoardView, next: Placed[], touched: Placed[]): DropResult {
  const added = addedViolations(view.found, findViolations(view.inst, next));
  if (added.some((f) => !f.overridable)) return { kind: 'blocked', reason: 'RULES', added };
  return added.length ? { kind: 'warn', placed: next, touched, added } : { kind: 'ok', placed: next, touched, added };
}

type Unfilled = Explanations['unfilled'][number];
/**
 * What to tell the manager about an open slot. When enough people with the role can take it right now, that is the whole
 * answer: no fixes, and in particular never "give someone else the role".
 */
export function adviceFor(x: Pick<Unfilled, 'candidates' | 'fixes'>, missing: number): { free: number; fixes: Unfilled['fixes'] } {
  const free = x.candidates.filter((c) => c.blockedBy.code === 'NOT_CHOSEN').length;
  return { free, fixes: free >= missing ? [] : x.fixes.slice(0, 3) };
}

/** Open slots grouped by day, in week order. */
export function unfilledByDay(unfilled: BoardView['unfilled']): { day: number; count: number; items: BoardView['unfilled'] }[] {
  return [0, 1, 2, 3, 4, 5, 6].flatMap((day) => {
    const items = unfilled.filter((u) => Number(u.shift.split(':')[0]) === day);
    return items.length ? [{ day, count: items.reduce((n, u) => n + u.missing, 0), items }] : [];
  });
}

/** The Sunday on or before a date, as YYYY-MM-DD. */
export function sundayOnOrBefore(d: Date): string {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  x.setUTCDate(x.getUTCDate() - x.getUTCDay());
  return x.toISOString().slice(0, 10);
}
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The week has taken shape: from here on an open slot stands out as a problem and fairness says something. */
export const mostlyFilled = (v: BoardView) => v.coverage.filled > 0 && v.coverage.filled * 2 >= v.coverage.total;
