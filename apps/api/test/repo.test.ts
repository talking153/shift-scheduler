import { afterAll } from 'vitest';
import { memoryRepo } from '../src/repo.ts';
import { repoContract } from './repo.contract.ts';

repoContract('memory', async () => memoryRepo());

// The MongoDB run needs a server: `MONGODB_URI=mongodb://127.0.0.1:27017 npm test` (skipped otherwise; CI sets it).
if (process.env.MONGODB_URI) {
  const { mongoRepo } = await import('../src/mongoRepo.ts');
  const repos: Awaited<ReturnType<typeof mongoRepo>>[] = [];
  repoContract('mongodb', async () => { const r = await mongoRepo(process.env.MONGODB_URI!, `shift_scheduler_test_${Date.now()}`); repos.push(r); return r; });
  afterAll(async () => { for (const r of repos) { await r.db.dropDatabase(); await r.close(); } });
}
