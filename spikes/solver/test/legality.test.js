// Run: node --test test/
// Minors must never be legal (static precompute) or accepted (validator) on a shift that overlaps the
// weekly-rest window (Fri sunset -> end of Shabbat) or their night window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateInstance, buildModel, sunsetLocalMinutes, nightfallLocalMinutes, DEMO_LOCATION } from '../src/generate.js';
import { solveHighs } from '../src/solvers/highs.js';
import { createHash } from 'node:crypto';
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

test('solar times match Hebcal API references for Tel Aviv within 1 minute', () => {
  // Hebcal /shabbat API (geonameid 293397, M=on), fetched 2026-12-03: havdalah 2027-06-26 20:33 (+03:00), 2027-01-02 17:28 (+02:00)
  // Hebcal rounds havdalah to the nearest minute.
  const hm = (h, m) => h * 60 + m;
  assert.ok(Math.abs(nightfallLocalMinutes(new Date('2027-06-26T00:00:00Z'), DEMO_LOCATION) - hm(20, 33)) <= 1);
  assert.ok(Math.abs(nightfallLocalMinutes(new Date('2027-01-02T00:00:00Z'), DEMO_LOCATION) - hm(17, 28)) <= 1);
  // Candle lighting (Hebcal) is before sunset; sunset must come after it.
  assert.ok(sunsetLocalMinutes(new Date('2027-06-25T00:00:00Z'), DEMO_LOCATION) > hm(19, 30));
  assert.ok(sunsetLocalMinutes(new Date('2027-01-01T00:00:00Z'), DEMO_LOCATION) > hm(16, 27));
});

test('weekly-rest window = Friday sunset -> Saturday nightfall, plausible for the season', () => {
  for (const inst of instances) {
    const fri = inst.rules.minorRestWindow.start - 5 * DAY;
    const sat = inst.rules.minorRestWindow.end - 6 * DAY;
    assert.ok(fri >= 16 * 60 + 30 && fri <= 20 * 60, `${inst.id} ${inst.weekStart}: Friday sunset ${fri} min`);
    assert.ok(sat >= 17 * 60 && sat <= 21 * 60 && inst.rules.minorRestWindow.end - inst.rules.minorRestWindow.start > 24 * 60 && inst.rules.minorRestWindow.end - inst.rules.minorRestWindow.start < 26 * 60, `${inst.id} ${inst.weekStart}: Saturday nightfall ${sat} min`);
  }
});

test('every minor has at least one legal shift per week (demo week and every benchmark week)', () => {
  const bench = [...Array.from({ length: 20 }, (_, i) => generateInstance({ seed: i + 1 })), ...[1, 2, 3].map((seed) => generateInstance({ seed, variant: 'tight' }))];
  for (const inst of bench) {
    const m = buildModel(inst);
    for (const e of inst.employees.filter((x) => x.age < 18)) {
      const n = m.legal.filter(([eid]) => eid === e.id).length;
      assert.ok(n >= 1, `${inst.id}: ${e.name} (${e.age}) has no legal shift`);
    }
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
    assert.ok(r.assignments.length > 0, `${inst.id}: empty schedule`);
    assert.deepEqual(validate(inst, r.assignments), [], inst.id);
  }
});

test('HiGHS with a node budget returns a non-empty, valid, repeatable schedule', async () => {
  const inst = generateInstance({ seed: 1 });
  const m = buildModel(inst);
  const canon = (r) => createHash('sha256').update(JSON.stringify(r.assignments.map((x) => `${x.e}|${x.s}|${x.role}`).sort())).digest('hex');
  const a = await solveHighs(m, { timeLimitSec: 60, nodeLimit: 20 });
  const b = await solveHighs(m, { timeLimitSec: 60, nodeLimit: 20 });
  assert.ok(a.assignments.length > 0 && b.assignments.length > 0, 'empty schedule');
  assert.deepEqual(validate(inst, a.assignments), []);
  assert.equal(canon(a), canon(b));
});
