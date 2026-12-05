import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { WeekInput, ruleSetIlV1, type Business, type Employee, type ShiftTemplate } from '@shift-scheduler/shared';
import { buildModel, solveHeuristic, toInstance, validate } from '@shift-scheduler/engine';
import { createApp } from '../src/app.ts';
import { memoryRepo } from '../src/repo.ts';

const mk = () => createApp({ repo: memoryRepo(), secret: 'test-secret' });
const agent = async (app = mk()) => { const a = request.agent(app); const r = await a.post('/api/v1/business').send({ name: 'Test café' }); return { a, business: r.body as Business, app }; };

const employee = (over: Partial<Employee> = {}) => ({ name: 'Noa', roles: ['lead'], fte: 1, birthDate: '1995-03-02', compulsoryEducation: false, active: true, ...over });
const template = (over: Partial<ShiftTemplate> = {}) => ({ label: { he: 'בוקר', en: 'Morning' }, days: [0, 1, 2, 3, 4], start: 420, end: 900, requiresLead: true, staffing: {}, closing: false, ...over });

describe('session and envelope (2.1)', () => {
  it('needs a session for everything but creating a business', async () => {
    const res = await request(mk()).get('/api/v1/setup');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'NO_SESSION', params: {} } });
  });
  it('rejects a forged or foreign cookie', async () => {
    const { business } = await agent();
    const other = mk();
    const res = await request(other).get('/api/v1/setup').set('Cookie', `sid=${business.id}.forged`);
    expect(res.status).toBe(401);
  });
  it('sets an httpOnly SameSite=Lax cookie and ignores a businessId in the body', async () => {
    const app = mk();
    const r = await request(app).post('/api/v1/business').send({ name: 'X' });
    expect(r.headers['set-cookie']![0]).toMatch(/sid=.*HttpOnly.*SameSite=Lax|sid=.*SameSite=Lax.*HttpOnly/);
    const { a } = await agent(app);
    const bad = await a.post('/api/v1/employees').send({ ...employee(), businessId: 'someone-else' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_BODY');
    const ok = await a.post('/api/v1/employees').send({ ...employee(), id: 'chosen-by-client' });
    expect(ok.body.id).not.toBe('chosen-by-client'); // the server issues ids
  });
  it('answers malformed JSON with the envelope and no stack', async () => {
    const { a } = await agent();
    const res = await a.post('/api/v1/roles').set('Content-Type', 'application/json').send('{nope');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'INVALID_BODY', params: {} } });
  });
  it('keeps two sessions apart', async () => {
    const app = mk();
    const one = await agent(app);
    const two = await agent(app);
    await one.a.post('/api/v1/employees').send(employee());
    expect((await two.a.get('/api/v1/setup')).body.employees).toEqual([]);
    expect((await one.a.get('/api/v1/setup')).body.employees).toHaveLength(1);
  });
});

describe('business and roles (2.2)', () => {
  it('starts blank from defaults and edits the business', async () => {
    const { a, business } = await agent();
    expect(Business_ok(business)).toBe(true);
    const p = await a.patch('/api/v1/business').send({ name: 'Renamed', operatesOnWeeklyRestDay: true, location: { name: 'Haifa', lat: 32.8, lon: 35 } });
    expect(p.body).toMatchObject({ name: 'Renamed', operatesOnWeeklyRestDay: true, location: { name: 'Haifa' } });
    expect((await a.patch('/api/v1/business').send({ leadRole: 'nope' })).status).toBe(400);
    expect((await a.patch('/api/v1/business').send({ ruleSetId: 'x' })).status).toBe(400);
  });
  it('adds, renames and removes roles with reference checks', async () => {
    const { a } = await agent();
    const r = (await a.post('/api/v1/roles').send({ label: { he: 'בריסטה', en: 'Barista' } })).body as { id: string };
    expect((await a.put(`/api/v1/roles/${r.id}`).send({ label: { he: 'בריסטה/ית', en: 'Barista' } })).body.label.he).toBe('בריסטה/ית');
    expect((await a.delete('/api/v1/roles/lead')).body.error.code).toBe('ROLE_IS_LEAD');
    await a.post('/api/v1/employees').send(employee({ roles: ['lead', r.id] }));
    await a.post('/api/v1/templates').send(template({ staffing: { [r.id]: 1 } }));
    const used = await a.delete(`/api/v1/roles/${r.id}`);
    expect(used.status).toBe(409);
    expect(used.body.error).toEqual({ code: 'ROLE_IN_USE', params: { employees: 1, templates: 1 } });
    expect((await a.delete('/api/v1/roles/missing')).status).toBe(404);
    const spare = (await a.post('/api/v1/roles').send({ label: { he: 'שוטף', en: 'Dish' } })).body as { id: string };
    expect((await a.delete(`/api/v1/roles/${spare.id}`)).status).toBe(204);
    expect((await a.get('/api/v1/setup')).body.business.roles.map((x: { id: string }) => x.id)).toEqual(['lead', r.id]);
  });
  it('loads the demo café through the same endpoints, without a seed script', async () => {
    const a = request.agent(mk());
    const r = await a.post('/api/v1/business/demo');
    expect(r.status).toBe(201);
    const s = (await a.get('/api/v1/setup')).body;
    expect(s.employees.length).toBeGreaterThan(20);
    expect(s.templates).toHaveLength(11);
  });
});

function Business_ok(b: Business) { return b.roles.length === 1 && b.leadRole === 'lead' && b.ruleSetId === ruleSetIlV1.id && b.tz === 'Asia/Jerusalem'; }

describe('employees and templates (2.3)', () => {
  it('validates fields, role references and not-found', async () => {
    const { a } = await agent();
    expect((await a.post('/api/v1/employees').send(employee({ birthDate: 'soon' }))).body.error.code).toBe('INVALID_BODY');
    expect((await a.post('/api/v1/employees').send(employee({ fte: 0 }))).status).toBe(400);
    expect((await a.post('/api/v1/employees').send(employee({ roles: ['ghost'] }))).body.error).toEqual({ code: 'UNKNOWN_ROLE', params: { role: 'ghost' } });
    expect((await a.post('/api/v1/templates').send(template({ end: 400 }))).status).toBe(400);
    expect((await a.post('/api/v1/templates').send(template({ staffing: { ghost: 1 } }))).body.error.code).toBe('UNKNOWN_ROLE');
    expect((await a.put('/api/v1/employees/nope').send(employee())).status).toBe(404);
    expect((await a.delete('/api/v1/templates/nope')).status).toBe(404);
  });
  it('stores the compulsory-education flag and the break field', async () => {
    const { a } = await agent();
    const e = (await a.post('/api/v1/employees').send(employee({ name: 'Dana', birthDate: '2009-05-01', compulsoryEducation: true }))).body;
    expect(e.compulsoryEducation).toBe(true);
    const t = (await a.post('/api/v1/templates').send(template({ breakMin: 30 }))).body;
    expect(t.breakMin).toBe(30);
    expect((await a.put(`/api/v1/templates/${t.id}`).send(template({ breakMin: 45 }))).body.breakMin).toBe(45);
    expect((await a.post('/api/v1/templates').send(template({ breakMin: 999 }))).status).toBe(400);
    expect((await a.delete(`/api/v1/employees/${e.id}`)).status).toBe(204);
  });
  it('a café built from blank through the API is a valid WeekInput and the engine drafts a legal week', async () => {
    const { a, business } = await agent();
    const barista = (await a.post('/api/v1/roles').send({ label: { he: 'בריסטה', en: 'Barista' } })).body.id as string;
    for (let i = 0; i < 6; i++) await a.post('/api/v1/employees').send(employee({ name: `Lead ${i}`, roles: ['lead', barista] }));
    await a.post('/api/v1/templates').send(template({ staffing: { [barista]: 1 } }));
    await a.post('/api/v1/templates').send(template({ label: { he: 'ערב', en: 'Evening' }, start: 900, end: 1320, closing: true, staffing: { [barista]: 1 } }));
    const s = (await a.get('/api/v1/setup')).body;
    const input = WeekInput.parse({
      business: s.business, ruleSet: s.ruleSet, employees: s.employees, templates: s.templates,
      week: { businessId: business.id, weekStart: '2026-12-06', status: 'collecting', locks: [], assignments: [] }, availability: [], history: [],
    });
    const inst = toInstance(input);
    const { assignments } = solveHeuristic(buildModel(inst), { seed: 1, iterations: 3000 });
    expect(assignments.length).toBeGreaterThan(0);
    expect(validate(inst, assignments)).toEqual([]);
  });
});

describe('rule set (2.4)', () => {
  it('lists the cited rules and persists an adult-rule toggle per business', async () => {
    const app = mk();
    const one = await agent(app);
    const two = await agent(app);
    const adult = ruleSetIlV1.rules.find((r) => r.applies === 'adult' && r.enabled)!;
    expect((await one.a.put(`/api/v1/rules/${adult.id}`).send({ enabled: false })).body).toEqual({ id: adult.id, enabled: false });
    const rules = (await one.a.get('/api/v1/setup')).body.ruleSet.rules as { id: string; enabled: boolean; sources: string[] }[];
    expect(rules.find((r) => r.id === adult.id)!.enabled).toBe(false);
    expect(rules.every((r) => r.sources.length > 0)).toBe(true);
    expect((await two.a.get('/api/v1/setup')).body.ruleSet.rules.find((r: { id: string }) => r.id === adult.id).enabled).toBe(true);
    expect((await one.a.put(`/api/v1/rules/${adult.id}`).send({ enabled: true })).body.enabled).toBe(true);
  });
  it('refuses to switch off a rule that protects minors, and unknown rules', async () => {
    const { a } = await agent();
    const minor = ruleSetIlV1.rules.find((r) => r.applies === 'minor')!;
    const res = await a.put(`/api/v1/rules/${minor.id}`).send({ enabled: false });
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: 'MINOR_RULE_LOCKED', params: { rule: minor.id } });
    expect((await a.put(`/api/v1/rules/${minor.id}`).send({ enabled: true })).status).toBe(200);
    expect((await a.put('/api/v1/rules/NOPE').send({ enabled: true })).body.error.code).toBe('UNKNOWN_RULE');
  });
  it('a toggle changes only that business\'s returned rule set, never the shared data', async () => {
    const { a } = await agent();
    const adult = ruleSetIlV1.rules.find((r) => r.applies === 'adult' && r.kind === 'hard' && r.enabled)!;
    await a.put(`/api/v1/rules/${adult.id}`).send({ enabled: false });
    const s = (await a.get('/api/v1/setup')).body;
    expect(s.ruleSet.rules.find((r: { id: string }) => r.id === adult.id).enabled).toBe(false);
    expect(ruleSetIlV1.rules.find((r) => r.id === adult.id)!.enabled).toBe(true); // the shared data is never mutated
  });
});
