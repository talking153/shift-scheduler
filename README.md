# Shift Scheduler

[![CI](https://github.com/talking153/shift-scheduler/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/talking153/shift-scheduler/actions/workflows/ci.yml)

Automatic weekly shift scheduling for small Israeli cafés. Hebrew-first (RTL), Israeli labor rules built in as cited
data, and an explanation for every assignment and every unfilled shift.

![Demo in the English interface: pressing "Build a schedule" puts a draft week for a 30-person café on the board; the solver then improves it, the rail says that the missing dishwasher on Tuesday was filled, and the people who moved are marked; "Only changes" shows just them; then two people swap shifts by dragging, and the week is published as version 1](docs/demo.gif)

<sub>Loading and most of the solver's work between the draft and the improved schedule are cut. The result is the real solver's, on the
demo café's seeded data. Re-record with `node scripts/record-demo.mjs` (needs ffmpeg).</sub>

> **Status:** v1 complete as a public demo. Research and demo only: it is not legal advice, and nothing is deployed
> from this repository yet (see [docs/hosting-plan.md](docs/hosting-plan.md)).

## What it does

A café manager opens the demo, presses **Build a schedule**, and gets a legal draft in about a second.
Within seconds the solver improves it, and the board says what that changed: who was missing and is now filled, how many people
moved, and where. They can drag people between shifts (mouse, touch or keyboard) and see rule violations live, publish a numbered version, and share a
personal link with each employee, who marks availability (can / prefer / can't) or reads their own shifts from a phone.
No login: every visitor gets a private sandbox that is deleted after 24 hours.

- Hard labor rules are never broken by the solver. An independent validator checks every schedule.
- A manager can override only rules marked overridable, with an explicit acknowledgment; minors' rules never.
- Every assignment can answer "why this person", and every empty slot says why it is empty.
- The result line claims only what the numbers show. The details list draft and final side by side, including what got worse.
- The demo café comes with three past weeks of fairness history and everyone's availability, so the solver has real requests to weigh.
- Hebrew and English, right-to-left and left-to-right, on every screen.

## Quick start

Requires Node ≥ 24 (`.nvmrc`).

```powershell
npm install
```

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

Open the URL Vite prints. The API runs in memory unless `MONGODB_URI` is set (copy
[apps/api/.env.example](apps/api/.env.example) to `apps/api/.env`).

| Command | What |
|---|---|
| `npm test` | Unit and property tests, then the web build and the HiGHS bundle check |
| `npm run typecheck` | TypeScript across every workspace and `bench/` |
| `npm run test:e2e` | Headless Playwright journeys (he/en, 375/1280, light/dark) |
| `npm run test:a11y` | axe on every main screen plus a keyboard-only journey |
| `npm run check` | typecheck + unit + e2e (the full run) |
| `npm run bench:gate` | Speed, optimality and determinism gate on 10 held-out weeks |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app<br/>manager board, employee link]
    W[Web Worker<br/>solver race]
    UI <-->|messages| W
  end
  subgraph Engine["packages/engine (pure TypeScript)"]
    H[JS heuristic<br/>draft in under 1 s]
    S[HiGHS WASM<br/>MILP, lazy-loaded]
    V[Validator and explainer]
    H --- V
    S --- V
  end
  W --> Engine
  UI -->|same-origin /api/v1<br/>httpOnly session cookie| API[Express API]
  API --> R[(Repository<br/>memory or MongoDB)]
  Shared[packages/shared<br/>zod schemas, rule set il-v1.json, codes] -.-> UI
  Shared -.-> API
  Shared -.-> Engine
```

| Path | What |
|---|---|
| `packages/engine` | Pure, deterministic scheduling engine (no DOM, no Node built-ins) |
| `packages/shared` | zod schemas, explanation codes, the cited rule set `rules/il-v1.json`, the demo café |
| `apps/web` | React 19 + Vite + Tailwind; the solver runs in a Web Worker |
| `apps/api` | Express 5; memory repository or MongoDB; signed session cookie; sandbox registry |
| `bench` | Benchmarks and quality gates; results in [bench/RESULTS.md](bench/RESULTS.md) |
| `e2e` | Playwright journeys and the accessibility gate |
| `design-system` | Tokens and the [design system](design-system/shift-scheduler/MASTER.md): "the pass", order tickets on a rail |
| `spikes/solver` | The spike the engine was ported from (ADR-001) |

Employees reach the API only through an unguessable link token (only its hash is stored); managers through the
session cookie. The business id always comes from the cookie or the token, never from a request body.

## The solver

Decision record: [ADR-001](_bmad-output/initiative-shift-scheduler-v1/decision-record-solver-choice/decision-record-solver-choice.md)
(option 3, "race").

1. **Draft first.** A JS heuristic (1M iterations) returns a complete legal schedule, about 0.5-0.7 s on the benchmark
   laptop. The UI shows it at once.
2. **Improve in the background.** In the same Web Worker, a HiGHS MILP (WASM, a fixed 50-node budget) and a deeper
   heuristic run (2× iterations) race to improve the draft. HiGHS is downloaded lazily and only on manager screens;
   a bundle test fails the build if it reaches an employee-facing chunk.
3. **Deterministic result.** The winner is picked by objective with a fixed tie-break, never by finish order, and
   all budgets are iteration or node counts, not wall-clock. The same input gives the same schedule, also under load
   (checked idle vs 24 busy processes).
4. **Never hang.** A 300 s guard falls back to the heuristic schedule with a visible label.

The UI says "improving…" and then what improved in plain words, for example "The missing dishwasher on Tuesday was filled", with
the roles filled, the number of changes, and a mark on everyone who moved. The points are in the details.

## Fairness

One definition, used by the solver objective, the stored ledger, the benchmark and the manager-facing report. Over a
rolling 4-week window, per metric (weekend shifts, closing shifts): a week's shifts are *owed* only by employees who
could legally work one that week, in proportion to their FTE. An employee's deviation is
|worked − owed| in whole shifts; the schedule's fairness is the largest deviation. Bands: Passable ≤ 2, Good ≤ 1.5,
Excellent within 0.5 of a perfect-foresight oracle.

## Legal rules as data

Labor rules are not code: they are the 16 entries of
[packages/shared/rules/il-v1.json](packages/shared/rules/il-v1.json), validated against a zod schema at load. Each rule
has an id, a kind (`hard` or `warning`), who it applies to, its parameters, a **confidence** and **sources**.

| Confidence | Rules | Meaning |
|---|---|---|
| verified | 7 | Two or more independent sources agree |
| single-source | 4 | One source, flagged in the UI |
| unverified | 4 | Reported but not confirmed; enforced conservatively |
| disputed | 1 | Sources disagree (Y5, night window for minors 16-18) |

The rule set lists 12 sources, each a link typed `community` (law text on Wikisource, Kol Zchut) or `official`. The UI cites the rule id and the
source, never a section number that was not verified (enforced by `tests/ui-legal-strings.test.mjs`). Open questions
are listed in [docs/legal-verification-backlog.md](docs/legal-verification-backlog.md). **Not legal advice.**

## Tests

Counts are from a full run on 2026-12-22. The CI workflow runs the same suites on every push and pull request
([ci.yml](.github/workflows/ci.yml)).

<!-- gen:test-summary -->
| Suite | Result |
|---|---|
| `npm run typecheck` | clean |
| Unit and property tests (vitest, 27 files) | 210 passed |
| Copy and legal-string tests (`node --test`) | 11 passed |
| Bundle check (HiGHS never in an employee chunk) | ok |
| Playwright e2e, including accessibility | 103 passed |
| axe, WCAG 2.2 AA tags, he/en x 375/1280 x light/dark, 8 screens | 0 serious or critical findings |
| Keyboard-only journey, landing to published (he, en) | passed |
<!-- /gen:test-summary -->

Benchmarks (recorded 2026-12-05, see [bench/RESULTS.md](bench/RESULTS.md)):

- OKR-7 (optimality gap, relative ≤ 5% or absolute ≤ 1,000 points): **9/10** held-out weeks
- Draft ≤ 0.70 s, final ≤ 8.9 s on the benchmark laptop; 0 violations; determinism identical ×5
- Fairness over 4-week sequences, held-out v3: Passable 10/10, Good 9/10, Excellent 9/10

### How the held-out data was used

Held-out results were looked at during development, and some solver changes followed from them. By the project's records
no parameter was picked by its score on held-out data, but only the last set (fairness v3) is an untouched, one-shot test.

**Solver, 10 weeks** (frozen in `4fc53b3`, before the heuristic was improved):

1. The first results, 9/10 for the race, were part of the comparison that chose the solver design (ADR-001).
2. A product decision then removed the shift-lead requirement from the short Friday shift. That changed the held-out weeks
   too, and the race fell to 8/10 (`a3a7de3`).
3. That miss prompted a solver change: a second, deeper heuristic run. Its budget was chosen on the 23 tuning weeks only
   (22/23 to 23/23) and then checked on the held-out weeks: 9/10 (`e4ab38f`).
4. The first gate run also missed the 1 s draft target on 5 of the 10 weeks. The heuristic was then made about 2x faster, with
   identical schedules (`7ee09c4`).
5. The fairness objective changed twice after that (below). The same 10 weeks were re-run each time, with recomputed
   reference bounds: 9/10 both times. The figures above are from the last run; an earlier run the same day, on a busy machine, gave the same
   schedule quality but missed the time targets.

**Fairness, 4-week sequences:**

1. The first held-out set (901-905) was run once by accident before any tuning. It was retired to reference only. The
   fairness definition was then changed from a spread to a deviation from each employee's fair share (`965d7d9`), because
   the old target could not be met on the tuning sequences even with perfect foresight.
2. The second (701-705) failed on 2 of 5 sequences. After that, the fairness definition, and with it the solver objective,
   was changed to follow each employee's availability (`0bd276a`). It was the second change of definition made after
   seeing results; the target of ≤ 2 shifts stayed the same.
3. The third (721-730) was frozen before that change (`1998866`) and run exactly once, after it. No solver or metric
   change followed. The fairness figures above are from this set.

The benchmark gates run on demand (`npm run bench:gate`, `npm run bench:fairness`); they are not part of the CI workflow.

## Documents

- [PRD](_bmad-output/initiative-shift-scheduler-v1/prd-shift-scheduler-v1/prd-shift-scheduler-v1.md)
- [Architecture](_bmad-output/initiative-shift-scheduler-v1/arch-spine-shift-scheduler-v1/arch-spine-shift-scheduler-v1.md)
- [Solver decision record (ADR-001)](_bmad-output/initiative-shift-scheduler-v1/decision-record-solver-choice/decision-record-solver-choice.md)
- [Labor-law research](_bmad-output/research-israeli-labor-law-scheduling-defaults/research-israeli-labor-law-scheduling-defaults.md) and the [open legal questions](docs/legal-verification-backlog.md)
- [Engineering notes](docs/case-study-notes.md): what went wrong, how it was caught, what changed
- [Hosting plan](docs/hosting-plan.md)

## License

[MIT](LICENSE)
