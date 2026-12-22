// Main-thread side of the race. Owns the hang guard: HiGHS runs synchronously inside the worker, so only the main
// thread can stop it. If no final event arrives within the guard (300 s, ADR-001), the worker is terminated and the
// heuristic draft is kept with reason TIMEOUT (AD-3). A cancelled run ends the same way, but rejects and keeps nothing.
import type { WeekInput } from '@shift-scheduler/shared';
import type { FairnessLine, RaceEvent, RaceOptions } from '@shift-scheduler/engine';
import type { FromWorker, ToWorker } from './protocol';

export const HANG_GUARD_MS = 300_000;
export interface SolveResult {
  winner: 'heuristic' | 'highs' | 'deep'; reason: string; objective: number; hash: string | null; timings: { draftMs: number; finalMs: number };
  /** OKR-3 fairness lines for the final schedule (empty when the hang guard fired: the worker was stopped). */
  fairness: (FairnessLine & { name: string })[];
}

export function createSolverClient(onReady?: () => void) {
  let worker = spawn();
  let seq = 0;
  let closed = false;
  function spawn() {
    const w = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
    w.addEventListener('message', (e: MessageEvent<FromWorker>) => { if (e.data.type === 'highs-ready') onReady?.(); });
    w.postMessage({ type: 'warmup' } satisfies ToWorker);
    return w;
  }
  /** `signal` cancels the run: the promise rejects with an AbortError and no event comes after it. */
  function solve(input: WeekInput, onEvent: (e: RaceEvent) => void, { signal, options }: { signal?: AbortSignal; options?: RaceOptions } = {}): Promise<SolveResult> {
    const id = ++seq;
    const t0 = performance.now();
    let draftMs = 0;
    let draft: Extract<RaceEvent, { type: 'draft' }> | null = null;
    return new Promise((resolve, reject) => {
      let guard: ReturnType<typeof setTimeout> | undefined;
      const stop = () => { clearTimeout(guard); worker.removeEventListener('message', listen); signal?.removeEventListener('abort', cancel); };
      const done = (r: SolveResult) => { stop(); resolve(r); };
      const cancel = () => { stop(); worker.terminate(); if (!closed) worker = spawn(); reject(new DOMException('The build was cancelled', 'AbortError')); };
      const listen = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (!('id' in m) || m.id !== id || signal?.aborted) return;
        if (m.type === 'event') {
          if (m.event.type === 'draft') {
            draft = m.event; draftMs = performance.now() - t0;
            guard = setTimeout(() => {
              worker.terminate(); worker = spawn();
              onEvent({ type: 'kept', reason: 'TIMEOUT', assignments: draft!.assignments, objective: draft!.objective });
              done({ winner: 'heuristic', reason: 'TIMEOUT', objective: draft!.objective, hash: null, timings: { draftMs, finalMs: performance.now() - t0 }, fairness: [] });
            }, HANG_GUARD_MS);
          }
          onEvent(m.event);
        } else if (m.type === 'final') {
          done({ winner: m.winner, reason: m.reason, objective: m.objective, hash: m.hash, timings: { draftMs, finalMs: performance.now() - t0 }, fairness: m.fairness });
        } else if (m.type === 'error') {
          stop(); reject(new Error(m.message));
        }
      };
      if (signal?.aborted) return cancel();
      signal?.addEventListener('abort', cancel);
      worker.addEventListener('message', listen);
      worker.postMessage({ type: 'solve', id, input, options } satisfies ToWorker);
    });
  }
  return { solve, terminate: () => { closed = true; worker.terminate(); } };
}
