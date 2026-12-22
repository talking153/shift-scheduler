---
title: "ADR-001: Solver approach for the scheduling engine (E01)"
template: decision-record
status: final
created: "2026-12-04"
updated: "2026-12-04"
sources:
  - ../prd-shift-scheduler-v1/prd-shift-scheduler-v1.md
  - ../../../spikes/solver/results/RESULTS.md
  - ../../../spikes/solver/results/hosting-free-tiers.md
  - ../../../spikes/solver/README.md
  - ../../../spikes/solver/results/browser-hybrid-results.json
  - ../../../spikes/solver/results/determinism-load.json
---

# ADR-001: Solver approach for the scheduling engine (E01)

## Status

**Accepted**, 2026-12-04. The project owner chose **option 3 (hybrid race)** (PRD OQ-1), with these conditions:
1. The HiGHS WASM is lazy-loaded in a Web Worker, only on manager screens that build schedules. Employee screens never load it, and a bundle test proves it (arch spine AD-15).
2. If the WASM isn't ready, the heuristic schedule shows at once with a subtle "improving…" state. When HiGHS finishes, the UI shows "improved by X points" with a diff of the changes.
3. The 300 s hang guard stays. If it fires, the heuristic result is kept with a visible label.

Proposed by Winston (architect) from the E01 spike.

## Context

E01 must build a 30-employee × 27-shift week with:
- zero hard-rule violations (INV-1);
- an explanation for every assignment and every unfilled slot (INV-2);
- identical output for the same input and seed (INV-8).

It must also clear these OKRs, at Passable or better:

| OKR | Measure | Passable | Target |
|---|---|---|---|
| OKR-1 | Time to a built schedule, including explanations | ≤ 10 s | ≤ 5 s |
| OKR-3 | Fairness spread over 4 weeks | ≤ 2 | ≤ 1 |
| OKR-7 | Optimality gap | ≤ 10% | ≤ 5% |

The product is a free portfolio demo. A portfolio reader clicks "Build schedule" on a cold visit. Paid hosting is ruled out.

**The forces:**
- **Free compute is weak or sleeps.** Free always-on servers with real CPU need either a paid plan (Hugging Face Docker Spaces) or self-run ops (Oracle A1, 2 OCPU / 12 GB). The free servers that sleep give 0.1 CPU / 512 MB:
  - Render documents "about one minute" to spin up;
  - Koyeb scales to zero after an hour.

  Static hosting costs nothing for compute, because the solve runs on the visitor's device. Sources: [hosting-free-tiers.md](../../../spikes/solver/results/hosting-free-tiers.md).
- **The problem is small but has plateaus.** About 900 binary variables. Fairness is a max − min spread, and the employees who should take a weekend shift are often at their weekly-hours cap. Local search struggles there. Exact MIP/CP solvers handle it directly.
- **Easy weeks have small objectives.** A week with no unfilled position has an objective of about 8–16k points, so a relative gap is noisy there. Hence the OKR-7 metric decision below.

All numbers come from the spike's generated [RESULTS.md](../../../spikes/solver/results/RESULTS.md). The machine was an AMD Ryzen AI 7 350 laptop, Node 24; the browser was headless Edge 158.

## Decision drivers

The project owner's ranking, most important first:

1. **Explanation fidelity:** "why this person" must be true, not just plausible.
2. **Free hosting without a cold-start delay.**
3. **Optimality gap** (OKR-7).
4. **Engineering write-up.**
5. **Speed** (OKR-1).
6. **Operational simplicity.**

Hard gates for every option: INV-1, INV-2 and INV-8.

### Metric-design decision: the OKR-7 pass rule (approved by the project owner, 2026-12-04)

**A week passes OKR-7 when its relative gap is ≤ 5%, or its absolute gap (objective − best bound) is ≤ 1,000 points.**

Why an absolute floor:
- **Relative gap alone punishes easy weeks and forgives hard ones.**
  - On a week with no unfilled position, the whole objective is the soft part (fairness + preferences), median 10,400 points. There, 5% is about 520 points: one avoided-shift violation.
  - On a week with three unfilled positions, 5% is more than 15,000 points: several fairness steps.
- **The floor is set from the data.** The soft part of the best schedule is 7,200–20,160 points on all 33 weeks. 1,000 points is 5% of the largest soft part, i.e. the tolerance a 5% target would give if it measured only what the optimizer trades off.
- **It doesn't forgive unfairness.** 1,000 points is two avoided-shift violations or five missed preferences. That's a third of the smallest fairness step (3,000: one extra weekend or closing shift for a full-timer).

Without the floor, the "regression" found on standard-s1 was mostly a denominator effect. Removing the after-school lead also removed that week's unfilled positions, so its objective fell from about 200k to 13k. The heuristic's absolute miss stayed at 3,400–4,100 points, but the relative gap jumped from 2% to 20%.

**Weeks without a proven optimum** (4 of 33):

| Week | Bound slack (best known schedule − bound) |
|---|---|
| s2 | 890 |
| s18 | 2,110 |
| s502 | 3,620 |
| s503 | 10,480 |

On these weeks the gap against the bound includes the bound's own slack. RESULTS.md section 9 therefore also gives each candidate's gap against the best known schedule.

## Options considered

All candidates share the same model, validator, evaluator and explainer. "Held-out" means 10 weeks (seeds 500+) frozen before the heuristic fix and never used to tune it. Times are Node, one fresh process per solve, so cold start is included.

| | Explanation fidelity: honesty min* | Free hosting / cold start | OKR-7 held-out (pass @5%) | OKR-7 tuning (23 wk) | Time: first result / final (median, max) | Browser, desktop profile (warm, worker) | Mobile 4x (main-thread proxy) | Engineering write-up | Ops |
|---|---|---|---|---|---|---|---|---|---|
| **1. Heuristic only** (JS, client Web Worker) | 98.3% | Static host, no server; cold load 0.55 s desktop / 4.8 s Slow 4G; 13 KB gzip | **9/10** | 17/23 | 1.1 s / –, max 1.4 s | 0.73 s | 3.4 s | Custom SA with directed moves; no bound (needs an external oracle for OKR-7) | Simplest |
| **2. HiGHS only** (WASM, Web Worker) | 99.2% | Static host; 1.3 MB gzip WASM; cold load 1.9 s desktop / 13.6 s Slow 4G | 8/10 (s503: one extra unfilled slot, +113,500) | 19/23 | – / 3.4 s, max 5.9 s | 3.0 s | 18.4 s | Exact MILP with its own bound and node budget | Simple; one MIT dependency |
| **3. Hybrid race**: heuristic shown at once, then HiGHS from scratch; keep the better | as 1 or 2 per week (whichever is kept) | as 2 (same WASM) | **9/10** | 20/23 | **0.83 s** / 3.3 s, max 6.7 s | first 0.71 s / final 3.9 s (max 8.7 s) | first 3.2 s / final 19.9 s (max 50.5 s) | "Instant answer, then proven-better": shows both a heuristic and an exact method, with a self-measured bound | Two engines in one worker |
| **4. Heuristic → HiGHS warm start** (`setSolution`) | as 3 | as 2 | 9/10 | **22/23** | 0.83 s / 7.4 s, max 13.9 s | first 0.65 s / final 7.0 s (max 21.6 s) | first 2.8 s / final 29.8 s (max 107 s; one run hit the harness's 60 s CDP timeout) | Same as 3, plus a MIP start | As 3 |
| *Rejected: CP-SAT* (Python OR-Tools, server) | 100% | Needs a server: about 100 MB of Python packages, 0.9–4.1 s cold import on this laptop, plus a free-tier spin-up of about 1 min on Render; on 0.1 CPU it would be far slower | 8/10 | 21/23 | – / 2.9 s (1 worker); proven optimum on 29/33 weeks with 8 workers and 20 s | n/a | n/a | Industry-standard CP solver | Python service + deploy |
| *Do nothing* (greedy only) | not measured | as 1 | not measured as an option (on standard-s1 the greedy start was about 20× the final objective) | – | – | – | – | Weak | Simplest |

Browser columns for 3 and 4: 6 weeks per profile, headless Edge, one fresh browser per measurement (`browser-hybrid-results.json`, run of 2026-12-04, clean: no orphaned Edge processes, cleanup check passed). The mobile column is the main thread under 4x CPU throttling, because CDP throttling does not reach workers; a real phone running the worker is expected to sit between the two columns. On a cold mobile visit the spike's hybrid waits for the 1.3 MB WASM before running the heuristic (ready + first draft median 14.9 s). E01 must start the heuristic without waiting for the WASM; the heuristic-only cold mobile figure (6.3 s, including 4.8 s load) is the expected first-draft time then. [ASSUMPTION: not yet measured with the non-blocking load.]

\* Honesty = the share of assignments for which no single feasible replacement improves the objective, worst week of 23. It measures whether "why this person and not another" is literally true.

The case for each option:

- **1. Heuristic only: the best held-out quality per second, and the leanest delivery.** On the held-out weeks it equals or beats every 1-core exact configuration (9/10 vs 8/10). It is the only option that is comfortably fast on a throttled phone (3.4 s), and it ships 13 KB instead of 1.3 MB. Against it:
  - it has no bound of its own, so OKR-7 has to be measured by an external oracle in the benchmark;
  - on the tuning weeks it is the weakest (17/23);
  - it is weaker on multi-week closing fairness.
- **2. HiGHS only: one engine, a self-reported bound, the best tuning quality per engine.** Against it:
  - on a 4x-throttled phone the solve takes about 18 s, and the first visit spends 13.6 s just loading the WASM. That breaks OKR-1 on mobile.
  - It also missed an unfilled slot on held-out week s503: a 50-node budget is not a guarantee.
- **3. Hybrid race: the best user-facing profile.** A legal, explained schedule arrives in under 1 s (meeting the OKR-1 stretch). HiGHS then improves it in the background and reports a bound, so OKR-7 is self-measured in production too, not only in the benchmark. It never does worse than either engine alone. Against it: two engines to maintain, a "schedule improved" UI state to design, and the 1.3 MB WASM download.
- **4. Warm start: the best tuning quality** (22/23), with zero median absolute gap. Against it: with a MIP start, HiGHS ran about 2× longer than from scratch (median 7.4 s vs 3.3 s, max 13.9 s), so its worst final result misses OKR-1 Passable (10 s). On held-out it is no better than option 3.
- **CP-SAT: the strongest exact solver, but it doesn't fit the hosting.** With 8 cores it proves the optimum on most weeks, which makes it the right *reference*. With 1 core and a deterministic budget, its held-out result is 8/10, with one week 212,880 points off (two more unfilled positions). In an earlier run, on the instances before the template change, it returned no schedule at all in 6 of 23 weeks (status UNKNOWN); in the final run it always returned one. It also needs a Python server, which brings the cold start that driver #2 rules out.

## Decision

**We will use option 3 (hybrid race)** (accepted by the project owner, 2026-12-04, with the conditions under Status):
- the heuristic runs in a Web Worker and its schedule is shown at once;
- HiGHS then runs in the same worker with a 50-node deterministic budget;
- the UI marks the schedule "improved" when HiGHS finds a better one, and shows the bound-based quality.
- Explanations are always computed from the constraint model after the final schedule, independent of the solver.
- A post-solve **explanation polish** (single-replacement local search to a fixpoint) makes "no single replacement improves this assignment" true for every assignment, whichever engine produced the schedule.
- A server-side Node fallback runs the same code when the browser can't (no WASM support, or a low-memory device).
- The benchmark gate (`npm run bench:gate`, run manually, not in CI) keeps HiGHS (and the CP-SAT 8-worker reference, offline only) as a quality oracle on the frozen held-out set.

Why it wins on the project owner's drivers:
1. **Fidelity:** explanations come from the model, plus the polish → 100% honest by construction. [ASSUMPTION: the polish is not built yet. It is an E01 story, verified by the honesty metric = 100% on the held-out set.]
2. **Hosting:** static, no server, no cold start beyond the asset download.
3. **Gap:** it is never worse than either engine alone, and it reports its own bound.
4. **Story:** it shows heuristic and exact methods, with measured trade-offs.
5. **Speed:** first result in about 0.83 s; final schedule in a median 3.3 s, max 6.7 s (Node, cold start included).

What tips it over option 1: driver 3 (gap, with a bound in production), at the cost of the WASM download.

If the project owner prefers the leaner build, option 1 is the documented fallback: it already passes OKR-7 on the held-out set (9/10) and is the fastest on phones.

### Determinism of the race (INV-8)

"Race" means HiGHS starts from scratch, not that two solvers race a clock. The final schedule is chosen by one fixed rule (`pickFinal` in `spikes/solver/src/solvers/hybrid.js`, unit-tested in `test/hybrid-pick.test.js`):
- HiGHS wins only if its objective is strictly lower (integer points, tolerance 1e-6);
- a tie keeps the heuristic schedule (it is already on screen, so a tie never swaps it);
- an empty HiGHS result never wins;
- if HiGHS stopped on its wall-clock safety net, its result is discarded.

Neither input to the rule depends on time. The heuristic runs a fixed number of iterations from a fixed seed. HiGHS is single-threaded WASM and stops at a 50-node budget.

**Measured under CPU load** (`src/determinism-load.js` → `results/determinism-load.json`). Four weeks, each run once idle and then 5 times with 24 busy processes on 16 cores (≈ 5× slower wall time). The final schedule hash was identical in all 6 runs of every week:

| Week | Selection case | Final objective | Identical (1 idle + 5 loaded) | Slowdown under load | HiGHS max time under load |
|---|---|---|---|---|---|
| standard-s1 | HiGHS better (13,700 vs 16,100) | 13,700 | yes | 5.0× | 15.7 s |
| standard-s5 | **tie** (9,000 = 9,000) → heuristic | 9,000 | yes | 4.8× | 15.3 s |
| standard-s503 | heuristic better (HiGHS 523,180) | 420,160 | yes | 4.8× | 20.6 s |
| standard-s505 | heuristic better (HiGHS 363,980) | 362,400 | yes | 4.8× | 11.4 s |

**The one wall-clock input, and a finding from the browser run.** HiGHS has a time limit as a hang guard (60 s in the spike). On the slowest browser profile (main thread, 6× CPU throttle) HiGHS needed 83 s and 137 s on standard-s1. The time limit fired, and 2 of 136 browser hybrid runs ended with a schedule different from Node's. Both ran before `pickFinal` existed, when a timed-out HiGHS incumbent could still win.

With `pickFinal`, a timeout falls back to the deterministic heuristic schedule. But whether the timeout fires depends on the device, so on a device slow enough to hit it, the final schedule can differ from a fast device's.

Rule for E01:
- set the guard far above any measured budget run: **300 s** (worst measured 137 s);
- when it fires, keep the heuristic schedule and label it "improvement did not finish on this device";
- never use a partial HiGHS result.

Output is then device-independent whenever the guard does not fire, and a fired guard is visible, not silent. [ASSUMPTION: the worker on a real slow phone is no slower than the 6×-throttled main thread; CDP cannot throttle workers, so this is unmeasured until the real-phone test.]

Note on the browser data: `hybrid.js` changed to `pickFinal` at 19:51 UTC, during the browser run. The measurements after that point used the new rule. Results are identical to the old rule unless HiGHS times out, which did not happen after the change. There was also a gap of about 86 minutes between two measurements (18:08–19:34 UTC, most likely laptop sleep). It fell between measurements (each gets a fresh browser), and the measurements on both sides are consistent.

## Consequences

- **Easier:**
  - no backend compute or cold start for the solve;
  - per-visitor isolation comes for free (each visitor computes on their own device);
  - OKR-7 can be measured on every real build, not just in the benchmark;
  - explanations survive any future solver swap.
- **Harder or costlier:**
  - Two engines must stay consistent with one model. That needs a shared model builder and a check that both produce validator-clean output (unit tests in `packages/engine/test`, which CI runs).
  - The first visit downloads about 1.3 MB gzip of WASM, which takes 13.6 s on Slow 4G before HiGHS can start. Mitigation: load HiGHS after the heuristic result is shown. On phones the "improved" step may come late; the first result does not wait for it.
  - The UI must handle a schedule that changes from "first" to "improved". INV-10 is unaffected, because nothing is published until the manager publishes.
  - The spike's warm start was slower. Revisit only if a later HiGHS release changes that.
- **Not solved by this choice (solver-independent):**
  - **OKR-3 over 4 weeks is not met by any candidate.** In 3 simulations, the cumulative spreads are 2–6, against Passable ≤ 2. Fixing it is objective design (history-aware fairness), not solver choice. E01 must fix it before the UI epics.
  - **The heuristic's fairness plateau.** Directed moves improved it; the residual is covered by HiGHS in the race.
- **Follow-up work:**
  - E01 stories: the shared model, both engines in a worker, explanation polish, the Node fallback, the OKR-7 benchmark oracle on held-out weeks, and the OKR-3 multi-week fix.
  - Real-phone measurement, and a Lighthouse run against a real deploy (the project owner approves any deploy).

## Confirmation

- **Benchmark gate, run manually with `npm run bench:gate` (not in CI), against the frozen held-out set:** OKR-7 pass @5% (rel ≤ 5% or abs ≤ 1,000) on at least 9/10 weeks; INV-8 identical ×5, idle and under CPU load (`determinism-load.js`); zero validator violations; honesty 100% after the polish.
- **The OKR-1 benchmark, in the same manual gate:** first result ≤ 1 s and final result ≤ 10 s on the desktop profile.
- **After deploy (the project owner approves):** a timed "Build schedule" on a real mid-range phone.
- **Revisit** if a real café's week is more than 2× larger, or the held-out pass rate drops below 9/10.

## E01 amendments (2026-12-04)

Measured by the benchmark gate (`npm run bench:gate`, run manually, not in CI; `bench/results/gate.json`) on the real engine pipeline, not the spike.

1. **Friday short shift no longer requires a lead (the project owner).** The spike benchmarks were re-run (commit a3a7de3). Held-out
   OKR-7 for the race at 1M iterations / 50 nodes fell from 9/10 to **8/10**: on standard-s503 every budgeted solver
   leaves 5 positions unfilled instead of 4 (race 519,560 vs bound 409,460). standard-s502 was already a miss.
2. **The heuristic is 2× faster with bit-identical schedules** (commit 7ee09c4): median 0.53 s per week instead of 1.0 s.
   The first gate run had failed the ≤ 1 s first-result target on 5/10 held-out weeks (1.04–1.09 s), at the same speed
   as the spike; the old 0.83 s median had been measured on a quieter machine.
3. **The race's improvement leg adds a "deep" heuristic run** at 2× the draft budget (2M iterations), next to HiGHS.
   The draft stays at 1M so the first result stays under 1 s; the final is the best of HiGHS and the deep run by
   objective, with a fixed tie-break (HiGHS first, then the deep run only if strictly better), so INV-8 holds. In the
   worker the deep run overlaps the WASM download. **Chosen on the 23 tuning weeks only** (1M → 22/23, 2M → 23/23; 200
   HiGHS nodes added nothing), then checked once on held-out.
   - Held-out gate result: **OKR-7 9/10** (s503 now 2.6%, won by the deep run; s502 still misses at 3,020 points),
     first result max **0.74 s**, final max **6.3 s**, zero violations, honesty 100%, INV-8 identical ×5.
   - The gate fails as it should with the budget cut (`GATE_ITERS=1000 GATE_NODES=1`: 8/10).
   - Approved by the project owner (2026-12-05): an engineering change inside option 3, not a new option.


1. ~~The explanation polish is not built yet.~~ Built (story 1.7); honesty = 100% on all 10 held-out weeks in the benchmark gate.
2. With the WASM loaded without blocking, the first draft on a cold mobile visit is about the heuristic-only figure (6.3 s). Not yet measured.
3. A real slow phone running the worker is no slower than the 6×-throttled main thread. This decides whether the 300 s hang guard can fire; it is measured in the real-phone test.

## E01 amendment: the OKR-3 fairness term (2026-12-05)

The race itself (option 3) is unchanged; what it optimizes for fairness changed twice, each time by the project owner and each
time after seeing results (recorded in the PRD, v1.5 and v1.6).

1. **Spread → share.** The spike's term (max − min of FTE-normalized counts) is replaced by the deviation from fair
   share: largest |worked − owed| + α × total |worked − owed|, in 1/100 shift, so the weights carry over. The heuristic,
   the HiGHS LP and the evaluator share one function (`fairnessValue` in `model.ts`); parity tests pin `'spread'` where
   they compare with the spike.
2. **Availability-aware, final.** A week's shifts are owed only by employees who could legally work one that week, in
   proportion to FTE. The same numbers are written to the ledger after each week (`ledgerEntries`), gated in the
   benchmark (`windowDeviation`) and shown to the manager (`fairnessReport`). A test checks that all three agree, and
   every benchmark run recomputes the metric independently and flags a mismatch as a bug.
3. **α stays 0.1** (the project owner's rule: change only if the median and worst-case deviation over all 15 tuning sequences
   improve with no new failure). On the final metric the tuning sequences pass 14/15 (820: weekend 2.14; the
   perfect-foresight oracle reaches 1.15). α = 0.05 and 0.3 pass 15/15 only by fixing 820: without it, 0.05 makes the
   worst weekend worse (1.48 → 1.53) and 0.3 leaves both medians unchanged. Sweep: `bench/results/fairness-alpha-sweep.json`.
4. **OKR-7 references recomputed** for the new objective (`npm run bench:reference`, all 10 held-out weeks proven
   OPTIMAL). Gate: **OKR-7 9/10** (s502 still misses, 10.7%), first result max **0.70 s**, final max **8.9 s**, zero
   violations, honesty 100%. A first gate run on a loaded machine failed OKR-1 (final up to 13.4 s, first up to 0.98 s;
   kept as `bench/results/gate-run1-loaded-2026-12-05.json`). Same winners and objectives in both runs; the pre-change
   heuristic timed side by side was as slow then (within 3%), so the miss was load, not the new fairness term. OKR-1
   has little headroom on this laptop (draft 0.70 of 1 s); E06's real-phone test is where it is decided.
5. **Held-out v3** (721–730, frozen before the change), run exactly once: **Passable on 10/10** (weekend 0.72–1.83,
   closing 0.55–1.35), Good 9/10, Excellent 9/10 against the oracle's best schedule; zero violations; engine and
   independent recomputation agree on every sequence. No tuning or metric change after it. Details: `bench/RESULTS.md`.

## Links

- PRD: [prd-shift-scheduler-v1.md](../prd-shift-scheduler-v1/prd-shift-scheduler-v1.md) (OQ-1, OKR-1/3/7, INV-1/2/8, E01 driver ranking)
- E01 engine benchmark results (gate, OKR-3, oracle): [bench/RESULTS.md](../../../bench/RESULTS.md), regenerated by `npm run bench:report`
- Spike results: [RESULTS.md](../../../spikes/solver/results/RESULTS.md); raw data: `spikes/solver/results/*.json`
- Hosting sources: [hosting-free-tiers.md](../../../spikes/solver/results/hosting-free-tiers.md)
- Held-out set: `spikes/solver/src/heldout.js` (committed before the heuristic fix, 4fc53b3)
