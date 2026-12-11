// Contract every repository must satisfy (AD-8): nothing is visible across businesses, in either direction.
import { describe, expect, it } from 'vitest';
import { blankBusiness, demoCafe } from '@shift-scheduler/shared';
import type { Repo } from '../src/repo.ts';

export function repoContract(name: string, make: () => Promise<Repo>) {
  describe(`repository contract: ${name}`, () => {
    it('isolates every method by businessId', async () => {
      const repo = await make();
      const demo = demoCafe('2026-12-06');
      const a = blankBusiness(`a-${Date.now()}`, 'A');
      const b = blankBusiness(`b-${Date.now()}`, 'B');
      await repo.createBusiness(a);
      await repo.createBusiness(b);
      const emp = demo.employees[0]!;
      const tpl = demo.templates[0]!;
      await repo.employees.put(a.id, emp);
      await repo.templates.put(a.id, tpl);
      await repo.setRuleToggle(a.id, 'A7', false);

      expect(await repo.employees.list(a.id)).toEqual([emp]);
      expect(await repo.employees.list(b.id)).toEqual([]);
      expect(await repo.employees.get(b.id, emp.id)).toBeNull();
      expect(await repo.employees.remove(b.id, emp.id)).toBe(false);
      expect(await repo.templates.list(b.id)).toEqual([]);
      expect(await repo.templates.get(b.id, tpl.id)).toBeNull();
      expect(await repo.templates.remove(b.id, tpl.id)).toBe(false);
      expect(await repo.getRuleToggles(b.id)).toEqual({});
      expect(await repo.getRuleToggles(a.id)).toEqual({ A7: false });
      expect(await repo.getBusiness('nobody')).toBeNull();

      // Same item id in two businesses stays two items; saving one never touches the other.
      await repo.employees.put(b.id, { ...emp, name: 'Other' });
      expect((await repo.employees.get(a.id, emp.id))!.name).toBe(emp.name);
      await repo.saveBusiness(b.id, { ...b, name: 'B2' });
      expect((await repo.getBusiness(a.id))!.name).toBe('A');
      expect((await repo.getBusiness(b.id))!.name).toBe('B2');

      // Removing in A leaves B; insertion order is kept across updates.
      expect(await repo.employees.remove(a.id, emp.id)).toBe(true);
      expect(await repo.employees.list(b.id)).toHaveLength(1);
      await repo.employees.put(a.id, demo.employees[1]!);
      await repo.employees.put(a.id, demo.employees[2]!);
      await repo.employees.put(a.id, { ...demo.employees[1]!, name: 'Renamed' });
      expect((await repo.employees.list(a.id)).map((e) => e.id)).toEqual([demo.employees[1]!.id, demo.employees[2]!.id]);
    });
    it('links resolve only by hash, rotation revokes the old one, and links and availability are isolated', async () => {
      const repo = await make();
      const tag = `${Date.now()}${Math.random()}`;
      const a = blankBusiness(`la-${tag}`, 'A');
      const b = blankBusiness(`lb-${tag}`, 'B');
      await repo.createBusiness(a);
      await repo.createBusiness(b);
      const w = '2026-12-06';
      const h = (g: number) => `h${g}-${tag}`;
      expect(await repo.links.issue(a.id, 'e1', w, h)).toEqual({ businessId: undefined, employeeId: 'e1', weekStart: w, tokenHash: h(0), state: 'accepting', gen: 0, created: true });
      expect(await repo.links.resolve(h(0))).toEqual({ businessId: a.id, employeeId: 'e1', weekStart: w, tokenHash: h(0), state: 'accepting' });
      expect(await repo.links.resolve('nope')).toBeNull();
      expect(await repo.links.issue(a.id, 'e1', w, h)).toMatchObject({ tokenHash: h(0), gen: 0, created: false }); // idempotent: same link back
      expect(await repo.links.issue(a.id, 'e1', w, h, true)).toMatchObject({ tokenHash: h(1), gen: 1, created: true }); // rotate
      expect((await repo.links.resolve(h(0)))!.state).toBe('revoked');
      expect((await repo.links.list(a.id, w)).map((l) => [l.tokenHash, l.gen])).toEqual([[h(1), 1]]);
      expect(await repo.links.list(b.id, w)).toEqual([]);
      expect(await repo.links.revoke(b.id, 'e1', w)).toBe(false);
      expect(await repo.links.closeWeek(b.id, w)).toBe(0);
      expect(await repo.links.closeWeek(a.id, w)).toBe(1);
      expect((await repo.links.resolve(h(1)))!.state).toBe('readonly');
      expect(await repo.links.issue(a.id, 'e1', w, h)).toMatchObject({ tokenHash: h(1), state: 'readonly', created: false });
      expect(await repo.links.issue(a.id, 'e1', w, h, true)).toMatchObject({ tokenHash: h(2), gen: 2, state: 'readonly' }); // a reset never reopens
      expect(await repo.links.issue(a.id, 'e2', w, h)).toMatchObject({ gen: 0, state: 'readonly' }); // nor does a new link in a closed week
      expect(await repo.links.issue(b.id, 'e2', w, h)).toMatchObject({ state: 'accepting' });
      expect(await repo.links.revoke(a.id, 'e1', w)).toBe(true);
      expect(await repo.links.revoke(a.id, 'e2', w)).toBe(true);
      expect(await repo.links.list(a.id, w)).toEqual([]);

      const av = { employeeId: 'e1', weekStart: w, unavailable: [{ day: 1, start: 420, end: 900 }], prefer: [], avoid: [] };
      await repo.availability.put(a.id, av);
      await repo.availability.put(a.id, { ...av, note: 'later' }); // replaces
      expect(await repo.availability.get(a.id, 'e1', w)).toEqual({ ...av, note: 'later' });
      expect(await repo.availability.get(b.id, 'e1', w)).toBeNull();
      expect(await repo.availability.list(a.id, w)).toHaveLength(1);
      expect(await repo.availability.list(b.id, w)).toEqual([]);
    });
    it('stores a week per business and replaces it on save', async () => {
      const repo = await make();
      const tag = `${Date.now()}${Math.random()}`;
      const a = blankBusiness(`wa-${tag}`, 'A');
      const b = blankBusiness(`wb-${tag}`, 'B');
      await repo.createBusiness(a);
      await repo.createBusiness(b);
      const w = '2026-12-06';
      const wk = { weekStart: w, status: 'draft' as const, assignments: [{ shift: '0:t1', role: 'waiter', employeeId: 'e1', locked: false }], overrides: [], updatedAt: '2026-12-03T10:00:00.000Z' };
      expect(await repo.weeks.get(a.id, w)).toBeNull();
      await repo.weeks.put(a.id, wk);
      await repo.weeks.put(a.id, { ...wk, assignments: [], updatedAt: '2026-12-04T10:00:00.000Z' }); // replaces
      expect((await repo.weeks.get(a.id, w))!.assignments).toEqual([]);
      expect(await repo.weeks.get(b.id, w)).toBeNull();
    });
    it('numbers published versions per business and week, never changes them, and keeps resend marks apart', async () => {
      const repo = await make();
      const tag = `${Date.now()}${Math.random()}`;
      const a = blankBusiness(`pa-${tag}`, 'A');
      const b = blankBusiness(`pb-${tag}`, 'B');
      await repo.createBusiness(a);
      await repo.createBusiness(b);
      const w = '2026-12-06';
      const asg = [{ shift: '0:t1', role: 'waiter', employeeId: 'e1', locked: false }];
      const mk = (affected: string[]) => ({ weekStart: w, assignments: asg, overrideAcks: [], affectedEmployeeIds: affected, publishedAt: '2026-12-04T10:00:00.000Z' });
      expect(await repo.published.current(a.id, w)).toBeNull();
      const v1 = await repo.published.append(a.id, mk(['e1']));
      const v2 = await repo.published.append(a.id, { ...mk(['e2']), assignments: [] });
      expect([v1.n, v2.n]).toEqual([1, 2]);
      expect((await repo.published.append(b.id, mk([]))).n).toBe(1);
      expect((await repo.published.append(a.id, { ...mk([]), weekStart: '2026-12-13' })).n).toBe(1);
      expect((await repo.published.list(a.id, w)).map((v) => v.n)).toEqual([1, 2]);
      expect((await repo.published.list(a.id, w))[0]).toEqual(v1); // unchanged by the later version
      expect((await repo.published.current(a.id, w))!.n).toBe(2);
      await repo.published.markResent(a.id, w, 2, 'e2');
      await repo.published.markResent(a.id, w, 2, 'e2'); // idempotent
      expect(await repo.published.resent(a.id, w, 2)).toEqual(['e2']);
      expect(await repo.published.resent(a.id, w, 1)).toEqual([]);
      expect(await repo.published.resent(b.id, w, 2)).toEqual([]);
      expect(await repo.published.list(b.id, '2026-12-13')).toEqual([]);
    });
  });
}
