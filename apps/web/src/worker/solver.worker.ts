/// <reference lib="webworker" />
// Solver worker (ADR-001 race). HiGHS is loaded lazily inside the worker only (AD-15).
import wasmUrl from 'highs/runtime?url';

self.onmessage = async (e: MessageEvent<{ type: string }>) => {
  if (e.data.type !== 'warmup') return;
  const { loadHighs } = await import('@shift-scheduler/engine/highs');
  await loadHighs(() => wasmUrl);
  self.postMessage({ type: 'highs-ready' });
};
