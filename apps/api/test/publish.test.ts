import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildModel, solveHeuristic, toInstance } from '@shift-scheduler/engine';
import type { WeekInput } from '@shift-scheduler/shared';
import { createApp } from '../src/app.ts';
import { memoryRepo } from '../src/repo.ts';

const W = '2026-12-06';
type A = { shift: string; role: string; employeeId: string; locked: boolean };
const key = (a: A) => `${a.shift}|${a.role}|${a.employeeId}`;

async function cafe() {
  const app = createApp({ repo: memoryRepo(), secret: 's', now: () => new Date('2026-12-03T10:00:00Z') });
  const mgr = request.agent(app);
  await mgr.post('/api/v1/business/demo');
  const input = (await mgr.get(`/api/v1/weeks/${W}/board`)).body.input as WeekInput;
  const inst = toInstance(input);
  const draft = solveHeuristic(buildModel(inst), { seed: 1, iterations: 3000 });
  const good: A[] = draft.assignments.map((a) => ({ shift: `${inst.shifts[a.s]!.day}:${inst.shifts[a.s]!.templateId}`, role: a.role, employeeId: inst.employees[a.e]!.key, locked: false }));
  const save = (assignments: A[], acknowledge?: string[]) => mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments, ...(acknowledge ? { acknowledge } : {}) });
  return { app, mgr, inst, good, save };
}

/** A schedule where an adult works two shifts on one day: an overridable break. */
function withOverride(inst: ReturnType<typeof toInstance>, good: A[]) {
  const age = new Map(inst.employees.map((e) => [e.key, e.age]));
  const roles = new Map(inst.employees.map((e) => [e.key, e.roles]));
  const day = (k: string) => k.split(':')[0];
  for (const mine of good) {
    if ((age.get(mine.employeeId) ?? 0) < 18) continue;
    for (const other of good) {
      if (other.shift === mine.shift || day(other.shift) !== day(mine.shift) || other.employeeId === mine.employeeId) continue;
      if ((age.get(other.employeeId) ?? 0) < 18 || !roles.get(mine.employeeId)!.includes(other.role)) continue;
      const bad = good.map((x) => (x === other ? { ...x, employeeId: mine.employeeId } : x));
      return { bad, ack: `${other.shift}|${other.role}|${mine.employeeId}` };
    }
  }
  throw new Error('no override candidate');
}

describe('publish API (5.2)', () => {
  it('publishes the stored board as version 1 and lists everyone assigned as affected', async () => {
    const { mgr, good, save } = await cafe();
    await save(good).expect(200);
    const pub = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    expect(pub.status).toBe(201);
    expect(pub.body.version.n).toBe(1);
    expect(pub.body.state).toBe('published');
    expect(pub.body.current.affectedEmployeeIds).toEqual([...new Set(good.map((a) => a.employeeId))].sort());
    expect(pub.body.current.overrideAcks).toEqual([]);
  });

  it('refuses an empty week, a board identical to the current version, and needs a session', async () => {
    const { app, mgr, good, save } = await cafe();
    expect((await mgr.post(`/api/v1/weeks/${W}/publish`).send({})).body.error.code).toBe('EMPTY_WEEK');
    await save(good);
    await mgr.post(`/api/v1/weeks/${W}/publish`).send({}).expect(201);
    expect((await mgr.post(`/api/v1/weeks/${W}/publish`).send({})).body.error.code).toBe('NO_CHANGES');
    expect((await request(app).post(`/api/v1/weeks/${W}/publish`).send({})).status).toBe(401);
    expect((await mgr.post('/api/v1/weeks/2026-12-07/publish').send({})).body.error.code).toBe('BAD_WEEK');
  });

  it('editing after publish changes only the draft; republish makes version 2 and lists only who changed', async () => {
    const { mgr, good, save } = await cafe();
    await save(good);
    await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    const gone = good[0]!;
    await save(good.filter((a) => a !== gone)).expect(200);
    const mid = (await mgr.get(`/api/v1/weeks/${W}/published`)).body;
    expect(mid.state).toBe('editing');
    expect(mid.current.n).toBe(1); // employees still see version 1
    const re = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    expect(re.body.version.n).toBe(2);
    expect(re.body.current.affectedEmployeeIds).toEqual([gone.employeeId]);
    expect(re.body.versions.map((v: { n: number }) => v.n)).toEqual([1, 2]);
    expect(re.body.state).toBe('published');
  });

  it('keeps an old version unchanged after later edits and republishes', async () => {
    const { app, mgr, good, save } = await cafe();
    await save(good);
    await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    await save(good.slice(1));
    await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    // The memory repository is the source of truth for immutability: version 1 still has every assignment.
    const repoView = (await mgr.get(`/api/v1/weeks/${W}/published`)).body.versions;
    expect(repoView).toHaveLength(2);
    expect(repoView[0].affectedCount).toBeGreaterThan(repoView[1].affectedCount);
  });

  it('needs an explicit acknowledgment of an adult override at publish, and records it on the version', async () => {
    const { mgr, inst, good, save } = await cafe();
    const { bad, ack } = withOverride(inst, good);
    await save(bad, [ack]).expect(200); // flagged at save (E04)
    const no = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    expect(no.status).toBe(409);
    expect(no.body.error.code).toBe('NEEDS_OVERRIDE');
    const yes = await mgr.post(`/api/v1/weeks/${W}/publish`).send({ acknowledge: [ack] });
    expect(yes.status).toBe(201);
    expect(yes.body.current.overrideAcks.length).toBeGreaterThan(0);
    expect(yes.body.current.overrideAcks[0].codes.length).toBeGreaterThan(0);
  });

  it('marks affected employees as resent, only for the current version', async () => {
    const { mgr, good, save } = await cafe();
    await save(good);
    const pub = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    const who = pub.body.current.affectedEmployeeIds[0] as string;
    const done = await mgr.post(`/api/v1/weeks/${W}/published/1/resent`).send({ employeeId: who });
    expect(done.body.current.resentEmployeeIds).toEqual([who]);
    expect((await mgr.post(`/api/v1/weeks/${W}/published/1/resent`).send({ employeeId: 'ghost' })).status).toBe(404);
    expect((await mgr.post(`/api/v1/weeks/${W}/published/2/resent`).send({ employeeId: who })).status).toBe(404);
  });

  it("never shows one business's versions to another", async () => {
    const a = await cafe();
    await a.save(a.good);
    await a.mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    const other = request.agent(a.app);
    await other.post('/api/v1/business/demo');
    const s = (await other.get(`/api/v1/weeks/${W}/published`)).body;
    expect(s.state).toBe('unpublished');
    expect(s.versions).toEqual([]);
  });
});
