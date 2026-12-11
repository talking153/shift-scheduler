// Express app factory (AD-13). Routes: health, and the E02 setup routes under /api/v1.
import { randomBytes } from 'node:crypto';
import express from 'express';
import { ruleSetIlV1 } from '@shift-scheduler/shared';
import { errorHandler } from './errors.ts';
import { memoryRepo, type Repo } from './repo.ts';
import { employeeLinkRouter, type Clock } from './linkRoutes.ts';
import { setupRouter, type RateLimit } from './setupRoutes.ts';

export interface AppOptions { repo?: Repo; secret?: string; secureCookie?: boolean; now?: Clock; creationLimit?: RateLimit }

export function createApp(opts: AppOptions = {}) {
  const repo = opts.repo ?? memoryRepo();
  const secret = opts.secret ?? process.env.SESSION_SECRET ?? randomBytes(32).toString('hex'); // dev: sessions end with the process
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true, ruleSet: ruleSetIlV1.id });
  });
  const now = opts.now ?? (() => new Date());
  app.use('/api/v1', employeeLinkRouter(repo, now)); // token routes: no session (AD-9)
  app.use('/api/v1', setupRouter(repo, secret, opts.secureCookie ?? process.env.NODE_ENV === 'production', now, opts.creationLimit ?? (process.env.SANDBOX_RATE_MAX ? { max: Number(process.env.SANDBOX_RATE_MAX), windowMs: 3600_000 } : undefined)));
  app.use(errorHandler);
  return app;
}
