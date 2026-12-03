# E01 solver spike

This is throwaway spike code that feeds the E01 solver ADR. It compares three candidates on synthetic 30-employee café weeks (27 shifts: 3–4 per day incl. after-school and short Friday shifts; 124 positions):

| Candidate | Where it runs | Dependency (spike only) |
|---|---|---|
| **A. CP-SAT** | Python child process | `ortools` 9.15 (Apache-2.0) and its transitive deps (see `python/requirements.txt`) |
| **B. Heuristic** | Pure JS: greedy pass, then seeded simulated annealing | none |
| **C. HiGHS MILP** | JS + WASM, in-process | `highs` 1.16.0 (MIT, npm) |

Results are in [results/RESULTS.md](results/RESULTS.md); the raw numbers are in `results/results.json`.

## Layout

- `src/generate.js`: a seeded instance generator (synthetic data) and the precomputed model that all three solvers share.
  - The rule values come from the approved labor-law rule set, with rule IDs in the comments.
- `src/validate.js`: an **independent** validator. It rechecks every hard rule from the raw times and does not use the precomputed model.
- `src/evaluate.js`: the shared objective and the OKR-3 fairness metrics. Every solver is scored here.
- `src/explain.js`: the shared explainer (reason codes plus parameters).
  - Gives alternatives for each assignment, and the blockers and fixes for each unfilled slot.
  - Reports explanation honesty: the share of assignments for which no single feasible replacement improves the objective.
- `src/solvers/heuristic.js` and `src/solvers/highs.js` implement candidates B and C.
- `python/cpsat.py` implements candidate A.
- `src/run-one.js`: runs one solve per child process, so each run's wall time includes cold start.
- `src/bench.js`: the full benchmark.

## Run

```powershell
# Node 24 (see .nvmrc at repo root)
npm install
uv venv .venv --python 3.12; uv pip install --python .venv -r python/requirements.txt
node src/bench.js          # full run, about 10 minutes
node src/bench.js --quick  # smoke run
```
