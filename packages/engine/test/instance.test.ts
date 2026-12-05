import { LEGAL_CODE_RULES, VIOLATION_CODES } from '@shift-scheduler/shared';
import { describe, expect, it } from 'vitest';
import { buildModel, explain, staticBlock, toInstance, validate, type Instance } from '../src/index';
import { smallCafe } from './fixtures';

const at = (inst: Instance, key: string) => inst.employees.find((e) => e.key === key)!;
const shift = (inst: Instance, day: number, tpl: string) => inst.shifts.find((s) => s.day === day && s.templateId === tpl)!;
const role = (inst: Instance, e: string) => at(inst, e).roles[0]!;

describe('toInstance (stored data -> engine instance)', () => {
  const inst = toInstance(smallCafe());

  it('derives ages on the week date and picks the minors night rule per person (Y4 / Y12 / Y5)', () => {
    expect([at(inst, 'dana').age, at(inst, 'noa').age, at(inst, 'itai').age]).toEqual([17, 16, 15]);
    const night = (k: string) => { const e = at(inst, k); return e.age < 16 ? inst.rules.minorNight.under16 : e.compulsoryEducation ? inst.rules.minorNight.compulsory : inst.rules.minorNight.age16to18; };
    expect(night('dana')).toEqual({ rule: 'Y12', from: 20 * 60, to: 8 * 60 });
    expect(night('noa')).toEqual({ rule: 'Y5', from: 22 * 60, to: 8 * 60 });
    expect(night('itai')).toEqual({ rule: 'Y4', from: 20 * 60, to: 8 * 60 });
  });

  it('Dana (17, flag on) is blocked from 20:00 by Y12; Noa (16, flag off) only from 22:00 by Y5', () => {
    const aft = shift(inst, 0, 'afternoon'); // 14:00-20:00: ends exactly at 20:00
    expect(staticBlock(inst, at(inst, 'dana'), aft)).toBeNull();
    const closing = shift(inst, 0, 'closing'); // 18:00-01:00
    expect(staticBlock(inst, at(inst, 'dana'), closing)).toEqual({ code: 'MINOR_NIGHT', rule: 'Y12' });
    expect(staticBlock(inst, at(inst, 'noa'), closing)).toEqual({ code: 'MINOR_NIGHT', rule: 'Y5' });
  });

  it('reads legal values from the rule set, not from code', () => {
    const input = smallCafe();
    input.ruleSet.rules.find((r) => r.id === 'Y12')!.params.nightFrom = '19:00';
    const changed = toInstance(input);
    expect(staticBlock(changed, at(changed, 'dana'), shift(changed, 0, 'afternoon'))).toEqual({ code: 'MINOR_NIGHT', rule: 'Y12' });
    const off = smallCafe();
    off.ruleSet.rules.find((r) => r.id === 'A6')!.enabled = false; // adult rules may be switched off (AD-6)
    expect(toInstance(off).rules.adultMaxDayMin).toBe(Number.POSITIVE_INFINITY);
    expect(inst.rules.adultMaxDayMin).toBe(12 * 60);
    expect(inst.rules.adultMaxWeekMin).toBe(58 * 60);
  });

  it('builds the Shabbat window from the date and place, and warns (A2P) when the business operates in it', () => {
    const W = inst.rules.shabbatWindow;
    expect(W.end - W.start).toBeGreaterThan(24 * 60);
    expect(W.end - W.start).toBeLessThan(26 * 60);
    expect(inst.warnings).toEqual([{ code: 'OPERATES_ON_WEEKLY_REST_DAY', rule: 'A2P' }]);
    const closed = toInstance(smallCafe({ operatesOnWeeklyRestDay: false }));
    expect(closed.warnings).toEqual([]);
    expect(closed.shifts.every((s) => s.end <= W.start || s.start >= W.end)).toBe(true);
    expect(closed.shifts.length).toBeLessThan(inst.shifts.length);
  });

  it('adds a lead demand only where the template requires one', () => {
    for (const s of inst.shifts) expect(inst.demands.some((d) => d.shift === s.id && d.lead), `${s.day}:${s.templateId}`).toBe(s.requiresLead);
  });

  it('maps availability, preferences, contract caps, inactive people and the 3-week fairness ledger', () => {
    const y = at(inst, 'yael');
    expect(y.unavailable).toEqual([[2 * 1440, 3 * 1440]]);
    expect(y.prefer).toEqual([shift(inst, 0, 'morning').id]);
    expect(y.avoid).toEqual([shift(inst, 6, 'closing').id]);
    expect(at(inst, 'omer').maxWeekMin).toBe(600);
    expect(at(inst, 'omer').maxWeekRule).toBe('CONTRACT');
    expect(at(inst, 'dana').maxWeekMin).toBe(40 * 60);
    expect(inst.employees.some((e) => e.key === 'gone')).toBe(false);
    // Owed: 0.5 + 1 (older entry: assumed fair); eligible weeks: weekend in both, closing only where flagged / non-zero.
    expect(inst.history[y.id]).toEqual({ weekend: 2, closing: 2, weekendOwed: 1.5, closingOwed: 1.5, weekendWeeks: 2, closingWeeks: 1 });
    expect(inst.ledgerWeeks).toBe(2);
  });
});

describe('validator (AD-4)', () => {
  it('flags every violation kind, and every legal finding names a rule that can produce it', () => {
    const base = toInstance(smallCafe());
    const loose = toInstance(smallCafe({ onePerDay: false }));
    const s = (day: number, tpl: string, i = base) => shift(i, day, tpl).id;
    const E = (k: string, i = base) => at(i, k).id;
    const scenarios: [Instance, { e: number; s: number; role: string }[]][] = [
      [base, [{ e: 999, s: 0, role: 'waiter' }]], // BAD_REF
      [base, [{ e: E('omer'), s: s(0, 'morning'), role: 'lead' }]], // ROLE
      [base, [{ e: E('yael'), s: s(2, 'morning'), role: 'lead' }]], // UNAVAILABLE
      [base, [{ e: E('yael'), s: s(0, 'morning'), role: 'waiter' }, { e: E('omer'), s: s(0, 'morning'), role: 'waiter' }]], // OVERFILL
      [base, [{ e: E('yael'), s: s(0, 'morning'), role: 'waiter' }, { e: E('yael'), s: s(0, 'morning'), role: 'lead' }]], // DOUBLE_BOOKED
      [base, [{ e: E('yael'), s: s(0, 'morning'), role: 'lead' }, { e: E('yael'), s: s(0, 'closing'), role: 'lead' }]], // SAME_DAY
      [loose, [{ e: E('yael', loose), s: s(0, 'morning', loose), role: 'lead' }, { e: E('yael', loose), s: s(0, 'afternoon', loose), role: 'waiter' }]], // OVERLAP
      [base, [{ e: E('yael'), s: s(0, 'closing'), role: 'lead' }, { e: E('yael'), s: s(1, 'morning'), role: 'lead' }]], // REST (A1)
      [base, [{ e: E('yael'), s: s(3, 'marathon'), role: 'waiter' }]], // DAY_MAX (A6)
      [base, [{ e: E('yael'), s: s(5, 'friLong'), role: 'waiter' }]], // EVE_OF_REST_MAX (A4)
      [base, [{ e: E('omer'), s: s(0, 'day8'), role: 'waiter' }, { e: E('omer'), s: s(1, 'day8'), role: 'waiter' }]], // HOURS_CAP (contract)
      [base, [{ e: E('dana'), s: s(3, 'marathon'), role: 'waiter' }]], // MINOR_DAY_MAX (Y2), also MINOR_NIGHT
      [base, [0, 1, 3, 4, 6].map((d) => ({ e: E('noa'), s: s(d, 'day8'), role: 'waiter' })).concat([{ e: E('noa'), s: s(2, 'day8'), role: 'waiter' }])], // MINOR_WEEK_MAX, MINOR_WEEKLY_REST
      [base, [{ e: E('noa'), s: s(5, 'friLong'), role: 'waiter' }]], // MINOR_DAY_BEFORE_REST (Y3)
      [base, [0, 1, 2, 3, 4, 5, 6].map((d) => ({ e: E('yael'), s: s(d, 'day8'), role: 'waiter' }))], // WEEKLY_REST (A2), also UNAVAILABLE on day 2
      [{ ...base, business: { operatesOnWeeklyRestDay: false } }, [{ e: E('yael'), s: s(6, 'closing'), role: 'lead' }]], // REST_DAY_NO_PERMIT (A2P)
      [base, [{ e: E('dana'), s: s(0, 'closing'), role: 'waiter' }]], // MINOR_NIGHT (Y12)
    ];
    const seen = new Set<string>();
    for (const [inst, asg] of scenarios) {
      for (const v of validate(inst, asg)) {
        seen.add(v.code);
        const legal = LEGAL_CODE_RULES[v.code];
        if (legal) expect(legal, `${v.code} rule ${String(v.rule)}`).toContain(v.rule === 'CONTRACT' ? legal[0] : v.rule);
        if (v.rule === 'CONTRACT') expect(v.code).toBe('HOURS_CAP');
      }
    }
    expect([...seen].sort()).toEqual([...VIOLATION_CODES].sort());
  });

  it('accepts a legal hand-made schedule', () => {
    const inst = toInstance(smallCafe());
    const asg = [
      { e: at(inst, 'yael').id, s: shift(inst, 0, 'morning').id, role: 'lead' },
      { e: at(inst, 'dana').id, s: shift(inst, 0, 'afternoon').id, role: 'waiter' },
      { e: at(inst, 'noa').id, s: shift(inst, 5, 'short').id, role: 'waiter' },
      { e: at(inst, 'omer').id, s: shift(inst, 1, 'morning').id, role: 'waiter' },
    ];
    expect(validate(inst, asg)).toEqual([]);
  });
});

describe('explanations (AD-5)', () => {
  it('are codes with parameters, and legal blockers cite a rule', () => {
    const inst = toInstance(smallCafe());
    const asg = [{ e: at(inst, 'yael').id, s: shift(inst, 0, 'morning').id, role: 'lead' }, { e: at(inst, 'dana').id, s: shift(inst, 0, 'afternoon').id, role: role(inst, 'dana') }];
    const x = explain(inst, buildModel(inst), asg);
    const all: { code: string; rule?: unknown }[] = [
      ...x.assignments.flatMap((a) => [...a.reasons, ...a.alternatives.flatMap((b) => ('blockedBy' in b ? [b.blockedBy] : []))]),
      ...x.unfilled.flatMap((u) => [u.summary, ...u.fixes, ...u.candidates.map((c) => c.blockedBy)]),
    ];
    expect(all.length).toBeGreaterThan(20);
    for (const item of all) {
      expect(item.code).toMatch(/^[A-Z][A-Z0-9_]*$/);
      for (const v of Object.values(item)) expect(typeof v === 'string' && / /.test(v), `${item.code} carries prose`).toBe(false);
      const legal = LEGAL_CODE_RULES[item.code];
      if (legal && item.rule !== 'CONTRACT') expect(legal, item.code).toContain(item.rule);
    }
    expect(x.assignments[0]!.reasons.some((r) => r.code === 'PREFERRED')).toBe(true);
    expect(x.unfilled.every((u) => u.summary.code === 'ONLY_K_OF_N_AVAILABLE')).toBe(true);
  });
});

describe('solar times (ported from the spike legality tests)', () => {
  it('match Hebcal havdalah for Tel Aviv within 1 minute', async () => {
    const { nightfallLocalMinutes, sunsetLocalMinutes } = await import('../src/index');
    const tlv = { lat: 32.08088, lon: 34.78057, tz: 'Asia/Jerusalem' };
    const solar = { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5 };
    const hm = (h: number, m: number) => h * 60 + m;
    // Hebcal /shabbat API (geonameid 293397, M=on), fetched 2026-12-03.
    expect(Math.abs(nightfallLocalMinutes(new Date('2027-06-26T00:00:00Z'), tlv, solar) - hm(20, 33))).toBeLessThanOrEqual(1);
    expect(Math.abs(nightfallLocalMinutes(new Date('2027-01-02T00:00:00Z'), tlv, solar) - hm(17, 28))).toBeLessThanOrEqual(1);
    expect(sunsetLocalMinutes(new Date('2027-06-25T00:00:00Z'), tlv, solar)).toBeGreaterThan(hm(19, 30));
  });

  it('a summer Friday 14:00-20:00 shift overlaps Shabbat and is blocked for a minor', () => {
    const input = smallCafe({ weekStart: '2027-06-20' });
    input.availability = [];
    input.templates.push({ id: 'friEve', label: { he: 'ערב שישי', en: 'Friday evening' }, days: [5], start: 840, end: 1200, requiresLead: false, staffing: { waiter: 1 }, closing: false });
    const inst = toInstance(input);
    expect(staticBlock(inst, at(inst, 'noa'), shift(inst, 5, 'friEve'))).toEqual({ code: 'MINOR_WEEKLY_REST', rule: 'Y7' });
  });
});
