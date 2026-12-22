import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildModel, solveHeuristic, toInstance } from '@shift-scheduler/engine';
import type { WeekInput } from '@shift-scheduler/shared';
import { createApp } from '../src/app.ts';
import { memoryRepo } from '../src/repo.ts';

const W = '2026-12-06'; // outside the weeks the demo seeds with answers (the clock is in November)
const make = () => createApp({ repo: memoryRepo(), secret: 's', now: () => new Date('2026-11-19T10:00:00Z') });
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

describe('a setup change under an existing week', () => {
  const put = (mgr: ReturnType<typeof request.agent>, assignments: A[], acknowledge: string[] = []) => mgr.put(`/api/v1/weeks/${W}/board`).send({ assignments, acknowledge });
  /** Fewer baristas in every weekday morning than the saved week has. */
  async function overfilled(count: number) {
    const c = await cafe();
    await put(c.mgr, c.good).expect(200);
    const { id: _id, ...tpl } = c.board.templates.find((t) => t.id === 'wd-morning')!;
    const { barista: _b, ...rest } = tpl.staffing;
    await c.mgr.put('/api/v1/templates/wd-morning').send({ ...tpl, staffing: count ? { ...rest, barista: count } : rest }).expect(200);
    const over = c.good.filter((a) => a.shift.endsWith(':wd-morning') && a.role === 'barista');
    expect(new Set(over.map((a) => a.shift)).size).toBeGreaterThan(1); // several shifts at once: one removal can't clear them all
    return { ...c, over };
  }

  it('fewer people needed than placed: other edits and reductions save, adding to it does not, publishing is refused by name', async () => {
    const { mgr, good, over } = await overfilled(1);
    const other = good.find((a) => a.shift.endsWith(':sat-morning'))!;
    const edited = good.filter((a) => a !== other);
    await put(mgr, edited).expect(200); // an unrelated shift
    const reduced = edited.filter((a) => a !== over[0]);
    await put(mgr, reduced).expect(200); // fixes one of several
    const back = await put(mgr, edited); // adding the extra person again is a new violation
    expect(back.status).toBe(422);
    expect(back.body.error.params.violations).toMatchObject([{ code: 'OVERFILL', shifts: [over[0]!.shift], role: 'barista' }]);

    const pub = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    expect(pub.status).toBe(422);
    const left = over.map((a) => a.shift).filter((x, i, l) => l.indexOf(x) !== i && x !== over[0]!.shift);
    expect(new Set(pub.body.error.params.violations.map((v: { shifts: string[] }) => v.shifts[0]))).toEqual(new Set(left));

    const seen = new Set<string>();
    const clean = reduced.filter((a) => { if (!over.includes(a)) return true; if (seen.has(a.shift)) return false; seen.add(a.shift); return true; });
    await put(mgr, clean).expect(200);
    await mgr.post(`/api/v1/weeks/${W}/publish`).send({}).expect(201);
  });

  it('making an existing excess bigger is refused', async () => {
    const { mgr, good, over, inst } = await overfilled(0);
    const shift = over[0]!.shift, day = shift.split(':')[0];
    const extra = inst.employees.find((e) => e.age >= 18 && e.roles.includes('barista') && !good.some((a) => a.employeeId === e.key && a.shift === shift))!;
    const next = good.filter((a) => a.employeeId !== extra.key || a.shift.split(':')[0] !== day).concat({ shift, role: 'barista', employeeId: extra.key, locked: true });
    const r = await put(mgr, next);
    expect(r.status).toBe(422);
    expect(r.body.error.params.violations.some((v: { code: string }) => v.code === 'OVERFILL')).toBe(true);
  });

  it('a role taken from a scheduled employee: other edits save, a new placement in that role does not, publishing is refused', async () => {
    const { mgr, good, board } = await cafe();
    await put(mgr, good).expect(200);
    const who = board.employees.find((e) => e.roles.length > 1 && e.roles.some((r) => good.filter((a) => a.employeeId === e.id && a.role === r).length > 1))!;
    const role = who.roles.find((r) => good.filter((a) => a.employeeId === who.id && a.role === r).length > 1)!;
    const { id: _id, ...body } = who;
    await mgr.put(`/api/v1/employees/${who.id}`).send({ ...body, roles: who.roles.filter((r) => r !== role) }).expect(200);
    const mine = good.filter((a) => a.employeeId === who.id && a.role === role);
    const other = good.find((a) => a.employeeId !== who.id)!;
    const edited = good.filter((a) => a !== other);
    await put(mgr, edited).expect(200);
    const reduced = edited.filter((a) => a !== mine[0]);
    await put(mgr, reduced).expect(200);
    expect((await put(mgr, edited)).status).toBe(422); // back into a role they no longer have
    const pub = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
    expect(pub.status).toBe(422);
    expect(pub.body.error.params.violations[0]).toMatchObject({ code: 'ROLE', employeeId: who.id, role });
    await put(mgr, reduced.filter((a) => !mine.includes(a))).expect(200);
    await mgr.post(`/api/v1/weeks/${W}/publish`).send({}).expect(201);
  });

  it('an adult limit that a setup change broke does not block other edits either, but needs a decision before publishing', async () => {
    const { mgr, good, board, inst } = await cafe();
    await put(mgr, good).expect(200);
    const who = board.employees.find((e) => inst.employees.some((x) => x.key === e.id && x.age >= 18) && good.filter((a) => a.employeeId === e.id).length > 2)!;
    const { id: _id, ...body } = who;
    await mgr.put(`/api/v1/employees/${who.id}`).send({ ...body, maxWeekH: 8 }).expect(200);
    const other = good.find((a) => a.employeeId !== who.id)!;
    await put(mgr, good.filter((a) => a !== other)).expect(200);
    expect((await mgr.post(`/api/v1/weeks/${W}/publish`).send({})).status).toBe(409);
  });

  describe('two or more minors\' violations caused by a setup change', () => {
    async function broken() {
      const c = await cafe();
      const minors = c.inst.employees.filter((e) => e.age < 18);
      // One afternoon shift for each minor (another day each), then the shift type is changed to end at 01:00.
      const slots = c.good.filter((a) => a.shift.endsWith(':wd-afternoon') && a.role === 'waiter').slice(0, minors.length);
      const rest = c.good.filter((a) => !slots.includes(a) && !minors.some((m) => m.key === a.employeeId));
      const start = [...rest, ...slots.map((a, i) => ({ ...a, employeeId: minors[i]!.key }))];
      await put(c.mgr, start).expect(200);
      const { id: _id, ...tpl } = c.board.templates.find((t) => t.id === 'wd-afternoon')!;
      await c.mgr.put('/api/v1/templates/wd-afternoon').send({ ...tpl, end: 25 * 60 }).expect(200);
      const bad = start.filter((a) => minors.some((m) => m.key === a.employeeId));
      expect(bad.length).toBeGreaterThan(1);
      return { ...c, start, bad };
    }
    const minorsIn = (r: { body: { error: { params: { violations: { code: string }[] } } } }) => r.body.error.params.violations.some((v) => v.code.startsWith('MINOR_'));

    it('can be removed one by one, and so can anything unrelated', async () => {
      const { mgr, start, bad } = await broken();
      let now = start.filter((a) => a !== start.find((x) => !bad.includes(x)));
      await put(mgr, now).expect(200);
      expect((await mgr.post(`/api/v1/weeks/${W}/publish`).send({})).status).toBe(422);
      for (const a of bad) { now = now.filter((x) => x !== a); await put(mgr, now).expect(200); }
      // The later end also breaks an adult's rest; only that, which the manager may accept, is left to decide on.
      const pub = await mgr.post(`/api/v1/weeks/${W}/publish`).send({});
      expect(pub.status).toBe(409);
      expect(pub.body.error.params.violations.every((v: { overridable: boolean }) => v.overridable)).toBe(true);
    });

    it('adding, moving or swapping anyone stays refused while one remains, also together with a removal', async () => {
      const { mgr, start, bad } = await broken();
      const free = start.find((a) => !bad.includes(a) && a.shift.endsWith(':sat-morning') && a.role === 'cook')!;
      const less = start.filter((a) => a !== free);
      await put(mgr, less).expect(200);
      const add = await put(mgr, [...less, free]);
      expect(add.status).toBe(422);
      expect(minorsIn(add)).toBe(true);
      const from = less.find((a) => !bad.includes(a) && a.role === 'cook')!;
      const move = await put(mgr, less.map((a) => (a === from ? { ...a, shift: free.shift } : a)));
      expect(move.status).toBe(422);
      const [x, y] = less.filter((a) => a.role === 'cook' && !bad.includes(a)) as [A, A];
      const swap = await put(mgr, less.map((a) => (a === x ? { ...a, employeeId: y.employeeId } : a === y ? { ...a, employeeId: x.employeeId } : a)));
      expect(swap.status).toBe(422);
      const both = await put(mgr, [...less.filter((a) => a !== bad[0]), free]); // removes one violation, but also adds
      expect(both.status).toBe(422);
      expect(minorsIn(both)).toBe(true);
      const twice = await put(mgr, [...less.slice(2), less[2]!]); // shorter, yet someone is on the list twice
      expect(twice.status).toBe(422);
    });
  });
});
