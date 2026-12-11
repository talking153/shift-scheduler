import { createApp } from './app.ts';
import { memoryRepo } from './repo.ts';

// MONGODB_URI (apps/api/.env, never committed; see apps/api/.env.example) selects MongoDB; without it the API keeps data in memory.
const uri = process.env.MONGODB_URI;
const repo = uri ? await (await import('./mongoRepo.ts')).mongoRepo(uri) : memoryRepo();
const port = Number(process.env.PORT ?? 3001);
createApp({ repo }).listen(port, () => console.log(`api on http://localhost:${port} (${uri ? 'mongodb' : 'memory'})`));
// Expired sandboxes are also swept on a timer, so storage stays bounded when nobody creates a new one (AD-7).
setInterval(() => { repo.sandboxes.purgeExpired(new Date()).catch((e) => console.error(JSON.stringify({ level: 'error', msg: String(e?.message ?? e).slice(0, 200) }))); }, 3600_000).unref();
