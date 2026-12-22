// Setup routes (E02): business, roles, employees, shift templates and the rule set. Every handler works on the
// businessId from the session and goes through the repository (AD-8). Request bodies are validated by the shared zod
// schemas (AD-13); the stored shape is always valid for the engine's WeekInput.
import { randomBytes, randomUUID } from 'node:crypto';
import { Router, type Request, type RequestHandler } from 'express';
import {
  Business, BusinessPatch, NewBusiness, RoleBody, RuleToggle, blankBusiness, demoCafe, parseEmployee, parseTemplate, ruleSetIlV1,
  type RuleSet,
} from '@shift-scheduler/shared';
import { ApiError, issuesOf, parseBody } from './errors.ts';
import type { Repo, Scoped } from './repo.ts';
import { managerLinkRouter, type Clock } from './linkRoutes.ts';
import { boardRouter } from './boardRoutes.ts';
import { publishRouter } from './publishRoutes.ts';
import { readSession, setSession } from './session.ts';

const newId = (prefix: string) => `${prefix}-${randomBytes(4).toString('hex')}`;
/** The Sunday that starts the week of `d`, moved by `n` weeks. */
const sundayOf = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay() + 7 * n)).toISOString().slice(0, 10);
const bidOf = (req: Request) => (req as Request & { businessId: string }).businessId;

export function ruleSetFor(toggles: Record<string, boolean>): RuleSet {
  // Minors' rules are never overridable (AD-6): a stored toggle can't switch them off.
  return { ...ruleSetIlV1, rules: ruleSetIlV1.rules.map((r) => (r.applies !== 'minor' && r.id in toggles ? { ...r, enabled: toggles[r.id]! } : r)) };
}

export interface RateLimit { max: number; windowMs: number }

/**
 * Sandbox creation is rate limited per client address, in memory (arch spine, operational envelope). Behind a proxy set
 * TRUST_PROXY (app.ts) so `req.ip` is the visitor, not the proxy.
 */
function creationLimiter(limit: RateLimit, now: Clock) {
  const hits = new Map<string, number[]>();
  return (ip: string) => {
    const t = now().getTime();
    const recent = (hits.get(ip) ?? []).filter((x) => t - x < limit.windowMs);
    if (recent.length >= limit.max) { hits.set(ip, recent); throw new ApiError(429, 'RATE_LIMITED'); }
    hits.set(ip, [...recent, t]);
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.every((x) => t - x >= limit.windowMs)) hits.delete(k);
  };
}

export function setupRouter(repo: Repo, secret: string, secureCookie: boolean, now: Clock = () => new Date(), limit: RateLimit = { max: 30, windowMs: 3600_000 }): Router {
  const router = Router();
  const admit = creationLimiter(limit, now);

  /** Every business the API creates is a demo sandbox (AD-7, INV-4): registered here, expired and purged by the registry. */
  const startSession = async (req: Request, res: Parameters<typeof setSession>[0], business: Business) => {
    admit(req.ip ?? 'unknown');
    await repo.sandboxes.purgeExpired(now()); // lazy sweep; server.ts also runs one on a timer
    await repo.createBusiness(business);
    await repo.sandboxes.create(business.id, now());
    setSession(res, secret, business.id, secureCookie);
  };
  const seedDemo = async (req: Request, res: Parameters<typeof setSession>[0]) => {
    // The people's demo answers for this week and the ones around it: the visitor's local date can be a day off the server's.
    const weeks = [-1, 0, 1].map((n) => demoCafe(sundayOf(now(), n)));
    const demo = weeks[1]!;
    const business: Business = { ...demo.business, id: randomUUID() };
    await startSession(req, res, business);
    await Promise.all([...demo.employees.map((e) => repo.employees.put(business.id, e)), ...demo.templates.map((t) => repo.templates.put(business.id, t)),
      ...weeks.flatMap((d) => d.availability.map((a) => repo.availability.put(business.id, a)))]);
    return business;
  };
  /** The visitor's own active sandbox, if the cookie names one. */
  const current = async (req: Request) => {
    const bid = readSession(req, secret);
    return bid && (await repo.sandboxes.isActive(bid, now())) ? repo.getBusiness(bid) : null;
  };

  // --- entering the demo: the only routes that need no session. A visitor with a live sandbox gets it back, not a new one. ---
  router.post('/business', async (req, res) => {
    const { name } = parseBody(NewBusiness, req.body);
    const existing = await current(req);
    if (existing) { res.status(200).json(existing); return; }
    const business = blankBusiness(randomUUID(), name ?? 'My café');
    await startSession(req, res, business);
    res.status(201).json(business);
  });
  router.post('/business/demo', async (req, res) => {
    const existing = await current(req);
    if (existing) { res.status(200).json(existing); return; }
    res.status(201).json(await seedDemo(req, res));
  });

  // --- everything below needs a valid session ---
  const session: RequestHandler = async (req, _res, next) => {
    const bid = readSession(req, secret);
    // Only an active demo sandbox is reachable: a business that is not a registered, unexpired sandbox is never served,
    // even for a validly signed cookie (INV-4; the public deployment holds nothing else a visitor may touch).
    if (!bid || !(await repo.sandboxes.isActive(bid, now())) || !(await repo.getBusiness(bid))) throw new ApiError(401, 'NO_SESSION');
    (req as Request & { businessId: string }).businessId = bid;
    next();
  };
  router.use(session);
  router.use(managerLinkRouter(repo, bidOf, now, secret));
  router.use(boardRouter(repo, bidOf, now));
  router.use(publishRouter(repo, bidOf, now));

  const load = async (req: Request) => (await repo.getBusiness(bidOf(req)))!;

  /** One-click reset: a fresh seeded sandbox replaces this visitor's; only their own old sandbox is deleted (E06 R4). */
  router.post('/demo/reset', async (req, res) => {
    const old = bidOf(req);
    const business = await seedDemo(req, res);
    await repo.sandboxes.purge(old);
    res.status(201).json(business);
  });

  router.get('/setup', async (req, res) => {
    const bid = bidOf(req);
    const [business, employees, templates, toggles] = await Promise.all([load(req), repo.employees.list(bid), repo.templates.list(bid), repo.getRuleToggles(bid)]);
    res.json({ business, employees, templates, ruleSet: ruleSetFor(toggles) });
  });

  router.patch('/business', async (req, res) => {
    const patch = parseBody(BusinessPatch, req.body);
    const next = Business.safeParse({ ...(await load(req)), ...patch });
    if (!next.success) throw new ApiError(400, 'INVALID_BODY', { issues: issuesOf(next.error) });
    await repo.saveBusiness(next.data.id, next.data);
    res.json(next.data);
  });

  // --- roles ---
  router.post('/roles', async (req, res) => {
    const { label } = parseBody(RoleBody, req.body);
    const b = await load(req);
    const role = { id: newId('r'), label };
    await repo.saveBusiness(b.id, { ...b, roles: [...b.roles, role] });
    res.status(201).json(role);
  });
  router.put('/roles/:id', async (req, res) => {
    const { label } = parseBody(RoleBody, req.body);
    const b = await load(req);
    if (!b.roles.some((r) => r.id === req.params.id)) throw new ApiError(404, 'NOT_FOUND');
    await repo.saveBusiness(b.id, { ...b, roles: b.roles.map((r) => (r.id === req.params.id ? { ...r, label } : r)) });
    res.json({ id: req.params.id, label });
  });
  router.delete('/roles/:id', async (req, res) => {
    const b = await load(req);
    const id = req.params.id;
    if (!b.roles.some((r) => r.id === id)) throw new ApiError(404, 'NOT_FOUND');
    if (b.leadRole === id) throw new ApiError(409, 'ROLE_IS_LEAD');
    const [emps, tpls] = await Promise.all([repo.employees.list(b.id), repo.templates.list(b.id)]);
    const employees = emps.filter((e) => e.roles.includes(id)).length;
    const templates = tpls.filter((t) => id in t.staffing).length;
    if (employees || templates) throw new ApiError(409, 'ROLE_IN_USE', { employees, templates });
    await repo.saveBusiness(b.id, { ...b, roles: b.roles.filter((r) => r.id !== id) });
    res.status(204).end();
  });

  // --- employees and shift templates: the same CRUD over a different stored shape ---
  const crud = <T extends { id: string }>(path: string, store: Scoped<T>, prefix: string,
    parse: (body: unknown, id: string) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } },
    rolesOf: (x: T) => string[]) => {
    const check = async (req: Request, id: string): Promise<T> => {
      const r = parse(req.body, id);
      if (!r.success) throw new ApiError(400, 'INVALID_BODY', { issues: issuesOf(r.error) });
      const known = new Set((await load(req)).roles.map((x) => x.id));
      const unknown = rolesOf(r.data).find((x) => !known.has(x));
      if (unknown) throw new ApiError(400, 'UNKNOWN_ROLE', { role: unknown });
      return r.data;
    };
    router.post(`/${path}`, async (req, res) => {
      const item = await check(req, newId(prefix));
      await store.put(bidOf(req), item);
      res.status(201).json(item);
    });
    router.put(`/${path}/:id`, async (req, res) => {
      const id = req.params.id as string;
      if (!(await store.get(bidOf(req), id))) throw new ApiError(404, 'NOT_FOUND');
      const item = await check(req, id);
      await store.put(bidOf(req), item);
      res.json(item);
    });
    router.delete(`/${path}/:id`, async (req, res) => {
      if (!(await store.remove(bidOf(req), req.params.id as string))) throw new ApiError(404, 'NOT_FOUND');
      res.status(204).end();
    });
  };
  crud('employees', repo.employees, 'e', parseEmployee, (e) => e.roles);
  crud('templates', repo.templates, 't', parseTemplate, (t) => Object.keys(t.staffing));

  // --- rule set ---
  router.put('/rules/:id', async (req, res) => {
    const { enabled } = parseBody(RuleToggle, req.body);
    const rule = ruleSetIlV1.rules.find((r) => r.id === req.params.id);
    if (!rule) throw new ApiError(404, 'UNKNOWN_RULE');
    if (rule.applies === 'minor' && !enabled) throw new ApiError(409, 'MINOR_RULE_LOCKED', { rule: rule.id });
    if (rule.applies !== 'minor') await repo.setRuleToggle(bidOf(req), rule.id, enabled);
    res.json({ id: rule.id, enabled: rule.applies === 'minor' ? true : enabled });
  });

  return router;
}
