import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildModel, solveHeuristic, toInstance } from '@shift-scheduler/engine';
import type { WeekInput } from '@shift-scheduler/shared';
import { createApp } from '../src/app.ts';
import { memoryRepo } from '../src/repo.ts';

const W = '2026-12-06';
const make = () => createApp({ repo: memoryRepo(), secret: 's', now: () => new Date('2026-12-03T10:00:00Z') });
type A = { shift: string; role: string; employeeId: string; locked: boolean };

async function cafe() {
  const app = make();
  const mgr = request.agent(app);
  await mgr.post('/api/v1/business/demo');
  const board = (await mgr.get(`/api/v1/weeks/${W}/board`)).body as { input: WeekInput };
  const inst = toInstance(board.input);
  const draft = solveHeuristic(buildModel(inst), { seed: 1, iterations: 3000 });
  const good: A[] = draft.assignments.map((a) => ({ shift: `${inst.shifts[a.s]!.day}:${inst.shifts[a.s]!.templateId}`, role: a.role, employeeId: inst.employees[a.e]!.key, locked: false }));
  return { app, mgr, board: board.input, inst, good };
}

describe('board API (4.2)', () => {
  it('assembles the engine input from the saved setup and needs a session', async () => {
    const { app, board } = await cafe();
    expect(board.employees.length).toBeGreaterThan(3);
    expect(board.week.status).toBe('collecting');
    expect((await request(app).get(`/api/v1/weeks/${W}/board`)).status).toBe(401);
  });
  it('answers SETUP_INCOMPLETE for a blank business', async () => {
    const mgr = request.agent(make());
    await mgr.post('/api/v1/business');
    const res = await mgr.get(`/api/v1/weeks/${W}/board`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SETUP_INCOMPLETE');
  });
  it('drops placements of a deleted or deactivated employee and of a deleted shift type, so the week can still be saved', async () => {
    const { mgr, good, board } = await cafe();
    expect((await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: good })).status).toBe(200);
    const [a, b] = [...new Set(good.map((x) => x.employeeId))] as [string, string];
    const tpl = good.find((x) => x.employeeId !== a && x.employeeId !== b)!.shift.split(':')[1]!;
    expect((await mgr.delete(`/api/v1/employees/${a}`)).status).toBe(204);
    const { id: _id, ...off } = { ...board.employees.find((e) => e.id === b)!, active: false };
    expect((await mgr.put(`/api/v1/employees/${b}`).send(off)).status).toBe(200);
    expect((await mgr.delete(`/api/v1/templates/${tpl}`)).status).toBe(204);
    const left = (await mgr.get(`/api/v1/weeks/${W}/board`)).body.input.week.assignments as A[];
    expect(left).toEqual(good.filter((x) => x.employeeId !== a && x.employeeId !== b && x.shift.split(':')[1] !== tpl));
    expect((await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: left.slice(1) })).status).toBe(200);
  });
  it('saves a clean schedule and reads it back', async () => {
    const { mgr, good } = await cafe();
    const put = await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: good });
    expect(put.status).toBe(200);
    expect(put.body.overrides).toEqual([]);
    const back = (await mgr.get(`/api/v1/weeks/${W}/board`)).body;
    expect(back.input.week.assignments).toHaveLength(good.length);
    expect(back.input.week.status).toBe('draft');
  });
  it('refuses a structural error and an unknown reference, always', async () => {
    const { mgr, good } = await cafe();
    const dup = [...good, good[0]!]; // the same person twice on one slot: overfill + double booking
    const r = await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: dup, acknowledge: dup.map((a) => `${a.shift}|${a.role}|${a.employeeId}`) });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('VIOLATES_RULES');
    const ghost = await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: [{ ...good[0]!, employeeId: 'ghost' }] });
    expect(ghost.status).toBe(422);
  });
  it('stores an acknowledged adult break as a flagged override, and refuses it unacknowledged', async () => {
    const { mgr, inst, good } = await cafe();
    const age = new Map(inst.employees.map((e) => [e.key, e.age]));
    const roles = new Map(inst.employees.map((e) => [e.key, e.roles]));
    const day = (k: string) => k.split(':')[0];
    // Give an adult a second shift on a day they already work (by taking over someone else's slot there).
    let bad: typeof good | null = null; let key = '';
    outer: for (const mine of good) {
      if ((age.get(mine.employeeId) ?? 0) < 18) continue;
      for (const other of good) {
        if (other.shift === mine.shift || day(other.shift) !== day(mine.shift) || other.employeeId === mine.employeeId) continue;
        if ((age.get(other.employeeId) ?? 0) < 18 || !roles.get(mine.employeeId)!.includes(other.role)) continue;
        bad = good.map((x) => (x === other ? { ...x, employeeId: mine.employeeId } : x));
        key = `${other.shift}|${other.role}|${mine.employeeId}`;
        break outer;
      }
    }
    expect(bad).not.toBeNull();
    const no = await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: bad });
    expect(no.status).toBe(409);
    expect(no.body.error.code).toBe('NEEDS_OVERRIDE');
    const yes = await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: bad, acknowledge: [key] });
    expect(yes.status).toBe(200);
    expect(yes.body.overrides.length).toBeGreaterThan(0);
    expect(yes.body.overrides[0].codes.length).toBeGreaterThan(0);
    expect((await mgr.get(`/api/v1/weeks/${W}/board`)).body.overrides).toEqual(yes.body.overrides);
  });
  it('never lets a minor rule be acknowledged away', async () => {
    const { mgr, inst, good } = await cafe();
    const minor = inst.employees.find((e) => e.age < 18)!;
    const night = inst.shifts.find((s) => s.closing)!;
    const role = minor.roles[0]!;
    const bad: A = { shift: `${night.day}:${night.templateId}`, role, employeeId: minor.key, locked: true };
    const assignments = [...good.filter((a) => !(a.shift === bad.shift && a.role === role) && a.employeeId !== minor.key), bad];
    const res = await mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments, acknowledge: [`${bad.shift}|${role}|${bad.employeeId}`] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VIOLATES_RULES');
    expect(JSON.stringify(res.body.error.params.violations)).toMatch(/MINOR_NIGHT|MINOR_WEEKLY_REST|MINOR_DAY/);
  });
  it('keeps one business\'s week out of another\'s', async () => {
    const a = await cafe();
    await a.mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments: a.good }).expect(200);
    const other = request.agent(a.app);
    await other.post('/api/v1/business/demo');
    const back = (await other.get(`/api/v1/weeks/${W}/board`)).body;
    expect(back.input.week.assignments).toHaveLength(0);
  });
});
