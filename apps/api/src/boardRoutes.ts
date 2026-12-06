// Week board API (E04, behind the session). GET assembles the engine input from the saved setup and the submitted
// availability; PUT is the validator gate (AD-4): nothing is stored unless it passes `engine/validate`, except adults'
// hard-rule breaks the manager acknowledged, which are stored as flagged overrides (INV-9). Minors' rules and
// structural errors are never overridable.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { Assignment, WeekInput, type ScheduleWeek } from '@shift-scheduler/shared';
import { toInstance, validate, type Instance, type Violation } from '@shift-scheduler/engine';
import { ApiError, issuesOf, parseBody } from './errors.ts';
import type { Override, Repo } from './repo.ts';
import { ruleSetFor } from './setupRoutes.ts';

const isSunday = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
const week = (req: Request) => { const w = String(req.params.weekStart); if (!isSunday(w)) throw new ApiError(400, 'BAD_WEEK'); return w; };
const akey = (a: { shift: string; role: string; employeeId: string }) => `${a.shift}|${a.role}|${a.employeeId}`;

/** Adults' rules a manager may knowingly break. Everything else (structure, minors) is never overridable. */
export const OVERRIDABLE = new Set(['UNAVAILABLE', 'REST', 'SAME_DAY', 'DAY_MAX', 'EVE_OF_REST_MAX', 'HOURS_CAP', 'WEEKLY_REST', 'REST_DAY_NO_PERMIT']);

const Body = z.object({ assignments: z.array(Assignment.omit({ explanation: true })), acknowledge: z.array(z.string()).optional() }).strict();

export interface Found { code: string; rule?: string; employeeId?: string; shifts: string[]; overridable: boolean }

/** Violations of a set of assignments, each tied to the people and shifts involved. */
export function findViolations(inst: Instance, assignments: z.infer<typeof Body>['assignments']): Found[] {
  const eIdx = new Map(inst.employees.map((e) => [e.key, e.id]));
  const sIdx = new Map(inst.shifts.map((s) => [`${s.day}:${s.templateId}`, s.id]));
  const out: Found[] = [];
  const engine: { e: number; s: number; role: string }[] = [];
  for (const a of assignments) {
    const e = eIdx.get(a.employeeId), s = sIdx.get(a.shift);
    if (e === undefined || s === undefined) { out.push({ code: 'BAD_REF', employeeId: a.employeeId, shifts: [a.shift], overridable: false }); continue; }
    engine.push({ e, s, role: a.role });
  }
  const keyOf = (s: number) => { const x = inst.shifts[s]!; return `${x.day}:${x.templateId}`; };
  for (const v of validate(inst, engine) as Violation[]) {
    const e = typeof v.e === 'number' ? inst.employees[v.e] : undefined;
    const ss = (Array.isArray(v.s) ? v.s : typeof v.s === 'number' ? [v.s] : typeof v.day === 'number' ? inst.shifts.filter((x) => x.day === v.day).map((x) => x.id) : []) as number[];
    const minor = (e !== undefined && e.age < 18) || String(v.rule ?? '').startsWith('Y') || v.code.startsWith('MINOR_');
    out.push({ code: v.code, ...(v.rule ? { rule: v.rule } : {}), ...(e ? { employeeId: e.key } : {}), shifts: ss.map(keyOf), overridable: OVERRIDABLE.has(v.code) && !minor });
  }
  return out;
}

export function boardRouter(repo: Repo, bidOf: (req: Request) => string, now: () => Date): Router {
  const r = Router();

  const input = async (bid: string, weekStart: string, assignments: ScheduleWeek['assignments']) => {
    const [business, employees, templates, toggles, availability] = await Promise.all([
      repo.getBusiness(bid), repo.employees.list(bid), repo.templates.list(bid), repo.getRuleToggles(bid), repo.availability.list(bid, weekStart),
    ]);
    const w: ScheduleWeek = {
      businessId: bid, weekStart, status: assignments.length ? 'draft' : 'collecting',
      locks: assignments.filter((a) => a.locked).map((a) => ({ shift: a.shift, role: a.role, employeeId: a.employeeId })), assignments,
    };
    // Parsed without assignments: a reference to something that is not in the setup is a violation (BAD_REF), not an incomplete setup.
    const parsed = WeekInput.safeParse({ business, ruleSet: ruleSetFor(toggles), employees, templates, week: { ...w, locks: [], assignments: [] }, availability, history: [] });
    if (!parsed.success) throw new ApiError(409, 'SETUP_INCOMPLETE', { issues: issuesOf(parsed.error).slice(0, 5) });
    return { ...parsed.data, week: w };
  };

  r.get('/weeks/:weekStart/board', async (req, res) => {
    const weekStart = week(req), bid = bidOf(req);
    const stored = await repo.weeks.get(bid, weekStart);
    res.json({ input: await input(bid, weekStart, stored?.assignments ?? []), overrides: stored?.overrides ?? [], savedAt: stored?.updatedAt ?? null });
  });

  r.put('/weeks/:weekStart/board', async (req, res) => {
    const weekStart = week(req), bid = bidOf(req);
    const body = parseBody(Body, req.body);
    const assignments = body.assignments.map((a) => ({ ...a }));
    const inp = await input(bid, weekStart, assignments);
    const inst = toInstance(inp);
    const found = findViolations(inst, assignments);
    const ack = new Set(body.acknowledge ?? []);
    const flagged = new Map<string, Set<string>>();
    const refused: Found[] = [];
    for (const f of found) {
      const involved = assignments.filter((a) => a.employeeId === f.employeeId && (f.shifts.length === 0 || f.shifts.includes(a.shift)));
      const acked = involved.filter((a) => ack.has(akey(a)));
      if (f.overridable && acked.length > 0) { for (const a of acked) flagged.set(akey(a), (flagged.get(akey(a)) ?? new Set()).add(f.code)); }
      else refused.push(f);
    }
    if (refused.length) {
      if (refused.every((f) => f.overridable)) throw new ApiError(409, 'NEEDS_OVERRIDE', { violations: refused });
      throw new ApiError(422, 'VIOLATES_RULES', { violations: refused.filter((f) => !f.overridable) });
    }
    const overrides: Override[] = [...flagged].map(([k, codes]) => { const [shift = '', role = '', employeeId = ''] = k.split('|'); return { shift, role, employeeId, codes: [...codes] }; });
    const updatedAt = now().toISOString();
    await repo.weeks.put(bid, { weekStart, status: 'draft', assignments, overrides, updatedAt });
    res.json({ overrides, savedAt: updatedAt });
  });
  return r;
}
