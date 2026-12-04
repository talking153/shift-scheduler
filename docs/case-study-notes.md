# Case-study notes

Raw material for the portfolio write-up: what went wrong or surprised us, how it was caught, and what changed. Each entry
links to the evidence. Numbers come from generated result files, never typed from memory.

## Phase 1: solver spike (ADR-001)

### Two empty schedules "matched" (the empty-hash false match)

- **What happened.** The determinism check hashed each run's schedule and compared the hashes. A solver that returned
  nothing returned the same nothing five times, so the check reported "identical ×5" for runs that had failed.
- **How it was caught.** Reading the per-run assignment counts next to the PASS column: zero assignments with a PASS.
- **Fix.** Identity only counts when every run is non-empty; the report shows the assignment count per run, and the
  tests assert non-empty schedules (commit 298e9a1).
- **Lesson.** An equality check needs a guard against the trivial case on both sides.

### highs-js dropped the solution under a node limit

- **What happened.** The legacy one-shot `solve()` of the `highs` npm package returned no schedule when a MIP limit
  (the node budget we needed for determinism) stopped the search, even though HiGHS had an incumbent.
- **Fix.** The persistent Model API (`withModel`, highs ≥ 1.16) keeps the incumbent and exposes the dual bound
  (commit 298e9a1). `mip_max_nodes: 0` errors, so the smallest budget is 1.
- **Lesson.** A deterministic budget is only useful if the library returns what it found when the budget runs out.

### The "standard-s1 regression" was the denominator

- **What happened.** After the after-school shift stopped requiring a lead, the heuristic's relative gap on one week
  jumped to about 20%. Its absolute miss had not changed (3,400–4,100 points): the week's objective had fallen from about
  200k to 13k because the unfilled positions were gone.
- **Fix.** OKR-7's pass rule became relative gap ≤ 5% **or** absolute gap ≤ 1,000 points (the project owner's decision), and the
  report breaks the objective into components ([RESULTS.notes](../spikes/solver/results/RESULTS.notes.md), finding 3).
- **Lesson.** A ratio metric needs a floor when its denominator can collapse.

### Held-out discipline

- **What.** Ten held-out weeks (seeds 500+) were frozen and committed (baa6fb1) **before** the heuristic fix and never run
  while that fix was developed. ADR-001 quotes quality on those weeks; the 23 tuning weeks flatter the heuristic
  (tuning 22/23 vs held-out 9/10 for the race).
- **Lesson.** Freeze the evaluation set before you tune, and say which set a number comes from.

## E01: scheduling engine

### The port was checked bit for bit against the spike

- The engine (model, validator, evaluator, explainer, heuristic, HiGHS LP) is a typed port of the spike. Parity tests
  require the same constraint model, the same violations on random illegal schedules, the same objective and
  explanations, and the **same heuristic schedule** for the same seed on spike weeks
  (`packages/engine/test/parity.test.ts`, `heuristic.test.ts`). The benchmark weeks are also converted to stored data
  and must build the spike's model exactly (`bench/spike-weeks.test.ts`), so the CI gate measures what ADR-001 measured.

### The property test found a rule gap the spike could never hit

- **What happened.** fast-check generated a café with "one shift per day" switched off. The heuristic put an adult on a
  4 h morning and a 9 h evening shift on the same day: 13 h, over the 12 h daily cap (A6). Every single shift was legal,
  and the spike always ran with one shift per day, so it only checked per-shift durations.
- **Fix.** Per-employee day caps (A6/Y2) and eve-of-rest caps (A4/Y3) summed over the day in the model, the heuristic,
  the HiGHS LP and the explainer (commit 0323a40).
- **Lesson.** The independent validator plus random instances found what hand-written cases did not.

### A benchmark run contaminated by my own tests

- **What happened.** While re-running the benchmarks after the Friday-lead change, I kept developing and ran test suites
  and a browser check on the same machine. The objective numbers are deterministic (node and iteration budgets), but
  the wall-clock times of that run were not trustworthy.
- **Fix.** The run was discarded and restarted with nothing else running; PROGRESS.md's environment rules now say so
  explicitly, and the CI gate runs alone (one fork, no parallel files).
- **Lesson.** Timing results are only as clean as the machine; write the rule where the next session will read it.

### The gate caught a 1-second target sitting on the edge, and a 2x speedup that changed nothing

- **What happened.** The first CI quality-gate run failed OKR-1's first-result target (≤ 1 s) on 5 of 10 held-out weeks
  (1,035–1,089 ms). The port was not slower than the spike: timed back to back in the same process, both took 0.8–1.1 s
  per week. The ADR's 0.83 s median had been measured on a quieter run, so the target was sitting on the machine's noise.
- **Fix.** Three allocation-free rewrites of the heuristic's hot loop, each chosen to keep every decision and every
  random draw the same: the weekly-rest check sorts into a reused buffer (insertion sort, stable like `Array.sort`);
  "pick a random filled slot" walks the demands to the i-th slot instead of building the full list on every move; a
  running count replaces the list length. Same schedules, bit for bit, on all 23 tuning weeks at the full 1M-iteration
  budget (and the parity tests); median per-week time went from 996 ms to 534 ms (max 648 ms).
- **Lesson.** Fix speed with changes you can prove are behavior-neutral first; a quality-neutral speedup is cheaper to
  trust than a smaller iteration budget, which would have needed its own quality benchmark.

### Recovering a held-out miss without touching the held-out set

- **What happened.** After the Friday-lead change, held-out OKR-7 for the race fell to 8/10 (needs 9). The tempting
  move was to look at the failing held-out week and tune for it.
- **What we did instead.** Swept the knobs on the 23 tuning weeks only: heuristic budget 1M vs 2M, HiGHS 50 vs 200
  nodes. 2M lifted tuning to 23/23; more nodes added nothing. But 2M takes ~1.1 s, over the 1 s first-result target, so
  the draft stays at 1M and the 2M run moved into the background improvement leg, next to HiGHS, with a fixed
  tie-break (INV-8). Then one held-out run: 9/10, first result ≤ 0.74 s, final ≤ 6.3 s.
- **Lesson.** Decide on the tuning set, confirm once on held-out; and a latency budget can be met by moving work to
  the background leg instead of cutting it.
