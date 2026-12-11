// MongoDB repository (official driver, no ODM: zod already validates). Every filter carries businessId (AD-8);
// documents are stored as `{ businessId, ...item }` and read back without `_id` / `businessId`.
import { MongoClient, type Collection, type Db } from 'mongodb';
import type { Availability, Business, Employee, ShiftTemplate } from '@shift-scheduler/shared';
import { SANDBOX_TTL_MS, type LinkState, type PublishedVersion, type Repo, type ResolvedLink, type Scoped, type StoredWeek } from './repo.ts';

const HIDE = { projection: { _id: 0, businessId: 0 } } as const;

function scoped<T extends { id: string }>(col: Collection): Scoped<T> {
  return {
    async list(bid) { return (await col.find({ businessId: bid }, HIDE).sort({ _seq: 1 }).toArray()).map(strip) as unknown as T[]; },
    async get(bid, id) { return (strip(await col.findOne({ businessId: bid, id }, HIDE)) as unknown as T | null); },
    async put(bid, item) {
      // `_seq` keeps insertion order across updates; it is not part of the domain object.
      await col.updateOne({ businessId: bid, id: item.id }, { $set: { ...item, businessId: bid }, $setOnInsert: { _seq: Date.now() } }, { upsert: true });
    },
    async remove(bid, id) { return (await col.deleteOne({ businessId: bid, id })).deletedCount === 1; },
  };
}
const strip = (d: Record<string, unknown> | null) => { if (d) delete d._seq; return d; };

export async function mongoRepo(uri: string, dbName = 'shift_scheduler'): Promise<Repo & { close(): Promise<void>; db: Db }> {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const businesses = db.collection('businesses');
  const employees = db.collection('employees');
  const templates = db.collection('shiftTemplates');
  const toggles = db.collection('ruleToggles');
  const links = db.collection('constraintLinks');
  const avail = db.collection('availability');
  const weeks = db.collection('weeks');
  const published = db.collection('published');
  const shares = db.collection('publishShares');
  const sandboxes = db.collection('sandboxes');
  /** Every collection that holds business documents: a purge empties all of them for one business. */
  const tenantCollections = [businesses, employees, templates, toggles, links, avail, weeks, published, shares];
  const dropBusiness = async (bid: string) => { await Promise.all(tenantCollections.map((c) => c.deleteMany({ businessId: bid }))); await sandboxes.deleteOne({ businessId: bid }); };
  await Promise.all([
    businesses.createIndex({ businessId: 1 }, { unique: true }),
    employees.createIndex({ businessId: 1, id: 1 }, { unique: true }),
    templates.createIndex({ businessId: 1, id: 1 }, { unique: true }),
    toggles.createIndex({ businessId: 1 }, { unique: true }),
    links.createIndex({ tokenHash: 1 }, { unique: true }),
    links.createIndex({ businessId: 1, weekStart: 1, employeeId: 1 }),
    avail.createIndex({ businessId: 1, weekStart: 1, employeeId: 1 }, { unique: true }),
    weeks.createIndex({ businessId: 1, weekStart: 1 }, { unique: true }),
    published.createIndex({ businessId: 1, weekStart: 1, n: 1 }, { unique: true }),
    shares.createIndex({ businessId: 1, weekStart: 1, n: 1, employeeId: 1 }, { unique: true }),
    sandboxes.createIndex({ businessId: 1 }, { unique: true }),
    sandboxes.createIndex({ expiresAt: 1 }),
  ]);
  return {
    db,
    close: () => client.close(),
    async createBusiness(b: Business) { await businesses.insertOne({ ...b, businessId: b.id }); },
    async getBusiness(bid) { return strip(await businesses.findOne({ businessId: bid }, HIDE)) as unknown as Business | null; },
    async saveBusiness(bid, b) { if (b.id !== bid) throw new Error('business id mismatch'); await businesses.replaceOne({ businessId: bid }, { ...b, businessId: bid }); },
    employees: scoped<Employee>(employees),
    templates: scoped<ShiftTemplate>(templates),
    async getRuleToggles(bid) { const d = await toggles.findOne({ businessId: bid }); return (d?.toggles as Record<string, boolean> | undefined) ?? {}; },
    async setRuleToggle(bid, ruleId, enabled) { await toggles.updateOne({ businessId: bid }, { $set: { [`toggles.${ruleId}`]: enabled } }, { upsert: true }); },
    links: {
      async issue(bid, employeeId, weekStart, hashOf, rotate = false) {
        const mine = (await links.find({ businessId: bid, employeeId, weekStart }, { projection: { _id: 0 } }).sort({ _id: 1 }).toArray()) as unknown as ResolvedLink[];
        const active = mine.find((l) => l.state !== 'revoked');
        if (active && !rotate) return { tokenHash: active.tokenHash, employeeId, weekStart, state: active.state, gen: mine.indexOf(active), created: false };
        const closed = (await links.countDocuments({ businessId: bid, weekStart, state: 'readonly' })) > 0;
        const state: LinkState = active?.state ?? (closed ? 'readonly' : 'accepting');
        if (active) await links.updateMany({ businessId: bid, employeeId, weekStart }, { $set: { state: 'revoked' } });
        const tokenHash = hashOf(mine.length);
        await links.insertOne({ businessId: bid, employeeId, weekStart, tokenHash, state });
        return { tokenHash, employeeId, weekStart, state, gen: mine.length, created: true };
      },
      async resolve(tokenHash) { return (await links.findOne({ tokenHash }, { projection: { _id: 0 } })) as unknown as ResolvedLink | null; },
      async list(bid, weekStart) {
        const week = (await links.find({ businessId: bid, weekStart }, { projection: { _id: 0 } }).sort({ _id: 1 }).toArray()) as unknown as ResolvedLink[];
        return week.filter((l) => l.state !== 'revoked').map((l) => { const { businessId: _b, ...rest } = l; return { ...rest, gen: week.filter((x) => x.employeeId === l.employeeId).indexOf(l) }; });
      },
      async revoke(bid, employeeId, weekStart) { return (await links.updateMany({ businessId: bid, employeeId, weekStart, state: { $ne: 'revoked' } }, { $set: { state: 'revoked' } })).modifiedCount > 0; },
      async closeWeek(bid, weekStart) { return (await links.updateMany({ businessId: bid, weekStart, state: 'accepting' }, { $set: { state: 'readonly' } })).modifiedCount; },
    },
    availability: {
      async get(bid, employeeId, weekStart) { return (await avail.findOne({ businessId: bid, employeeId, weekStart }, HIDE)) as unknown as Availability | null; },
      async put(bid, a) { await avail.replaceOne({ businessId: bid, employeeId: a.employeeId, weekStart: a.weekStart }, { ...a, businessId: bid }, { upsert: true }); },
      async list(bid, weekStart) { return (await avail.find({ businessId: bid, weekStart }, HIDE).toArray()) as unknown as Availability[]; },
    },
    weeks: {
      async get(bid, weekStart) { return (await weeks.findOne({ businessId: bid, weekStart }, HIDE)) as unknown as StoredWeek | null; },
      async put(bid, w) { await weeks.replaceOne({ businessId: bid, weekStart: w.weekStart }, { ...w, businessId: bid }, { upsert: true }); },
    },
    published: {
      async append(bid, v) {
        for (let attempt = 0; attempt < 5; attempt++) { // a concurrent publish takes the same n: the unique index refuses it, retry
          const last = await published.find({ businessId: bid, weekStart: v.weekStart }).sort({ n: -1 }).limit(1).next();
          const full = { ...v, n: ((last?.n as number | undefined) ?? 0) + 1 };
          try { await published.insertOne({ ...full, businessId: bid }); return full as PublishedVersion; } catch (e) { if ((e as { code?: number }).code !== 11000) throw e; }
        }
        throw new Error('publish conflict');
      },
      async list(bid, w) { return (await published.find({ businessId: bid, weekStart: w }, HIDE).sort({ n: 1 }).toArray()) as unknown as PublishedVersion[]; },
      async current(bid, w) { return (await published.find({ businessId: bid, weekStart: w }, HIDE).sort({ n: -1 }).limit(1).next()) as unknown as PublishedVersion | null; },
      async markResent(bid, w, n, e) { await shares.updateOne({ businessId: bid, weekStart: w, n, employeeId: e }, { $setOnInsert: { at: new Date() } }, { upsert: true }); },
      async resent(bid, w, n) { return (await shares.find({ businessId: bid, weekStart: w, n }).toArray()).map((d) => d.employeeId as string); },
    },
    sandboxes: {
      async create(bid, now) {
        const rec = { businessId: bid, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + SANDBOX_TTL_MS).toISOString() };
        await sandboxes.replaceOne({ businessId: bid }, rec, { upsert: true });
        return rec;
      },
      async isActive(bid, now) { return (await sandboxes.countDocuments({ businessId: bid, expiresAt: { $gt: now.toISOString() } })) > 0; },
      async purgeExpired(now) {
        const gone = (await sandboxes.find({ expiresAt: { $lte: now.toISOString() } }).toArray()).map((d) => d.businessId as string);
        for (const bid of gone) await dropBusiness(bid);
        return gone;
      },
      async purge(bid) { if ((await sandboxes.countDocuments({ businessId: bid })) === 0) return false; await dropBusiness(bid); return true; },
    },
  };
}
