// Constraint links (E03, AD-9, INV-5). Manager routes (behind the session) issue and manage links; employee routes
// resolve a token and take no cookie: the businessId, employee and week all come from the token.
import { createHash, createHmac } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { Availability, Interval, ShiftKey, type Business, type Employee, type RuleSet, type ScheduleWeek, type ShiftTemplate } from '@shift-scheduler/shared';
import { staticBlock, toInstance } from '@shift-scheduler/engine';
import { ApiError, issuesOf, parseBody } from './errors.ts';
import { ruleSetFor } from './setupRoutes.ts';
import type { LinkRecord, Repo } from './repo.ts';

export type Clock = () => Date;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000));
const isSunday = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).getUTCDay() === 0;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
/**
 * A link token is derived, not random: HMAC(server secret, business | employee | week | generation). Only its hash is
 * stored, yet the manager can show the same link again (stable share link); "reset" bumps the generation (a new link,
 * the old one dies). With a different secret the derived token no longer matches the stored hash: `tokenOf` says null.
 */
const deriveToken = (secret: string, bid: string, employeeId: string, weekStart: string, gen: number) =>
  createHmac('sha256', secret).update(`link\u0000${bid}\u0000${employeeId}\u0000${weekStart}\u0000${gen}`).digest('base64url');

/** `expired` is derived: the week has ended (AD-9: no job). Once a version is published, availability is read-only. */
export function effectiveState(l: Pick<LinkRecord, 'state' | 'weekStart'>, now: Date, published = false): 'accepting' | 'readonly' | 'expired' | 'revoked' {
  if (l.state === 'revoked') return 'revoked';
  if (iso(now) > addDays(l.weekStart, 6)) return 'expired';
  return published && l.state === 'accepting' ? 'readonly' : l.state;
}

const week = (req: Request) => {
  const w = String(req.params.weekStart);
  if (!isSunday(w)) throw new ApiError(400, 'BAD_WEEK');
  return w;
};

/** Mounted after the session middleware. */
export function managerLinkRouter(repo: Repo, bidOf: (req: Request) => string, now: Clock, secret: string): Router {
  const r = Router();
  const tokenOf = (bid: string, l: { employeeId: string; weekStart: string; gen: number; tokenHash: string }) => {
    const token = deriveToken(secret, bid, l.employeeId, l.weekStart, l.gen);
    return hashToken(token) === l.tokenHash ? token : null;
  };
  const Issue = z.object({ employeeId: z.string().min(1).optional() }).strict();

  /** Idempotent: employees that already have a current link get the same link back (never rotated, never reopened). */
  const issueFor = async (req: Request, targets: Employee[], rotate: boolean) => {
    const weekStart = week(req);
    const bid = bidOf(req);
    const links: { employeeId: string; token: string | null }[] = [];
    for (const e of targets) {
      const rec = await repo.links.issue(bid, e.id, weekStart, (gen) => hashToken(deriveToken(secret, bid, e.id, weekStart, gen)), rotate);
      links.push({ employeeId: e.id, token: tokenOf(bid, rec) });
    }
    return links;
  };

  r.post('/weeks/:weekStart/links', async (req, res) => {
    week(req);
    const { employeeId } = parseBody(Issue, req.body);
    const all = await repo.employees.list(bidOf(req));
    const targets: Employee[] = employeeId ? all.filter((e) => e.id === employeeId) : all.filter((e) => e.active);
    if (employeeId && targets.length === 0) throw new ApiError(404, 'NOT_FOUND');
    res.status(201).json({ links: await issueFor(req, targets, false) });
  });

  /** The explicit "reset link": the old link stops working at once and a new one is returned. */
  r.post('/weeks/:weekStart/links/:employeeId/reset', async (req, res) => {
    week(req);
    const e = await repo.employees.get(bidOf(req), String(req.params.employeeId));
    if (!e) throw new ApiError(404, 'NOT_FOUND');
    res.status(201).json({ links: await issueFor(req, [e], true) });
  });

  r.get('/weeks/:weekStart/links', async (req, res) => {
    const weekStart = week(req);
    const bid = bidOf(req);
    const [links, submitted, pub] = await Promise.all([repo.links.list(bid, weekStart), repo.availability.list(bid, weekStart), repo.published.current(bid, weekStart)]);
    const done = new Set(submitted.map((a) => a.employeeId));
    res.json({ links: links.map((l) => ({ employeeId: l.employeeId, state: effectiveState(l, now(), !!pub), submitted: done.has(l.employeeId), token: tokenOf(bid, l) })) });
  });

  r.delete('/weeks/:weekStart/links/:employeeId', async (req, res) => {
    if (!(await repo.links.revoke(bidOf(req), String(req.params.employeeId), week(req)))) throw new ApiError(404, 'NOT_FOUND');
    res.status(204).end();
  });

  r.post('/weeks/:weekStart/links/close', async (req, res) => {
    res.json({ closed: await repo.links.closeWeek(bidOf(req), week(req)) });
  });

  r.get('/weeks/:weekStart/availability', async (req, res) => {
    res.json({ availability: await repo.availability.list(bidOf(req), week(req)) });
  });
  return r;
}

/**
 * Shifts this employee can never legally work (minor rules, rest-day window, day caps), by shift key, each with the
 * rule id that blocks it. Availability is left out on purpose: "can't" is the employee's own choice, not the law's.
 */
export type BlockedShift = { code: string; rule: string; params: Record<string, unknown> };
export function blockedShifts(business: Business, ruleSet: RuleSet, templates: ShiftTemplate[], employees: Employee[], employee: Employee, weekStart: string): Record<string, BlockedShift> {
  const out: Record<string, BlockedShift> = {};
  const blk = (code: string, rule: string): BlockedShift => ({ code, rule, params: ruleSet.rules.find((r) => r.id === rule)?.params ?? {} });
  if (templates.length === 0) return out;
  const week: ScheduleWeek = { businessId: business.id, weekStart, status: 'collecting', locks: [], assignments: [] };
  const inst = toInstance({ business, ruleSet, employees: employees.some((e) => e.id === employee.id) ? employees.map((e) => (e.id === employee.id ? { ...e, active: true } : e)) : [{ ...employee, active: true }, ...employees], templates, week, availability: [], history: [] });
  const emp = inst.employees.find((e) => e.key === employee.id);
  if (!emp) return out;
  const present = new Set<string>();
  for (const s of inst.shifts) {
    present.add(`${s.day}:${s.templateId}`);
    const b = staticBlock(inst, emp, s);
    if (b && b.code !== 'UNAVAILABLE' && b.rule && b.rule !== 'CONTRACT') out[`${s.day}:${s.templateId}`] = blk(b.code, b.rule);
  }
  // A business closed on the weekly rest day has no shift there at all: say why, by who is asking.
  for (const t of templates) for (const d of t.days) {
    const k = `${d}:${t.id}`;
    if (!present.has(k)) out[k] = emp.age < 18 ? blk('MINOR_WEEKLY_REST', 'Y7') : blk('REST_DAY_NO_PERMIT', 'A2P');
  }
  return out;
}

const Submission = z.object({ unavailable: z.array(Interval), prefer: z.array(ShiftKey), avoid: z.array(ShiftKey), note: z.string().max(280).optional() }).strict();

/** No session: the token is the capability. Unknown and revoked tokens get the same answer. */
export function employeeLinkRouter(repo: Repo, now: Clock): Router {
  const r = Router();
  const resolve = async (req: Request) => {
    const link = await repo.links.resolve(hashToken(String(req.params.token)));
    if (!link || !(await repo.sandboxes.isActive(link.businessId, now()))) throw new ApiError(404, 'LINK_INVALID'); // an expired sandbox's links die with it
    const state = effectiveState(link, now(), !!(await repo.published.current(link.businessId, link.weekStart)));
    if (state === 'revoked') throw new ApiError(404, 'LINK_INVALID');
    const [employee, business] = await Promise.all([repo.employees.get(link.businessId, link.employeeId), repo.getBusiness(link.businessId)]);
    if (!employee || !business) throw new ApiError(404, 'LINK_INVALID');
    return { link, state, employee, business };
  };

  r.get('/link/:token', async (req, res) => {
    const { link, state, employee, business } = await resolve(req);
    const [templates, availability, toggles, employees] = await Promise.all([
      repo.templates.list(link.businessId), repo.availability.get(link.businessId, link.employeeId, link.weekStart),
      repo.getRuleToggles(link.businessId), repo.employees.list(link.businessId),
    ]);
    res.json({
      state, weekStart: link.weekStart, employee: { name: employee.name }, business: { name: business.name },
      templates: templates.map((t: ShiftTemplate) => ({ id: t.id, label: t.label, days: t.days, start: t.start, end: t.end })),
      availability, published: await repo.published.current(link.businessId, link.weekStart).then((c) => (c ? { n: c.n } : null)),
      blocked: blockedShifts(business, ruleSetFor(toggles), templates, employees, employee, link.weekStart),
    });
  });

  /** The employee's own shifts from the current published version only (AD-10, INV-10); never colleagues, never the draft. */
  r.get('/link/:token/shifts', async (req, res) => {
    const { link, state, employee, business } = await resolve(req);
    if (state === 'expired') throw new ApiError(409, 'LINK_CLOSED', { state });
    const [cur, templates] = await Promise.all([repo.published.current(link.businessId, link.weekStart), repo.templates.list(link.businessId)]);
    const byId = new Map(templates.map((t: ShiftTemplate) => [t.id, t]));
    const shifts = (cur?.assignments ?? []).filter((a) => a.employeeId === employee.id).flatMap((a) => {
      const [day, templateId] = a.shift.split(':');
      const t = byId.get(templateId ?? '');
      const role = business.roles.find((x) => x.id === a.role);
      return t ? [{ day: Number(day), start: t.start, end: t.end, label: t.label, role: { id: a.role, label: role?.label ?? { he: a.role, en: a.role } } }] : [];
    }).sort((x, y) => x.day - y.day || x.start - y.start);
    res.json({ state, weekStart: link.weekStart, version: cur ? { n: cur.n, publishedAt: cur.publishedAt } : null, shifts });
  });

  r.put('/link/:token/availability', async (req, res) => {
    const { link, state } = await resolve(req);
    if (state !== 'accepting') throw new ApiError(409, 'LINK_CLOSED', { state });
    const body = parseBody(Submission, req.body);
    const a = Availability.safeParse({ ...body, employeeId: link.employeeId, weekStart: link.weekStart });
    if (!a.success) throw new ApiError(400, 'INVALID_BODY', { issues: issuesOf(a.error) });
    const templates = await repo.templates.list(link.businessId);
    const known = (k: string) => { const [d, t = ''] = k.split(':'); return templates.some((x) => x.id === t && x.days.includes(Number(d))); };
    const bad = [...a.data.prefer, ...a.data.avoid].find((k) => !known(k));
    if (bad) throw new ApiError(400, 'INVALID_BODY', { issues: [{ path: 'prefer', message: 'unknown shift' }] });
    await repo.availability.put(link.businessId, a.data); // writes only this employee's own record for this week
    res.json(a.data);
  });
  return r;
}
