# E01 benchmark results

Generated from the committed JSON in `bench/results/`. Machine: a laptop (Windows 11, Node 24), single process.
Every number below was produced by the scripts named next to it; nothing is copied from the spike. Tables and summary
lines are regenerated from the JSON by `npm run bench:report`; prose around them is written by hand.

## OKR-1 / OKR-7 / INV-1: quality gate (`npm run bench:gate`, `results/gate.json`)

10 frozen held-out weeks (30 employees × 3 shifts × 7 days). References: `npm run bench:reference`, one HiGHS run per
week at 600 s on the current objective (availability-aware fairness, α = 0.1); all 10 proven OPTIMAL.

<!-- gen:gate-summary -->
OKR-7 9/10; first max 0.70 s; final max 8.9 s; violations 0 (run 2026-12-05T10:28:22.842Z).
<!-- /gen:gate-summary -->

<!-- gen:gate -->
| Week | First (s) | Final (s) | Winner | Gap | OKR-7 | Violations | Honesty |
| --- | --- | --- | --- | --- | --- | --- | --- |
| standard-s500 | 0.49 | 7.9 | highs | 0.01% | pass | 0 | 100% |
| standard-s501 | 0.70 | 4.9 | highs | 0.00% | pass | 0 | 100% |
| standard-s502 | 0.48 | 6.8 | deep | 10.72% | **miss** | 0 | 100% |
| standard-s503 | 0.54 | 6.9 | heuristic | 0.53% | pass | 0 | 100% |
| standard-s504 | 0.63 | 8.9 | highs | 0.01% | pass | 0 | 100% |
| standard-s505 | 0.68 | 6.4 | highs | 0.01% | pass | 0 | 100% |
| standard-s506 | 0.52 | 4.1 | highs | 0.01% | pass | 0 | 100% |
| standard-s507 | 0.65 | 3.2 | highs | 0.00% | pass | 0 | 100% |
| tight-s500 | 0.60 | 6.5 | highs | 0.01% | pass | 0 | 100% |
| tight-s501 | 0.63 | 7.2 | highs | 0.01% | pass | 0 | 100% |
<!-- /gen:gate -->

- **OKR-7: 9/10 weeks pass** (rel ≤ 5% or abs ≤ 1,000). standard-s502 misses (10.7%, 1,529 points), as before.
- **OKR-1:** first result max **0.70 s** (≤ 1 s), final max **8.9 s** (≤ 10 s).
- **INV-1:** 0 violations. Explanation honesty 100%. INV-8: identical hash ×5.
- A first gate run on the same day, with other processes busy, failed OKR-1 (final up to 13.4 s, first up to 0.98 s):
  `results/gate-run1-loaded-2026-12-05.json`. Same winners and objectives as the passing run. The pre-change heuristic,
  timed side by side, was as slow then (within 3%). **OKR-1 has little headroom on this laptop**; the real-phone test
  (E06) decides it.

## OKR-3: fairness over 4 weeks (`npm run bench:fairness`, `npm run bench:fairness-oracle`)

Final definition (PRD v1.6, the project owner 2026-12-05): the largest |worked − owed| in whole shifts, per metric, where a week's
shifts are owed only by the employees eligible that week, in proportion to FTE. The same function is the solver
objective, the stored ledger, the gate and the manager-facing report; each run also recomputes it independently
(`metricMismatch`, false on every sequence below). Bands: Passable ≤ 2, Good ≤ 1.5, Excellent within 0.5 of the oracle.

### Held-out v3 (721–730), frozen before the metric change, run exactly once (2026-12-05)

**Passable on 10/10 sequences** (both metrics). Good on 9/10 (727 weekend 1.83). Excellent on 9/10 against the
oracle's best schedule. Zero violations on all 40 weeks.

<!-- gen:v3-summary -->
Passable 10/10; Good 9/10; violations 0; mismatches 0 (run 2026-12-05T11:20:17.927Z).
<!-- /gen:v3-summary -->

<!-- gen:v3 -->
| Seq | Weekend | Oracle | Band | Closing | Oracle | Band | Oracle status | Spread W/C (v1.4) | Elig-only W/C (v1.5) | Prefer / avoid | Unfilled (4 wk) | Mismatch |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 721 | 1.44 | 1.49 | Excellent | 0.80 | 0.60 | Excellent | time limit | 3.33 / 2.00 | 1.97 / 0.80 | 70% / 98% | 15 | no |
| 722 | 1.26 | 0.98 | Excellent | 0.60 | 0.60 | Excellent | time limit | 3.67 / 2.00 | 1.68 / 0.60 | 69% / 98% | 4 | no |
| 723 | 0.73 | 0.73 | Excellent | 0.59 | 0.51 | Excellent | optimal | 3.33 / 1.33 | 1.60 / 0.59 | 74% / 98% | 3 | no |
| 724 | 0.72 | 0.72 | Excellent | 0.89 | 0.62 | Excellent | optimal | 4.00 / 3.00 | 2.51 / 1.81 | 73% / 98% | 9 | no |
| 725 | 1.13 | 0.87 | Excellent | 0.97 | 0.52 | Excellent | time limit | 3.00 / 2.00 | 1.86 / 0.97 | 69% / 96% | 5 | no |
| 726 | 1.45 | 1.22 | Excellent | 0.79 | 0.61 | Excellent | time limit | 5.00 / 2.00 | 1.72 / 0.73 | 73% / 98% | 8 | no |
| 727 | 1.83 | 1.16 | Passable | 1.29 | 1.29 | Excellent | time limit | 6.00 / 2.67 | 2.88 / 1.29 | 67% / 97% | 3 | no |
| 728 | 1.05 | 1.05 | Excellent | 1.35 | 1.35 | Excellent | time limit | 3.33 / 2.67 | 1.54 / 1.35 | 67% / 97% | 1 | no |
| 729 | 1.26 | 0.83 | Excellent | 0.55 | 0.51 | Excellent | time limit | 3.67 / 1.33 | 1.78 / 0.55 | 70% / 98% | 13 | no |
| 730 | 1.08 | 0.81 | Excellent | 0.66 | 0.57 | Excellent | time limit | 4.00 / 3.00 | 2.67 / 1.80 | 69% / 99% | 5 | no |
<!-- /gen:v3 -->

- *Oracle* = one MILP over all 4 weeks with perfect knowledge of every week's availability (no real scheduler has
  that), same weights, optimizing this metric. With a 300 s limit it was proven optimal on 2 of 10 sequences; on the
  others its value is the best schedule found, not a lower bound (on 721 the weekly engine beats it). "Excellent" is
  therefore measured against the best known schedule.
- Older metrics are reported, never gated: the v1.4 spread (max − min of shifts ÷ FTE) and the v1.5 eligible-only
  share, which would have failed 724, 727 and 730.

### Tuning sequences (801–805, 811–820), on the final metric

14/15 pass. 820 misses on weekend (2.14; the oracle reaches 1.15). α kept at 0.1 under the project owner's rule (change only if the
median and worst case improve over all 15 with no new failure): α = 0.05 and 0.3 pass 15/15 only by fixing 820
(`results/fairness-alpha-sweep.json`).

<!-- gen:tuning -->
| Seq | Weekend | Closing | Pass |
| --- | --- | --- | --- |
| 801 | 1.36 | 0.59 | yes |
| 802 | 1.25 | 1.06 | yes |
| 803 | 1.48 | 0.53 | yes |
| 804 | 1.10 | 0.94 | yes |
| 805 | 1.27 | 0.68 | yes |
| 811 | 0.69 | 0.58 | yes |
| 812 | 1.16 | 0.68 | yes |
| 813 | 1.14 | 0.74 | yes |
| 814 | 1.14 | 0.87 | yes |
| 815 | 1.42 | 0.76 | yes |
| 816 | 1.01 | 0.55 | yes |
| 817 | 1.42 | 0.68 | yes |
| 818 | 0.59 | 0.59 | yes |
| 819 | 1.06 | 1.56 | yes |
| 820 | 2.14 | 1.13 | **no** |
<!-- /gen:tuning -->

### History of the OKR-3 metric (all after-results changes are recorded in the PRD and ADR-001)

| Definition | Held-out set | Result |
|---|---|---|
| v1.4 spread, max − min of FTE-normalized counts | 901–905 (run once by accident, untuned) | weekend 2.7–6.0; reference only |
| v1.5 deviation from FTE share, eligible in any week | v2 701–705, run once | failed 2/5 (2.36, 2.23); oracle 1.36, 1.23 |
| v1.6 availability-aware share (final) | v3 721–730, run once | **passed 10/10** |
