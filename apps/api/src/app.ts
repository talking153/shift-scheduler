// Express app factory (AD-13). Routes: health, and the E02 setup routes under /api/v1.
import { randomBytes } from 'node:crypto';
import express from 'express';
import { ruleSetIlV1 } from '@shift-scheduler/shared';
import { errorHandler } from './errors.ts';
import { memoryRepo, type Repo } from './repo.ts';
import { employeeLinkRouter, type Clock } from './linkRoutes.ts';
import { setupRouter, type RateLimit } from './setupRoutes.ts';

export interface AppOptions { repo?: Repo; secret?: string; secureCookie?: boolean; now?: Clock; creationLimit?: RateLimit; trustProxy?: string }

/**
 * TRUST_PROXY: whose X-Forwarded-For decides `req.ip` (the creation limit counts by it). Unset or 0 = nobody, `1` = one proxy
 * in front of the API, or a list of proxy addresses. `true` is refused: it would let a visitor pick their own address.
 */
export function parseTrustProxy(value: string | undefined): false | number | string[] {
  const v = (value ?? '').trim();
  if (['', '0', 'false', 'off'].includes(v.toLowerCase())) return false;
  if (/^\d+$/.test(v)) return Number(v);
  if (v.toLowerCase() === 'true') throw new Error('TRUST_PROXY: use the number of proxies in front of the API (for example 1) or their addresses, not "true"');
  return v.split(',').map((x) => x.trim()).filter(Boolean);
}

export function createApp(opts: AppOptions = {}) {
  const repo = opts.repo ?? memoryRepo();
  const secret = opts.secret ?? process.env.SESSION_SECRET ?? randomBytes(32).toString('hex'); // dev: sessions end with the process
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy(opts.trustProxy ?? process.env.TRUST_PROXY));
  // Live, per-session data: never stored by a browser or a proxy, so there is nothing to revalidate either (no ETag, no 304).
  app.set('etag', false);
  app.use('/api/v1', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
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
