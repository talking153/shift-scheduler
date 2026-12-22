// E06: the public demo. Only active sandboxes are reachable (INV-4); a visitor can't read or write any other tenant, and
// reset only replaces the visitor's own sandbox.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { blankBusiness, demoCafe, type WeekInput } from '@shift-scheduler/shared';
import { buildModel, runRace, toInstance, validate, type RaceEvent } from '@shift-scheduler/engine';
import { loadHighs, solveExact } from '@shift-scheduler/engine/highs';
import { createApp, parseTrustProxy } from '../src/app.ts';
import { hashToken } from '../src/linkRoutes.ts';
import { memoryRepo, SANDBOX_TTL_MS, type Repo } from '../src/repo.ts';

const W = '2026-12-06';
const T0 = new Date('2026-12-10T10:00:00Z');
let clock = T0;
const body = { unavailable: [], prefer: [], avoid: [] };
type Agent = ReturnType<typeof request.agent>;

function world(creationLimit?: { max: number; windowMs: number }) {
  clock = T0;
  const repo = memoryRepo();
  const app = createApp({ repo, secret: 's', now: () => clock, creationLimit: creationLimit ?? { max: 1000, windowMs: 3600_000 } });
  return { repo, app };
}
const visitor = async (app: ReturnType<typeof createApp>) => {
  const a = request.agent(app);
  const res = await a.post('/api/v1/business/demo');
  return { agent: a, id: res.body.id as string };
};
/** Everything stored for one business, as plain JSON. */
async function dump(repo: Repo, bid: string) {
  return JSON.stringify({
    business: await repo.getBusiness(bid), employees: await repo.employees.list(bid), templates: await repo.templates.list(bid),
    toggles: await repo.getRuleToggles(bid), links: await repo.links.list(bid, W), availability: await repo.availability.list(bid, W),
    week: await repo.weeks.get(bid, W), published: await repo.published.list(bid, W),
  });
}
/** A business that is not a sandbox: what an older or "real" business in the database looks like. */
async function realBusiness(repo: Repo) {
  const real = { ...blankBusiness('real-cafe', 'Real café'), roles: demoCafe(W).business.roles };
  await repo.createBusiness(real);
  const demo = demoCafe(W);
  for (const e of demo.employees) await repo.employees.put(real.id, e);
  for (const t of demo.templates) await repo.templates.put(real.id, t);
  await repo.links.issue(real.id, demo.employees[0]!.id, W, (g) => `real-hash-${g}`);
  return real.id;
}
const cookieFor = (bid: string) => `sid=${bid}.${createHmac('sha256', 's').update(bid).digest('base64url')}`;

// Every mutating route, with a request that targets the other tenant's ids and tries to smuggle in a businessId.
// The scan below fails when the API gains a mutating route that is not listed here.
const EVIL = { businessId: 'real-cafe', employeeId: 'real-cafe' };
type Case = { route: string; call: (a: Agent, ctx: { emp: string; tpl: string; token: string }) => Promise<unknown> };
const sweep: Case[] = [
  { route: 'patch /business', call: (a) => a.patch('/api/v1/business').send({ name: 'Hacked', ...EVIL }) },
  { route: 'post /roles', call: (a) => a.post('/api/v1/roles').send({ label: { he: 'א', en: 'A' }, ...EVIL }) },
  { route: 'put /roles/:id', call: (a) => a.put('/api/v1/roles/waiter').send({ label: { he: 'ב', en: 'B' } }) },
  { route: 'delete /roles/:id', call: (a) => a.delete('/api/v1/roles/waiter') },
  { route: 'post /{crud}', call: async (a, c) => { await a.post('/api/v1/employees').send({ name: 'x', ...EVIL }); await a.post('/api/v1/templates').send({ id: c.tpl, ...EVIL }); } },
  { route: 'put /{crud}/:id', call: async (a, c) => { await a.put(`/api/v1/employees/${c.emp}`).send({ name: 'Renamed', ...EVIL }); await a.put(`/api/v1/templates/${c.tpl}`).send({ label: 'x', ...EVIL }); } },
  { route: 'delete /{crud}/:id', call: async (a, c) => { await a.delete(`/api/v1/employees/${c.emp}`); await a.delete(`/api/v1/templates/${c.tpl}`); } },
  { route: 'put /rules/:id', call: (a) => a.put('/api/v1/rules/A7').send({ enabled: false, ...EVIL }) },
  { route: 'put /weeks/:weekStart/board', call: (a, c) => a.put(`/api/v1/weeks/${W}/board`).send({ assignments: [{ shift: `0:${c.tpl}`, role: 'waiter', employeeId: c.emp, locked: false }], ...EVIL }) },
  { route: 'post /weeks/:weekStart/links', call: (a, c) => a.post(`/api/v1/weeks/${W}/links`).send({ employeeId: c.emp }) },
  { route: 'post /weeks/:weekStart/links/:employeeId/reset', call: (a, c) => a.post(`/api/v1/weeks/${W}/links/${c.emp}/reset`).send({}) },
  { route: 'delete /weeks/:weekStart/links/:employeeId', call: (a, c) => a.delete(`/api/v1/weeks/${W}/links/${c.emp}`) },
  { route: 'post /weeks/:weekStart/links/close', call: (a) => a.post(`/api/v1/weeks/${W}/links/close`).send({}) },
  { route: 'post /weeks/:weekStart/publish', call: (a) => a.post(`/api/v1/weeks/${W}/publish`).send({ ...EVIL }) },
  { route: 'post /weeks/:weekStart/published/:n/resent', call: (a, c) => a.post(`/api/v1/weeks/${W}/published/1/resent`).send({ employeeId: c.emp }) },
  { route: 'put /link/:token/availability', call: (a, c) => request(a.get('/').app as never).put(`/api/v1/link/${c.token}/availability`).send({ ...body, employeeId: 'real-cafe' }) },
  { route: 'post /business', call: (a) => a.post('/api/v1/business').send({ name: 'x' }) },
  { route: 'post /business/demo', call: (a) => a.post('/api/v1/business/demo').send({}) },
  { route: 'post /demo/reset', call: (a) => a.post('/api/v1/demo/reset').send({}) },
];

describe('E06 isolation: every mutating route stays inside the caller\'s sandbox', () => {
  it('lists every mutating route in the API (fails when a new one is not covered by the sweep)', () => {
    const src = ['app', 'setupRoutes', 'linkRoutes', 'boardRoutes', 'publishRoutes'].map((f) => readFileSync(new URL(`../src/${f}.ts`, import.meta.url), 'utf8')).join('\n');
    const found = new Set([...src.matchAll(/\b(?:r|router)\.(post|put|patch|delete)\(\s*[`'"]([^`'"]+)[`'"]/g)].map((m) => `${m[1]} ${m[2]!.replace('${path}', '{crud}')}`));
    const prefixed = new Set([...found].map((f) => f.replace(/^(\w+) (\/.*)$/, (_x, m, p) => `${m} ${p}`)));
    expect([...prefixed].sort()).toEqual(sweep.map((s) => s.route).sort());
  });

  it('a sweep as visitor A changes nothing of visitor B or of a business that is not a sandbox', async () => {
    const { repo, app } = world();
    const a = await visitor(app);
    const b = await visitor(app);
    const real = await realBusiness(repo);
    const setup = (await a.agent.get('/api/v1/setup')).body;
    const emp = setup.employees[0].id as string;
    const tpl = setup.templates[0].id as string;
    // B has links, availability and a stored week of its own
    const bToken = (await b.agent.post(`/api/v1/weeks/${W}/links`).send({ employeeId: emp })).body.links[0].token as string;
    await request(app).put(`/api/v1/link/${bToken}/availability`).send(body).expect(200);
    const token = (await a.agent.post(`/api/v1/weeks/${W}/links`).send({ employeeId: emp })).body.links[0].token as string;
    const before = { b: await dump(repo, b.id), real: await dump(repo, real) };
    const aBefore = await dump(repo, a.id);
    for (const c of sweep) {
      if (c.route === 'post /demo/reset') continue; // replaces A's sandbox; run last
      await c.call(a.agent, { emp, tpl, token });
      expect(await dump(repo, b.id), `${c.route} changed another visitor`).toBe(before.b);
      expect(await dump(repo, real), `${c.route} changed a non-sandbox business`).toBe(before.real);
    }
    expect(await dump(repo, a.id)).not.toBe(aBefore); // the sweep did write: into A's own sandbox
    await sweep.find((c) => c.route === 'post /demo/reset')!.call(a.agent, { emp, tpl, token });
    expect(await dump(repo, b.id)).toBe(before.b);
    expect(await dump(repo, real)).toBe(before.real);
    expect((await request(app).get(`/api/v1/link/${bToken}`)).status).toBe(200); // B's employee link still works
  });

  it('a business that is not a sandbox is unreachable, even with a validly signed cookie', async () => {
    const { repo, app } = world();
    const real = await realBusiness(repo);
    const before = await dump(repo, real);
    const c = cookieFor(real);
    expect((await request(app).get('/api/v1/setup').set('Cookie', c)).body.error.code).toBe('NO_SESSION');
    for (const [m, p] of [['patch', '/business'], ['post', '/roles'], ['post', '/employees'], ['delete', '/employees/e1'], ['put', `/weeks/${W}/board`], ['post', `/weeks/${W}/links`], ['post', '/demo/reset']] as const) {
      const res = await request(app)[m](`/api/v1${p}`).set('Cookie', c).send({});
      expect(res.status, `${m} ${p}`).toBe(401);
    }
    expect(await dump(repo, real)).toBe(before);
    expect(await repo.getBusiness(real)).not.toBeNull(); // not even a reset deletes it
    // its employee links are dead too: a live token of a non-sandbox business answers like an unknown one
    await repo.links.issue(real, demoCafe(W).employees[1]!.id, W, () => hashToken('known-token'));
    expect((await request(app).get('/api/v1/link/known-token')).body.error.code).toBe('LINK_INVALID');
    expect((await request(app).put('/api/v1/link/known-token/availability').send(body)).status).toBe(404);
    expect((await repo.availability.list(real, W))).toEqual([]);
  });

  it('a forged or unsigned cookie gets nothing', async () => {
    const { app } = world();
    const { id } = await visitor(app);
    expect((await request(app).get('/api/v1/setup').set('Cookie', `sid=${id}.forged`)).status).toBe(401);
    expect((await request(app).get('/api/v1/setup').set('Cookie', `sid=${id}`)).status).toBe(401);
  });
});

describe('E06 sandbox lifetime and rate limit', () => {
  it('a sandbox answers for 24 h; then session and links are gone and the data is purged on the next creation', async () => {
    const { repo, app } = world();
    const a = await visitor(app);
    const emp = (await a.agent.get('/api/v1/setup')).body.employees[0].id as string;
    const token = (await a.agent.post(`/api/v1/weeks/${W}/links`).send({ employeeId: emp })).body.links[0].token as string;
    clock = new Date(T0.getTime() + SANDBOX_TTL_MS - 1000);
    expect((await a.agent.get('/api/v1/setup')).status).toBe(200);
    expect((await request(app).get(`/api/v1/link/${token}`)).status).toBe(200);
    clock = new Date(T0.getTime() + SANDBOX_TTL_MS + 1000);
    expect((await a.agent.get('/api/v1/setup')).body.error.code).toBe('NO_SESSION');
    expect((await request(app).get(`/api/v1/link/${token}`)).body.error.code).toBe('LINK_INVALID');
    expect((await request(app).put(`/api/v1/link/${token}/availability`).send(body)).status).toBe(404);
    expect(await repo.getBusiness(a.id)).not.toBeNull(); // dead but not yet swept
    await visitor(app); // the next creation sweeps
    expect(await repo.getBusiness(a.id)).toBeNull();
    expect(await repo.employees.list(a.id)).toEqual([]);
    expect((await a.agent.post('/api/v1/business/demo')).status).toBe(201); // the expired visitor starts a fresh one
  });

  it('the cookie lasts as long as a sandbox', async () => {
    const { app } = world();
    const res = await request(app).post('/api/v1/business/demo');
    expect(String(res.headers['set-cookie'])).toContain(`Max-Age=${SANDBOX_TTL_MS / 1000}`);
  });

  it('a visitor who already has a live sandbox gets it back instead of a new one', async () => {
    const { repo, app } = world();
    const a = await visitor(app);
    const again = await a.agent.post('/api/v1/business/demo');
    expect([again.status, again.body.id]).toEqual([200, a.id]);
    expect((await a.agent.post('/api/v1/business').send({ name: 'x' })).body.id).toBe(a.id);
    expect(await repo.sandboxes.isActive(a.id, clock)).toBe(true);
  });

  it('limits sandbox creation per address, in memory', async () => {
    const { app } = world({ max: 2, windowMs: 3600_000 });
    await request(app).post('/api/v1/business/demo').expect(201);
    await request(app).post('/api/v1/business').send({}).expect(201);
    const third = await request(app).post('/api/v1/business/demo');
    expect([third.status, third.body.error.code]).toEqual([429, 'RATE_LIMITED']);
    clock = new Date(T0.getTime() + 3600_000 + 1);
    await request(app).post('/api/v1/business/demo').expect(201);
  });
});

describe('the demo café comes with its people\'s answers and a fairness history', () => {
  const sunday = (n: number) => new Date(Date.parse(`${W}T00:00:00Z`) + n * 7 * 86400000).toISOString().slice(0, 10);
  const input = async (a: Agent, w: string) => (await a.get(`/api/v1/weeks/${w}/board`)).body.input as WeekInput;

  it('seeds the project\'s demo availability for this week and the weeks around it (the visitor\'s local date can differ from the server\'s)', async () => {
    const { agent } = await visitor(world().app);
    for (const w of [sunday(-1), W, sunday(1)]) {
      const got = await input(agent, w);
      expect(got.availability, w).toEqual(demoCafe(w).availability);
      expect(got.week.assignments).toEqual([]); // answers only: no schedule is stored for the visitor
    }
  });
  it('hands the solver the project\'s demo fairness history, only for employees who are still in the café', async () => {
    const { agent } = await visitor(world().app);
    expect((await input(agent, W)).history).toEqual(demoCafe(W).history);
    const gone = demoCafe(W).employees[0]!.id;
    await agent.delete(`/api/v1/employees/${gone}`).expect(204);
    const left = (await input(agent, W)).history;
    expect(left).toEqual(demoCafe(W).history.filter((h) => h.employeeId !== gone));
  });
  it('the board still opens after an employee who sent answers, or a shift they asked for, is deleted', async () => {
    const { agent } = await visitor(world().app);
    const gone = demoCafe(W).employees[0]!.id;
    await agent.delete(`/api/v1/employees/${gone}`).expect(204);
    await agent.delete('/api/v1/templates/wd-closing').expect(204);
    const res = await agent.get(`/api/v1/weeks/${W}/board`);
    expect(res.status).toBe(200);
    const { availability } = res.body.input as WeekInput;
    expect(availability).toHaveLength(demoCafe(W).availability.length - 1);
    expect(availability.flatMap((x) => [...x.prefer, ...x.avoid]).filter((k) => k.endsWith(':wd-closing'))).toEqual([]);
  });
  it('a blank café gets neither', async () => {
    const { app, repo } = world();
    const a = request.agent(app);
    const { id } = (await a.post('/api/v1/business').send({})).body;
    await a.post('/api/v1/roles').send({ label: { he: 'א', en: 'A' } }).expect(201);
    const role = (await a.get('/api/v1/setup')).body.business.roles.at(-1).id as string;
    await a.post('/api/v1/employees').send({ name: 'X', roles: [role], fte: 1, birthDate: '1990-01-01', compulsoryEducation: false, active: true }).expect(201);
    await a.post('/api/v1/templates').send({ label: { he: 'א', en: 'A' }, days: [0], start: 420, end: 900, requiresLead: false, closing: false, staffing: { [role]: 1 } }).expect(201);
    expect(await repo.availability.list(id, W)).toEqual([]);
    expect((await input(a, W)).history).toEqual([]);
  });
  it('gives the real solver something to improve: the draft leaves a role open and the final schedule fills it', async () => {
    const { agent } = await visitor(world().app);
    const inst = toInstance(await input(agent, W));
    const events: RaceEvent[] = [];
    await loadHighs();
    await runRace(inst, buildModel(inst), (m, o) => solveExact(m, o), (e) => events.push(e));
    expect(events.map((e) => e.type)).toEqual(['draft', 'improved']);
    expect(events[1]!.assignments.length).toBeGreaterThan(events[0]!.assignments.length);
    expect(validate(inst, events[1]!.assignments)).toEqual([]);
  }, 90_000);
});

describe('E06 reset demo', () => {
  it('replaces the visitor\'s sandbox with a fresh seeded one and deletes the old one with everything in it', async () => {
    const { repo, app } = world();
    const a = await visitor(app);
    const b = await visitor(app);
    const emp = (await a.agent.get('/api/v1/setup')).body.employees[0].id as string;
    const old = (await a.agent.post(`/api/v1/weeks/${W}/links`).send({ employeeId: emp })).body.links[0].token as string;
    await request(app).put(`/api/v1/link/${old}/availability`).send(body).expect(200);
    await a.agent.delete(`/api/v1/employees/${emp}`).expect(204);
    await a.agent.patch('/api/v1/business').send({ name: 'Changed' }).expect(200);
    const bBefore = await dump(repo, b.id);

    const res = await a.agent.post('/api/v1/demo/reset').send({});
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(a.id);
    expect(res.body.name).not.toBe('Changed');
    const fresh = (await a.agent.get('/api/v1/setup')).body;
    expect(fresh.business.id).toBe(res.body.id);
    expect(fresh.employees).toHaveLength(demoCafe(W).employees.length); // the deleted employee is back
    // Back to the demo's own answers: what the employee sent before the reset is gone.
    expect((await a.agent.get(`/api/v1/weeks/${W}/availability`)).body.availability).toEqual(demoCafe(W).availability);
    expect(await dump(repo, a.id)).toBe(JSON.stringify({ business: null, employees: [], templates: [], toggles: {}, links: [], availability: [], week: null, published: [] }));
    expect((await request(app).get(`/api/v1/link/${old}`)).body.error.code).toBe('LINK_INVALID');
    expect(await dump(repo, b.id)).toBe(bBefore);
    expect((await request(app).post('/api/v1/demo/reset').send({})).status).toBe(401); // needs a session
  });
});

describe('TRUST_PROXY and the per-visitor creation limit', () => {
  const create = (app: ReturnType<typeof createApp>, from: string) => request(app).post('/api/v1/business/demo').set('X-Forwarded-For', from);
  const limited = (trustProxy?: string) => createApp({ repo: memoryRepo(), secret: 's', creationLimit: { max: 1, windowMs: 3600_000 }, ...(trustProxy === undefined ? {} : { trustProxy }) });

  it('off by default: X-Forwarded-For is ignored, so nobody escapes the limit by inventing addresses', async () => {
    const app = limited();
    expect((await create(app, '203.0.113.1')).status).toBe(201);
    expect((await create(app, '203.0.113.2')).status).toBe(429);
  });
  it('behind one proxy: each visitor has their own limit', async () => {
    const app = limited('1');
    expect((await create(app, '203.0.113.1')).status).toBe(201);
    expect((await create(app, '203.0.113.2')).status).toBe(201);
    expect((await create(app, '203.0.113.1')).status).toBe(429);
  });
  it('behind one proxy: an address the visitor adds in front is not believed', async () => {
    const app = limited('1');
    expect((await create(app, '198.51.100.1, 203.0.113.1')).status).toBe(201);
    expect((await create(app, '198.51.100.2, 203.0.113.1')).status).toBe(429);
  });
  it('reads the setting: off, a hop count, or addresses; "true" (believe anyone) is refused', () => {
    for (const off of [undefined, '', ' ', '0', 'false', 'off']) expect(parseTrustProxy(off)).toBe(false);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy('loopback, 10.0.0.0/8')).toEqual(['loopback', '10.0.0.0/8']);
    expect(() => parseTrustProxy('true')).toThrow(/TRUST_PROXY/);
  });
  it('takes the value from the environment', async () => {
    vi.stubEnv('TRUST_PROXY', '1');
    try {
      const app = limited();
      expect((await create(app, '203.0.113.1')).status).toBe(201);
      expect((await create(app, '203.0.113.2')).status).toBe(201);
    } finally { vi.unstubAllEnvs(); }
  });
});
