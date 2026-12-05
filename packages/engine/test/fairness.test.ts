// OKR-3 "one definition everywhere" (the project owner 2026-12-05): the solver objective, the ledger written after each week, the
// benchmark metric and the manager-facing report must all agree on the availability-aware fair share.
import { demoCafe, type FairnessEntry, type WeekInput } from '@shift-scheduler/shared';
import { describe, expect, it } from 'vitest';
import { buildModel, fairnessReport, ledgerEntries, solveHeuristic, toInstance, windowDeviation, type LedgerEntry } from '../src/index';
import { fairnessValue } from '../src/model';
import { smallCafe } from './fixtures';

const WEEKS = ['2027-03-07', '2027-03-14', '2027-03-21', '2027-03-28'];
const FRI_SAT = [{ day: 5, start: 0, end: 1440 }, { day: 6, start: 0, end: 1440 }];

/** Four consecutive weeks; Yael can't work Friday/Saturday in weeks 1-2, so she is weekend-eligible in 2 of 4 weeks. */
function runFourWeeks() {
  const ledger: LedgerEntry[] = [];
  let last!: { input: WeekInput; entries: LedgerEntry[] };
  for (const [w, weekStart] of WEEKS.entries()) {
    const input = smallCafe({ weekStart });
    input.availability = [{ employeeId: 'yael', weekStart, unavailable: w < 2 ? FRI_SAT : [], prefer: [], avoid: [] }];
    input.history = ledger.map((x): FairnessEntry => ({ ...x }));
    const inst = toInstance(input);
    const model = buildModel(inst);
    const { assignments } = solveHeuristic(model, { seed: 1, iterations: 5000 });
    const entries = ledgerEntries(inst, model, assignments);
    ledger.push(...entries);
    last = { input, entries };
  }
  return { ledger, last };
}

describe('availability-aware fair share: one definition (story 1.8)', () => {
  const { ledger, last } = runFourWeeks();

  it('owed shares of a week add up to the shifts worked by eligible employees', () => {
    for (const weekStart of WEEKS) {
      const rows = ledger.filter((x) => x.weekStart === weekStart);
      const worked = rows.filter((x) => x.weekendEligible).reduce((t, x) => t + x.weekend, 0);
      expect(rows.reduce((t, x) => t + x.weekendOwed, 0)).toBeCloseTo(worked, 9);
      for (const x of rows) if (!x.weekendEligible) expect(x.weekendOwed).toBe(0);
    }
    expect(ledger.find((x) => x.employeeId === 'yael' && x.weekStart === WEEKS[0])!.weekendEligible).toBe(false);
  });

  it('the benchmark metric (windowDeviation) equals the solver objective term and the report at week 4', () => {
    const inst = toInstance(last.input);
    const model = buildModel(inst, { shareSum: 0 }); // largest deviation only
    const byKey = new Map(last.entries.map((x) => [x.employeeId, x]));
    const counts = (m: 'weekend' | 'closing') => inst.employees.map((e) => byKey.get(e.key)![m]);
    const dev = windowDeviation(ledger);
    expect(fairnessValue(model, 'W', counts('weekend')) / 100).toBeCloseTo(dev.weekend, 9);
    expect(fairnessValue(model, 'C', counts('closing')) / 100).toBeCloseTo(dev.closing, 9);

    // The report is computed from the same schedule: rebuild it from the ledger's week-4 rows.
    const assignments = solveHeuristic(buildModel(inst), { seed: 1, iterations: 5000 }).assignments;
    const lines = fairnessReport(inst, buildModel(inst), assignments);
    const worst = (metric: string) => Math.max(0, ...lines.filter((l) => l.metric === metric).map((l) => Math.abs(l.deviation)));
    expect(worst('weekend')).toBeCloseTo(dev.weekend, 2);
    expect(worst('closing')).toBeCloseTo(dev.closing, 2);
  });

  it('the report says when availability reduced a share (Yael: weekends in 2 of 4 weeks)', () => {
    const inst = toInstance(last.input);
    const model = buildModel(inst);
    const lines = fairnessReport(inst, model, solveHeuristic(model, { seed: 1, iterations: 5000 }).assignments);
    const yael = lines.find((l) => l.metric === 'weekend' && inst.employees[l.e]!.key === 'yael')!;
    expect(yael).toMatchObject({ code: 'FAIR_SHARE_REDUCED_BY_AVAILABILITY', availableWeeks: 2, weeks: 4 });
  });

  it('demo café: Ron (observant only in some weeks) gets a reduced weekend share', () => {
    const input = demoCafe('2027-03-07');
    const inst = toInstance(input);
    const model = buildModel(inst);
    const lines = fairnessReport(inst, model, solveHeuristic(model, { seed: 1, iterations: 5000 }).assignments);
    const reduced = lines.filter((l) => l.code === 'FAIR_SHARE_REDUCED_BY_AVAILABILITY').map((l) => input.employees.find((e) => e.id === inst.employees[l.e]!.key)!.name);
    expect(reduced.some((n) => n.startsWith('רון'))).toBe(true);
  });
});
