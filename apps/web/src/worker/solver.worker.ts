/// <reference lib="webworker" />
// Solver worker (ADR-001 race, AD-3). The heuristic draft is computed and posted before the HiGHS WASM is awaited;
// HiGHS is loaded lazily, inside this worker only (AD-15).
import { buildModel, fairnessReport, runRace, scheduleHash, toInstance, type ExactSolver } from '@shift-scheduler/engine';
import wasmUrl from 'highs/runtime?url';
import type { FromWorker, ToWorker } from './protocol';

const post = (m: FromWorker) => self.postMessage(m);
let highs: Promise<typeof import('@shift-scheduler/engine/highs')> | null = null;
const loadExact = () => {
  if (!highs) highs = import('@shift-scheduler/engine/highs').then(async (m) => { await m.loadHighs(() => wasmUrl); return m; });
  return highs;
};
const exact: ExactSolver = async (model, opts) => (await loadExact()).solveExact(model, opts);

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  if (msg.type === 'warmup') { await loadExact(); post({ type: 'highs-ready' }); return; }
  if (msg.type !== 'solve') return;
  try {
    void loadExact().catch(() => {}); // start the WASM download now; the draft never waits for it
    const inst = toInstance(msg.input);
    const model = buildModel(inst);
    const final = await runRace(inst, model, exact, (event) => post({ type: 'event', id: msg.id, event }), msg.options);
    const fairness = fairnessReport(inst, model, final.assignments).map((l) => ({ ...l, name: inst.employees[l.e]!.name }));
    post({ type: 'final', id: msg.id, winner: final.winner, reason: final.reason, objective: final.objective, hash: scheduleHash(final.assignments), fairness });
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
};
