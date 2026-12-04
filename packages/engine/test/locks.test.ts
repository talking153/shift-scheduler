// Story 1.9: locks survive every rebuild (INV-9); a lock that breaks a rule is flagged, never silently kept or
// dropped; minors' rules can't be overridden by a lock (AD-6).
import fc from 'fast-check';
import { demoCafe, DEMO_DANA } from '@shift-scheduler/shared';
import { describe, expect, it } from 'vitest';
import { solveExact } from '../src/highs-entry';
import { buildModel, runRace, solveHeuristic, toInstance, validate, type Instance } from '../src/index';
import { smallCafe } from './fixtures';
import { weekInputArb } from './arbitraries';

const has = (asg: { e: number; s: number; role: string }[], l: { e: number; s: number; role: string }) => asg.some((a) => a.e === l.e && a.s === l.s && a.role === l.role);

describe('locks (story 1.9)', () => {
  it('random locks survive every rebuild; overrides are reported; no other violation appears (200 weeks)', () => {
    fc.assert(fc.property(weekInputArb, fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 4 }), fc.integer({ min: 1, max: 1e6 }), (input, picks, seed) => {
      const base = toInstance(input);
      if (!base.demands.length) return;
      const inst: Instance = { ...base, locks: picks.map(([i, j]) => { const d = base.demands[j % base.demands.length]!; return { e: i % base.employees.length, s: d.shift, role: d.role }; }) };
      const model = buildModel(inst);
      const rep = model.lockReport;
      expect(rep.accepted.length + rep.refused.length).toBe(inst.locks.length);
      for (const r of rep.refused) expect(r.violations.length).toBeGreaterThan(0);
      const r = solveHeuristic(model, { seed, iterations: 800 });
      for (const l of rep.accepted) expect(has(r.assignments, l), 'lock dropped').toBe(true);
      for (const x of rep.refused) if (!rep.accepted.some((a) => a.e === x.lock.e && a.s === x.lock.s && a.role === x.lock.role)) expect(r.assignments.filter((a) => a.e === x.lock.e && a.s === x.lock.s && a.role === x.lock.role).length).toBeLessThanOrEqual(1);
      const overridden = new Set(rep.overrides.map((o) => o.lock.e));
      for (const v of validate(inst, r.assignments)) expect(overridden.has(v.e as number), `violation for a non-overridden person: ${JSON.stringify(v)}`).toBe(true);
    }), { numRuns: 200, seed: 20261206 });
  }, 120_000);

  it('a lock that puts a minor into her night window is refused with the minors rule, not silently dropped', () => {
    const inst = toInstance(smallCafe());
    const dana = inst.employees.find((e) => e.key === 'dana')!;
    const closing = inst.shifts.find((s) => s.day === 0 && s.templateId === 'closing')!;
    const lock = { e: dana.id, s: closing.id, role: 'waiter' };
    const model = buildModel({ ...inst, locks: [lock] });
    expect(model.lockReport.accepted).toEqual([]);
    expect(model.lockReport.refused[0]!.violations).toContainEqual(expect.objectContaining({ code: 'MINOR_NIGHT', rule: 'Y12' }));
    expect(has(solveHeuristic(model, { iterations: 2000 }).assignments, lock)).toBe(false);
  });

  it('an adult lock over availability is kept as an override and reported (acknowledged at publish)', () => {
    const inst = toInstance(smallCafe());
    const yael = inst.employees.find((e) => e.key === 'yael')!; // unavailable on day 2
    const s = inst.shifts.find((x) => x.day === 2 && x.templateId === 'morning')!;
    const lock = { e: yael.id, s: s.id, role: 'lead' };
    const model = buildModel({ ...inst, locks: [lock] });
    expect(model.lockReport.overrides[0]!.violations.map((v) => v.code)).toEqual(['UNAVAILABLE']);
    const r = solveHeuristic(model, { iterations: 5000 });
    expect(has(r.assignments, lock)).toBe(true);
  });

  it('the race keeps locks in both legs on the demo week', async () => {
    const input = demoCafe('2026-12-06');
    input.week.locks = [
      { shift: '0:wd-morning', role: 'lead', employeeId: 'yael' },
      { shift: '2:wd-afternoon', role: 'waiter', employeeId: DEMO_DANA },
      { shift: '6:sat-closing', role: 'barista', employeeId: 'ron' },
    ];
    const inst = toInstance(input);
    const model = buildModel(inst);
    const events: string[] = [];
    const final = await runRace(inst, model, solveExact, (e) => events.push(e.type), { iterations: 100_000, nodeLimit: 50, timeLimitSec: 120 });
    for (const l of model.lockReport.accepted) expect(has(final.assignments, l), JSON.stringify(l)).toBe(true);
    const overridden = new Set(model.lockReport.overrides.map((o) => o.lock.e));
    for (const v of validate(inst, final.assignments)) expect(overridden.has(v.e as number)).toBe(true);
    expect(events[0]).toBe('draft');
  }, 300_000);
});
