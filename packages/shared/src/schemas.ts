// Domain schemas (E01 story 1.2). Storage follows AD-11: dates are business-local `YYYY-MM-DD`, times are
// minutes after local midnight (an end may pass 1440 for a shift that crosses midnight). The engine converts
// these to week-relative minute offsets; nothing here knows about solvers.
import { z } from 'zod';

const DAY_MIN = 24 * 60;
export const Id = z.string().min(1).max(64);
export const IsoDate = z.iso.date();
export const Weekday = z.number().int().min(0).max(6); // 0 = Sunday (the Israeli week starts on Sunday)
export const Localized = z.object({ he: z.string().min(1), en: z.string().min(1) });

// ---------- Labor rule set (AD-6, INV-6: cited data) ----------
export const Confidence = z.enum(['verified', 'single-source', 'unverified', 'disputed']);
export const RuleSource = z.object({ url: z.url(), type: z.enum(['official', 'community']), label: Localized });
export const Rule = z.object({
  id: z.string().regex(/^[A-Z][A-Z0-9]*$/),
  kind: z.enum(['hard', 'warning']),
  applies: z.enum(['adult', 'minor', 'business']),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  enabled: z.boolean(),
  confidence: Confidence,
  sources: z.array(z.string().min(1)).min(1),
  lawRef: z.string().optional(), // research note only; never rendered (MASTER 8a)
  note: z.string().optional(),
}).strict();
export const RuleSet = z.object({
  $comment: z.string().optional(),
  id: z.string().min(1),
  sources: z.record(z.string(), RuleSource),
  rules: z.array(Rule).min(1),
}).strict().superRefine((rs, ctx) => {
  const seen = new Set<string>();
  rs.rules.forEach((r, i) => {
    if (seen.has(r.id)) ctx.addIssue({ code: 'custom', path: ['rules', i, 'id'], message: `duplicate rule id ${r.id}` });
    seen.add(r.id);
    r.sources.forEach((s, j) => {
      if (!(s in rs.sources)) ctx.addIssue({ code: 'custom', path: ['rules', i, 'sources', j], message: `${r.id} cites unknown source ${s}` });
    });
    // AD-6: minors' rules can't be switched off.
    if (r.applies === 'minor' && !r.enabled) ctx.addIssue({ code: 'custom', path: ['rules', i, 'enabled'], message: `${r.id} protects minors and can't be disabled` });
  });
});

// ---------- Business ----------
export const Business = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  tz: z.string().min(1), // IANA, e.g. Asia/Jerusalem
  location: z.object({ name: z.string().min(1), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }),
  // Shabbat window: Friday sunset -> Saturday nightfall (AD-11). Defaults per the spike (NOAA; tzeit 8.5 deg, Hebcal).
  solar: z.object({ sunsetZenithDeg: z.number().min(90).max(100), nightfallDepressionDeg: z.number().min(0).max(20) }),
  operatesOnWeeklyRestDay: z.boolean(), // A2P warning when true
  ruleSetId: z.string().min(1),
  roles: z.array(z.object({ id: Id, label: Localized })).min(1),
  leadRole: Id, // the role that counts as shift lead
  settings: z.object({
    onePerDay: z.boolean(), // at most one shift per start day
    weekendFromFriMin: z.number().int().min(0).max(DAY_MIN), // OKR-3: weekend = Fri from this time, or Sat
  }),
}).strict().superRefine((b, ctx) => {
  if (!b.roles.some((r) => r.id === b.leadRole)) ctx.addIssue({ code: 'custom', path: ['leadRole'], message: 'leadRole must be one of roles' });
});

// ---------- Employee ----------
export const Employee = z.object({
  id: Id,
  name: z.string().min(1).max(60),
  roles: z.array(Id).min(1),
  fte: z.number().gt(0).max(1), // FTE share; normalizes OKR-3 counts
  birthDate: IsoDate, // age is derived per week, never stored (a 17-year-old turns 18)
  compulsoryEducation: z.boolean(), // Y12 flag; matters only for ages 16-18
  maxWeekH: z.number().positive().max(72).optional(), // contract cap; the legal cap (A7+A9 / Y2) always applies too
  active: z.boolean(),
}).strict();

/** Whole years on `date` (both YYYY-MM-DD). */
export function ageOn(birthDate: string, date: string): number {
  const [by = 0, bm = 0, bd = 0] = birthDate.split('-').map(Number);
  const [y = 0, m = 0, d = 0] = date.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

// ---------- Shift templates and staffing ----------
const Minute = z.number().int().min(0);
export const ShiftTemplate = z.object({
  id: Id,
  label: Localized,
  days: z.array(Weekday).min(1),
  start: Minute.max(DAY_MIN - 1),
  end: Minute.max(2 * DAY_MIN), // may pass midnight
  requiresLead: z.boolean(),
  staffing: z.record(Id, z.number().int().min(0).max(20)), // role -> people, excluding the lead
  closing: z.boolean(), // counts toward OKR-3 closing balance
  breakMin: z.number().int().min(0).max(240).optional(), // display-only (E02): the solver does not schedule breaks
}).strict().superRefine((t, ctx) => {
  if (t.end <= t.start) ctx.addIssue({ code: 'custom', path: ['end'], message: 'end must be after start' });
  if (t.end - t.start > DAY_MIN) ctx.addIssue({ code: 'custom', path: ['end'], message: 'a shift is at most 24 h' });
  if (new Set(t.days).size !== t.days.length) ctx.addIssue({ code: 'custom', path: ['days'], message: 'duplicate day' });
});

/** A concrete shift in a week: template + weekday. */
export const ShiftKey = z.string().regex(/^[0-6]:[^:]+$/);
export const shiftKey = (day: number, templateId: string) => `${day}:${templateId}`;

// ---------- Availability (one submission per employee per week) ----------
export const Interval = z.object({ day: Weekday, start: Minute.max(DAY_MIN - 1), end: Minute.max(2 * DAY_MIN) })
  .refine((i) => i.end > i.start, { message: 'end must be after start', path: ['end'] });
export const Availability = z.object({
  employeeId: Id,
  weekStart: IsoDate,
  unavailable: z.array(Interval),
  prefer: z.array(ShiftKey),
  avoid: z.array(ShiftKey),
  note: z.string().max(280).optional(),
}).strict().superRefine((a, ctx) => {
  const both = a.prefer.filter((k) => a.avoid.includes(k));
  if (both.length) ctx.addIssue({ code: 'custom', path: ['avoid'], message: `both preferred and avoided: ${both.join(', ')}` });
});

// ---------- Locks, assignments, explanations ----------
export const Lock = z.object({ shift: ShiftKey, role: Id, employeeId: Id }).strict();
export const Explanation = z.object({ code: z.string().regex(/^[A-Z][A-Z0-9_]*$/), params: z.record(z.string(), z.unknown()) }).strict();
export const Assignment = z.object({ shift: ShiftKey, role: Id, employeeId: Id, locked: z.boolean(), explanation: Explanation.optional() }).strict();

// ---------- Fairness ledger (OKR-3, story 1.8) ----------
export const FairnessEntry = z.object({
  employeeId: Id,
  weekStart: IsoDate,
  weekend: z.number().int().min(0),
  closing: z.number().int().min(0),
  // Availability-aware fair share owed that week (OKR-3, the project owner 2026-12-05): FTE / (eligible FTE that week) x that week's
  // shifts if the employee was eligible that week, else 0. Missing (older data) = assume the week was fair (owed = worked).
  weekendOwed: z.number().min(0).optional(),
  closingOwed: z.number().min(0).optional(),
  weekendEligible: z.boolean().optional(),
  closingEligible: z.boolean().optional(),
}).strict();

// ---------- Week ----------
export const ScheduleWeek = z.object({
  businessId: Id,
  weekStart: IsoDate,
  status: z.enum(['collecting', 'draft', 'published']),
  locks: z.array(Lock),
  assignments: z.array(Assignment),
}).strict().superRefine((w, ctx) => {
  if (new Date(`${w.weekStart}T00:00:00Z`).getUTCDay() !== 0) ctx.addIssue({ code: 'custom', path: ['weekStart'], message: 'a week starts on Sunday' });
});

/** Everything the engine needs to solve one week, as stored data. */
export const WeekInput = z.object({
  business: Business,
  ruleSet: RuleSet,
  employees: z.array(Employee).min(1),
  templates: z.array(ShiftTemplate).min(1),
  week: ScheduleWeek,
  availability: z.array(Availability),
  history: z.array(FairnessEntry),
}).strict().superRefine((w, ctx) => {
  const roles = new Set(w.business.roles.map((r) => r.id));
  const emp = new Set(w.employees.map((e) => e.id));
  const tpl = new Set(w.templates.map((t) => t.id));
  if (w.ruleSet.id !== w.business.ruleSetId) ctx.addIssue({ code: 'custom', path: ['ruleSet', 'id'], message: 'rule set does not match business.ruleSetId' });
  if (emp.size !== w.employees.length) ctx.addIssue({ code: 'custom', path: ['employees'], message: 'duplicate employee id' });
  if (tpl.size !== w.templates.length) ctx.addIssue({ code: 'custom', path: ['templates'], message: 'duplicate template id' });
  w.employees.forEach((e, i) => e.roles.forEach((r) => { if (!roles.has(r)) ctx.addIssue({ code: 'custom', path: ['employees', i, 'roles'], message: `unknown role ${r}` }); }));
  w.templates.forEach((t, i) => Object.keys(t.staffing).forEach((r) => { if (!roles.has(r)) ctx.addIssue({ code: 'custom', path: ['templates', i, 'staffing'], message: `unknown role ${r}` }); }));
  const keyOk = (k: string) => { const [d, t = ''] = k.split(':'); return tpl.has(t) && w.templates.find((x) => x.id === t)!.days.includes(Number(d)); };
  w.availability.forEach((a, i) => {
    if (!emp.has(a.employeeId)) ctx.addIssue({ code: 'custom', path: ['availability', i, 'employeeId'], message: `unknown employee ${a.employeeId}` });
    if (a.weekStart !== w.week.weekStart) ctx.addIssue({ code: 'custom', path: ['availability', i, 'weekStart'], message: 'availability for another week' });
    [...a.prefer, ...a.avoid].forEach((k) => { if (!keyOk(k)) ctx.addIssue({ code: 'custom', path: ['availability', i], message: `no such shift ${k}` }); });
  });
  [...w.week.locks, ...w.week.assignments].forEach((x, i) => {
    if (!emp.has(x.employeeId) || !roles.has(x.role) || !keyOk(x.shift)) ctx.addIssue({ code: 'custom', path: ['week', i], message: `dangling reference in ${x.shift}/${x.role}/${x.employeeId}` });
  });
  w.history.forEach((h, i) => { if (!emp.has(h.employeeId)) ctx.addIssue({ code: 'custom', path: ['history', i], message: `unknown employee ${h.employeeId}` }); });
});

export type Rule = z.infer<typeof Rule>;
export type RuleSet = z.infer<typeof RuleSet>;
export type Business = z.infer<typeof Business>;
export type Employee = z.infer<typeof Employee>;
export type ShiftTemplate = z.infer<typeof ShiftTemplate>;
export type Availability = z.infer<typeof Availability>;
export type Lock = z.infer<typeof Lock>;
export type Assignment = z.infer<typeof Assignment>;
export type Explanation = z.infer<typeof Explanation>;
export type FairnessEntry = z.infer<typeof FairnessEntry>;
export type ScheduleWeek = z.infer<typeof ScheduleWeek>;
export type WeekInput = z.infer<typeof WeekInput>;
