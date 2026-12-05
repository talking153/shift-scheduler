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
  });
}
