// Test fixtures: a small fictional café as stored data (WeekInput), and an adapter from spike instances.
import { ruleSetIlV1, type WeekInput } from '@shift-scheduler/shared';
import type { Instance } from '../src/instance';

export function smallCafe(over: { weekStart?: string; onePerDay?: boolean; operatesOnWeeklyRestDay?: boolean } = {}): WeekInput {
  const weekStart = over.weekStart ?? '2027-03-07';
  const all = [0, 1, 2, 3, 4, 5, 6];
  return {
    business: {
      id: 'b-test', name: 'קפה בדיקה', tz: 'Asia/Jerusalem',
      location: { name: 'Tel Aviv', lat: 32.08088, lon: 34.78057 },
      solar: { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5 },
      operatesOnWeeklyRestDay: over.operatesOnWeeklyRestDay ?? true, ruleSetId: 'il-v1',
      roles: [{ id: 'lead', label: { he: 'אחראי', en: 'Lead' } }, { id: 'waiter', label: { he: 'מלצר', en: 'Waiter' } }],
      leadRole: 'lead',
      settings: { onePerDay: over.onePerDay ?? true, weekendFromFriMin: 14 * 60 },
    },
    ruleSet: JSON.parse(JSON.stringify(ruleSetIlV1)),
    employees: [
      { id: 'yael', name: 'יעל', roles: ['lead', 'waiter'], fte: 1, birthDate: '1990-01-01', compulsoryEducation: false, active: true },
      { id: 'omer', name: 'עומר', roles: ['waiter'], fte: 1, birthDate: '1995-06-15', compulsoryEducation: false, maxWeekH: 10, active: true },
      { id: 'dana', name: 'דנה', roles: ['waiter'], fte: 0.5, birthDate: '2009-09-01', compulsoryEducation: true, active: true }, // 17
      { id: 'noa', name: 'נועה', roles: ['waiter'], fte: 0.5, birthDate: '2010-09-01', compulsoryEducation: false, active: true }, // 16
      { id: 'itai', name: 'איתי', roles: ['waiter'], fte: 0.5, birthDate: '2012-01-01', compulsoryEducation: true, active: true }, // 15
      { id: 'gone', name: 'לשעבר', roles: ['waiter'], fte: 1, birthDate: '1990-01-01', compulsoryEducation: false, active: false },
    ],
    templates: [
      { id: 'morning', label: { he: 'בוקר', en: 'Morning' }, days: [0, 1, 2, 3, 4], start: 420, end: 900, requiresLead: true, staffing: { waiter: 1 }, closing: false },
      { id: 'afternoon', label: { he: 'צהריים', en: 'Afternoon' }, days: [0, 1, 2, 3, 4], start: 840, end: 1200, requiresLead: false, staffing: { waiter: 1 }, closing: false },
      { id: 'closing', label: { he: 'סגירה', en: 'Closing' }, days: [0, 1, 2, 3, 4, 6], start: 1080, end: 1500, requiresLead: true, staffing: { waiter: 1 }, closing: true },
      { id: 'day8', label: { he: 'יום', en: 'Day' }, days: all, start: 480, end: 960, requiresLead: false, staffing: { waiter: 2 }, closing: false },
      { id: 'marathon', label: { he: 'ארוכה', en: 'Long' }, days: [3], start: 360, end: 1140, requiresLead: false, staffing: { waiter: 1 }, closing: false },
      { id: 'friLong', label: { he: 'שישי ארוכה', en: 'Long Friday' }, days: [5], start: 360, end: 840, requiresLead: false, staffing: { waiter: 1 }, closing: false },
      { id: 'short', label: { he: 'קצרה', en: 'Short' }, days: [5], start: 480, end: 780, requiresLead: false, staffing: { waiter: 1 }, closing: false },
    ],
    week: { businessId: 'b-test', weekStart, status: 'draft', locks: [], assignments: [] },
    availability: [{ employeeId: 'yael', weekStart, unavailable: [{ day: 2, start: 0, end: 1440 }], prefer: ['0:morning'], avoid: ['6:closing'] }],
    history: [
      { employeeId: 'yael', weekStart: '2027-02-28', weekend: 1, closing: 2, weekendOwed: 0.5, closingOwed: 1.5, weekendEligible: true, closingEligible: true }, // previous week: counts + owed share
      { employeeId: 'yael', weekStart: '2027-02-14', weekend: 1, closing: 0 }, // 3 weeks back: counts only (older data: owed = worked)
      { employeeId: 'yael', weekStart: '2027-02-07', weekend: 5, closing: 5 }, // 4 weeks back: outside the window
      { employeeId: 'yael', weekStart: '2027-03-07', weekend: 9, closing: 9 }, // this week: never history
    ],
  };
}

/** Spike instance (spikes/solver/src/generate.js) -> engine Instance, for parity tests. */
export function fromSpike(inst: any): Instance {
  const R = inst.rules;
  const night = (rule: string, from: number) => ({ rule, from, to: R.minorNightEnd });
  return {
    id: inst.id, weekStart: inst.weekStart, horizon: inst.horizon,
    rules: {
      minRestBetweenShiftsMin: R.minRestBetweenShiftsMin, weeklyRestMin: R.weeklyRestMin,
      adultMaxDayMin: R.adultMaxDayMin, adultMaxWeekMin: R.adultMaxWeekMin, adultEveOfRestMaxMin: 7 * 60,
      minorMaxDayMin: R.minorMaxDayMin, minorMaxWeekMin: R.minorMaxWeekMin, minorDayBeforeRestMaxMin: R.minorDayBeforeRestMaxMin,
      minorNight: { under16: night('Y4', R.minorNightStartUnder16), compulsory: night('Y12', R.minorNightStartCompulsory), age16to18: night('Y5', R.minorNightStart16to18) },
      onePerDay: R.onePerDay, weekendFriFromMin: R.weekendFriFromMin, shabbatWindow: { start: R.shabbatWindow.start, end: R.shabbatWindow.end },
    },
    roles: inst.roles, leadRole: 'lead',
    business: { operatesOnWeeklyRestDay: inst.business.operatesOnWeeklyRestDay },
    warnings: [],
    shifts: inst.shifts.map((s: any) => ({ id: s.id, day: s.day, templateId: s.kind, start: s.start, end: s.end, requiresLead: s.requiresLead, closing: s.kind === 'closing' })),
    demands: inst.demands.map((d: any) => ({ ...d, lead: d.role === 'lead' })),
    employees: inst.employees.map((e: any) => {
      const legal = e.age < 18 ? R.minorMaxWeekMin : R.adultMaxWeekMin;
      return { id: e.id, key: String(e.id), name: e.name, roles: e.roles, fte: e.fte, age: e.age, compulsoryEducation: e.compulsoryEducation,
        maxWeekMin: e.maxWeekMin, maxWeekRule: e.maxWeekMin < legal ? 'CONTRACT' : e.age < 18 ? 'Y2' : 'A9',
        unavailable: e.unavailable, prefer: e.prefer, avoid: e.avoid };
    }),
    // Spike history has counts only: treated like older ledger data (owed = worked, i.e. assumed fair).
    history: inst.history.map((h: { weekend: number; closing: number }) => ({ ...h, weekendOwed: h.weekend, closingOwed: h.closing, weekendWeeks: h.weekend > 0 ? 1 : 0, closingWeeks: h.closing > 0 ? 1 : 0 })),
    ledgerWeeks: inst.history.some((h: { weekend: number; closing: number }) => h.weekend + h.closing > 0) ? 1 : 0, locks: [],
  };
}
