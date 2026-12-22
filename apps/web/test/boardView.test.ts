import { addedViolations, neverKept } from '@shift-scheduler/engine';
import { describe, expect, it } from 'vitest';
import { buildModel, solveHeuristic, toInstance } from '@shift-scheduler/engine';
import { demoCafe } from '@shift-scheduler/shared';
import { adviceFor, unfilledByDay, assignKey, buildView, fromEngine, sundayOnOrBefore, tryFill, tryMove, trySwap } from '../src/board/view';

const input = demoCafe('2026-12-06');
const inst0 = toInstance(input);
const placed = fromEngine(inst0, solveHeuristic(buildModel(inst0), { seed: 1, iterations: 3000 }).assignments);

describe('board view (4.3)', () => {
  it('lays tickets out from the instance and counts coverage', () => {
    const v = buildView(input, placed);
    expect(v.tickets.length).toBe(inst0.shifts.length);
    expect(v.coverage.total).toBeGreaterThan(0);
    expect(v.coverage.filled).toBeLessThanOrEqual(v.coverage.total);
    expect(v.found).toEqual([]); // the heuristic output is rule-clean
    expect(v.tickets.every((t) => ['morning', 'afternoon', 'closing'].includes(t.kind))).toBe(true);
  });
  it('a move onto a full slot is blocked, onto the same shift is a no-op', () => {
    const v = buildView(input, placed);
    const a = placed[0]!;
    expect(tryMove(v, placed, a, a.shift).kind).toBe('blocked');
    const full = v.tickets.find((t) => t.key !== a.shift && t.slots.some((s) => s.role === a.role && s.chips.length >= s.need))!;
    expect(tryMove(v, placed, a, full.key)).toMatchObject({ kind: 'blocked', reason: 'NO_SLOT' });
  });
  it('filling an open slot with a minor at a closing shift is blocked by a minor rule, never a warning', () => {
    const v = buildView(input, placed.slice(0, Math.floor(placed.length / 2))); // half the week open
    const minor = v.inst.employees.find((e) => e.age < 18)!;
    const closing = v.tickets.find((t) => t.kind === 'closing' && t.slots.some((s) => minor.roles.includes(s.role) && s.chips.length < s.need))!;
    const role = closing.slots.find((s) => minor.roles.includes(s.role) && s.chips.length < s.need)!.role;
    const r = tryFill(v, placed.slice(0, Math.floor(placed.length / 2)), minor.key, role, closing.key);
    expect(r.kind).toBe('blocked');
    expect(r.added.some((f) => !f.overridable && f.rule?.startsWith('Y'))).toBe(true);
  });
  it('a move that only breaks an adult rule is a warning with the broken rule listed', () => {
    const v = buildView(input, placed);
    // free a slot for a same-day second shift: remove someone from another shift that day, put the first person there
    const a = placed.find((p) => v.inst.employees.find((e) => e.key === p.employeeId)!.age >= 18)!;
    const day = a.shift.split(':')[0];
    const other = placed.find((p) => p.employeeId !== a.employeeId && p.shift.split(':')[0] === day && p.shift !== a.shift && v.inst.employees.find((e) => e.key === p.employeeId)!.age >= 18 && v.inst.employees.find((e) => e.key === a.employeeId)!.roles.includes(p.role));
    if (!other) return;
    const rest = placed.filter((p) => assignKey(p) !== assignKey(other));
    const v2 = buildView(input, rest);
    const r = tryFill(v2, rest, a.employeeId, other.role, other.shift);
    expect(['warn', 'ok']).toContain(r.kind);
    if (r.kind === 'warn') expect(r.added.every((f) => f.overridable)).toBe(true);
  });
  it('a swap needs the same role and reports what it would break', () => {
    const v = buildView(input, placed);
    const a = placed[0]!;
    const sameRole = placed.find((p) => p.role === a.role && p.shift !== a.shift && p.employeeId !== a.employeeId)!;
    const diffRole = placed.find((p) => p.role !== a.role && p.shift !== a.shift)!;
    expect(trySwap(v, placed, a, diffRole)).toMatchObject({ kind: 'blocked', reason: 'ROLE' });
    expect(trySwap(v, placed, a, { ...a })).toMatchObject({ kind: 'blocked', reason: 'SAME' });
    const r = trySwap(v, placed, a, sameRole);
    expect(['ok', 'warn', 'blocked']).toContain(r.kind);
    if (r.kind !== 'blocked') { expect(r.touched).toHaveLength(2); expect(r.placed).toHaveLength(placed.length); }
    // a minor swapped onto a closing shift is refused by the minors' rules, whatever the manager acknowledges
    const minor = placed.find((p) => v.inst.employees.find((e) => e.key === p.employeeId)!.age < 18)!;
    const closing = placed.find((p) => p.role === minor.role && v.byKey.get(p.shift)!.kind === 'closing' && p.employeeId !== minor.employeeId);
    if (closing) expect(trySwap(v, placed, minor, closing).kind).toBe('blocked');
  });
  it('finds the Sunday on or before a date', () => {
    expect(sundayOnOrBefore(new Date(2026, 11, 6))).toBe('2026-12-06');
    expect(sundayOnOrBefore(new Date(2026, 11, 12))).toBe('2026-12-06');
  });
});

describe('advice for an open slot', () => {
  const c = (e: number, code: string) => ({ e, blockedBy: { code } }) as never;
  const addRole = { code: 'ADD_ROLE', e: 9, role: 'cook' } as never;
  it('never suggests a role when enough qualified people are free, and does when they are not', () => {
    expect(adviceFor({ candidates: [c(1, 'NOT_CHOSEN'), c(2, 'NOT_CHOSEN')], fixes: [addRole] }, 2)).toEqual({ free: 2, fixes: [] });
    expect(adviceFor({ candidates: [c(1, 'NOT_CHOSEN'), c(2, 'UNAVAILABLE')], fixes: [addRole] }, 2)).toEqual({ free: 1, fixes: [addRole] });
  });
  it('groups open slots by day in week order', () => {
    const u = (shift: string, missing: number) => ({ shift, role: 'cook', missing });
    expect(unfilledByDay([u('3:a', 1), u('0:a', 2), u('3:b', 2)]).map((d) => [d.day, d.count])).toEqual([[0, 2], [3, 3]]);
  });
});

describe('violations that were already there (the client side of the save gate)', () => {
  const over = (size: number, shift = '0:m') => ({ code: 'OVERFILL', role: 'barista', size, shifts: [shift], overridable: false });
  it('kept or reduced is not new; bigger, elsewhere or in another role is', () => {
    expect(addedViolations([over(3)], [over(3)])).toEqual([]);
    expect(addedViolations([over(3)], [over(2)])).toEqual([]);
    expect(addedViolations([over(2)], [over(3)])).toEqual([over(3)]);
    expect(addedViolations([over(2)], [over(2, '1:m')])).toEqual([over(2, '1:m')]);
    expect(addedViolations([over(2)], [{ ...over(2), role: 'cook' }])).toHaveLength(1);
  });
  it('structure may be kept, a minors\' rule never', () => {
    expect(neverKept(over(2))).toBe(false);
    expect(neverKept({ code: 'MINOR_NIGHT', rule: 'Y12', employeeId: 'd', shifts: ['0:c'], overridable: false })).toBe(true);
    expect(neverKept({ code: 'REST', rule: 'Y10', employeeId: 'd', shifts: ['0:c'], overridable: false })).toBe(true);
  });
});
