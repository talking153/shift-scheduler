import { createApp } from './app.ts';
import { memoryRepo } from './repo.ts';

// MONGODB_URI (apps/api/.env, never committed) selects MongoDB; without it the API keeps data in memory.
const uri = process.env.MONGODB_URI;
const repo = uri ? await (await import('./mongoRepo.ts')).mongoRepo(uri) : memoryRepo();
const port = Number(process.env.PORT ?? 3001);
createApp({ repo }).listen(port, () => console.log(`api on http://localhost:${port} (${uri ? 'mongodb' : 'memory'})`));
