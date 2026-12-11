// Repositories (AD-8): every method takes businessId first and adds it to every filter. Route handlers never touch
// storage directly. Two implementations: in-memory (tests, dev) and MongoDB (mongoRepo.ts).
import type { Assignment, Availability, Business, Employee, ShiftTemplate } from '@shift-scheduler/shared';

/** Stored link states (AD-9). `expired` is derived from the week, never stored. */
export type LinkState = 'accepting' | 'readonly' | 'revoked';
export interface LinkRecord { tokenHash: string; employeeId: string; weekStart: string; state: LinkState }
export type ResolvedLink = LinkRecord & { businessId: string };
/** A current link plus its generation: how many links this employee had for the week before it (feeds the token derivation). */
export type LinkInfo = LinkRecord & { gen: number };

export interface Links {
  /**
   * Idempotent: if the employee already has a current link for the week it is returned unchanged (`created: false`).
   * Otherwise (or with `rotate`) the old one is revoked and a new one stored; `hashOf(gen)` gives its token hash.
   * A new link never reopens collection: it inherits the old link's state, or `readonly` when the week was closed.
   */
  issue(businessId: string, employeeId: string, weekStart: string, hashOf: (gen: number) => string, rotate?: boolean): Promise<LinkInfo & { created: boolean }>;
  /** The only lookup not scoped by businessId: the token is the capability and yields the businessId (AD-8, AD-9). */
  resolve(tokenHash: string): Promise<ResolvedLink | null>;
  /** The current (not revoked) link per employee for the week. */
  list(businessId: string, weekStart: string): Promise<LinkInfo[]>;
  revoke(businessId: string, employeeId: string, weekStart: string): Promise<boolean>;
  /** Moves every accepting link of the week to readonly; returns how many. */
  closeWeek(businessId: string, weekStart: string): Promise<number>;
}
export interface AvailabilityStore {
  get(businessId: string, employeeId: string, weekStart: string): Promise<Availability | null>;
  put(businessId: string, a: Availability): Promise<void>;
  list(businessId: string, weekStart: string): Promise<Availability[]>;
}

/** A manual change that breaks a rule the manager acknowledged (INV-9): flagged, never silent. */
export interface Override { shift: string; role: string; employeeId: string; codes: string[] }
/** The saved board for one week (E04). Published versions come with E05. */
export interface StoredWeek { weekStart: string; status: 'draft'; assignments: Assignment[]; overrides: Override[]; updatedAt: string }
export interface Weeks {
  get(businessId: string, weekStart: string): Promise<StoredWeek | null>;
  put(businessId: string, week: StoredWeek): Promise<void>;
}

/** An immutable, numbered snapshot of a published week (AD-10, INV-10). Written only by the publish service. */
export interface PublishedVersion {
  weekStart: string; n: number; assignments: Assignment[]; overrideAcks: Override[];
  /** Employees whose shifts differ from the previous version (all assigned ones for version 1). */
  affectedEmployeeIds: string[]; publishedAt: string;
}
export interface Published {
  /** Stores the next version (n = latest + 1) and returns it. Versions are never updated. */
  append(businessId: string, v: Omit<PublishedVersion, 'n'>): Promise<PublishedVersion>;
  /** Every version of the week, oldest first. */
  list(businessId: string, weekStart: string): Promise<PublishedVersion[]>;
  current(businessId: string, weekStart: string): Promise<PublishedVersion | null>;
  /** The manager resent the link to this affected employee for that version (kept apart so versions stay immutable). */
  markResent(businessId: string, weekStart: string, n: number, employeeId: string): Promise<void>;
  resent(businessId: string, weekStart: string, n: number): Promise<string[]>;
}

/** Every business the API creates is a demo sandbox (AD-7, INV-4): it lives 24 h, then all its documents are deleted. */
export const SANDBOX_TTL_MS = 24 * 3600 * 1000;
export interface SandboxRecord { businessId: string; createdAt: string; expiresAt: string }
export interface Sandboxes {
  /** Registers the business as a sandbox that expires `SANDBOX_TTL_MS` after `now`. */
  create(businessId: string, now: Date): Promise<SandboxRecord>;
  /** True only for a registered sandbox that has not expired: the gate for every session and every employee link. */
  isActive(businessId: string, now: Date): Promise<boolean>;
  /** Deletes every document of every sandbox that expired at `now` (all collections); returns their ids. */
  purgeExpired(now: Date): Promise<string[]>;
  /** Deletes one sandbox and all its documents (demo reset). Returns false, and deletes nothing, when the business is not a registered sandbox. */
  purge(businessId: string): Promise<boolean>;
}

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
  links: Links;
  availability: AvailabilityStore;
  weeks: Weeks;
  published: Published;
  sandboxes: Sandboxes;
}

function memoryScoped<T extends { id: string }>(): Scoped<T> & { drop(businessId: string): void } {
  const byBusiness = new Map<string, Map<string, T>>();
  const of = (bid: string) => byBusiness.get(bid) ?? byBusiness.set(bid, new Map()).get(bid)!;
  return {
    drop(bid) { byBusiness.delete(bid); },
    async list(bid) { return structuredClone([...of(bid).values()]); },
    async get(bid, id) { const x = of(bid).get(id); return x ? structuredClone(x) : null; },
    async put(bid, item) { of(bid).set(item.id, structuredClone(item)); },
    async remove(bid, id) { return of(bid).delete(id); },
  };
}

export function memoryRepo(): Repo {
  const businesses = new Map<string, Business>();
  const toggles = new Map<string, Record<string, boolean>>();
  const links: ResolvedLink[] = [];
  const avail = new Map<string, Availability>();
  const weeks = new Map<string, StoredWeek>();
  const versions: (PublishedVersion & { businessId: string })[] = [];
  const resentMarks = new Set<string>();
  const akey = (b: string, e: string, w: string) => `${b}|${e}|${w}`;
  const employees = memoryScoped<Employee>();
  const templates = memoryScoped<ShiftTemplate>();
  const sandboxes = new Map<string, SandboxRecord>();
  /** Every document of one business, in every collection. */
  const dropBusiness = (bid: string) => {
    businesses.delete(bid); toggles.delete(bid); employees.drop(bid); templates.drop(bid);
    for (let i = links.length - 1; i >= 0; i--) if (links[i]!.businessId === bid) links.splice(i, 1);
    for (const k of [...avail.keys()]) if (k.startsWith(`${bid}|`)) avail.delete(k);
    for (const k of [...weeks.keys()]) if (k.startsWith(`${bid}|`)) weeks.delete(k);
    for (let i = versions.length - 1; i >= 0; i--) if (versions[i]!.businessId === bid) versions.splice(i, 1);
    for (const k of [...resentMarks]) if (k.startsWith(`${bid}|`)) resentMarks.delete(k);
    sandboxes.delete(bid);
  };
  return {
    async createBusiness(b) { businesses.set(b.id, structuredClone(b)); },
    async getBusiness(bid) { const b = businesses.get(bid); return b ? structuredClone(b) : null; },
    async saveBusiness(bid, b) { if (b.id !== bid) throw new Error('business id mismatch'); if (businesses.has(bid)) businesses.set(bid, structuredClone(b)); },
    employees,
    templates,
    async getRuleToggles(bid) { return { ...(toggles.get(bid) ?? {}) }; },
    async setRuleToggle(bid, ruleId, enabled) { toggles.set(bid, { ...(toggles.get(bid) ?? {}), [ruleId]: enabled }); },
    links: {
      async issue(bid, employeeId, weekStart, hashOf, rotate = false) {
        const mine = links.filter((l) => l.businessId === bid && l.employeeId === employeeId && l.weekStart === weekStart);
        const active = mine.find((l) => l.state !== 'revoked');
        if (active && !rotate) return { tokenHash: active.tokenHash, employeeId, weekStart, state: active.state, gen: mine.indexOf(active), created: false };
        const closed = links.some((l) => l.businessId === bid && l.weekStart === weekStart && l.state === 'readonly');
        const state: LinkState = active?.state ?? (closed ? 'readonly' : 'accepting');
        if (active) active.state = 'revoked';
        const rec = { businessId: bid, employeeId, weekStart, tokenHash: hashOf(mine.length), state };
        links.push(rec);
        return { tokenHash: rec.tokenHash, employeeId, weekStart, state, gen: mine.length, created: true };
      },
      async resolve(tokenHash) { const l = links.find((x) => x.tokenHash === tokenHash); return l ? { ...l } : null; },
      async list(bid, weekStart) {
        const week = links.filter((l) => l.businessId === bid && l.weekStart === weekStart);
        return week.filter((l) => l.state !== 'revoked').map((l) => { const { businessId: _b, ...rest } = l; return { ...rest, gen: week.filter((x) => x.employeeId === l.employeeId).indexOf(l) }; });
      },
      async revoke(bid, employeeId, weekStart) {
        const cur = links.filter((l) => l.businessId === bid && l.employeeId === employeeId && l.weekStart === weekStart && l.state !== 'revoked');
        cur.forEach((l) => { l.state = 'revoked'; });
        return cur.length > 0;
      },
      async closeWeek(bid, weekStart) {
        const cur = links.filter((l) => l.businessId === bid && l.weekStart === weekStart && l.state === 'accepting');
        cur.forEach((l) => { l.state = 'readonly'; });
        return cur.length;
      },
    },
    availability: {
      async get(bid, e, w) { const a = avail.get(akey(bid, e, w)); return a ? structuredClone(a) : null; },
      async put(bid, a) { avail.set(akey(bid, a.employeeId, a.weekStart), structuredClone(a)); },
      async list(bid, w) { return [...avail.entries()].filter(([k]) => k.startsWith(`${bid}|`) && k.endsWith(`|${w}`)).map(([, a]) => structuredClone(a)); },
    },
    weeks: {
      async get(bid, w) { const x = weeks.get(akey(bid, '', w)); return x ? structuredClone(x) : null; },
      async put(bid, x) { weeks.set(akey(bid, '', x.weekStart), structuredClone(x)); },
    },
    published: {
      async append(bid, v) {
        const mine = versions.filter((x) => x.businessId === bid && x.weekStart === v.weekStart);
        const full = { ...structuredClone(v), n: mine.length + 1 };
        versions.push({ ...full, businessId: bid });
        return structuredClone(full);
      },
      async list(bid, w) { return versions.filter((x) => x.businessId === bid && x.weekStart === w).map(({ businessId: _b, ...v }) => structuredClone(v)); },
      async current(bid, w) { const all = versions.filter((x) => x.businessId === bid && x.weekStart === w); const v = all[all.length - 1]; if (!v) return null; const { businessId: _b, ...rest } = v; return structuredClone(rest); },
      async markResent(bid, w, n, e) { resentMarks.add(`${bid}|${w}|${n}|${e}`); },
      async resent(bid, w, n) { return [...resentMarks].filter((k) => k.startsWith(`${bid}|${w}|${n}|`)).map((k) => k.split('|')[3]!); },
    },
    sandboxes: {
      async create(bid, now) {
        const rec = { businessId: bid, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + SANDBOX_TTL_MS).toISOString() };
        sandboxes.set(bid, rec);
        return { ...rec };
      },
      async isActive(bid, now) { const r = sandboxes.get(bid); return !!r && r.expiresAt > now.toISOString(); },
      async purgeExpired(now) {
        const gone = [...sandboxes.values()].filter((r) => r.expiresAt <= now.toISOString()).map((r) => r.businessId);
        gone.forEach(dropBusiness);
        return gone;
      },
      async purge(bid) { if (!sandboxes.has(bid)) return false; dropBusiness(bid); return true; },
    },
  };
}
