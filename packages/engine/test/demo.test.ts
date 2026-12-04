// Story 1.11: the demo café seed validates, solves with zero violations, and keeps Dana (17, flag on) out of
// 20:00-08:00 (Y12) and the weekly rest window (Y7).
import { DEMO_DANA, DEMO_NOA, WeekInput, demoCafe } from '@shift-scheduler/shared';
import { describe, expect, it } from 'vitest';
import { solveExact } from '../src/highs-entry';
import { DAY, buildModel, explain, runRace, staticBlock, toInstance, validate } from '../src/index';

const ov = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;
const WEEKS = ['2026-12-06', '2027-06-20']; // winter and summer (Shabbat window moves with sunset)

describe('demo café seed (R11)', () => {
  it('validates against the schemas, with Dana 17 (flag on) and Noa 16 (flag off) and the A2P warning', () => {
    for (const w of WEEKS) {
      const input = demoCafe(w);
      expect(WeekInput.safeParse(input).success, w).toBe(true);
      const inst = toInstance(input);
      const dana = inst.employees.find((e) => e.key === DEMO_DANA)!;
      const noa = inst.employees.find((e) => e.key === DEMO_NOA)!;
      expect([dana.age, dana.compulsoryEducation, noa.age, noa.compulsoryEducation]).toEqual([17, true, 16, false]);
      expect(inst.employees).toHaveLength(30);
      expect(inst.warnings).toEqual([{ code: 'OPERATES_ON_WEEKLY_REST_DAY', rule: 'A2P' }]);
      expect(inst.shifts.filter((s) => !s.requiresLead).map((s) => s.templateId).sort()).toEqual(['fri-short', ...Array(5).fill('wd-afternoon')].sort());
    }
  });

  it('solves (race) with zero violations; Dana never works 20:00-08:00 or in the weekly rest; both minors have legal shifts', async () => {
    for (const w of WEEKS) {
      const inst = toInstance(demoCafe(w));
      const model = buildModel(inst);
      const final = await runRace(inst, model, solveExact, () => {}, { iterations: 200_000, nodeLimit: 50, timeLimitSec: 120 });
      expect(validate(inst, final.assignments), w).toEqual([]);
      const dana = inst.employees.find((e) => e.key === DEMO_DANA)!;
      const W = inst.rules.shabbatWindow;
      const danaShifts = final.assignments.filter((a) => a.e === dana.id).map((a) => inst.shifts[a.s]!);
      for (const s of danaShifts) {
        for (let d = -1; d <= 7; d++) expect(ov(s.start, s.end, d * DAY + 20 * 60, (d + 1) * DAY + 8 * 60), `${w} Dana on ${s.templateId} day ${s.day}`).toBe(false);
        expect(ov(s.start, s.end, W.start, W.end)).toBe(false);
      }
      // By law (ignoring her availability), Dana can only take the after-school and Friday short shifts.
      const free = { ...dana, unavailable: [] };
      const lawful = new Set(inst.shifts.filter((s) => !staticBlock(inst, free, s)).map((s) => s.templateId));
      expect([...lawful].sort(), w).toEqual(['fri-short', 'wd-afternoon']);
      const noa = inst.employees.find((e) => e.key === DEMO_NOA)!;
      for (const m of [dana, noa]) expect(model.legal.some(([e]) => e === m.id), `${w} ${m.key} has no legal shift`).toBe(true);
      const x = explain(inst, model, final.assignments);
      expect(x.honesty, w).toBe(1); // polished (story 1.7)
      for (const u of x.unfilled) expect(u.fixes.length, `${w} unfilled ${u.shift}/${u.role}`).toBeGreaterThan(0);
    }
  }, 300_000);
});
