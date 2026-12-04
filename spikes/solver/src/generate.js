// Synthetic café instance generator + the precomputed model shared by all three solvers.
// All data here is SYNTHETIC test data (not business facts). Labor-rule values come from the
// approved rule set (research-israeli-labor-law-scheduling-defaults, "Approved rule set");
// the rule ID is next to each value.
import { mulberry32, pick, shuffle, randInt } from './rng.js';

const DAY = 1440;
const H = 60;
export const HORIZON = 7 * DAY; // week = Sunday 00:00 .. next Sunday 00:00, minutes

export const RULES = {
  minRestBetweenShiftsMin: 8 * H, // A1 (adults), Y10 (minors, unverified)
  weeklyRestMin: 36 * H, // A2, Y7
  adultMaxDayMin: 12 * H, // A6 (single-source)
  adultMaxWeekMin: 58 * H, // A9 42 h + A7 16 h overtime; also A11 night-worker cap 58 h
  minorMaxDayMin: 8 * H, // Y2
  minorMaxWeekMin: 40 * H, // Y2
  minorDayBeforeRestMaxMin: 7 * H, // Y3
  minorNightStartUnder16: 20 * H, // Y4: 20:00-08:00
  minorNightStartCompulsory: 20 * H, // Y12 (unverified): 16-18 subject to compulsory education
  minorNightStart16to18: 22 * H, // Y5 (disputed): 22:00-08:00
  minorNightEnd: 8 * H,
  // Y7/Y11: minors never work during the weekly rest. Kol Zchut (K4, citing case law ע"פ 7264/02) reads
  // "Shabbat" as Friday sunset -> Saturday nightfall (tzeit). The window is per-week DATA (shabbatWindow on the
  // instance), computed from the week's date and the business location; see SOLAR below.
  onePerDay: true, // business setting: no double shifts (at most one shift per start day)
  weekendFriFromMin: 14 * H, // OKR-3 default: weekend = Fri >= 14:00 or Sat (configurable)
};

export const ROLES = ['lead', 'barista', 'waiter', 'cook', 'dish'];

// Shift templates (synthetic café). [start, end] in minutes from the day's 00:00; end may pass midnight.
// 'afternoon' (Sun-Thu 15:00-20:00) and 'short' (Fri 08:00-13:00) are after-school / student shifts, so minors
// have legal options (ends at 20:00 = minors' earliest night start; Friday ends well before sunset).
// requiresLead is a per-template business setting (Brief: "mandatory shift lead per shift"). The after-school
// shift has none of its own: it runs inside the weekday evening shift (15:00-22:30), which has a lead (the project owner, 2026-12-04).
// Same for the Friday short shift (08:00-13:00): it runs inside the Friday morning shift, which has a lead (the project owner, 2026-12-04).
const TEMPLATES = {
  weekday: { morning: [7 * H, 15 * H, true], afternoon: [15 * H, 20 * H, false], evening: [15 * H, 22 * H + 30, true], closing: [18 * H, 25 * H, true] },
  fri: { short: [8 * H, 13 * H, false], morning: [7 * H, 14 * H, true], evening: [14 * H, 20 * H, true], closing: [18 * H, 23 * H, true] },
  sat: { morning: [9 * H, 17 * H, true], evening: [17 * H, 23 * H, true], closing: [19 * H, 25 * H, true] },
};
// Staff per shift kind, excluding the lead (added when the template's requiresLead is true).
const DEMAND = {
  morning: { barista: 2, waiter: 2, cook: 1, dish: 1 },
  afternoon: { waiter: 1 },
  short: { waiter: 1 },
  evening: { barista: 1, waiter: 2, cook: 1, dish: 1 },
  closing: { barista: 1, waiter: 1 },
};

const NAMES = ['Avi', 'Bar', 'Gal', 'Dor', 'Hila', 'Yoni', 'Ziv', 'Chen', 'Tal', 'Yael', 'Lior', 'Maya',
  'Noam', 'Sivan', 'Omer', 'Paz', 'Tzlil', 'Kfir', 'Roni', 'Shir', 'Tamar', 'Eden', 'Itay', 'Michal',
  'Ido', 'Neta', 'Ofir', 'Rotem', 'Dana', 'Noa', 'Amit', 'Shai', 'Liat', 'Erez', 'Hadar', 'Yarden'];

export function buildShifts() {
  const shifts = [];
  for (let d = 0; d < 7; d++) {
    const t = d === 5 ? TEMPLATES.fri : d === 6 ? TEMPLATES.sat : TEMPLATES.weekday;
    for (const kind of Object.keys(t)) {
      const [a, b, requiresLead] = t[kind];
      shifts.push({ id: shifts.length, day: d, kind, start: d * DAY + a, end: d * DAY + b, requiresLead });
    }
  }
  return shifts;
}

// ---------- Solar times (Shabbat window) ----------
// Method: NOAA general solar position equations (https://gml.noaa.gov/grad/solcalc/solareqns.PDF):
// sunset at zenith 90.833 deg; nightfall (tzeit) at zenith 90 deg + depression angle.
// Default depression 8.5 deg = "3 small stars observable" per Hebcal
// (https://www.hebcal.com/home/94/how-accurate-are-candle-lighting-times). Configurable business setting.
export const DEFAULT_SOLAR = { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5,
  source: 'NOAA solar equations; tzeit 8.5 deg per Hebcal help article 94' };
// Business setting: does the business operate on the weekly rest day (Shabbat)? Adults may only be employed during
// their weekly rest with a ministerial permit (Hours of Work and Rest Law s.9, s.12; pay >= 150%; via Kol Zchut
// https://www.kolzchut.org.il/he/מנוחה_שבועית). WHICH permit a café holds and what it covers is UNVERIFIED (ADR open item).
// Minors never work in the window regardless (Youth Employment Law s.21: no permit possible).
// Default ON for the demo café (the project owner, 2026-12-04); Shabbat-observant employees are handled through availability.
export const REST_DAY_PERMIT_WARNING = {
  code: 'OPERATES_ON_WEEKLY_REST_DAY',
  message: 'This business schedules adults during the weekly rest day (Friday sunset to Saturday nightfall). That requires a ministerial permit under the Hours of Work and Rest Law (s.9, s.12) and pay of at least 150%. Make sure your business holds the right permit. Minors are never scheduled in this window.',
  sources: ['https://www.kolzchut.org.il/he/מנוחה_שבועית', 'Hours of Work and Rest Law 5711-1951, s.7, s.9, s.12'],
  verified: false,
};
// Demo business location (business setting, passed in; not used unless the caller omits a location).
export const DEMO_LOCATION = { name: 'Tel Aviv (demo cafe)', lat: 32.08088, lon: 34.78057, tz: 'Asia/Jerusalem' };

/** Local time (minutes after local midnight of that date) when the sun sets past `zenithDeg`. */
export function sunDownLocalMinutes(dateUtcMidnight, loc, zenithDeg) {
  const rad = Math.PI / 180;
  const start = Date.UTC(dateUtcMidnight.getUTCFullYear(), 0, 1);
  const n = Math.round((dateUtcMidnight.getTime() - start) / 864e5) + 1;
  const g = (2 * Math.PI / 365) * (n - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(zenithDeg * rad) / (Math.cos(loc.lat * rad) * Math.cos(decl)) - Math.tan(loc.lat * rad) * Math.tan(decl)) / rad;
  const utcMin = 720 - 4 * (loc.lon - ha) - eq; // setting side: hour angle taken as +ha after solar noon
  const off = Intl.DateTimeFormat('en', { timeZone: loc.tz, timeZoneName: 'shortOffset' }).formatToParts(dateUtcMidnight).find((p) => p.type === 'timeZoneName').value; // "GMT+2"
  const [hh, mm] = off.replace('GMT', '').split(':');
  const offMin = (Number(hh || 0) * 60) + Math.sign(Number(hh || 0)) * Number(mm || 0);
  return Math.round(utcMin + offMin);
}
export const sunsetLocalMinutes = (d, loc = DEMO_LOCATION, solar = DEFAULT_SOLAR) => sunDownLocalMinutes(d, loc, solar.sunsetZenithDeg);
export const nightfallLocalMinutes = (d, loc = DEMO_LOCATION, solar = DEFAULT_SOLAR) => sunDownLocalMinutes(d, loc, 90 + solar.nightfallDepressionDeg);

/**
 * variant: 'standard' | 'tight' (tight = heavy Saturday-evening unavailability, forces unfilled slots)
 * location / solar: business settings (Shabbat window is computed per week date).
 */
export function generateInstance({ seed, nEmployees = 30, variant = 'standard', history = null, weekStartDate = null, location = DEMO_LOCATION, solar = DEFAULT_SOLAR, operatesOnWeeklyRestDay = true, leads = 7 }) {
  const rand = mulberry32(seed * 7919 + 17);
  // Each instance is a dated week (Sunday), spread over 2027 so sunset varies with the season.
  const weekStart = weekStartDate ? new Date(weekStartDate) : new Date(Date.UTC(2027, 0, 3) + 7 * ((seed * 5) % 52) * 864e5);
  const fri = new Date(weekStart.getTime() + 5 * 864e5);
  const sat = new Date(weekStart.getTime() + 6 * 864e5);
  const rules = { ...RULES, shabbatWindow: { start: 5 * DAY + sunsetLocalMinutes(fri, location, solar), end: 6 * DAY + nightfallLocalMinutes(sat, location, solar),
    note: `Fri sunset -> Sat nightfall (sun ${solar.nightfallDepressionDeg} deg below horizon) at ${location.name}` } };
  // A business closed on the weekly rest day has no shifts in that window.
  const W = rules.shabbatWindow;
  const shifts = buildShifts().filter((s) => operatesOnWeeklyRestDay || !overlaps(s.start, s.end, W.start, W.end)).map((s, i) => ({ ...s, id: i }));
  const demands = [];
  for (const s of shifts) {
    const need = s.requiresLead ? { lead: 1, ...DEMAND[s.kind] } : DEMAND[s.kind];
    for (const [role, count] of Object.entries(need)) demands.push({ id: demands.length, shift: s.id, role, count });
  }

  // Role mix scaled from 30: 7 leads, 7 baristas, 8 waiters (incl. the fill-up), 4 cooks, 4 dishwashers (synthetic).
  // 7 leads again (2026-12-04): with no lead on the after-school shift, 8 leads no longer remove lead gaps
  // (HiGHS, 23 weeks: 1 unfilled lead position with 8, 2 with 7) and 7 leaves fewer unfilled positions overall (46 vs 84).
  const mix = [['lead', leads], ['barista', 7], ['waiter', 7], ['cook', 4], ['dish', 4]];
  const primaries = [];
  for (const [r, n] of mix) for (let i = 0; i < Math.round((n * nEmployees) / 30); i++) primaries.push(r);
  while (primaries.length < nEmployees) primaries.push('waiter');
  primaries.length = nEmployees;
  const second = { lead: ['barista', 'waiter'], barista: ['waiter'], waiter: ['barista'], cook: ['dish'], dish: ['cook'] };

  const names = shuffle(rand, NAMES.filter((n) => n !== 'Dana' && n !== 'Noa'));
  const employees = primaries.map((role, i) => {
    const roles = [role];
    if (role === 'lead') roles.push(pick(rand, second.lead));
    else if (rand() < 0.4) roles.push(pick(rand, second[role]));
    const fte = pick(rand, [0.5, 0.75, 0.75, 1, 1, 1]);
    return { id: i, name: names[i % names.length], roles, fte, age: 20 + randInt(rand, 25), compulsoryEducation: false, observant: false };
  });
  // Two minors (journey UJ with Dana 17): Dana 17 subject to compulsory education, Noa 16 not.
  const dana = employees[nEmployees - 2];
  Object.assign(dana, { name: 'Dana', roles: ['waiter'], age: 17, compulsoryEducation: true, fte: 0.5 });
  const noa = employees[nEmployees - 1];
  Object.assign(noa, { name: 'Noa', roles: ['dish', 'waiter'], age: 16, compulsoryEducation: false, fte: 0.5 });
  // Three Shabbat-observant adults.
  for (const e of shuffle(rand, employees.slice(0, nEmployees - 2)).slice(0, 3)) e.observant = true;

  for (const e of employees) {
    const minor = e.age < 18;
    e.maxWeekMin = minor ? Math.min(RULES.minorMaxWeekMin, Math.round(e.fte * 45 * H)) : Math.min(RULES.adultMaxWeekMin, Math.round(e.fte * 45 * H));
    e.unavailable = [];
    if (e.observant) e.unavailable.push([5 * DAY + 16 * H, 6 * DAY + 20 * H]);
    for (let d = 0; d < 7; d++) {
      const r = rand();
      if (r < 0.12) e.unavailable.push([d * DAY, (d + 1) * DAY + 2 * H]);
      else if (r < 0.24) e.unavailable.push([d * DAY, d * DAY + 15 * H]);
      else if (r < 0.35) e.unavailable.push([d * DAY + 14 * H, (d + 1) * DAY + 2 * H]);
    }
    if (variant === 'tight' && e.roles.includes('barista') && rand() < 0.85) e.unavailable.push([6 * DAY + 16 * H, 7 * DAY + 2 * H]);
    e.prefer = [];
    e.avoid = [];
    for (const s of shifts) {
      const r = rand();
      if (r < 0.1) e.prefer.push(s.id);
      else if (r < 0.2) e.avoid.push(s.id);
    }
  }

  const hist = employees.map((e) => (history && history[e.id]) || { weekend: 0, closing: 0 });
  return {
    id: `${variant}-s${seed}`, seed, variant, weekStart: weekStart.toISOString().slice(0, 10), business: { location, solar, operatesOnWeeklyRestDay }, warnings: operatesOnWeeklyRestDay ? [REST_DAY_PERMIT_WARNING] : [], horizon: HORIZON, rules, roles: ROLES,
    shifts, demands, employees, history: hist,
  };
}

// ---------- Precomputed model (shared input to every solver) ----------

export const isWeekend = (s, rules = RULES) => s.day === 6 || (s.day === 5 && s.start - 5 * DAY >= rules.weekendFriFromMin);
const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;

/** Static (per employee, per shift) legality: everything that does not depend on other assignments. */
export function staticBlock(inst, e, s) {
  const R = inst.rules;
  const dur = s.end - s.start;
  for (const [u0, u1] of e.unavailable) if (overlaps(s.start, s.end, u0, u1)) return 'UNAVAILABLE';
  if (dur > e.maxWeekMin) return 'HOURS_CAP';
  if (e.age < 18) {
    if (dur > R.minorMaxDayMin) return 'MINOR_DAY_MAX';
    const nightStart = e.age < 16 ? R.minorNightStartUnder16 : e.compulsoryEducation ? R.minorNightStartCompulsory : R.minorNightStart16to18;
    for (let d = -1; d <= 8; d++) if (overlaps(s.start, s.end, d * DAY + nightStart, (d + 1) * DAY + R.minorNightEnd)) return 'MINOR_NIGHT';
    if (overlaps(s.start, s.end, R.shabbatWindow.start, R.shabbatWindow.end)) return 'MINOR_WEEKLY_REST';
    if (s.day === Math.floor(R.shabbatWindow.start / DAY) && dur > R.minorDayBeforeRestMaxMin) return 'MINOR_DAY_BEFORE_REST';
  } else {
    if (dur > R.adultMaxDayMin) return 'DAY_MAX';
    if (inst.business && inst.business.operatesOnWeeklyRestDay === false && overlaps(s.start, s.end, R.shabbatWindow.start, R.shabbatWindow.end)) return 'REST_DAY_NO_PERMIT';
  }
  return null;
}

/** Two shifts the same person can never both work: same start day, overlap, or rest gap < minimum. */
export function shiftsConflict(inst, a, b) {
  if (a.id === b.id) return true;
  if (inst.rules.onePerDay && a.day === b.day) return true;
  if (overlaps(a.start, a.end, b.start, b.end)) return true;
  const gap = a.end <= b.start ? b.start - a.end : a.start - b.end;
  return gap < inst.rules.minRestBetweenShiftsMin;
}

export function buildModel(inst) {
  const { shifts, demands, employees, rules } = inst;
  const legal = []; // [e, d]
  const legalByEmp = employees.map(() => new Set()); // shift ids where e can work some demand
  for (const e of employees) {
    for (const d of demands) {
      if (!e.roles.includes(d.role)) continue;
      if (staticBlock(inst, e, shifts[d.shift])) continue;
      legal.push([e.id, d.id]);
      legalByEmp[e.id].add(d.shift);
    }
  }
  const conflicts = [];
  for (let i = 0; i < shifts.length; i++) for (let j = i + 1; j < shifts.length; j++) if (shiftsConflict(inst, shifts[i], shifts[j])) conflicts.push([i, j]);

  // Weekly-rest windows: a 36 h window starting at 0 or at any shift end, fully inside the week.
  const starts = [...new Set([0, ...shifts.map((s) => s.end)])].filter((t) => t + rules.weeklyRestMin <= inst.horizon).sort((a, b) => a - b);
  const windows = starts.map((t) => ({ start: t, shifts: shifts.filter((s) => overlaps(s.start, s.end, t, t + rules.weeklyRestMin)).map((s) => s.id) }));

  const weekend = shifts.filter((s) => isWeekend(s, rules)).map((s) => s.id);
  const closing = shifts.filter((s) => s.kind === 'closing').map((s) => s.id);
  const coef = employees.map((e) => Math.round(100 / e.fte)); // FTE normalization, x100 for integers
  const eligibleWeekend = employees.filter((e) => weekend.some((s) => legalByEmp[e.id].has(s))).map((e) => e.id);
  const eligibleClosing = employees.filter((e) => closing.some((s) => legalByEmp[e.id].has(s))).map((e) => e.id);
  // Preferred pairs only count when the employee could legally work that shift.
  const preferPairs = [];
  const avoidPairs = [];
  for (const e of employees) {
    for (const s of e.prefer) if (legalByEmp[e.id].has(s)) preferPairs.push([e.id, s]);
    for (const s of e.avoid) if (legalByEmp[e.id].has(s)) avoidPairs.push([e.id, s]);
  }
  return {
    nEmp: employees.length,
    shifts: shifts.map((s) => ({ id: s.id, start: s.start, end: s.end, dur: s.end - s.start, day: s.day })),
    demands: demands.map((d) => ({ id: d.id, shift: d.shift, role: d.role, count: d.count, weight: d.role === 'lead' ? WEIGHTS.unfilledLead : WEIGHTS.unfilled })),
    maxWeekMin: employees.map((e) => e.maxWeekMin),
    legal, conflicts, windows, weekend, closing, coef, eligibleWeekend, eligibleClosing,
    histWeekend: inst.history.map((h) => h.weekend), histClosing: inst.history.map((h) => h.closing),
    preferPairs, avoidPairs, weights: WEIGHTS,
  };
}

// Objective weights (integers; objective = minimize). Fairness spread is measured in 1/100 of an FTE-normalized shift.
export const WEIGHTS = { unfilled: 100000, unfilledLead: 150000, fairWeekend: 30, fairClosing: 30, avoid: 500, preferMissed: 200 };
