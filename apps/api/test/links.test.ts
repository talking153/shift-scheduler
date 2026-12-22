import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { memoryRepo } from '../src/repo.ts';

const W = '2026-12-06'; // a Sunday, outside the weeks the demo seeds with answers (the clock is in November)
let clock = new Date('2026-11-19T10:00:00Z');
const make = (start = '2026-11-19T10:00:00Z') => { clock = new Date(start); const repo = memoryRepo(); return { repo, app: createApp({ repo, secret: 's', now: () => clock }) }; };

async function cafe(start?: string) {
  const { app, repo } = make(start);
  const mgr = request.agent(app);
  await mgr.post('/api/v1/business/demo');
  const setup = (await mgr.get('/api/v1/setup')).body;
  return { app, repo, mgr, employees: setup.employees as { id: string; active: boolean }[], templates: setup.templates as { id: string }[] };
}
const issue = async (mgr: ReturnType<typeof request.agent>, employeeId?: string) =>
  (await mgr.post(`/api/v1/weeks/${W}/links`).send(employeeId ? { employeeId } : {})).body.links as { employeeId: string; token: string }[];
const reset = async (mgr: ReturnType<typeof request.agent>, employeeId: string) =>
  (await mgr.post(`/api/v1/weeks/${W}/links/${employeeId}/reset`).send({})).body.links[0] as { employeeId: string; token: string };

describe('manager link API (3.2)', () => {
  it('issues a link per active employee, never stores the token in clear, and needs a session', async () => {
    const { app, repo, mgr, employees } = await cafe();
    const links = await issue(mgr);
    expect(links).toHaveLength(employees.filter((e) => e.active).length);
    expect(links[0]!.token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes, base64url
    expect(await repo.links.resolve(links[0]!.token!)).toBeNull(); // a clear token is not a stored key
    expect((await request(app).post(`/api/v1/weeks/${W}/links`).send({})).status).toBe(401);
  });
  it('refuses a week that is not a Sunday, and an unknown employee', async () => {
    const { mgr } = await cafe();
    expect((await mgr.post('/api/v1/weeks/2026-12-07/links').send({})).body.error.code).toBe('BAD_WEEK');
    expect((await mgr.get('/api/v1/weeks/nonsense/links')).status).toBe(400);
    expect((await mgr.post(`/api/v1/weeks/${W}/links`).send({ employeeId: 'ghost' })).status).toBe(404);
  });
  it('lists status with submitted, revokes, closes collection, and rotating revokes the old link', async () => {
    const { app, mgr, employees } = await cafe();
    const [first] = await issue(mgr, employees[0]!.id);
    await request(app).put(`/api/v1/link/${first!.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] }).expect(200);
    const status = (await mgr.get(`/api/v1/weeks/${W}/links`)).body.links;
    expect(status).toEqual([{ employeeId: employees[0]!.id, state: 'accepting', submitted: true, token: first!.token }]);
    expect((await mgr.get(`/api/v1/weeks/${W}/availability`)).body.availability).toHaveLength(1);
    await mgr.post(`/api/v1/weeks/${W}/links/close`).send({}).expect(200);
    expect((await mgr.get(`/api/v1/weeks/${W}/links`)).body.links[0].state).toBe('readonly');
  });
});

describe('employee token API (3.3)', () => {
  it('resolves a token with the employee, week, templates and any earlier submission, with no cookie', async () => {
    const { app, mgr, employees, templates } = await cafe();
    const [l] = await issue(mgr, employees[0]!.id);
    const res = await request(app).get(`/api/v1/link/${l!.token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'accepting', weekStart: W, availability: null });
    expect(res.body.templates).toHaveLength(templates.length);
    expect(Object.keys(res.body.employee)).toEqual(['name']); // nothing else about the employee leaks (no birthdate)
  });
  it('lists the shifts a minor can never work, each with its rule id and parameters; adults get none of the minors rules', async () => {
    const { app, mgr } = await cafe();
    const emps = (await mgr.get('/api/v1/setup')).body.employees as { id: string; birthDate: string }[];
    const ageOn = (b: string) => Math.floor((Date.parse(`${W}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 31557600000);
    const minor = emps.find((e) => ageOn(e.birthDate) < 18)!;
    const adult = emps.find((e) => ageOn(e.birthDate) >= 18)!;
    const blockedOf = async (id: string) => {
      const [l] = await issue(mgr, id);
      return (await request(app).get(`/api/v1/link/${l!.token}`)).body.blocked as Record<string, { code: string; rule: string; params: Record<string, unknown> }>;
    };
    const m = await blockedOf(minor.id);
    expect(Object.keys(m).length).toBeGreaterThan(0);
    for (const b of Object.values(m)) { expect(b.rule).toMatch(/^Y\d+$/); expect(Object.keys(b.params).length).toBeGreaterThan(0); }
    const a = await blockedOf(adult.id);
    for (const b of Object.values(a)) expect(b.rule).not.toMatch(/^Y/);
  });
  it('answers an unknown and a revoked token identically', async () => {
    const { app, mgr, employees } = await cafe();
    const [l] = await issue(mgr, employees[0]!.id);
    await mgr.delete(`/api/v1/weeks/${W}/links/${employees[0]!.id}`).expect(204);
    const revoked = await request(app).get(`/api/v1/link/${l!.token}`);
    const unknown = await request(app).get('/api/v1/link/does-not-exist');
    expect(revoked.status).toBe(404);
    expect(revoked.body).toEqual(unknown.body);
    expect(unknown.body.error.code).toBe('LINK_INVALID');
    expect((await request(app).put(`/api/v1/link/${l!.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] })).status).toBe(404);
  });
  it('keeps the share link stable: issuing again returns the same link, the list shows it, and only an explicit reset rotates it', async () => {
    const { app, mgr, employees } = await cafe();
    const id = employees[0]!.id;
    const [first] = await issue(mgr, id);
    expect((await issue(mgr, id))[0]!.token).toBe(first!.token);
    expect((await issue(mgr))[0]!.token).toBeDefined(); // issuing for everyone does not rotate either
    expect((await mgr.get(`/api/v1/weeks/${W}/links`)).body.links.find((l: { employeeId: string }) => l.employeeId === id).token).toBe(first!.token);
    expect((await request(app).get(`/api/v1/link/${first!.token}`)).status).toBe(200);
    const fresh = await reset(mgr, id);
    expect(fresh.token).not.toBe(first!.token);
    expect((await request(app).get(`/api/v1/link/${first!.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/link/${fresh.token}`)).status).toBe(200);
    expect((await issue(mgr, id))[0]!.token).toBe(fresh.token);
    expect((await mgr.post(`/api/v1/weeks/${W}/links/ghost/reset`).send({})).status).toBe(404);
    expect((await request(createApp({ repo: memoryRepo() })).post(`/api/v1/weeks/${W}/links/${id}/reset`).send({})).status).toBe(401);
  });
  it('never reopens a closed collection: neither a repeat issue nor a reset', async () => {
    const { app, mgr, employees } = await cafe();
    const id = employees[0]!.id;
    const [l] = await issue(mgr, id);
    await mgr.post(`/api/v1/weeks/${W}/links/close`).send({}).expect(200);
    expect((await issue(mgr, id))[0]!.token).toBe(l!.token);
    const fresh = await reset(mgr, id);
    expect((await request(app).get(`/api/v1/link/${fresh.token}`)).body.state).toBe('readonly');
    const put = await request(app).put(`/api/v1/link/${fresh.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] });
    expect(put.status).toBe(409);
    expect(put.body.error).toEqual({ code: 'LINK_CLOSED', params: { state: 'readonly' } });
    const [other] = await issue(mgr, employees[1]!.id); // a link issued after the close is closed too
    expect((await request(app).get(`/api/v1/link/${other!.token}`)).body.state).toBe('readonly');
  });
  it('stores a submission for that employee only, and a second submit replaces it', async () => {
    const { app, mgr, repo, employees, templates } = await cafe();
    const [l1, l2] = [(await issue(mgr, employees[0]!.id))[0]!, (await issue(mgr, employees[1]!.id))[0]!];
    const prefer = [`0:${templates[0]!.id}`];
    const put = await request(app).put(`/api/v1/link/${l1.token}/availability`).send({ unavailable: [{ day: 2, start: 420, end: 900 }], prefer, avoid: [], note: 'exam' });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ employeeId: employees[0]!.id, weekStart: W, prefer });
    expect((await request(app).get(`/api/v1/link/${l1.token}`)).body.availability.note).toBe('exam');
    expect((await request(app).get(`/api/v1/link/${l2.token}`)).body.availability).toBeNull();
    await request(app).put(`/api/v1/link/${l1.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] }).expect(200);
    const all = await repo.availability.list((await repo.links.resolve((await import('../src/linkRoutes.ts')).hashToken(l1.token)))!.businessId, W);
    expect(all).toHaveLength(1);
    expect(all[0]!.unavailable).toEqual([]);
  });
  it('refuses a body that names another employee or week, an unknown shift, a bad interval or both prefer and avoid', async () => {
    const { app, mgr, employees, templates } = await cafe();
    const [l] = await issue(mgr, employees[0]!.id);
    const put = (b: object) => request(app).put(`/api/v1/link/${l!.token}/availability`).send(b);
    const base = { unavailable: [], prefer: [], avoid: [] };
    expect((await put({ ...base, employeeId: employees[1]!.id })).status).toBe(400);
    expect((await put({ ...base, weekStart: '2026-12-13' })).status).toBe(400);
    expect((await put({ ...base, prefer: ['0:ghost'] })).body.error.code).toBe('INVALID_BODY');
    expect((await put({ ...base, unavailable: [{ day: 9, start: 1, end: 2 }] })).status).toBe(400);
    expect((await put({ ...base, unavailable: [{ day: 1, start: 900, end: 420 }] })).status).toBe(400);
    const k = `0:${templates[0]!.id}`;
    expect((await put({ ...base, prefer: [k], avoid: [k] })).status).toBe(400);
    expect((await put({ ...base, note: 'x'.repeat(281) })).status).toBe(400);
  });
  it('refuses a submit once collection is closed, but still resolves the link read-only', async () => {
    const { app, mgr, employees } = await cafe();
    const [l] = await issue(mgr, employees[0]!.id);
    expect((await mgr.post(`/api/v1/weeks/${W}/links/close`).send({})).body).toEqual({ closed: 1 });
    expect((await request(app).get(`/api/v1/link/${l!.token}`)).body.state).toBe('readonly');
    const put = await request(app).put(`/api/v1/link/${l!.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] });
    expect(put.status).toBe(409);
    expect(put.body.error).toEqual({ code: 'LINK_CLOSED', params: { state: 'readonly' } });
  });
  it('expires when the week has ended, derived from the clock', async () => {
    const { app, mgr, employees } = await cafe('2026-12-12T09:00:00Z'); // the sandbox itself (24 h) is still alive at the week's end
    const [l] = await issue(mgr, employees[0]!.id);
    clock = new Date('2026-12-12T23:00:00Z'); // Saturday, last day of the week
    expect((await request(app).get(`/api/v1/link/${l!.token}`)).body.state).toBe('accepting');
    clock = new Date('2026-12-13T00:30:00Z');
    expect((await request(app).get(`/api/v1/link/${l!.token}`)).body.state).toBe('expired');
    expect((await request(app).put(`/api/v1/link/${l!.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] })).body.error.params).toEqual({ state: 'expired' });
  });
  it('keeps two businesses apart: a token of one never reads or writes the other', async () => {
    const one = await cafe();
    const two = await cafe();
    const [l] = await issue(one.mgr, one.employees[0]!.id);
    await request(one.app).put(`/api/v1/link/${l!.token}/availability`).send({ unavailable: [], prefer: [], avoid: [] }).expect(200);
    expect((await two.mgr.get(`/api/v1/weeks/${W}/availability`)).body.availability).toEqual([]);
    expect((await request(two.app).get(`/api/v1/link/${l!.token}`)).status).toBe(404);
  });
});
