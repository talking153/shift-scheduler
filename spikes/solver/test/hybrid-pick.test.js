// The hybrid's final schedule is chosen by objective with a fixed tie rule, never by which solver finished first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickFinal } from '../src/solvers/hybrid.js';

const heur = { objective: 13700, assignments: [[0, 1]] };
const highs = (objective, extra = {}) => ({ objective, assignments: [[0, 2]], ...extra });

test('HiGHS wins only when strictly better', () => {
  assert.equal(pickFinal(heur, highs(13000)).winner, 'highs');
  assert.equal(pickFinal(heur, highs(14000)).winner, 'heuristic');
});
test('tie keeps the heuristic schedule (fixed rule)', () => {
  const r = pickFinal(heur, highs(13700));
  assert.equal(r.winner, 'heuristic');
  assert.equal(r.reason, 'TIE');
  assert.equal(r.final, heur);
});
test('a wall-clock timeout discards the HiGHS result even if better', () => {
  const r = pickFinal(heur, highs(10, { timedOut: true }));
  assert.equal(r.winner, 'heuristic');
  assert.equal(r.reason, 'TIMEOUT');
});
test('an empty HiGHS result never wins', () => {
  assert.equal(pickFinal(heur, { objective: 0, assignments: [] }).winner, 'heuristic');
});
test('the rule ignores timing fields', () => {
  assert.equal(pickFinal({ ...heur, ms: 1 }, highs(13000, { ms: 99999 })).winner, pickFinal({ ...heur, ms: 99999 }, highs(13000, { ms: 1 })).winner);
});
