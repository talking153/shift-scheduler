// Hybrid candidates (ADR-001 options 3 and 4). Both run the heuristic first (shown at once), then HiGHS with a
// deterministic node budget. The final schedule is chosen by pickFinal(): by objective, never by timing.
//   'race'  (option 3): HiGHS solves from scratch, independently of the heuristic result.
//   'warm'  (option 4): HiGHS gets the heuristic schedule as a MIP start (Model.setSolution).
// The HiGHS dual bound is a valid bound for the final schedule, so OKR-7 is self-measurable for both.
//
// Determinism (INV-8): the heuristic runs a fixed number of iterations from a fixed seed, and HiGHS (single-threaded
// WASM) stops at a node budget (mip_max_nodes), so neither result depends on CPU speed or load. The two are not
// raced against a clock: "race" only means HiGHS starts from scratch. The one wall-clock input is HiGHS's
// time_limit safety net; if it ever fires, the HiGHS result could depend on load, so pickFinal() then discards it
// and keeps the heuristic schedule, and the status says so (HEURISTIC_KEPT_TIMEOUT).
import { solveHeuristic } from './heuristic.js';
import { solveHighs } from './highs.js';

/**
 * Fixed selection rule. HiGHS wins only if it (1) did not stop on the wall-clock safety net, (2) returned a full
 * schedule, and (3) is strictly better on the objective (integer points; tolerance 1e-6). A tie keeps the heuristic
 * schedule (already on screen, so a tie never swaps it).
 */
export function pickFinal(first, h) {
  if (h.timedOut) return { final: first, winner: 'heuristic', reason: 'TIMEOUT' };
  if (!(h.assignments?.length > 0)) return { final: first, winner: 'heuristic', reason: 'NO_HIGHS_SOLUTION' };
  if (h.objective < first.objective - 1e-6) return { final: h, winner: 'highs', reason: 'BETTER_OBJECTIVE' };
  return { final: first, winner: 'heuristic', reason: h.objective <= first.objective + 1e-6 ? 'TIE' : 'HEURISTIC_BETTER' };
}

export async function solveHybrid(model, { mode = 'warm', seed = 1, iterations = 1000000, nodeLimit = 50, timeLimitSec = 60 } = {}) {
  const t0 = performance.now();
  const first = solveHeuristic(model, { seed, iterations });
  const firstMs = performance.now() - t0;
  const h = await solveHighs(model, { timeLimitSec, seed, nodeLimit, start: mode === 'warm' ? first.assignments : null });
  const { final, winner, reason } = pickFinal(first, { ...h, timedOut: !!h.stats.wallLimitHit });
  const improved = winner === 'highs';
  return {
    assignments: final.assignments, objective: final.objective, bound: h.bound,
    status: improved ? `IMPROVED_${h.status}` : reason === 'TIMEOUT' ? 'HEURISTIC_KEPT_TIMEOUT' : `HEURISTIC_KEPT_${h.status}`,
    first: { objective: first.objective, ms: firstMs, assignments: first.assignments.length },
    stats: { loadMs: h.stats.loadMs, solveMs: performance.now() - t0, firstMs, highsMs: h.stats.solveMs, nodes: h.stats.nodes, improved, winner, reason,
      highsObjective: h.assignments.length ? h.objective : null, wallLimitHit: !!h.stats.wallLimitHit, warmStart: h.stats.warmStart, mode },
  };
}
