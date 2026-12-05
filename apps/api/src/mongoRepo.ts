// MongoDB repository (official driver, no ODM: zod already validates). Every filter carries businessId (AD-8);
// documents are stored as `{ businessId, ...item }` and read back without `_id` / `businessId`.
import { MongoClient, type Collection, type Db } from 'mongodb';
import type { Business, Employee, ShiftTemplate } from '@shift-scheduler/shared';
import type { Repo, Scoped } from './repo.ts';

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
  await Promise.all([
    businesses.createIndex({ businessId: 1 }, { unique: true }),
    employees.createIndex({ businessId: 1, id: 1 }, { unique: true }),
    templates.createIndex({ businessId: 1, id: 1 }, { unique: true }),
    toggles.createIndex({ businessId: 1 }, { unique: true }),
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
  };
}
