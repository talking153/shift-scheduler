// Shared by the Web Worker (production shape) and the main-thread variant (used where DevTools CPU
// throttling must apply: CDP Emulation.setCPUThrottlingRate is page-only and does not reach workers).
let wasmMemory = null;
const grab = (r) => { const inst = r.instance || r; for (const v of Object.values(inst.exports || {})) if (v instanceof WebAssembly.Memory) wasmMemory = v; return r; };
const origStreaming = WebAssembly.instantiateStreaming?.bind(WebAssembly);
const origInst = WebAssembly.instantiate.bind(WebAssembly);
if (origStreaming) WebAssembly.instantiateStreaming = (...a) => origStreaming(...a).then(grab);
WebAssembly.instantiate = (...a) => origInst(...a).then(grab);

let H, evaluate, explain;
export async function init() {
  const t0 = performance.now();
  const { default: highsFactory } = await import('/node_modules/highs/build/highs.mjs');
  H = await import('/src/solvers/highs.js');
  ({ evaluate } = await import('/src/evaluate.js'));
  ({ explain } = await import('/src/explain.js'));
  H.setHighsFactory(highsFactory, { locateFile: (f) => `/node_modules/highs/build/${f}` });
  await H.loadHighs();
  return { type: 'ready', loadMs: performance.now() - t0, wasmBytes: wasmMemory?.buffer.byteLength ?? null };
}
export async function solve({ instUrl, nodes }) {
  const { inst, model } = await (await fetch(instUrl)).json();
  const r = await H.solveHighs(model, { timeLimitSec: 60, seed: 1, nodeLimit: nodes });
  const te = performance.now();
  const ex = explain(inst, model, r.assignments);
  const explainMs = performance.now() - te;
  const ev = evaluate(model, r.assignments);
  return { type: 'result', assignments: r.assignments, objective: r.objective, bound: r.bound, status: r.status, stats: r.stats, explainMs,
    honesty: ex.honesty, unfilled: ev.unfilled, evalObjective: ev.objective, wasmBytes: wasmMemory?.buffer.byteLength ?? null };
}
