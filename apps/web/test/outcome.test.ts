// What the board says when the solver finishes: a human result, taken from the two real schedules (never from the score).
import { buildModel, diffAssignments, runRace, toInstance, type EngineAssignment, type RaceEvent } from '@shift-scheduler/engine';
import { loadHighs, solveExact } from '@shift-scheduler/engine/highs';
import { demoCafe } from '@shift-scheduler/shared';
import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import he from '../src/i18n/he.json';
import { headline, outcomeOf, type Outcome } from '../src/board/outcome';

const inst = toInstance(demoCafe('2026-12-06'));
const model = buildModel(inst);
let draft: Extract<RaceEvent, { type: 'draft' }>, final: Extract<RaceEvent, { type: 'improved' }>;
beforeAll(async () => {
  await loadHighs();
  await runRace(inst, model, (m, o) => solveExact(m, o), (e) => { if (e.type === 'draft') draft = e; if (e.type === 'improved') final = e; });
}, 90_000);
const compare = (before: EngineAssignment[], after: EngineAssignment[]) => outcomeOf(inst, model, before, { assignments: after, deltaPoints: 10, changes: diffAssignments(before, after) });
const base: Outcome = { filled: [], seats: { before: 118, after: 118, total: 118 }, changes: 4, points: 12, requests: { before: 40, after: 40, total: 73 }, avoided: { before: 1, after: 1 }, nearShare: { before: 20, after: 20, total: 40 }, replaced: new Map() };

describe('the result of a solve', () => {
  it('names the seat the real demo run filled, with roles filled and the number of changes', () => {
    const o = compare(draft.assignments, final.assignments);
    expect(o.filled).toEqual([{ shift: '2:wd-morning', role: 'dish' }]);
    expect(o.seats).toEqual({ before: 117, after: 118, total: 118 });
    expect(o.changes).toBe(final.changes.length);
    expect(headline(o)).toEqual({ kind: 'seat', shift: '2:wd-morning', role: 'dish' });
  });
  it('reports requests and fairness as they are, also when they did not improve', () => {
    const o = compare(draft.assignments, final.assignments);
    expect(o.requests.after).toBeLessThanOrEqual(o.requests.before); // the real demo run grants one request fewer
    expect(o.avoided.after).toBeGreaterThanOrEqual(o.avoided.before);
    const reversed = compare(final.assignments, draft.assignments);
    expect(reversed.requests).toEqual({ before: o.requests.after, after: o.requests.before, total: o.requests.total });
  });
  it('keeps who was replaced, by the placement that is on the board now', () => {
    const o = compare(draft.assignments, final.assignments);
    expect(o.replaced.size).toBe(final.changes.filter((c) => c.to !== null).length);
    expect([...o.replaced.values()].filter((v) => v === null)).toHaveLength(1); // the seat that was empty
  });
  it('never credits requests or anything else that did not get better', () => {
    expect(headline(base)).toEqual({ kind: 'neutral' });
    expect(headline({ ...base, requests: { before: 40, after: 38, total: 73 } })).toEqual({ kind: 'neutral' });
    expect(headline({ ...base, requests: { before: 40, after: 42, total: 73 } })).toEqual({ kind: 'requests', count: 2 });
    expect(headline({ ...base, seats: { before: 116, after: 118, total: 118 }, filled: [{ shift: '0:a', role: 'x' }, { shift: '1:a', role: 'x' }] })).toEqual({ kind: 'seats', count: 2 });
    // one seat filled while another opened: nothing was gained, so nothing is claimed
    expect(headline({ ...base, filled: [{ shift: '0:a', role: 'x' }] })).toEqual({ kind: 'neutral' });
  });
  it('reads as a sentence in both languages', async () => {
    const i = i18next.createInstance();
    await i.init({ lng: 'he', resources: { he: { translation: he }, en: { translation: en } }, interpolation: { escapeValue: false } });
    expect(i.t('board.result.seat', { day: 'יום שלישי', role: 'שוטף/ת כלים' })).toBe('המקום שחסר ביום שלישי אויש: שוטף/ת כלים');
    await i.changeLanguage('en');
    expect(i.t('board.result.seat', { day: 'Tuesday', role: 'dishwasher' })).toBe('The missing dishwasher on Tuesday was filled');
  });
});
