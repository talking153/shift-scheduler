// Story 1.4: the heuristic is legal on random instances (INV-1, OKR-2) and deterministic (INV-8).
import fc from 'fast-check';
import { ruleSetIlV1, type WeekInput } from '@shift-scheduler/shared';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-ignore spike code is plain JS without types
import { buildModel as spikeModel, generateInstance } from '../../../spikes/solver/src/generate.js';
// @ts-ignore
import { solveHeuristic as spikeHeuristic } from '../../../spikes/solver/src/solvers/heuristic.js';
import { buildModel, solveHeuristic, toInstance, validate } from '../src/index';
import { fromSpike } from './fixtures';

const ROLES = ['lead', 'barista', 'waiter', 'cook'];
const ADULT_RULES = ['A1', 'A2', 'A4', 'A6', 'A7', 'A9', 'A11'];
const hm = (h: number) => h * 60;

/** Random café weeks: 2-14 people of any age (minors included), random templates, availability and settings. */
const weekInputArb: fc.Arbitrary<WeekInput> = fc.record({
  weekOffset: fc.integer({ min: 0, max: 156 }), // Sundays from 2026-01-04 over three years (sunset varies)
  operates: fc.boolean(),
  onePerDay: fc.boolean(),
  disabled: fc.subarray(ADULT_RULES, { maxLength: 3 }),
  people: fc.array(fc.record({
    age: fc.integer({ min: 15, max: 64 }),
    roles: fc.subarray(ROLES, { minLength: 1 }),
    fte: fc.constantFrom(0.25, 0.5, 0.75, 1),
    compulsory: fc.boolean(),
    cap: fc.option(fc.integer({ min: 4, max: 60 }), { nil: undefined }),
    away: fc.array(fc.record({ day: fc.integer({ min: 0, max: 6 }), from: fc.integer({ min: 0, max: 23 }), len: fc.integer({ min: 1, max: 30 }) }), { maxLength: 3 }),
    pick: fc.array(fc.tuple(fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 4 }), fc.boolean()), { maxLength: 4 }),
  }), { minLength: 2, maxLength: 14 }),
  templates: fc.array(fc.record({
    start: fc.integer({ min: 5, max: 20 }),
    len: fc.integer({ min: 3, max: 14 }),
    days: fc.subarray([0, 1, 2, 3, 4, 5, 6], { minLength: 1 }),
    lead: fc.boolean(),
    staff: fc.dictionary(fc.constantFrom('barista', 'waiter', 'cook'), fc.integer({ min: 0, max: 3 }), { maxKeys: 3 }),
    closing: fc.boolean(),
  }), { minLength: 1, maxLength: 5 }),
}).map((r): WeekInput => {
  const weekStart = new Date(Date.UTC(2026, 0, 4) + r.weekOffset * 7 * 864e5).toISOString().slice(0, 10);
  const ruleSet = JSON.parse(JSON.stringify(ruleSetIlV1));
  for (const rule of ruleSet.rules) if (r.disabled.includes(rule.id)) rule.enabled = false;
  const templates = r.templates.map((t, i) => ({
    id: `t${i}`, label: { he: `משמרת ${i}`, en: `Shift ${i}` }, days: t.days, start: hm(t.start), end: hm(t.start + t.len),
    requiresLead: t.lead, staffing: t.staff, closing: t.closing,
  }));
  const employees = r.people.map((p, i) => ({
    id: `e${i}`, name: `עובד ${i}`, roles: p.roles, fte: p.fte, compulsoryEducation: p.compulsory, active: true,
    birthDate: `${Number(weekStart.slice(0, 4)) - p.age - 1}-12-31`, // age p.age on weekStart (birthday not yet reached)
    ...(p.cap === undefined ? {} : { maxWeekH: p.cap }),
  }));
  const availability = r.people.map((p, i) => {
    const keys = p.pick.map(([d, t, pref]) => ({ k: `${d}:t${t}`, pref })).filter(({ k }) => {
      const [d, t] = k.split(':'); return templates.some((x) => x.id === t && x.days.includes(Number(d)));
    });
    const prefer = [...new Set(keys.filter((x) => x.pref).map((x) => x.k))];
    const avoid = [...new Set(keys.filter((x) => !x.pref).map((x) => x.k))].filter((k) => !prefer.includes(k));
    return { employeeId: `e${i}`, weekStart, unavailable: p.away.map((a) => ({ day: a.day, start: hm(a.from), end: hm(Math.min(a.from + a.len, 47)) })), prefer, avoid };
  });
  return {
    business: {
      id: 'b-prop', name: 'Property café', tz: 'Asia/Jerusalem', location: { name: 'Tel Aviv', lat: 32.08088, lon: 34.78057 },
      solar: { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5 }, operatesOnWeeklyRestDay: r.operates, ruleSetId: 'il-v1',
      roles: ROLES.map((id) => ({ id, label: { he: id, en: id } })), leadRole: 'lead',
      settings: { onePerDay: r.onePerDay, weekendFromFriMin: hm(14) },
    },
    ruleSet, employees, templates,
    week: { businessId: 'b-prop', weekStart, status: 'draft', locks: [], assignments: [] },
    availability, history: [],
  };
});

const hash = (asg: { e: number; s: number; role: string }[]) =>
  createHash('sha256').update(JSON.stringify(asg.map((a) => `${a.e}|${a.s}|${a.role}`).sort())).digest('hex');

describe('heuristic (story 1.4)', () => {
  it('returns the spike heuristic schedule exactly (same seed, same budget)', () => {
    for (const inst of [generateInstance({ seed: 1 }), generateInstance({ seed: 7 }), generateInstance({ seed: 2, variant: 'tight' })]) {
      const ours = solveHeuristic(buildModel(fromSpike(inst)), { seed: 3, iterations: 30000 });
      const theirs = spikeHeuristic(spikeModel(inst), { seed: 3, iterations: 30000 });
      expect(ours.assignments, inst.id).toEqual(theirs.assignments);
      expect(ours.objective).toBe(theirs.objective);
    }
  });

  it('never produces a validator violation on 1,000 random café weeks (OKR-2)', () => {
    let nonEmpty = 0;
    fc.assert(fc.property(weekInputArb, fc.integer({ min: 1, max: 1e6 }), (input, seed) => {
      const inst = toInstance(input);
      const r = solveHeuristic(buildModel(inst), { seed, iterations: 1500 });
      if (r.assignments.length) nonEmpty++;
      const v = validate(inst, r.assignments);
      if (v.length) throw new Error(`${v.length} violations, first ${JSON.stringify(v[0])}`);
    }), { numRuns: 1000, seed: 20261204 });
    expect(nonEmpty).toBeGreaterThan(500); // the property is not passing on empty schedules
  }, 120_000);

  it('is deterministic: the same instance and seed give an identical schedule x5 (INV-8)', () => {
    const inst = toInstance(fc.sample(weekInputArb, { numRuns: 1, seed: 7 })[0]!);
    const spikeWeek = fromSpike(generateInstance({ seed: 11 }));
    for (const i of [inst, spikeWeek]) {
      const m = buildModel(i);
      const hashes = Array.from({ length: 5 }, () => hash(solveHeuristic(m, { seed: 42, iterations: 20000 }).assignments));
      expect(new Set(hashes).size, i.id).toBe(1);
    }
  });
});
