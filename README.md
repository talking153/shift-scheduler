# Shift Scheduler

Automatic weekly shift scheduling for small Israeli cafés: Hebrew-first, Israeli labor law built in, and an
explanation for every assignment and every unfilled shift. v1 is in development; nothing is deployed.

## Layout

| Path | What |
|---|---|
| `packages/engine` | Pure, deterministic scheduling engine (TypeScript, no DOM, no Node built-ins) |
| `packages/shared` | zod schemas, explanation codes, the cited rule set `rules/il-v1.json`, the demo café |
| `apps/web` | React app (manager board, employee availability link, demo); the solver runs in a Web Worker |
| `apps/api` | Express API |
| `bench` | Benchmarks and quality gates; results in `bench/results/`, report in [bench/RESULTS.md](bench/RESULTS.md) |
| `spikes/solver` | The E01 solver spike the engine was ported from |

## Commands

Node ≥ 24.

```powershell
npm install
```
```powershell
npm test
```
```powershell
npm run typecheck
```
```powershell
npm run dev:web
```

`npm test` runs every unit and property test, then builds the web app and checks that HiGHS never reaches an
employee-facing chunk.

## The engine

`toInstance(weekInput)` → `buildModel(instance)` → `runRace(...)`. The race (ADR-001, option 3):

1. A heuristic draft (1M iterations, about 0.5–0.7 s here) is emitted first.
2. An improvement leg runs HiGHS (a 50-node MILP) and a deeper heuristic run in parallel.
3. The final schedule is picked by objective with a fixed tie-break, so the same input always gives the same schedule.

Hard rules (Israeli labor law, rule set `il-v1`) are never violated. An independent validator checks every schedule.

Fairness (OKR-3) uses one availability-aware definition: a week's weekend / closing shifts are owed only by the
employees who could legally work one that week, in proportion to FTE, over a rolling 4-week ledger. The solver
objective, the stored ledger (`ledgerEntries`), the benchmark (`windowDeviation`) and the manager-facing explanation
(`fairnessReport`) all use it.

## Benchmarks

Each benchmark runs alone; timings are wall times on this machine.

| Script | What |
|---|---|
| `npm run bench:gate` | OKR-1 (speed), OKR-7 (optimality gap), INV-1 (no violations), INV-8 (determinism) on 10 held-out weeks |
| `npm run bench:reference` | Recomputes the OKR-7 reference bounds (about 10 min); needed whenever the objective changes |
| `npm run bench:fairness` | OKR-3 over 4-week sequences; `FAIR_SET=tuning` / `tuning-extra` / `heldout-v3` |
| `npm run bench:fairness-oracle` | Perfect-foresight 4-week MILP per sequence (`ORACLE_SET`, `ORACLE_TIME`) |
| `npm run bench:report` | Regenerates the tables in `bench/RESULTS.md` from `bench/results/*.json` |

Held-out sets are frozen before tuning and run once; see `bench/fairness-sequences.ts` and `docs/case-study-notes.md`.

## Documents

- PRD: `_bmad-output/initiative-shift-scheduler-v1/prd-shift-scheduler-v1/`
- ADR-001 (solver choice): `_bmad-output/initiative-shift-scheduler-v1/decision-record-solver-choice/`
- Architecture: `_bmad-output/initiative-shift-scheduler-v1/arch-spine-shift-scheduler-v1/`
- Legal verification backlog: [docs/legal-verification-backlog.md](docs/legal-verification-backlog.md)
- Status: [PROGRESS.md](PROGRESS.md)
