// Week board API (E04, behind the session). GET assembles the engine input from the saved setup and the submitted
// availability; PUT is the validator gate (AD-4): nothing is stored unless it passes `engine/validate`, except adults'
// hard-rule breaks the manager acknowledged, which are stored as flagged overrides (INV-9). Minors' rules and
// structural errors are never overridable.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { Assignment, WeekInput, type ScheduleWeek } from '@shift-scheduler/shared';
import { addedViolations, findViolations, neverKept, toInstance, type Found } from '@shift-scheduler/engine';
import { ApiError, issuesOf, parseBody } from './errors.ts';
import type { Override, Repo } from './repo.ts';
import { ruleSetFor } from './setupRoutes.ts';

const isSunday = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
export const week = (req: Request) => { const w = String(req.params.weekStart); if (!isSunday(w)) throw new ApiError(400, 'BAD_WEEK'); return w; };
export const akey = (a: { shift: string; role: string; employeeId: string }) => `${a.shift}|${a.role}|${a.employeeId}`;

export async function assembleInput(repo: Repo, bid: string, weekStart: string, assignments: ScheduleWeek['assignments']) {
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
}

/**
 * Stored placements that still refer to something in the setup. Deleting (or deactivating) an employee, or deleting a shift type or role, leaves the weeks that
 * used it with references nothing can repair (the person has no name, the shift no card), and the gate would then refuse
 * every save. They are dropped on read, so the slot shows as open; the stored week is cleaned by the next save.
 */
export async function livePlacements<T extends { shift: string; role: string; employeeId: string }>(repo: Repo, bid: string, list: T[]): Promise<T[]> {
  const [business, employees, templates] = await Promise.all([repo.getBusiness(bid), repo.employees.list(bid), repo.templates.list(bid)]);
  const roles = new Set(business?.roles.map((r) => r.id));
  const people = new Set(employees.filter((e) => e.active).map((e) => e.id));
  const shifts = new Set(templates.flatMap((t) => t.days.map((d) => `${d}:${t.id}`)));
  return list.filter((a) => people.has(a.employeeId) && shifts.has(a.shift) && roles.has(a.role));
}

/**
 * The one rule for what may be saved or published (AD-4, INV-9): adults' hard-rule breaks only when acknowledged.
 * A save also passes `stored`, the violations the saved week has today: a change in setup can break a week that was valid,
 * and it must stay possible to edit it (and repair it step by step). So a save may keep or reduce those, never add or
 * enlarge one; minors' rules get no such allowance. Publishing passes nothing, so everything must be resolved first.
 */
export function gate(found: Found[], assignments: { shift: string; role: string; employeeId: string }[], ack: Set<string>, stored: Found[] = []) {
  const added = new Set(addedViolations(stored, found));
  const flagged = new Map<string, Set<string>>();
  const refused: Found[] = [];
  for (const f of found) {
    const involved = assignments.filter((a) => a.employeeId === f.employeeId && (f.shifts.length === 0 || f.shifts.includes(a.shift)));
    const acked = involved.filter((a) => ack.has(akey(a)));
    if (f.overridable && acked.length > 0) { for (const a of acked) flagged.set(akey(a), (flagged.get(akey(a)) ?? new Set()).add(f.code)); }
    else if (added.has(f) || neverKept(f)) refused.push(f);
  }
  if (refused.length) {
    if (refused.every((f) => f.overridable)) throw new ApiError(409, 'NEEDS_OVERRIDE', { violations: refused });
    throw new ApiError(422, 'VIOLATES_RULES', { violations: refused.filter((f) => !f.overridable) });
  }
  return { flagged };
}

const Body = z.object({ assignments: z.array(Assignment.omit({ explanation: true })), acknowledge: z.array(z.string()).optional() }).strict();

export function boardRouter(repo: Repo, bidOf: (req: Request) => string, now: () => Date): Router {
  const r = Router();

  const input = (bid: string, weekStart: string, assignments: ScheduleWeek['assignments']) => assembleInput(repo, bid, weekStart, assignments);

  r.get('/weeks/:weekStart/board', async (req, res) => {
    const weekStart = week(req), bid = bidOf(req);
    const stored = await repo.weeks.get(bid, weekStart);
    res.json({ input: await input(bid, weekStart, await livePlacements(repo, bid, stored?.assignments ?? [])), overrides: await livePlacements(repo, bid, stored?.overrides ?? []), savedAt: stored?.updatedAt ?? null });
  });

  r.put('/weeks/:weekStart/board', async (req, res) => {
    const weekStart = week(req), bid = bidOf(req);
    const body = parseBody(Body, req.body);
    const assignments = body.assignments.map((a) => ({ ...a }));
    const inp = await input(bid, weekStart, assignments);
    const inst = toInstance(inp);
    const found = findViolations(inst, assignments);
    const ack = new Set(body.acknowledge ?? []);
    const current = await livePlacements(repo, bid, (await repo.weeks.get(bid, weekStart))?.assignments ?? []);
    const { flagged } = gate(found, assignments, ack, findViolations(inst, current));
    const overrides: Override[] = [...flagged].map(([k, codes]) => { const [shift = '', role = '', employeeId = ''] = k.split('|'); return { shift, role, employeeId, codes: [...codes] }; });
    const updatedAt = now().toISOString();
    await repo.weeks.put(bid, { weekStart, status: 'draft', assignments, overrides, updatedAt });
    res.json({ overrides, savedAt: updatedAt });
  });
  return r;
}
