// Express app factory (AD-13). Routes are added per epic; the scaffold exposes only a health check.
import express from 'express';
import { ruleSetIlV1 } from '@shift-scheduler/shared';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true, ruleSet: ruleSetIlV1.id });
  });
  return app;
}
