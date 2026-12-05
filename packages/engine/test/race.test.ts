// Story 1.5: the race (ADR-001 option 3) with pickFinal and the 300 s guard; Node fallback (R6).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-ignore spike code is plain JS without types
import { buildModel as spikeModel, generateInstance } from '../../../spikes/solver/src/generate.js';
// @ts-ignore
import { solveHighs as spikeHighs } from '../../../spikes/solver/src/solvers/highs.js';
import { solveExact } from '../src/highs-entry';
import { buildModel, diffAssignments, evaluate, pickFinal, runRace, solveHeuristic, toInstance, validate, type RaceEvent } from '../src/index';
import { fromSpike, smallCafe } from './fixtures';

const canon = (a: { e: number; s: number; role: string }[]) => createHash('sha256').update(JSON.stringify(a.map((x) => `${x.e}|${x.s}|${x.role}`).sort())).digest('hex');

describe('exact solver (HiGHS) port', () => {
  it('returns the spike HiGHS schedule for the same model and node budget', async () => {
    const inst = generateInstance({ seed: 2 });
    const ours = await solveExact(buildModel(fromSpike(inst), { fairness: 'spread' }), { nodeLimit: 20, timeLimitSec: 120 });
    const theirs = await spikeHighs(spikeModel(inst), { nodeLimit: 20, timeLimitSec: 120 });
    expect(canon(ours.assignments)).toBe(canon(theirs.assignments));
    expect(ours.objective).toBeCloseTo(theirs.objective, 6);
    expect(validate(fromSpike(inst), ours.assignments)).toEqual([]);
  }, 180_000);

  it('respects per-day caps when two same-day shifts are allowed (onePerDay off)', async () => {
    const inst = toInstance(smallCafe({ onePerDay: false }));
    const r = await solveExact(buildModel(inst), { nodeLimit: 50, timeLimitSec: 120 });
    expect(r.assignments.length).toBeGreaterThan(0);
    expect(validate(inst, r.assignments)).toEqual([]);
  }, 180_000);
});

describe('pickFinal (fixed rule, never finish order)', () => {
  const h = (objective: number, timedOut = false, n = 1) => ({ objective, timedOut, assignments: Array(n).fill(0) });
  it('HiGHS wins only when strictly better, complete and not timed out', () => {
    expect(pickFinal({ objective: 100 }, h(90))).toEqual({ winner: 'highs', reason: 'BETTER_OBJECTIVE' });
    expect(pickFinal({ objective: 100 }, h(100))).toEqual({ winner: 'heuristic', reason: 'TIE' });
    expect(pickFinal({ objective: 100 }, h(100 - 1e-9))).toEqual({ winner: 'heuristic', reason: 'TIE' });
    expect(pickFinal({ objective: 100 }, h(110))).toEqual({ winner: 'heuristic', reason: 'HEURISTIC_BETTER' });
    expect(pickFinal({ objective: 100 }, h(1, true))).toEqual({ winner: 'heuristic', reason: 'TIMEOUT' });
    expect(pickFinal({ objective: 100 }, h(1, false, 0))).toEqual({ winner: 'heuristic', reason: 'NO_HIGHS_SOLUTION' });
  });
});

describe('runRace events', () => {
  const inst = fromSpike(generateInstance({ seed: 1 }));
  const model = buildModel(inst);

  it('emits draft before the exact solver is called, then exactly one final event', async () => {
    const log: string[] = [];
    let draftBeforeExact = false;
    const exact = async () => { draftBeforeExact = log[0] === 'draft'; log.push('exact'); return { assignments: [], objective: 0, bound: 0, status: 'X', nodes: 0, timedOut: false }; };
    await runRace(inst, model, exact, (e) => log.push(e.type), { iterations: 2000, deepIterations: 0 });
    expect(draftBeforeExact).toBe(true);
    expect(log).toEqual(['draft', 'exact', 'kept']);
  });

  it('the deep heuristic leg wins when HiGHS returns nothing better; ties keep the earlier schedule (INV-8)', async () => {
    const none = async () => ({ assignments: [], objective: 0, bound: 0, status: 'X', nodes: 0, timedOut: false });
    const events: RaceEvent[] = [];
    const final = await runRace(inst, model, none, (e) => events.push(e), { iterations: 500, deepIterations: 50_000 });
    expect(events.map((e) => e.type)).toEqual(['draft', 'improved']);
    expect(final).toMatchObject({ winner: 'deep', reason: 'DEEP_BETTER' });
    expect(final.objective).toBeLessThan(events[0]!.objective);
    expect(validate(inst, final.assignments)).toEqual([]);
    // Deep run with the same budget as the draft = the same schedule: a tie keeps the draft.
    const same = await runRace(inst, model, none, () => {}, { iterations: 500, deepIterations: 500 });
    expect(same).toMatchObject({ winner: 'heuristic', reason: 'NO_HIGHS_SOLUTION' });
  });

  it('improved carries deltaPoints and the changes; applying the changes to the draft gives the final', async () => {
    const events: RaceEvent[] = [];
    const final = await runRace(inst, model, solveExact, (e) => events.push(e), { iterations: 2000, nodeLimit: 50, timeLimitSec: 120 });
    const draft = events[0]!;
    const last = events[1]!;
    expect(draft.type).toBe('draft');
    expect(last.type).toBe('improved'); // a short heuristic budget leaves room for HiGHS
    if (last.type !== 'improved') return;
    expect(last.deltaPoints).toBeCloseTo(draft.objective - last.objective, 6);
    expect(last.deltaPoints).toBeGreaterThan(0);
    expect(last.changes.length).toBeGreaterThan(0);
    const key = (a: { e: number; s: number; role: string }) => `${a.e}|${a.s}|${a.role}`;
    const applied = new Set(draft.assignments.map(key));
    for (const c of last.changes) { if (c.from !== null) applied.delete(`${c.from}|${c.shift}|${c.role}`); if (c.to !== null) applied.add(`${c.to}|${c.shift}|${c.role}`); }
    expect([...applied].sort()).toEqual(final.assignments.map(key).sort());
    expect(final.objective).toBeCloseTo(evaluate(model, final.assignments).objective, 6);
  }, 180_000);

  it('a forced timeout keeps the heuristic schedule with reason TIMEOUT', async () => {
    const events: RaceEvent[] = [];
    const final = await runRace(inst, model, solveExact, (e) => events.push(e), { iterations: 2000, deepIterations: 0, nodeLimit: 1_000_000, timeLimitSec: 0.05 });
    expect(events.map((e) => e.type)).toEqual(['draft', 'kept']);
    expect(events[1]).toMatchObject({ type: 'kept', reason: 'TIMEOUT' });
    expect(final.assignments).toEqual(events[0]!.assignments);
    expect(final.bound).toBeNull();
  }, 60_000);

  it('a failing exact solver keeps the heuristic schedule (HIGHS_ERROR)', async () => {
    const events: RaceEvent[] = [];
    await runRace(inst, model, async () => { throw new Error('wasm failed'); }, (e) => events.push(e), { iterations: 2000, deepIterations: 0 });
    expect(events[1]).toMatchObject({ type: 'kept', reason: 'HIGHS_ERROR' });
  });

  it('is deterministic: the same week gives the same final schedule x3 (Node fallback, R6)', async () => {
    const ci = toInstance(smallCafe());
    const m = buildModel(ci);
    const runs: string[] = [];
    for (let i = 0; i < 3; i++) runs.push(canon((await runRace(ci, m, solveExact, () => {}, { iterations: 20000, nodeLimit: 50, timeLimitSec: 120 })).assignments));
    expect(new Set(runs).size).toBe(1);
  }, 180_000);
});

describe('diffAssignments', () => {
  it('pairs removals and additions per slot in a stable order', () => {
    const a = [{ e: 1, s: 0, role: 'waiter' }, { e: 2, s: 1, role: 'lead' }];
    const b = [{ e: 3, s: 0, role: 'waiter' }, { e: 2, s: 1, role: 'lead' }, { e: 4, s: 2, role: 'cook' }];
    expect(diffAssignments(a, b)).toEqual([{ shift: 0, role: 'waiter', from: 1, to: 3 }, { shift: 2, role: 'cook', from: null, to: 4 }]);
    expect(diffAssignments(b, b)).toEqual([]);
  });
});

describe('share fairness term (story 1.8, OKR-3 option A)', () => {
  // A week with a non-empty ledger, so the rolling 4-week share matters.
  const hist = Array.from({ length: 30 }, (_, i) => ({ weekend: i % 4, closing: (i * 7) % 3 }));
  const inst = fromSpike(generateInstance({ seed: 2, history: hist }));
  // Availability-aware ledger: owed differs from worked, and everyone was eligible in a prior week (so anyone not
  // eligible this week is still in the fairness set, with a fixed deviation the solver can't change).
  inst.history = inst.history.map((h, i) => ({ ...h, weekendOwed: h.weekend + ((i % 3) - 1) * 0.7, closingOwed: Math.max(0, h.closing + ((i % 5) - 2) * 0.4), weekendWeeks: 1 + (i % 3), closingWeeks: 1 + (i % 2) }));
  const model = buildModel(inst);

  it('is the engine default and uses the availability-aware ledger', () => {
    expect(model.fairness).toBe('share');
    expect(model.histWeekend.some((h) => h > 0)).toBe(true);
    expect(model.owedWeekend.some((o, i) => Math.abs(o - model.histWeekend[i]!) > 0.1)).toBe(true);
    expect(model.fairSetWeekend.length).toBeGreaterThan(model.eligibleWeekend.length); // someone in the set but not eligible this week
  });

  it('heuristic and HiGHS report the evaluator objective (the LP is tight at its optimum)', async () => {
    const h = solveHeuristic(model, { seed: 1, iterations: 20000 });
    expect(h.objective).toBeCloseTo(evaluate(model, h.assignments).objective, 6);
    const x = await solveExact(model, { nodeLimit: 50, timeLimitSec: 120 });
    const ev = evaluate(model, x.assignments).objective;
    expect(x.objective).toBeGreaterThanOrEqual(ev - 1e-3); // helper variables may be loose (above) before the optimum, never below
    expect(x.bound).toBeLessThanOrEqual(ev + 1e-3);
    if (x.status === 'OPTIMAL') expect(x.objective).toBeCloseTo(ev, 3);
    expect(validate(inst, x.assignments)).toEqual([]);
  }, 180_000);
});
