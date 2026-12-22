import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiFailure } from '../src/setup/api';

const answer = (r: () => Response | Promise<Response>) => vi.stubGlobal('fetch', vi.fn(async () => r()));
afterEach(() => vi.unstubAllGlobals());

describe('API client', () => {
  it('a 200 whose body cannot be read fails with the real reason, and is never handed on as data', async () => {
    const broken = new ReadableStream({ start: (c) => c.error(new TypeError('connection lost in the body')) });
    answer(() => new Response(broken, { status: 200 }));
    await expect(api.board('2026-12-20')).rejects.toThrow('connection lost in the body');
    answer(() => new Response('<html>', { status: 200 }));
    await expect(api.board('2026-12-20')).rejects.toBeInstanceOf(SyntaxError);
  });
  it('an error page without a JSON envelope is still an ApiFailure with its status', async () => {
    answer(() => new Response('Bad gateway', { status: 502 }));
    const e = await api.board('2026-12-20').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiFailure);
    expect(e).toMatchObject({ status: 502, code: 'INTERNAL' });
  });
  it('passes the abort signal on to the request', async () => {
    answer(() => new Response('{}', { status: 200 }));
    const { signal } = new AbortController();
    await api.board('2026-12-20', signal);
    expect(vi.mocked(fetch).mock.calls[0]![1]!.signal).toBe(signal);
  });
});
