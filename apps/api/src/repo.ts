// Repositories (AD-8): every method takes businessId first and adds it to every filter. Route handlers never touch
// storage directly. Two implementations: in-memory (tests, dev) and MongoDB (mongoRepo.ts).
import type { Business, Employee, ShiftTemplate } from '@shift-scheduler/shared';

export interface Scoped<T extends { id: string }> {
  list(businessId: string): Promise<T[]>;
  get(businessId: string, id: string): Promise<T | null>;
  put(businessId: string, item: T): Promise<void>;
  remove(businessId: string, id: string): Promise<boolean>;
}

export interface Repo {
  createBusiness(business: Business): Promise<void>;
  getBusiness(businessId: string): Promise<Business | null>;
  saveBusiness(businessId: string, business: Business): Promise<void>;
  employees: Scoped<Employee>;
  templates: Scoped<ShiftTemplate>;
  /** Per-business overrides of `rule.enabled` (E02 story 2.4). */
  getRuleToggles(businessId: string): Promise<Record<string, boolean>>;
  setRuleToggle(businessId: string, ruleId: string, enabled: boolean): Promise<void>;
}

function memoryScoped<T extends { id: string }>(): Scoped<T> {
  const byBusiness = new Map<string, Map<string, T>>();
  const of = (bid: string) => byBusiness.get(bid) ?? byBusiness.set(bid, new Map()).get(bid)!;
  return {
    async list(bid) { return structuredClone([...of(bid).values()]); },
    async get(bid, id) { const x = of(bid).get(id); return x ? structuredClone(x) : null; },
    async put(bid, item) { of(bid).set(item.id, structuredClone(item)); },
    async remove(bid, id) { return of(bid).delete(id); },
  };
}

export function memoryRepo(): Repo {
  const businesses = new Map<string, Business>();
  const toggles = new Map<string, Record<string, boolean>>();
  return {
    async createBusiness(b) { businesses.set(b.id, structuredClone(b)); },
    async getBusiness(bid) { const b = businesses.get(bid); return b ? structuredClone(b) : null; },
    async saveBusiness(bid, b) { if (b.id !== bid) throw new Error('business id mismatch'); if (businesses.has(bid)) businesses.set(bid, structuredClone(b)); },
    employees: memoryScoped<Employee>(),
    templates: memoryScoped<ShiftTemplate>(),
    async getRuleToggles(bid) { return { ...(toggles.get(bid) ?? {}) }; },
    async setRuleToggle(bid, ruleId, enabled) { toggles.set(bid, { ...(toggles.get(bid) ?? {}), [ruleId]: enabled }); },
  };
}
