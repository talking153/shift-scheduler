// toInstance: stored week data (packages/shared schemas) -> the engine's numeric instance.
// Every legal value comes from the rule set (AD-6); nothing legal is hard-coded here. Times become minute
// offsets from Sunday 00:00 business-local (AD-11). The instance shape is the spike's, so the spike's
// solvers and tests port one to one.
import { ageOn, type Rule, type RuleSet, type WeekInput } from '@shift-scheduler/shared';
import { DAY, HORIZON, nightfallLocalMinutes, overlaps, sunsetLocalMinutes } from './time';

export interface Rules {
  minRestBetweenShiftsMin: number; // A1 adults, Y10 minors (the larger applies to all shift pairs)
  weeklyRestMin: number; // A2, Y7
  adultMaxDayMin: number; // A6
  adultMaxWeekMin: number; // A9 + A7, capped by A11
  adultEveOfRestMaxMin: number; // A4
  minorMaxDayMin: number; // Y2
  minorMaxWeekMin: number; // Y2
  minorDayBeforeRestMaxMin: number; // Y3
  minorNight: { under16: NightRule; compulsory: NightRule; age16to18: NightRule }; // Y4, Y12, Y5
  onePerDay: boolean;
  weekendFriFromMin: number;
  shabbatWindow: { start: number; end: number };
}
export interface NightRule { rule: string; from: number; to: number }

export interface Shift { id: number; day: number; templateId: string; start: number; end: number; requiresLead: boolean; closing: boolean }
export interface Demand { id: number; shift: number; role: string; count: number; lead: boolean }
export interface Employee {
  id: number; key: string; name: string; roles: string[]; fte: number; age: number; compulsoryEducation: boolean;
  maxWeekMin: number; maxWeekRule: string; unavailable: [number, number][]; prefer: number[]; avoid: number[];
}
/** Per employee, summed over the prior weeks of the rolling 4-week window (OKR-3 fairness ledger). */
export interface LedgerHistory { weekend: number; closing: number; weekendOwed: number; closingOwed: number; weekendWeeks: number; closingWeeks: number }
export interface Instance {
  id: string; weekStart: string; horizon: number; rules: Rules; roles: string[]; leadRole: string;
  business: { operatesOnWeeklyRestDay: boolean };
  warnings: { code: string; rule: string }[];
  shifts: Shift[]; demands: Demand[]; employees: Employee[];
  history: LedgerHistory[];
  /** Prior ledger weeks inside the rolling window (0-3). */
  ledgerWeeks: number;
  locks: { e: number; s: number; role: string }[];
}

const hm = (t: string | number | boolean | undefined): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t));
  if (!m) throw new Error(`bad time ${String(t)}`);
  return Number(m[1]) * 60 + Number(m[2]);
};

/** Rule values in minutes, from the rule set. A disabled adult rule stops limiting (minors' rules can't be disabled). */
export function rulesFrom(ruleSet: RuleSet, weekStart: string, business: WeekInput['business']): Rules {
  const byId = new Map<string, Rule>(ruleSet.rules.map((r) => [r.id, r]));
  const p = (id: string, key: string): number | undefined => {
    const r = byId.get(id);
    if (!r) throw new Error(`rule set ${ruleSet.id} has no rule ${id}`);
    if (!r.enabled) return undefined;
    const v = r.params[key];
    if (typeof v !== 'number') throw new Error(`rule ${id}.${key} is not a number`);
    return v;
  };
  const H = 60;
  const OFF = Number.POSITIVE_INFINITY;
  const night = (id: string): NightRule => {
    const r = byId.get(id)!;
    return { rule: id, from: hm(r.params.nightFrom), to: hm(r.params.nightTo) };
  };
  const a9 = p('A9', 'normalWeekH');
  const a7 = p('A7', 'maxOvertimeWeekH') ?? 0;
  const a11 = p('A11', 'nightWorkerWeekCapH');
  const adultWeekH = Math.min(a9 === undefined ? OFF : a9 + a7, a11 ?? OFF);
  // Shabbat window for this dated week at the business location (Friday sunset -> Saturday nightfall).
  const base = Date.parse(`${weekStart}T00:00:00Z`);
  const fri = new Date(base + 5 * 864e5);
  const sat = new Date(base + 6 * 864e5);
  const loc = { ...business.location, tz: business.tz };
  return {
    minRestBetweenShiftsMin: Math.max(p('A1', 'minRestBetweenDaysH') ?? 0, p('Y10', 'minRestBetweenDaysH')!) * H,
    weeklyRestMin: Math.max(p('A2', 'weeklyRestH') ?? 0, p('Y7', 'weeklyRestH')!) * H,
    adultMaxDayMin: (p('A6', 'maxDayH') ?? OFF) * H,
    adultMaxWeekMin: adultWeekH * H,
    adultEveOfRestMaxMin: (p('A4', 'eveMaxH') ?? OFF) * H,
    minorMaxDayMin: p('Y2', 'maxDayH')! * H,
    minorMaxWeekMin: p('Y2', 'maxWeekH')! * H,
    minorDayBeforeRestMaxMin: p('Y3', 'eveMaxH')! * H,
    minorNight: { under16: night('Y4'), compulsory: night('Y12'), age16to18: night('Y5') },
    onePerDay: business.settings.onePerDay,
    weekendFriFromMin: business.settings.weekendFromFriMin,
    shabbatWindow: {
      start: 5 * DAY + sunsetLocalMinutes(fri, loc, business.solar),
      end: 6 * DAY + nightfallLocalMinutes(sat, loc, business.solar),
    },
  };
}

/** The minors' night rule that applies to this employee (Y4 under 16; 16-18: Y12 with the flag, else Y5). */
export function nightRuleFor(rules: Rules, e: { age: number; compulsoryEducation: boolean }): NightRule {
  if (e.age < 16) return rules.minorNight.under16;
  return e.compulsoryEducation ? rules.minorNight.compulsory : rules.minorNight.age16to18;
}

export function toInstance(input: WeekInput): Instance {
  const { business, ruleSet, week } = input;
  const rules = rulesFrom(ruleSet, week.weekStart, business);
  const W = rules.shabbatWindow;

  // Shifts: day by day, templates in their stored order. A business closed on the weekly rest day has no shifts in it.
  const shifts: Shift[] = [];
  for (let day = 0; day < 7; day++) {
    for (const t of input.templates) {
      if (!t.days.includes(day)) continue;
      const start = day * DAY + t.start;
      const end = day * DAY + t.end;
      if (!business.operatesOnWeeklyRestDay && overlaps(start, end, W.start, W.end)) continue;
      shifts.push({ id: shifts.length, day, templateId: t.id, start, end, requiresLead: t.requiresLead, closing: t.closing });
    }
  }
  const shiftIndex = new Map(shifts.map((s) => [`${s.day}:${s.templateId}`, s.id]));
  const tplById = new Map(input.templates.map((t) => [t.id, t]));
  const demands: Demand[] = [];
  for (const s of shifts) {
    const t = tplById.get(s.templateId)!;
    const need: [string, number][] = [...(s.requiresLead ? [[business.leadRole, 1] as [string, number]] : []), ...Object.entries(t.staffing)];
    for (const [role, count] of need) if (count > 0) demands.push({ id: demands.length, shift: s.id, role, count, lead: role === business.leadRole });
  }

  const people = input.employees.filter((e) => e.active);
  const avail = new Map(input.availability.map((a) => [a.employeeId, a]));
  const toShifts = (keys: string[]) => keys.map((k) => shiftIndex.get(k)).filter((x): x is number => x !== undefined);
  const employees: Employee[] = people.map((e, i) => {
    const age = ageOn(e.birthDate, week.weekStart);
    const minor = age < 18;
    const legalCap = minor ? rules.minorMaxWeekMin : rules.adultMaxWeekMin;
    const contract = e.maxWeekH === undefined ? Number.POSITIVE_INFINITY : Math.round(e.maxWeekH * 60);
    const a = avail.get(e.id);
    return {
      id: i, key: e.id, name: e.name, roles: e.roles, fte: e.fte, age, compulsoryEducation: e.compulsoryEducation,
      maxWeekMin: Math.min(legalCap, contract),
      maxWeekRule: contract < legalCap ? 'CONTRACT' : minor ? 'Y2' : 'A9',
      unavailable: (a?.unavailable ?? []).map((u) => [u.day * DAY + u.start, u.day * DAY + u.end] as [number, number]),
      prefer: toShifts(a?.prefer ?? []),
      avoid: toShifts(a?.avoid ?? []),
    };
  });
  const empIndex = new Map(employees.map((e) => [e.key, e.id]));

  // Fairness ledger (OKR-3): sum the previous 3 weeks, so the solver balances the rolling 4-week totals.
  const from = Date.parse(`${week.weekStart}T00:00:00Z`) - 21 * 864e5;
  const to = Date.parse(`${week.weekStart}T00:00:00Z`);
  const history: LedgerHistory[] = employees.map(() => ({ weekend: 0, closing: 0, weekendOwed: 0, closingOwed: 0, weekendWeeks: 0, closingWeeks: 0 }));
  const ledgerStarts = new Set<string>();
  for (const h of input.history) {
    const t = Date.parse(`${h.weekStart}T00:00:00Z`);
    const i = empIndex.get(h.employeeId);
    if (i === undefined || t < from || t >= to) continue;
    ledgerStarts.add(h.weekStart);
    const x = history[i]!;
    const wOwed = h.weekendOwed ?? h.weekend, cOwed = h.closingOwed ?? h.closing; // older entries: assume fair
    x.weekend += h.weekend; x.closing += h.closing; x.weekendOwed += wOwed; x.closingOwed += cOwed;
    if (h.weekendEligible ?? (h.weekend > 0 || wOwed > 0)) x.weekendWeeks++;
    if (h.closingEligible ?? (h.closing > 0 || cOwed > 0)) x.closingWeeks++;
  }

  const locks = week.locks.flatMap((l) => {
    const e = empIndex.get(l.employeeId);
    const s = shiftIndex.get(l.shift);
    return e === undefined || s === undefined ? [] : [{ e, s, role: l.role }];
  });

  return {
    id: `${business.id}:${week.weekStart}`, weekStart: week.weekStart, horizon: HORIZON, rules,
    roles: business.roles.map((r) => r.id), leadRole: business.leadRole,
    business: { operatesOnWeeklyRestDay: business.operatesOnWeeklyRestDay },
    warnings: business.operatesOnWeeklyRestDay ? [{ code: 'OPERATES_ON_WEEKLY_REST_DAY', rule: 'A2P' }] : [],
    shifts, demands, employees, history, ledgerWeeks: ledgerStarts.size, locks,
  };
}
