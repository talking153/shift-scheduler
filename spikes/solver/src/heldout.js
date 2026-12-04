// HELD-OUT weeks for the OKR-7 quality claim (anti-overfitting). Frozen 2026-12-04, BEFORE the heuristic fix for the
// standard-s1 fairness plateau, and never run while that fix was developed (see git history: this file is committed
// before the change to src/solvers/heuristic.js). Seeds 500+ are used nowhere else: the tuning set is seeds 1-20
// standard + 1-3 tight, tests use seeds 1-100, the multi-week simulations use 1000*sim + week.
// The ADR quotes the heuristic's gap on THESE weeks.
export const HELDOUT = [
  ...[500, 501, 502, 503, 504, 505, 506, 507].map((seed) => ({ seed, variant: 'standard' })),
  ...[500, 501].map((seed) => ({ seed, variant: 'tight' })),
];
