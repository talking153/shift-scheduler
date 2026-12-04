import { describe, expect, it } from 'vitest';
import { Availability, Business, Employee, ShiftTemplate, WeekInput, ageOn, ruleSetIlV1, shiftKey } from '../src/index';

// A small café in the shape of the demo seed (story 1.11 ships the full one). Fictional business and people.
function cafe() {
  const business = {
    id: 'b-demo', name: 'קפה הדר', tz: 'Asia/Jerusalem',
    location: { name: 'Tel Aviv', lat: 32.08088, lon: 34.78057 },
    solar: { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5 },
    operatesOnWeeklyRestDay: true, ruleSetId: 'il-v1',
    roles: [{ id: 'lead', label: { he: 'אחראי משמרת', en: 'Shift lead' } }, { id: 'waiter', label: { he: 'מלצר', en: 'Waiter' } }],
    leadRole: 'lead',
    settings: { onePerDay: true, weekendFromFriMin: 14 * 60 },
  };
  const employees = [
    { id: 'e1', name: 'יעל כהן', roles: ['lead', 'waiter'], fte: 1, birthDate: '1994-03-02', compulsoryEducation: false, active: true },
    { id: 'e2', name: 'דנה לוי', roles: ['waiter'], fte: 0.5, birthDate: '2010-05-20', compulsoryEducation: true, active: true },
    { id: 'e3', name: 'נועה מזרחי', roles: ['waiter'], fte: 0.5, birthDate: '2011-01-10', compulsoryEducation: false, active: true },
  ];
  const templates = [
    { id: 'morning', label: { he: 'בוקר', en: 'Morning' }, days: [0, 1, 2, 3, 4], start: 420, end: 900, requiresLead: true, staffing: { waiter: 1 }, closing: false },
    { id: 'closing', label: { he: 'סגירה', en: 'Closing' }, days: [0, 1, 2, 3, 4, 6], start: 1080, end: 1500, requiresLead: true, staffing: { waiter: 1 }, closing: true },
    { id: 'short', label: { he: 'קצרה', en: 'Short' }, days: [5], start: 480, end: 780, requiresLead: false, staffing: { waiter: 1 }, closing: false },
  ];
  const weekStart = '2027-03-07';
  return {
    business, ruleSet: JSON.parse(JSON.stringify(ruleSetIlV1)) as typeof ruleSetIlV1, employees, templates,
    week: { businessId: 'b-demo', weekStart, status: 'draft', locks: [{ shift: shiftKey(0, 'morning'), role: 'lead', employeeId: 'e1' }], assignments: [] },
    availability: [{ employeeId: 'e2', weekStart, unavailable: [{ day: 1, start: 0, end: 1440 }], prefer: ['5:short'], avoid: ['0:closing'] }],
    history: [{ employeeId: 'e1', weekStart: '2027-02-28', weekend: 1, closing: 2 }],
  };
}
const errs = (schema: { safeParse: (x: unknown) => any }, x: unknown): string[] => {
  const r = schema.safeParse(x); return r.success ? [] : r.error.issues.map((i: any) => i.message);
};

describe('domain schemas (story 1.2)', () => {
  it('round-trips a demo-shaped café through JSON', () => {
    const input = cafe();
    const parsed = WeekInput.parse(JSON.parse(JSON.stringify(input)));
    expect(parsed).toEqual(input);
  });

  it('derives age per week, so a 17-year-old turns 18 on the day', () => {
    expect(ageOn('2010-05-20', '2027-05-19')).toBe(16);
    expect(ageOn('2010-05-20', '2027-05-20')).toBe(17);
    expect(ageOn('2009-03-07', '2027-03-07')).toBe(18);
  });

  it('rejects bad employees, templates and availability', () => {
    expect(errs(Employee, { ...cafe().employees[0], fte: 0 }).length).toBeGreaterThan(0);
    expect(errs(Employee, { ...cafe().employees[0], roles: [] }).length).toBeGreaterThan(0);
    expect(errs(Employee, { ...cafe().employees[0], birthDate: '2010-13-01' }).length).toBeGreaterThan(0);
    expect(errs(ShiftTemplate, { ...cafe().templates[0], end: 400 })).toContain('end must be after start');
    expect(errs(ShiftTemplate, { ...cafe().templates[0], end: 420 + 1441 })).toContain('a shift is at most 24 h');
    expect(errs(ShiftTemplate, { ...cafe().templates[0], days: [1, 1] })).toContain('duplicate day');
    const a = cafe().availability[0];
    expect(errs(Availability, { ...a, avoid: ['5:short'] })).toContain('both preferred and avoided: 5:short');
    expect(errs(Business, { ...cafe().business, leadRole: 'chef' })).toContain('leadRole must be one of roles');
  });

  it('accepts a closing shift that passes midnight', () => {
    expect(errs(ShiftTemplate, cafe().templates[1])).toEqual([]);
  });

  it('rejects dangling references across the week', () => {
    const x = cafe(); x.week.locks.push({ shift: '5:morning', role: 'lead', employeeId: 'e1' }); // no morning on Friday
    expect(errs(WeekInput, x).some((m) => m.startsWith('dangling reference'))).toBe(true);
    const y = cafe(); y.availability[0]!.prefer = ['2:brunch'];
    expect(errs(WeekInput, y)).toContain('no such shift 2:brunch');
    const z = cafe(); z.employees[1]!.roles = ['chef'];
    expect(errs(WeekInput, z)).toContain('unknown role chef');
    const w = cafe(); w.week.weekStart = '2027-03-08';
    expect(errs(WeekInput, w)).toContain('a week starts on Sunday');
  });

  it('rejects a rule set that does not match the business', () => {
    const x = cafe(); x.business.ruleSetId = 'il-v2';
    expect(errs(WeekInput, x)).toContain('rule set does not match business.ruleSetId');
  });
});
