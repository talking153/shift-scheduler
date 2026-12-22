# Case-study notes

Raw material for the portfolio write-up: what went wrong or surprised us, how it was caught, and what changed. Each entry
links to the evidence. Numbers come from generated result files, never typed from memory.

## Phase 1: solver spike (ADR-001)

### Two empty schedules "matched" (the empty-hash false match)

- **What happened.** The determinism check hashed each run's schedule and compared the hashes. A solver that returned
  nothing returned the same nothing five times, so the check reported "identical ×5" for runs that had failed.
- **How it was caught.** Reading the per-run assignment counts next to the PASS column: zero assignments with a PASS.
- **Fix.** Identity only counts when every run is non-empty; the report shows the assignment count per run, and the
  tests assert non-empty schedules (commit 276f71d).
- **Lesson.** An equality check needs a guard against the trivial case on both sides.

### highs-js dropped the solution under a node limit

- **What happened.** The legacy one-shot `solve()` of the `highs` npm package returned no schedule when a MIP limit
  (the node budget we needed for determinism) stopped the search, even though HiGHS had an incumbent.
- **Fix.** The persistent Model API (`withModel`, highs ≥ 1.16) keeps the incumbent and exposes the dual bound
  (commit 276f71d). `mip_max_nodes: 0` errors, so the smallest budget is 1.
- **Lesson.** A deterministic budget is only useful if the library returns what it found when the budget runs out.

### The "standard-s1 regression" was the denominator

- **What happened.** After the after-school shift stopped requiring a lead, the heuristic's relative gap on one week
  jumped to about 20%. Its absolute miss had not changed (3,400–4,100 points): the week's objective had fallen from about
  200k to 13k because the unfilled positions were gone.
- **Fix.** OKR-7's pass rule became relative gap ≤ 5% **or** absolute gap ≤ 1,000 points (the project owner's decision), and the
  report breaks the objective into components ([RESULTS.notes](../spikes/solver/results/RESULTS.notes.md), finding 3).
- **Lesson.** A ratio metric needs a floor when its denominator can collapse.

### Held-out discipline

- **What.** Ten held-out weeks (seeds 500+) were frozen and committed (4fc53b3) **before** the heuristic fix and never run
  while that fix was developed. ADR-001 quotes quality on those weeks; the 23 tuning weeks flatter the heuristic
  (tuning 22/23 vs held-out 9/10 for the race).
- **Lesson.** Freeze the evaluation set before you tune, and say which set a number comes from.

## E01: scheduling engine

### The port was checked bit for bit against the spike

- The engine (model, validator, evaluator, explainer, heuristic, HiGHS LP) is a typed port of the spike. Parity tests
  require the same constraint model, the same violations on random illegal schedules, the same objective and
  explanations, and the **same heuristic schedule** for the same seed on spike weeks
  (`packages/engine/test/parity.test.ts`, `heuristic.test.ts`). The benchmark weeks are also converted to stored data
  and must build the spike's model exactly (`bench/spike-weeks.test.ts`), so the benchmark gate (`npm run bench:gate`, run manually) measures what ADR-001 measured.

### The property test found a rule gap the spike could never hit

- **What happened.** fast-check generated a café with "one shift per day" switched off. The heuristic put an adult on a
  4 h morning and a 9 h evening shift on the same day: 13 h, over the 12 h daily cap (A6). Every single shift was legal,
  and the spike always ran with one shift per day, so it only checked per-shift durations.
- **Fix.** Per-employee day caps (A6/Y2) and eve-of-rest caps (A4/Y3) summed over the day in the model, the heuristic,
  the HiGHS LP and the explainer (commit aaa701c).
- **Lesson.** The independent validator plus random instances found what hand-written cases did not.

### A benchmark run contaminated by my own tests

- **What happened.** While re-running the benchmarks after the Friday-lead change, I kept developing and ran test suites
  and a browser check on the same machine. The objective numbers are deterministic (node and iteration budgets), but
  the wall-clock times of that run were not trustworthy.
- **Fix.** The run was discarded and restarted with nothing else running; the benchmark rules now say so
  explicitly, and the benchmark gate runs alone (one fork, no parallel files).
- **Lesson.** Timing results are only as clean as the machine; write the rule where the next session will read it.

### The gate caught a 1-second target sitting on the edge, and a 2x speedup that changed nothing

- **What happened.** The first quality-gate run (`npm run bench:gate`) failed OKR-1's first-result target (≤ 1 s) on 5 of 10 held-out weeks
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

### OKR-3: the ledger halves the spread, and a perfect-foresight oracle shows the target's real ceiling

- **What we measured.** Real 4-week sequences (same staff, weekly availability varies; frozen before tuning, d78e19f).
  Week-by-week race with the fairness ledger vs without it, on the 5 tuning sequences: weekend spread 1.3–4.0 with
  the ledger vs 3–6 without; closing 1.0–2.3 vs 3–5. OKR-3 Passable is ≤ 2 on both.
- **Is it the solver?** No. Solving every week with 20,000 HiGHS nodes left week 4's objective unchanged and the spread
  at 3.0 on sequence 801.
- **Is ≤ 2 reachable at all?** A joint MILP over all 4 weeks with perfect knowledge of future availability (no real
  scheduler has that), same weights: weekend spread 2.0, 3.0, 2.32, 2.32, 1.32 on the 5 tuning sequences (closing 1.0–2.0).
  Even the oracle misses weekend ≤ 2 on 3 of 5. The binding cases are part-timers: one weekend shift moves a 0.5-FTE
  person by 2.0 normalized units, and some people are available for few weekend shifts in the window.
- **A mistake on the way.** A diagnostic imported the runner from the gate file, so vitest also collected the gate and
  ran the held-out sequences once, before any tuning (untuned baseline: weekend 2.7–6.0, closing 1.0–2.3). Nothing was
  tuned on it. Fix: the runner lives in its own module (`bench/fairness-run.ts`); the gate is the only file that runs
  held-out.
- **Lesson.** Before tuning against a target, compute what a perfect-information solver can reach; it separates
  "the method is weak" from "the target can't be met as defined".

### OKR-3 option A: passed tuning, failed held-out, and the tuning set was too small to say why

- **What happened.** The fair-share term (largest deviation + 0.1 × total deviation) passed all 5 tuning sequences;
  held-out v2, run once, failed on 2 of 5 (weekend 2.36, 2.23; the oracle reaches 1.36, 1.23).
- **What we did.** Did not look inside the failing held-out sequences. Froze held-out v3 (10 sequences) first, added 10
  tuning sequences, and found the same failure there (815, 816, 817). Fairness weight ×2 / ×3.3 and α 0.3 changed
  nothing (12/15 every time).
- **Cause.** Availability. On 817 a full-timer is legally available for weekend shifts in one week of four; their
  4-week fair share (4.6) is out of reach for any scheduler (oracle: 3.56). On 815/816 the oracle wins only by knowing
  future availability (load someone early because they'll be away later), which a weekly scheduler can't know.
- **Measured, not adopted:** a share owed only for the weeks a person is eligible passes 15/15 tuning sequences with
  the unchanged engine. Changing the metric again is the project owner's decision.
- **Lesson.** Five tuning sequences were enough to fit a weight, not to see the failure modes; size the tuning set
  before trusting it, and keep a fresh held-out set ready for the next round.

### OKR-3, second and final metric change: the fair share follows availability (the project owner, 2026-12-05)

- **Decision.** The project owner adopted the availability-aware share: each week's weekend / closing shifts are owed only by the
  employees who could legally work one that week, in proportion to FTE. It is the second change to OKR-3, again made
  after seeing results, and recorded as such in the PRD (v1.6) and ADR-001.
- **Why it is not moving the goalposts.** The bar stays ≤ 2 shifts. The old definition charged a full-timer who was
  available for weekends in 1 of 4 weeks a full 4-week share; not even perfect foresight could pay it (817: 3.56). And
  the change came with a condition that makes it hard to game: **one definition everywhere.** The solver objective
  (heuristic, LP, evaluator), the ledger stored after each week, the benchmark gate and the explanation the manager sees
  all compute the same number, checked by a test (`packages/engine/test/fairness.test.ts`) and, in every benchmark run,
  by an independent recomputation that flags any mismatch as a bug.
- **Held-out discipline.** Held-out v3 (721–730) was frozen before this change and is run exactly once. Whatever it
  shows is reported; no further tuning or metric change in v1. A failure becomes "not met in v1" and a v2 item.
- **Product side effect.** The board now says why a share is smaller ("available for weekends in 2 of 4 weeks"), which
  is the sentence a manager needs when an employee asks why someone else did fewer weekends.
- **Result.** Held-out v3, run once: Passable on all 10 sequences (worst weekend 1.83), Good on 9, within half a shift
  of the oracle's best schedule on 9. The v1.5 metric would have failed 3 of the same 10. Tuning stayed at 14/15:
  α was not re-tuned to rescue 820, because no α improved the median and worst case at the same time (the project owner's rule).
- **Lesson.** When the metric is wrong, no amount of tuning fixes it; when it is right and the solver optimizes exactly
  that number, the held-out result follows. Making "one definition everywhere" a test, not a promise, is what makes an
  after-results metric change defensible.
