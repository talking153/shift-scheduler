import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

describe('GET /api/v1/health', () => {
  it('answers with the active rule set', async () => {
    const res = await request(createApp()).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, ruleSet: 'il-v1' });
  });
});

describe('caching', () => {
  it('no /api/v1 answer may be stored or revalidated: reads, creations, errors and employee links', async () => {
    const agent = request.agent(createApp());
    const answers = [
      await agent.get('/api/v1/health'),
      await agent.get('/api/v1/setup'), // 401, no session yet
      await agent.post('/api/v1/business/demo'),
      await agent.get('/api/v1/setup'),
      await agent.get('/api/v1/weeks/2026-12-06/board'),
      await agent.get('/api/v1/weeks/nope/board'), // 400
      await agent.get('/api/v1/link/unknown'), // 404
    ];
    expect(answers.map((r) => r.status)).toEqual([200, 401, 201, 200, 200, 400, 404]);
    for (const r of answers) { expect(r.headers['cache-control']).toBe('no-store'); expect(r.headers.etag).toBeUndefined(); }
  });
});
