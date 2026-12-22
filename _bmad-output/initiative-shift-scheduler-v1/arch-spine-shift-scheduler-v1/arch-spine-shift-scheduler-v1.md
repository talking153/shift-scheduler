---
title: "Architecture spine: shift-scheduler v1"
template: arch-spine
status: final
created: "2026-12-04"
updated: "2026-12-04"
sources:
  - ../prd-shift-scheduler-v1/prd-shift-scheduler-v1.md
  - ../decision-record-solver-choice/decision-record-solver-choice.md
  - ../../../spikes/solver/results/RESULTS.md
---

# Architecture spine: shift-scheduler v1

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants): OKRs, invariants, what is out of scope
- [Coupling radar](#coupling-radar): cross-epic signals from the PRD's saved notes
- [Design paradigm and boundaries](#design-paradigm-and-boundaries): modules, dependency direction, ownership
- [Invariants and decisions](#invariants-and-decisions): AD-1 … AD-15
- [Consistency conventions](#consistency-conventions): naming, IDs, time, errors, i18n
- [Stack](#stack): pinned versions (npm registry, 2026-12-04)
- [Structural seed and operations](#structural-seed-and-operations): repo layout, environments, ERD
- [Contract index](#contract-index): where shared contracts live
- [Capability map](#capability-map): epic → module → ADs
- [Explicitly deferred decisions](#explicitly-deferred-decisions)
- [Open questions](#open-questions)

## Context and inherited invariants

Builds the v1 scope of the [PRD](../prd-shift-scheduler-v1/prd-shift-scheduler-v1.md): one demo café, no signup, a per-visitor sandbox, Hebrew-first. There is no parent enterprise architecture. The repo is greenfield apart from the solver spike (`spikes/solver/`), whose model, validator, evaluator and explainer become the engine package.

| Bound | Passable | Good / Target | Architectural lever |
|---|---|---|---|
| OKR-1 solve time incl. explanations | ≤ 10 s | ≤ 5 s (stretch ≤ 1 s) | Engine in a Web Worker on the visitor's device ([ADR-001](../decision-record-solver-choice/decision-record-solver-choice.md)) |
| OKR-2 correctness evidence | 1,000 random instances (runs in `npm test` and CI) | 10,000 (not set up) | An independent validator package, plus property-based tests |
| OKR-3 fairness spread, 4 weeks | ≤ 2 | ≤ 1 | Fairness history stored per employee and fed to the engine |
| OKR-4 time to first schedule (cold visitor) | ≤ 2 min | ≤ 60 s | Static frontend; the sandbox is created lazily on the first API call |
| OKR-6 employee submission time | ≤ 60 s | ≤ 45 s | Mobile-first token page, a single screen |
| OKR-7 optimality gap | rel ≤ 10% or abs ≤ 1,000 | rel ≤ 5% or abs ≤ 1,000 | A bound reported with every build |

Invariants carried, by short handle:
- INV-1 hard rules never broken by the engine;
- INV-2 every decision explained;
- INV-3 business-scoped data;
- INV-4 demo isolation, 24 h;
- INV-5 scoped employee links;
- INV-6 rules are cited data;
- INV-7 bilingual and bidirectional;
- INV-8 deterministic;
- INV-9 locks and tiered overrides;
- INV-10 no silent changes after publish.

Out of scope (PRD): manager accounts, signup, billing, multi-business UI, WhatsApp API.

## Coupling radar

Cross-cutting signals swept from the PRD's per-epic "Saved for this epic" notes and its seams. Only patterns are listed here; tables belong to each epic.

| Signal | Epics | Pinned by |
|---|---|---|
| One domain model shared by the engine (E01), setup UI (E02), the board (E04) and publish (E05) | E01–E06 | AD-2, AD-3 |
| Explanation and unfilled-reason codes rendered in two languages | E01, E04, E06 | AD-5, AD-12 |
| Capability tokens: employee links (E03, E05) and the visitor's sandbox session (E06) | E03, E05, E06 | AD-7, AD-8 |
| Week state machine and immutable published versions | E04, E05 | AD-9 |
| Labor rules as cited data, minors never overridable | E01, E02, E04 | AD-6 |
| Times: business-local wall clock; the Shabbat window depends on date and location | E01, E02, E03 | AD-11 |
| 24 h sandbox expiry across every collection | E06 (affects all) | AD-7 |

## Design paradigm and boundaries

**A modular monolith with a pure, isomorphic engine.**
- One Express API serves JSON over MongoDB.
- A static React SPA runs the engine in a Web Worker.
- The engine is a dependency-free package (plus HiGHS WASM, if ADR-001 picks it). It is used unchanged by the browser worker, the API (rule checks), the benchmarks and the tests.
- Business rules about *legality* live only in the engine and the validator. The UI and API call them; they never re-implement them.

```mermaid
flowchart LR
  subgraph web["apps/web (React SPA, static)"]
    UI[Screens: setup, board, employee link, landing] --> WK[Engine worker]
  end
  subgraph api["apps/api (Express)"]
    R[Routes + zod validation] --> S[Services: sandbox, schedule, publish, links] --> REPO[Repositories: businessId-scoped]
    S --> FB[Fallback solve route]
  end
  WK --> ENG[packages/engine: model, solver, validator, evaluator, explainer]
  FB --> ENG
  UI --> SH[packages/shared: zod schemas, reason codes, i18n keys]
  R --> SH
  ENG --> SH
  REPO --> DB[(MongoDB Atlas)]
```

Dependencies point inward: `apps/*` → `packages/engine` → `packages/shared`. The engine never imports from the apps, and `shared` imports nothing internal.

**Who owns what:**
- `apps/api` owns persistence of every PRD noun.
- The engine owns Assignment *proposals*, Explanation and UnfilledReason, which the API persists as returned.
- PublishedVersion is written only by the publish service.

**Telemetry hooks:**
- The engine returns `stats` with `firstMs`, `finalMs`, `bound`, `gap` and `honesty`, which feed OKR-1 and OKR-7.
- The client emits "landing → schedule on screen" (OKR-4) and "link opened → submitted" (OKR-6) timing events to a `POST /api/v1/events` sink, stored per sandbox (no third-party analytics).

## Invariants and decisions

### AD-1 — npm-workspaces monorepo, Node 24 LTS
- **Binds:** all
- **Prevents:** several solver or model copies drifting apart; mismatched tool versions between epics.
- **Rule:** one repo with the workspaces `apps/web`, `apps/api`, `packages/engine` and `packages/shared`. One root `package-lock.json`, `.nvmrc` = 24, ESM everywhere. No other package manager or build orchestrator.
- **Why:** the smallest setup that lets the browser and the server share the engine byte for byte.

### AD-2 — The engine is pure, deterministic and isomorphic
- **Binds:** E01, E04, E06
- **Prevents:** INV-8 breaking through wall-clock limits, `Math.random` or I/O inside a solve; the browser and server results diverging.
- **Rule:**
  - `solve(instance, { seed, budgets }) → { assignments, explanations, unfilled, quality, stats }`.
  - No I/O, no `Date.now()` in decisions, no `Math.random`: a seeded PRNG only.
  - Budgets are counts (iterations, B&B nodes), never seconds; a wall limit is only a safety net that fails loudly.
  - The input is canonicalized (sorted by id) before solving.
- **Why:** the spike showed wall-clock limits produce 2–3 different schedules in 5 runs; count budgets produce 1.

### AD-3 — Solver placement per ADR-001 (accepted: option 3, hybrid race)
- **Binds:** E01, E04, E06
- **Prevents:** a server cold start on the demo's critical path; a solver that changes its answer with device speed.
- **Rule:**
  - The default solve runs in a Web Worker in the visitor's browser. `POST /api/v1/weeks/:id/solve` runs the same engine in Node as a fallback when the worker can't run.
  - The heuristic runs first and is shown as soon as it finishes. It never waits for the HiGHS WASM: the worker starts the heuristic and begins loading HiGHS in parallel.
  - While HiGHS runs, the board shows a subtle "improving…" state. When HiGHS finishes, the final schedule is picked by `pickFinal` (lower objective wins; a tie keeps the heuristic). If HiGHS wins, the UI shows "improved by X points" and a diff of the changed assignments.
  - The HiGHS hang guard is 300 s. If it fires, the heuristic schedule stays, with a visible label ("the improvement didn't finish on this device"). A partial HiGHS result is never used.
  - The engine API is the same for the browser and the Node fallback.

### AD-4 — An independent validator gates everything that is saved
- **Binds:** E01, E04, E05
- **Prevents:** a solver bug or a manual drag silently breaking a hard rule (INV-1).
- **Rule:**
  - Every schedule the API persists (built, edited or published) passes through `engine/validate`.
  - The validator recomputes every hard rule from raw times and rule data, and shares no precomputed structures with the solver.
  - Manual changes that violate a rule are stored only as flagged overrides per INV-9.

### AD-5 — Explanations are codes with typed parameters, computed after solving
- **Binds:** E01, E04, E06
- **Prevents:** stored prose (INV-7); explanations tied to one solver's internals; "why this person" claims that aren't true.
- **Rule:**
  - `explain(instance, assignments)` runs on the final schedule from the constraint model alone. Each item is `{ code, params }`; the codes are an enum in `packages/shared`, and the client renders them through i18n.
  - An explanation polish step (1-swap local search to a fixpoint) runs before explaining, so "no single replacement improves this" is true for every assignment (honesty = 100%, checked in CI).

### AD-6 — Labor rules are cited data; minors' rules can't be overridden
- **Binds:** E01, E02, E04
- **Prevents:** legal values hard-coded in code paths; a minor scheduled through a lock or a drag.
- **Rule:**
  - A `LaborRule` record carries `{ ruleId, value, unit, sourceUrl, sourceType, confidence, enabled, population: adult|minor }` (INV-6).
  - The engine and validator read values only from the instance's rule set.
  - Rules with `population: minor` can't be disabled in the UI and are never overridable (INV-9). Adult rules can be locked over, with acknowledgment at publish.
  - Business settings that change legality (`operatesOnWeeklyRestDay`, location, nightfall angle) live on Business, with their citation and warning.

### AD-7 — Demo sandbox = a Business copy with a TTL on every document
- **Binds:** all (owned by E06)
- **Prevents:** visitors seeing each other's data (INV-4); orphaned documents after 24 h.
- **Rule:**
  - On the first API call without a valid session, the API clones the demo-seed Business into a new `businessId` and sets a signed, httpOnly, SameSite=Lax cookie `sid` holding the businessId.
  - Every document created in a sandbox carries `expiresAt = createdAt + 24 h`, and each collection has a Mongo TTL index on `expiresAt`.
  - The seed business has no `expiresAt`.

### AD-8 — Every repository call is scoped by businessId
- **Binds:** all
- **Prevents:** cross-business reads or writes (INV-3).
- **Rule:**
  - Route handlers never touch collections directly. Repositories take `businessId` as a required first argument and add it to every filter.
  - The businessId comes only from the session cookie or a resolved employee token, never from request bodies.
  - A test enumerates every repository method against a second business.

### AD-9 — Employee links are hashed capability tokens with a state machine
- **Binds:** E03, E05
- **Prevents:** link guessing; a link writing someone else's data or outliving its week (INV-5).
- **Rule:**
  - Tokens are 32 random bytes in base64url. Only the SHA-256 hash is stored.
  - Each token resolves to `{ businessId, employeeId, weekId, state }`, with states accepting → readonly → expired, and revoked from any state.
  - Each route declares the token states it allows.
  - No sandbox cookie is needed on token routes.

### AD-10 — Week lifecycle and immutable published versions
- **Binds:** E04, E05
- **Prevents:** silent changes after publish (INV-10); lost locks on rebuild (INV-9).
- **Rule:**
  - `ScheduleWeek.state` follows the PRD's state diagram; transitions happen only in the schedule service.
  - Publishing writes a new `PublishedVersion { n, assignments snapshot, affectedEmployeeIds, overrideAcks }`, which is never updated.
  - Employee views read only the current PublishedVersion.
  - A rebuild passes locks to the engine as fixed assignments.

### AD-11 — Time model: business-local wall clock in storage, minute offsets in the engine
- **Binds:** E01, E02, E03
- **Prevents:** DST, timezone and Shabbat-window bugs that differ between epics.
- **Rule:**
  - Storage: dates as `YYYY-MM-DD` (business-local), times as minutes after local midnight (may exceed 1440 past midnight), plus `Business.tz` (IANA).
  - The engine works in minute offsets from the week's Sunday 00:00, built by one `toInstance()` function in `packages/engine`.
  - The Shabbat window (Friday sunset → Saturday nightfall) is computed only there, from `Business.location` and `Business.solar`.

### AD-12 — Hebrew-first i18n and logical CSS
- **Binds:** all UI
- **Prevents:** RTL breakage when English is added; prose in the database.
- **Rule:**
  - `i18next` with `he` as the default and `en`. Every user-facing string is a key (INV-7).
  - `<html dir lang>` follows the language.
  - Tailwind logical utilities only (`ms-*`, `pe-*`, `start-*`), never `ml-*` or `left-*`.
  - Numbers and times go through `Intl` with the active locale.
  - Labor-rule citations are shown as "default, not legal advice" in both languages.
  - Visual tokens, components and RTL rules: [design system MASTER](../../../design-system/shift-scheduler/MASTER.md) (`tokens.css` next to it). Every drag has a menu and keyboard alternative (WCAG 2.5.7).

### AD-13 — API contract style
- **Binds:** E02–E06
- **Prevents:** inconsistent payloads and errors between epics.
- **Rule:**
  - REST JSON under `/api/v1`, validated by zod schemas from `packages/shared`, used by both the client and the server.
  - Errors use one envelope, `{ error: { code, params } }`, with codes from `shared` and rendered through i18n. No stack traces in responses.

### AD-14 — Test pyramid as a gate
- **Binds:** all
- **Prevents:** OKR-2 and INV-1 regressions; journeys breaking silently.
- **Rule:**
  - Vitest for units.
  - fast-check property tests: the engine output always passes the validator. OKR-2 = 1,000 random weeks with a fixed seed, in `npm test` and in CI on every push and pull request. There is no nightly or other scheduled run.
  - Playwright end-to-end for UJ-1, UJ-2 and UJ-3, in Hebrew RTL and English LTR, on a desktop and a mobile viewport.
  - The OKR-1/OKR-7 benchmark runs on the frozen held-out set (from the spike), manually with `npm run bench:gate`. It is not part of CI.
  - **CI never gates on absolute wall-clock time (the project owner, 2026-12-05).** Timings swing up to 45% under load and shared
    runners are noisier. CI gates on correctness: typecheck, unit and property tests (violations INV-1, determinism INV-8,
    explanation honesty), the UI copy rules, the bundle check and the Playwright suite. The OKR-7 gap and the OKR-1 timings are
    checked only by the manual benchmark gate, which is strict on time by default; with `GATE_TIMING=report` it only
    reports the times, and a generous safety threshold (5x the target) catches a hang. The OKR-1 verdict is the real-phone test in E06.
  - Every commit must pass the tests.

### AD-15 — HiGHS is lazy and manager-only
- **Binds:** E01, E03, E04, E05
- **Prevents:** employees on phones downloading 1.3 MB of solver they never use.
- **Rule:**
  - The HiGHS WASM and its JS glue are loaded only inside the solver Web Worker, and the worker is created only on manager screens that build schedules (the week board).
  - The employee routes (availability, my schedule) and the public demo landing never import the worker or `highs`.
  - **Bundle test** (in CI, after `vite build`): it walks the static import graph from each employee route chunk and fails if the closure contains `highs`, the `.wasm` file, or the solver-worker chunk. A second check asserts that the manager board chunk reaches the worker only through a dynamic import.

## Consistency conventions

| Concern | Convention |
|---|---|
| IDs | Mongo ObjectId strings in the API; engine instances use dense integer indexes built by `toInstance()` and mapped back |
| Naming | Collections plural camelCase (`scheduleWeeks`); files kebab-case; React components PascalCase; reason codes `UPPER_SNAKE` (`MINOR_WEEKLY_REST`) |
| Dates/times | See AD-11. ISO `YYYY-MM-DD` for dates, minutes-after-midnight integers for times; never `Date` objects in stored domain fields |
| Money | None in v1 |
| Errors | AD-13 envelope; client maps `code` → i18n key `errors.<code>` |
| Mutation | Only through services; every write includes `businessId` and (in sandboxes) `expiresAt` |
| Logging | `console` JSON lines in the API (`level, msg, businessId, route, ms`); no PII values (names, birthdates) in logs |
| Config | `apps/api/.env` (never committed): `MONGODB_URI`, `SESSION_SECRET`, `PORT`; `.env.example` committed |
| Engine budgets | Named constants (`RACE_DEFAULTS` in `packages/engine/src/race.ts`); after a change, run `npm run bench:gate` by hand (CI does not check this) |
| Accessibility | WCAG 2.2 AA; every drag-and-drop action has a keyboard path (dnd-kit keyboard sensor) |
| Commits | Small, conventional prefix (`feat(e01):`, `fix(api):`), tests green |

## Stack

Versions and licenses read from the npm registry on 2026-12-04 (`npm view <pkg> version license`). **All approved by the project owner on 2026-12-04.** Rows marked ‡ are additions found at scaffold time that were not on the approved list. They are dev-only and type-only, used under DEFAULT — pending the project owner, and listed in the next batched message.

| Name | Version | License | Where | Role |
|---|---|---|---|---|
| Node.js | 24 LTS (24.18.0 local) | MIT | runtime | AD-1 |
| react / react-dom | 19.3.1 | MIT | web | UI |
| react-router | 8.5.3 | MIT | web | Routing; manager vs employee route chunks (AD-15) |
| vite / @vitejs/plugin-react | 8.4.1 / 6.3.1 | MIT | web (dev) | Build, code splitting |
| tailwindcss / @tailwindcss/vite | 4.3.5 | MIT | web | Styling (logical utilities, AD-12) |
| shadcn/ui (copied components): radix-ui, clsx, tailwind-merge, class-variance-authority | 1.8.1 / 2.1.1 / 3.7.3 / 0.7.1 | MIT / MIT / MIT / Apache-2.0 | web | Accessible components |
| @dnd-kit/core / @dnd-kit/sortable / @dnd-kit/utilities | 6.3.1 / 10.0.0 / 3.2.2 | MIT | web | Board drag and drop with a keyboard sensor |
| motion | 15.0.1 | MIT | web | Animation |
| lucide-react | 1.87.0 | ISC | web | Icons (37 MB unpacked; only the imported icons ship) |
| @fontsource-variable/heebo, @fontsource-variable/rubik | 5.3.0 | OFL-1.1 | web | Self-hosted Hebrew fonts |
| i18next / react-i18next | 27.2.11 / 18.0.3 | MIT | web | i18n (AD-12) |
| express | 5.3.0 | MIT | api | API |
| mongodb (official driver) | 7.10.0 | Apache-2.0 | api | Persistence. Chosen over mongoose: zod already validates, and one schema layer is enough |
| zod | 4.6.7 | MIT | shared | Validation at every boundary (AD-13) |
| highs | 1.16.0 | MIT | engine (worker only) | Exact MILP engine for the race (ADR-001, accepted). Never in an employee bundle (AD-15) |
| typescript | 7.0.2 | Apache-2.0 | all (dev) | Types. [ASSUMPTION: Vite/Vitest work with TS 7; fall back to 6.x if anything breaks] |
| vitest | 5.1.2 | MIT | all (dev) | Unit tests |
| fast-check | 4.11.0 | MIT | engine (dev) | Property-based tests (OKR-2) |
| @playwright/test | 1.65.2 | Apache-2.0 | web (dev) | End-to-end tests; downloads browser binaries |
| supertest | 7.3.2 | MIT | api (dev) | HTTP tests |
| mongodb-memory-server | 11.4.0 | MIT | api (dev) | Tests; downloads a mongod binary |
| @types/react, @types/react-dom, @types/express, @types/node, @types/supertest ‡ | 19.3.3, 19.3.0, 5.0.6, 26.6.11, 7.2.1 | MIT | dev | Type definitions only |

Not added (deliberately): ESLint/stylelint. The "no physical CSS directions" rule (AD-12) and the bundle rule (AD-15) are enforced by small Node test scripts, so no linter dependency is needed.

## Structural seed and operations

```
shift-scheduler/
  apps/web/            React SPA (Vite) — src/{routes,components,features/<epic>,i18n,worker}
  apps/api/            Express — src/{routes,services,repositories,middleware}, test/
  packages/engine/     model (toInstance), solvers/, validate, evaluate, explain, polish, race (budgets)
  packages/shared/     zod schemas, reason & error codes, i18n key types
  e2e/                 Playwright specs (UJ-1..3, he/en, desktop/mobile)
  bench/               OKR-1/OKR-7 benchmark on frozen held-out weeks
  docs/                ADR index (links to _bmad-output records), case-study-notes.md
  spikes/solver/       E01 spike (frozen; source of the engine)
```

**Environments:**
- local: a MongoDB instance, or `mongodb-memory-server` for tests [ASSUMPTION: needs approval as a dev dependency; otherwise a local `mongod`];
- CI;
- production (no deploy until the project owner approves; options in Phase 4).

**Operational envelope:**
- Atlas free tier (M0).
- The TTL index bounds storage: each sandbox is about 100 documents and lives 24 h.
- No metered services, so no spend caps are needed.
- Rate limit on sandbox creation (per IP, in memory) so storage can't be flooded.
- Backups: none for sandboxes (ephemeral). The demo seed is recreated from code.

```mermaid
erDiagram
    Business ||--o{ Employee : has
    Business ||--o{ Role : defines
    Business ||--o{ ShiftTemplate : defines
    Business ||--o{ LaborRule : configures
    Business ||--o{ ScheduleWeek : plans
    ScheduleWeek ||--o{ ShiftInstance : contains
    ShiftInstance ||--o{ StaffingRequirement : needs
    ScheduleWeek ||--o{ Assignment : holds
    Assignment ||--|| Explanation : "explained by"
    StaffingRequirement ||--o| UnfilledReason : "when unmet"
    Assignment ||--o| AssignmentLock : "may be locked"
    Employee ||--o{ ConstraintLink : receives
    Employee ||--o{ AvailabilitySubmission : submits
    ScheduleWeek ||--o{ PublishedVersion : "published as"
    Employee ||--o{ FairnessHistory : accrues
```

`FairnessHistory` (per employee: weekend and closing counts by week) is the one noun added to the PRD's model. OKR-3 needs it, and the spike passes it in as `history`.

## Contract index

| Contract | Status | Owning epic | Canonical path |
|---|---|---|---|
| Engine API (`solve`, `validate`, `explain`, `toInstance`) | planned | E01 | `packages/engine/src/index.ts` |
| Reason and error codes | planned | E01 (reasons), E02–E06 (errors) | `packages/shared/src/codes.ts` |
| REST schemas (zod) | planned | each epic adds its routes | `packages/shared/src/api/*.ts` |
| Employee token routes | planned | E03 | `packages/shared/src/api/links.ts` |

## Capability map

| Epic | Location | Governing decisions |
|---|---|---|
| E01 Scheduling engine | `packages/engine`, `packages/shared/codes`, `bench/` | AD-2, AD-3, AD-4, AD-5, AD-6, AD-11, AD-14, AD-15 |
| E02 Business setup | `apps/web/features/setup`, `apps/api` business/employees/templates/rules routes | AD-6, AD-8, AD-11, AD-13 |
| E03 Constraint collection | `apps/web/features/link`, `apps/api` links routes | AD-9, AD-11, AD-12 |
| E04 Week board | `apps/web/features/board`, engine worker | AD-3, AD-4, AD-5, AD-10, AD-12 |
| E05 Publish and personal view | `apps/api` publish service, `apps/web/features/link` (read-only) | AD-9, AD-10 |
| E06 Public demo and language | `apps/api` sandbox middleware, `apps/web` landing and i18n | AD-7, AD-8, AD-12 |

## Explicitly deferred decisions

| Deferred | Owner | Revisit when |
|---|---|---|
| Exact collection schemas and index list per noun | each epic's stories | the epic starts |
| The visual design of the "improving…" / "improved by X points" states and the change diff (behavior fixed in AD-3) | E04 (with Sally) | E04 starts |
| Holiday calendar (non-Shabbat rest days) | E01 | the first story that needs holidays (PRD edge case) |
| Hosting provider | Phase 4 deployment plan | The project owner approves a deploy |
| Manager accounts and multi-tenancy UI | post-v1 | a real café wants to use it (PRD) |

## Open questions

- None blocking. Resolved by the project owner on 2026-12-04: the solver (option 3, ADR-001 accepted) and the dependencies (Stack, approved). The type-only additions (‡) are listed for confirmation in the next batch.
