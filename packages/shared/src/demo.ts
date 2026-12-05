// Demo café seed (E01 story 1.11, R11). A fictional business with realistic Hebrew names; every visitor's sandbox
// is a copy of it (AD-7), and it is recreated from code, never from a database dump.
// Dana is 17 with the compulsory-education flag ON (night window 20:00-08:00, Y12); Noa is 16 with it OFF
// (22:00-08:00, Y5). The business operates on the weekly rest day, so the A2P permit warning shows.
// Ages are computed from the week, so Dana is 17 in whatever week the demo runs.
import { ruleSetIlV1 } from './rules';
import type { Availability, Employee, FairnessEntry, ShiftTemplate, WeekInput } from './schemas';

const H = 60;
const WEEKDAYS = [0, 1, 2, 3, 4];

const ROLES = [
  { id: 'lead', label: { he: 'אחראי/ת משמרת', en: 'Shift lead' } },
  { id: 'barista', label: { he: 'בריסטה', en: 'Barista' } },
  { id: 'waiter', label: { he: 'מלצר/ית', en: 'Server' } },
  { id: 'cook', label: { he: 'טבח/ית', en: 'Cook' } },
  { id: 'dish', label: { he: 'שוטף/ת כלים', en: 'Dishwasher' } },
];

const MORNING = { barista: 2, waiter: 2, cook: 1, dish: 1 };
const EVENING = { barista: 1, waiter: 2, cook: 1, dish: 1 };
const CLOSING = { barista: 1, waiter: 1 };
const tpl = (id: string, he: string, en: string, days: number[], start: number, end: number, requiresLead: boolean, staffing: Record<string, number>, closing = false): ShiftTemplate =>
  ({ id, label: { he, en }, days, start, end, requiresLead, staffing, closing });

/** Shift templates as in the solver spike. The after-school and Friday short shifts run inside a shift that has a lead. */
export const DEMO_TEMPLATES: ShiftTemplate[] = [
  tpl('wd-morning', 'בוקר', 'Morning', WEEKDAYS, 7 * H, 15 * H, true, MORNING),
  tpl('wd-afternoon', 'אחרי בית הספר', 'After school', WEEKDAYS, 15 * H, 20 * H, false, { waiter: 1 }),
  tpl('wd-evening', 'ערב', 'Evening', WEEKDAYS, 15 * H, 22 * H + 30, true, EVENING),
  tpl('wd-closing', 'סגירה', 'Closing', WEEKDAYS, 18 * H, 25 * H, true, CLOSING, true),
  tpl('fri-short', 'שישי קצרה', 'Friday short', [5], 8 * H, 13 * H, false, { waiter: 1 }),
  tpl('fri-morning', 'שישי בוקר', 'Friday morning', [5], 7 * H, 14 * H, true, MORNING),
  tpl('fri-evening', 'שישי ערב', 'Friday evening', [5], 14 * H, 20 * H, true, EVENING),
  tpl('fri-closing', 'שישי סגירה', 'Friday closing', [5], 18 * H, 23 * H, true, CLOSING, true),
  tpl('sat-morning', 'שבת בוקר', 'Saturday morning', [6], 9 * H, 17 * H, true, MORNING),
  tpl('sat-evening', 'שבת ערב', 'Saturday evening', [6], 17 * H, 23 * H, true, EVENING),
  tpl('sat-closing', 'שבת סגירה', 'Saturday closing', [6], 19 * H, 25 * H, true, CLOSING, true),
];

// [id, name, roles, fte, age, observant]. Fictional people.
const PEOPLE: [string, string, string[], number, number, boolean?][] = [
  ['yael', 'יעל כהן', ['lead', 'barista'], 1, 34], ['avi', 'אבי לוי', ['lead', 'waiter'], 1, 41, true],
  ['michal', 'מיכל פרץ', ['lead', 'barista'], 0.75, 29], ['omer', 'עומר ביטון', ['lead', 'waiter'], 1, 27],
  ['shiran', 'שירן אזולאי', ['lead', 'waiter'], 0.75, 31], ['ron', 'רון מזרחי', ['lead', 'barista'], 1, 38],
  ['hadas', 'הדס אברהם', ['lead', 'waiter'], 0.5, 25],
  ['gal', 'גל פרידמן', ['barista', 'waiter'], 1, 24], ['lior', 'ליאור דהן', ['barista'], 0.75, 22],
  ['maya', 'מאיה שלום', ['barista', 'waiter'], 0.5, 21], ['noam', 'נועם חדד', ['barista'], 1, 26],
  ['sivan', 'סיון גבאי', ['barista'], 0.75, 30, true], ['itai', 'איתי בן דוד', ['barista', 'waiter'], 1, 23],
  ['rotem', 'רותם אוחיון', ['barista'], 0.5, 20],
  ['eden', 'עדן יוסף', ['waiter'], 0.75, 22], ['tamar', 'תמר קרמר', ['waiter', 'barista'], 0.5, 19],
  ['ofir', 'אופיר נחום', ['waiter'], 1, 28], ['shai', 'שי אלון', ['waiter'], 0.75, 24],
  ['hila', 'הילה ברק', ['waiter'], 1, 33], ['yonatan', 'יונתן שרעבי', ['waiter', 'barista'], 0.5, 20],
  ['liron', 'לירון אשכנזי', ['waiter'], 0.75, 26],
  ['moshe', 'משה עמר', ['cook', 'dish'], 1, 45, true], ['chen', 'חן ששון', ['cook'], 1, 36],
  ['nir', 'ניר ויס', ['cook'], 0.75, 29], ['ella', 'אלה מלכה', ['cook', 'dish'], 0.5, 23],
  ['kfir', 'כפיר טל', ['dish'], 1, 32], ['amir', 'אמיר חזן', ['dish', 'cook'], 0.75, 27], ['sahar', 'סהר רז', ['dish'], 0.5, 21],
];
export const DEMO_DANA = 'dana';
export const DEMO_NOA = 'noa';

/** Seeded PRNG (mulberry32), so the demo availability is the same for everyone. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A birth date that makes the person `age` on weekStart (birthday 100 days before the week). */
function bornFor(age: number, weekStart: string): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 100);
  d.setUTCFullYear(d.getUTCFullYear() - age);
  return d.toISOString().slice(0, 10);
}

/** The demo café for a week (a Sunday, YYYY-MM-DD). */
export function demoCafe(weekStart: string): WeekInput {
  const rand = prng(20261204);
  const employees: Employee[] = [
    ...PEOPLE.map(([id, name, roles, fte, age]) => ({ id, name, roles, fte, birthDate: bornFor(age, weekStart), compulsoryEducation: false, maxWeekH: Math.round(fte * 45), active: true })),
    { id: DEMO_DANA, name: 'דנה כרמי', roles: ['waiter'], fte: 0.5, birthDate: bornFor(17, weekStart), compulsoryEducation: true, maxWeekH: 22, active: true },
    { id: DEMO_NOA, name: 'נועה גולן', roles: ['dish', 'waiter'], fte: 0.5, birthDate: bornFor(16, weekStart), compulsoryEducation: false, maxWeekH: 22, active: true },
  ];
  const observant = new Set(PEOPLE.filter((p) => p[5]).map((p) => p[0]));
  const shiftKeys = DEMO_TEMPLATES.flatMap((t) => t.days.map((d) => `${d}:${t.id}`));
  const availability: Availability[] = employees.map((e) => {
    const unavailable: Availability['unavailable'] = [];
    if (observant.has(e.id)) unavailable.push({ day: 5, start: 16 * H, end: 44 * H }); // Friday 16:00 -> Saturday 20:00
    for (let day = 0; day < 7; day++) {
      const r = rand();
      if (r < 0.12) unavailable.push({ day, start: 0, end: 26 * H });
      else if (r < 0.24) unavailable.push({ day, start: 0, end: 15 * H });
      else if (r < 0.35) unavailable.push({ day, start: 14 * H, end: 26 * H });
    }
    const prefer: string[] = [];
    const avoid: string[] = [];
    for (const k of shiftKeys) { const r = rand(); if (r < 0.1) prefer.push(k); else if (r < 0.2) avoid.push(k); }
    return { employeeId: e.id, weekStart, unavailable, prefer, avoid };
  });
  return {
    business: {
      id: 'demo-limonit', name: 'קפה לימונית', tz: 'Asia/Jerusalem',
      location: { name: 'Tel Aviv', lat: 32.08088, lon: 34.78057 },
      solar: { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5 }, // NOAA; tzeit 8.5 deg (Hebcal)
      operatesOnWeeklyRestDay: true, // A2P warning (the project owner, 2026-12-04)
      ruleSetId: ruleSetIlV1.id, roles: ROLES, leadRole: 'lead',
      settings: { onePerDay: true, weekendFromFriMin: 14 * H },
    },
    ruleSet: ruleSetIlV1,
    employees, templates: DEMO_TEMPLATES,
    week: { businessId: 'demo-limonit', weekStart, status: 'collecting', locks: [], assignments: [] },
    availability, history: demoLedger(weekStart, employees, observant),
  };
}

/**
 * Demo fairness ledger: the 3 weeks before `weekStart`, SYNTHETIC (not solved), so the board can show the rolling
 * 4-week balance and one share reduced by availability. Owed = FTE / eligible FTE x the week's shifts (OKR-3).
 * Ron was available for weekend shifts in only 1 of the 3 earlier weeks.
 */
function demoLedger(weekStart: string, employees: Employee[], observant: Set<string>): FairnessEntry[] {
  const rand = prng(20261205);
  const out: FairnessEntry[] = [];
  const minor = new Set([DEMO_DANA, DEMO_NOA]);
  for (let w = 3; w >= 1; w--) {
    const d = new Date(`${weekStart}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 7 * w);
    const ws = d.toISOString().slice(0, 10);
    const eligW = (e: Employee) => !observant.has(e.id) && !minor.has(e.id) && !(e.id === 'ron' && w > 1);
    const eligC = (e: Employee) => !minor.has(e.id) && e.roles.some((r) => r === 'lead' || r === 'barista' || r === 'waiter');
    const FW = employees.filter(eligW).reduce((t, e) => t + e.fte, 0), FC = employees.filter(eligC).reduce((t, e) => t + e.fte, 0);
    for (const e of employees) {
      const ow = eligW(e) ? (e.fte * 26) / FW : 0, oc = eligC(e) ? (e.fte * 14) / FC : 0;
      const jitter = () => (rand() < 0.3 ? -1 : rand() < 0.3 ? 1 : 0);
      out.push({ employeeId: e.id, weekStart: ws, weekend: eligW(e) ? Math.max(0, Math.round(ow) + jitter()) : 0, closing: eligC(e) ? Math.max(0, Math.round(oc) + jitter()) : 0,
        weekendOwed: Math.round(ow * 1000) / 1000, closingOwed: Math.round(oc * 1000) / 1000, weekendEligible: eligW(e), closingEligible: eligC(e) });
    }
  }
  return out;
}
