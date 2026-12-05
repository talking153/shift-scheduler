// The main-thread hang guard (ADR-001, AD-3): HiGHS runs synchronously in the worker, so only the client can stop
// it. A fake Worker stands in for the real one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RaceEvent } from '@shift-scheduler/engine';

type Listener = (e: { data: unknown }) => void;
class FakeWorker {
  static all: FakeWorker[] = [];
  listeners: Listener[] = [];
  terminated = false;
  sent: any[] = [];
  constructor() { FakeWorker.all.push(this); }
  addEventListener(_: string, l: Listener) { this.listeners.push(l); }
  removeEventListener(_: string, l: Listener) { this.listeners = this.listeners.filter((x) => x !== l); }
  postMessage(m: any) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  emit(data: unknown) { for (const l of [...this.listeners]) l({ data }); }
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); FakeWorker.all = []; });

describe('solver client', () => {
  it('keeps the draft with reason TIMEOUT when no final arrives within the guard, and replaces the worker', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const { createSolverClient, HANG_GUARD_MS } = await import('../src/worker/solverClient');
    expect(HANG_GUARD_MS).toBe(300_000);
    const client = createSolverClient();
    const events: RaceEvent[] = [];
    const p = client.solve({} as never, (e) => events.push(e));
    const w = FakeWorker.all[0]!;
    const id = w.sent.find((m) => m.type === 'solve').id;
    const draft = [{ e: 1, s: 2, role: 'waiter' }];
    w.emit({ type: 'event', id, event: { type: 'draft', assignments: draft, objective: 500 } });
    await vi.advanceTimersByTimeAsync(HANG_GUARD_MS - 1);
    expect(events.map((e) => e.type)).toEqual(['draft']);
    await vi.advanceTimersByTimeAsync(2);
    const r = await p;
    expect(r).toMatchObject({ winner: 'heuristic', reason: 'TIMEOUT', objective: 500, hash: null });
    expect(events[1]).toEqual({ type: 'kept', reason: 'TIMEOUT', assignments: draft, objective: 500 });
    expect(w.terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2); // a fresh worker for the next build
  });

  it('resolves with the worker final and cancels the guard', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const { createSolverClient } = await import('../src/worker/solverClient');
    const client = createSolverClient();
    const p = client.solve({} as never, () => {});
    const w = FakeWorker.all[0]!;
    const id = w.sent.find((m) => m.type === 'solve').id;
    w.emit({ type: 'event', id, event: { type: 'draft', assignments: [], objective: 9 } });
    w.emit({ type: 'final', id, winner: 'highs', reason: 'BETTER_OBJECTIVE', objective: 7, hash: 'abc', fairness: [] });
    expect(await p).toMatchObject({ winner: 'highs', objective: 7, hash: 'abc' });
    await vi.advanceTimersByTimeAsync(400_000);
    expect(w.terminated).toBe(false);
  });
});
