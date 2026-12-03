// Run: node --test test/
// Minors must never be legal (static precompute) or accepted (validator) on a shift that overlaps the
// weekly-rest window (Fri sunset -> end of Shabbat) or their night window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateInstance, buildModel } from '../src/generate.js';
import { validate } from '../src/validate.js';
import { solveHeuristic } from '../src/solvers/heuristic.js';

const DAY = 1440;
const ov = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
function forbiddenForMinor(inst, e, s) {
  const R = inst.rules;
  if (ov(s.start, s.end, R.minorRestWindow.start, R.minorRestWindow.end)) return 'rest';
  const ns = e.age < 16 ? R.minorNightStartUnder16 : e.compulsoryEducation ? R.minorNightStartCompulsory : R.minorNightStart16to18;
  for (let d = -1; d <= 8; d++) if (ov(s.start, s.end, d * DAY + ns, (d + 1) * DAY + R.minorNightEnd)) return 'night';
  return null;
}
const instances = [];
for (let seed = 1; seed <= 100; seed++) for (const variant of ['standard', 'tight']) instances.push(generateInstance({ seed, variant }));

test('weekly-rest window starts at Friday sunset (local time, Tel Aviv) and is plausible for the season', () => {
  for (const inst of instances) {
    const fri = inst.rules.minorRestWindow.start - 5 * DAY;
    assert.ok(fri >= 16 * 60 + 30 && fri <= 20 * 60, `${inst.id} ${inst.weekStart}: Friday sunset ${fri} min`);
  }
});

test('no minor is ever statically legal on a shift overlapping Shabbat or their night window', () => {
  let checked = 0;
  for (const inst of instances) {
    const m = buildModel(inst);
    for (const [eid, d] of m.legal) {
      const e = inst.employees[eid];
      if (e.age >= 18) continue;
      const s = inst.shifts[inst.demands[d].shift];
      assert.equal(forbiddenForMinor(inst, e, s), null, `${inst.id}: ${e.name} legal on shift ${s.id}`);
      checked++;
    }
  }
  assert.ok(checked >= 0);
});

test('validator flags every minor placed on a forbidden shift (adversarial assignments)', () => {
  for (const inst of instances.slice(0, 20)) {
    for (const e of inst.employees.filter((x) => x.age < 18)) {
      for (const s of inst.shifts) {
        const why = forbiddenForMinor(inst, e, s);
        const codes = validate(inst, [{ e: e.id, s: s.id, role: e.roles[0] }]).map((v) => v.code);
        if (why === 'rest') assert.ok(codes.includes('MINOR_WEEKLY_REST'), `${inst.id} shift ${s.id}: ${codes}`);
        if (why === 'night') assert.ok(codes.includes('MINOR_NIGHT'), `${inst.id} shift ${s.id}: ${codes}`);
      }
    }
  }
});

test('summer Friday 14:00-20:00 overlaps Shabbat (sunset ~19:50) and is rejected for a minor', () => {
  const inst = generateInstance({ seed: 1, weekStartDate: '2027-06-20' });
  const friEvening = inst.shifts.find((s) => s.day === 5 && s.kind === 'evening');
  const dana = inst.employees.find((e) => e.name === 'Dana');
  const codes = validate(inst, [{ e: dana.id, s: friEvening.id, role: 'waiter' }]).map((v) => v.code);
  assert.ok(codes.includes('MINOR_WEEKLY_REST'), String(codes));
});

test('heuristic schedules have zero hard-rule violations (20 seeds x 2 variants)', () => {
  for (const inst of instances.slice(0, 40)) {
    const r = solveHeuristic(buildModel(inst), { seed: 1, iterations: 20000 });
    assert.deepEqual(validate(inst, r.assignments), [], inst.id);
  }
});
