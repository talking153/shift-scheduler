---
title: "Shift Scheduler v1 — Initiative PRD"
template: prd
version: 1.6.0
status: final
created: "2026-12-03"
updated: "2026-12-05"
sources:
  - "../../brief-shift-scheduler/brief-shift-scheduler.md"
  - "../../research-shift-scheduling-competitors/research-shift-scheduling-competitors.md"
  - "../../research-israeli-labor-law-scheduling-defaults/research-israeli-labor-law-scheduling-defaults.md"
  - "the project owner's PRD answers (chat, 2026-12-03)"
---

# Shift Scheduler v1 — Initiative PRD

## Table of Contents

- [Problem and users](#problem-and-users) — who, why, the judges
- [OKRs](#okrs) — what v1 must prove, graded
- [Scope and non-goals](#scope-and-non-goals) — in / later / never
- [Invariants](#invariants) — rules no epic may break
- [Shared nouns and seams](#shared-nouns-and-seams) — the cross-epic data model and outside systems
- [Journeys](#journeys) — manager, employee, demo visitor
- [Epic map](#epic-map) — E01–E06 and what each saves
- [Deferred decisions and risks](#deferred-decisions-and-risks) — open questions with owners

## Problem and users

**Reader and inputs:** for the project owner and the coding agents building v1; it builds on the [Brief](../../brief-shift-scheduler/brief-shift-scheduler.md), the [competitor research](../../research-shift-scheduling-competitors/research-shift-scheduling-competitors.md) and the [labor-law research](../../research-israeli-labor-law-scheduling-defaults/research-israeli-labor-law-scheduling-defaults.md).

The manager of a small Israeli café (5–40 employees, single branch) turns WhatsApp-scattered constraints into a weekly schedule by hand. The schedule has to keep a shift lead on every shift, cover roles, respect rest and hour limits (including minors' rules), and split Fridays and closings fairly. *(Problem unvalidated — field validation is a backlog item before the case study.)* v1 is a Hebrew-first web tool. Employees submit constraints by link. An automatic scheduler builds a week that never breaks a hard rule, and it explains every assignment and every unfilled shift.

**Who judges v1** (v1 is a product-ready portfolio piece):
1. **Primary — an engineer reading the repo.** The solver is real (not greedy CRUD), correct (tests prove zero hard-constraint violations), explained (every assignment and every unfilled shift has a reason), and its trade-offs are documented in ADRs.
2. **Second — a portfolio reader, in 2 minutes.** Opens the demo, clicks "Build schedule", understands the value immediately, and sees a real product.
3. **Secondary until field validation — a café owner.**

**Users in the product:** the manager (desktop-first) and employees (mobile-first, often students, some under 18).

## OKRs
*Agreed with the project owner, 2026-12-03.*

**Objective 1 — The engine is real, correct and explained** (judge: engineer)

| ID | Key result | Today | Passable | Good | Excellent | Measured by / when | Epics |
|---|---|---|---|---|---|---|---|
| **OKR-1 — Solve time** | Wall time to build 30 employees × 3 shifts × 7 days, incl. explanations | — | ≤ 10 s | ≤ 5 s | ≤ 1 s | Gate for E01: benchmark script in CI, every PR. Once the project owner approves deploy, a timed call on the deployed free-tier backend is read too, and the bands apply to it from then on | E01 |
| **OKR-2 — Correctness evidence** (the proof method for INV-1) | Random instances checked by an independent validator with zero hard-constraint violations | — | 1,000 per CI run | 10,000 nightly | 100,000 one-off benchmark (+ named edge-case suite) | Property-based tests: CI per PR, nightly job, one-off benchmark | E01 |
| **OKR-3 — Fairness (deviation from availability-aware fair share)** *(redefined twice on 2026-12-05; FINAL, see notes below)* | Over 4 simulated weeks, per metric (weekend shifts, closing shifts): the largest deviation, **in whole shifts**, of any employee's count from their availability-aware fair share. *Fair share* = the sum over the 4 weeks of the share owed each week: (employee's FTE ÷ total FTE of employees eligible that week) × that week's shifts worked by eligible employees, **only in weeks the employee was eligible** (0 otherwise). *Eligible in a week* = legally available for at least one weekend (resp. closing) shift that week; the max runs over everyone eligible in any of the 4 weeks. *Weekend shift* = starts Friday ≥ 14:00 or on Saturday (business setting; this is the default). One definition everywhere: the solver objective, the stored ledger, the benchmark and the manager-facing explanation ("available for weekends in 1 of 4 weeks") use these same numbers. *Preferences* = share of "prefer" marks honored and share of "prefer not" marks respected, each reported. The v1.4 spread metric (max − min of shifts ÷ FTE) and the first v1.5 eligible-only share are still reported for transparency, never gated | — | ≤ 2 shifts | ≤ 1.5 shifts | Within 0.5 shift of the perfect-foresight oracle on the same sequence | Multi-week simulation on frozen 4-week sequences (tuning and held-out reported separately); every PR | E01 |
| **OKR-7 — Solution quality** | Optimality gap on the 30×3×7 benchmark: (objective − best bound) / objective | — | ≤ 10% | ≤ 5% | Proven optimal | Benchmark script reports the gap; every PR. If the chosen approach cannot report a bound, the E01 ADR defines how quality is measured instead | E01 |

**Objective 2 — A cold visitor gets it in two minutes** (judge: portfolio reader)

| ID | Key result | Today | Passable | Good | Excellent | Measured by / when | Epics |
|---|---|---|---|---|---|---|---|
| **OKR-4 — Time to first schedule** | Landing → built schedule on screen, cold visitor | — | ≤ 2 min | ≤ 60 s | ≤ 30 s | Moderated tests with 5 people + client timing event; before the case study | E06, E04 |
| **OKR-5 — Value understood** | Testers who can say, unprompted, why one assignment was made and why one shift is unfilled | — | 3 / 5 | 4 / 5 | 5 / 5 | Same moderated tests; before the case study | E04, E01 |
| **OKR-6 — Employee submission time** | Open link → constraints submitted, on a mid-range phone | — | ≤ 60 s | ≤ 45 s | ≤ 30 s | Moderated tests + client timing event; before the case study | E03 |

*OKR-3 was redefined on 2026-12-05 (the project owner), **after** seeing E01 results, which is recorded here on purpose. The v1.4 metric, max − min of FTE-normalized counts, turned out to be ill-posed: shifts are whole, so one weekend shift moves a 0.5-FTE employee by 2 normalized units, and a joint 4-week solver with perfect knowledge of future availability (the oracle in `bench/fairness-oracle.gate.ts`) still missed ≤ 2 on 3 of 5 tuning sequences, so no scheduler could meet it. Deviation from the FTE-proportional fair share, in whole shifts, is what an employee actually experiences ("I did 2 more weekends than my share"). It is still legitimate because the change fixes the measure, not the bar: the target stays "no one is more than 2 shifts off", the Excellent band is tied to the best any method can reach, and it is evaluated on a NEW held-out set frozen before any tuning for it (the first held-out set had been run once, untuned, and is kept as a reference only).*

*OKR-3 was changed a **second** time on 2026-12-05 (the project owner, v1.6), again **after** seeing results, and this is the final definition for v1. The v1.5 share counted an employee's fair share over the whole 4 weeks as soon as they were eligible in any one of them. Held-out v2 (701–705) then failed on 2 of 5 sequences (weekend 2.36 and 2.23) and the extended tuning set on 3 of 10 (up to 3.61), and the cause was the definition, not the solver: on sequence 817 a full-time employee is available for weekends in only 1 of the 4 weeks yet was "owed" a full 4-week share, so even the perfect-foresight oracle scored 3.56. A fair share must follow availability: you can't owe a weekend you were not allowed to work. The availability-aware share charges each week's shifts only to the employees eligible that week. Why this is still legitimate: (1) the bar is unchanged (≤ 2 shifts); (2) it is the definition a manager would defend to an employee, and the product now shows it to them; (3) the solver optimizes exactly what is measured (one definition everywhere, checked by a test), so the metric can't be gamed by optimizing one thing and reporting another; (4) it is evaluated once on held-out v3 (721–730), frozen before this change and never run, with no further tuning or metric change whatever the result. If v3 fails, OKR-3 is recorded as "not met in v1" with the evidence and becomes a v2 item.*

*OKR-3 result (held-out v3, run once, 2026-12-05): **Passable on 10/10 sequences**, Good on 9/10 (727: weekend 1.83), Excellent on 9/10 against the perfect-foresight oracle's best schedule; zero violations. Tuning: 14/15 (820: weekend 2.14). Per-sequence numbers, the oracle and the older metrics: [bench/RESULTS.md](../../../bench/RESULTS.md).*

*OKR-7 was added after OKR-4–6; ids are stable, not ordered. OKR-4/5/6 are read in moderated tests, not production telemetry, until a real café uses the product.*

**Counter-metrics**
- OKR-1 (speed) is kept honest by OKR-3 (fairness) and OKR-7 (optimality gap). A faster solver that worsens either does not count.
- OKR-4 (speed to schedule) is kept honest by OKR-5 (understanding). Skipping the explanation to save seconds does not count.

## Scope and non-goals
**In now**
- Everything in the [Brief's v1 scope](../../brief-shift-scheduler/brief-shift-scheduler.md#scope), across E01–E06.
- Per-visitor isolated demo sandbox, deleted 24 h after creation.
- Real employee constraint links: unguessable per-employee tokens, with expiry, and revocable.
- v1 deploys only the demo: every manager session is a DemoSandbox. Real links exist so a visitor can open the employee flow on their phone. No non-sandbox manager surface is exposed.

**Later (and what would bring it in)**
- Manager login / real accounts: a first real café that wants to use it.
- Multi-tenancy UI, signup, billing: more than one real business.
- Multi-branch, employees moving between branches: a chain customer.
- Solver-chosen flexible shift hours (v2): the fixed-template model proves too rigid for real use.
- Women's 12 h night-rest rule: a decision to store gender (known gap).

**Never**
- Payroll or wage calculation.
- Time clock or attendance.
- In-app chat.
- A native mobile app.
- WhatsApp API automation (sharing is links only).
- Tips management.
- Accounting.

## Invariants
*Agreed with the project owner, 2026-12-03.*

- **INV-1 — Hard rules never broken by the engine:** the solver never creates a hard-constraint violation; manager overrides are explicit, flagged and recorded (see INV-9). When no legal assignment exists, the requirement is reported unfilled with a reason. Checked by OKR-2.
- **INV-2 — Every decision explained:** every assignment has an explanation and every unfilled requirement has a reason.
- **INV-3 — Business-scoped data:** every document carries `businessId`; no read or write crosses businesses.
- **INV-4 — Demo isolation:** each demo visitor works on their own sandbox copy; one visitor's actions are never visible to another; sandboxes are deleted 24 h after creation.
- **INV-5 — Employee links are scoped capabilities:** one unguessable, revocable link per employee per week. Until the constraint deadline it writes only that employee's own constraints for that week. After publish it reads only that employee's own published shifts, read-only, until the end of that week. Then it expires.
- **INV-6 — Rules are cited data:** every labor rule carries `value`, `unit`, `sourceUrl`, `sourceType`, `confidence` and `enabled`, and is shown as "default, not legal advice".
- **INV-7 — Bilingual and bidirectional:** every user-facing string goes through i18n (Hebrew and English); every screen works in RTL and LTR.
- **INV-8 — Deterministic:** the same input and the same seed always produce an identical schedule.
- **INV-9 — Locks are respected, overrides are tiered:** a rebuild never changes a manager-locked assignment (AssignmentLock). When a locked or manual assignment breaks a hard rule:
  - **Availability conflict** (e.g. availability changed after the lock): the lock is kept as a manager override, flagged, and the conflict is shown.
  - **Adult labor-law rule:** the lock is allowed, but publishing requires an explicit manager acknowledgment, recorded on the PublishedVersion.
  - **Minors' rule:** never overridable. The lock is refused, and the rule and its citation are shown.
- **INV-10 — No silent changes after publish:** a published schedule never changes silently. Employees keep seeing the current PublishedVersion while the manager edits. Any change requires an explicit republish, which creates a new PublishedVersion. The affected employees are listed on that version and marked for the manager to resend their `wa.me` link.

## Shared nouns and seams
*Agreed with the project owner, 2026-12-03.*

| Noun | What it is | Major states | Record held by |
|---|---|---|---|
| **Business** | The tenant (one demo café in v1, or a sandbox copy) | — | App DB |
| **DemoSandbox** | A per-visitor copy of the demo business | active → deleted (24 h after creation) | App DB |
| **Role** | Shift lead, barista, waiter, cook, dishwasher | — | App DB |
| **Employee** | A person with roles, birthdate, "subject to compulsory education" flag, contract size (FTE %), max hours, preferences | active / inactive | App DB |
| **ShiftTemplate** | A named shift with weekday(s), start/end time and break field | — | App DB |
| **ShiftInstance** | A template placed on a concrete date in a week | derived: fully / partly covered | App DB |
| **StaffingRequirement** | Count per role per shift instance (incl. mandatory shift lead) | open → met / unmet (with UnfilledReason) | App DB |
| **LaborRule** | A cited, configurable rule (adult or minor set) | enabled / disabled | App DB |
| **ConstraintLink** | One per-employee token per week (INV-5) | accepting constraints (until deadline) → read-only own shifts (after publish, until week end) → expired; revoked at any time | App DB |
| **AvailabilitySubmission** | An employee's availability and preferences for a week | draft → submitted | App DB |
| **ScheduleWeek** | One week's draft schedule for a business | collecting → built ⇄ edited → published ⇄ editing-after-publish | App DB |
| **Assignment** | Employee ↔ shift instance ↔ role; origin: engine or manager | — | App DB |
| **AssignmentLock** | A manager's lock on an assignment that rebuilds must keep (INV-9) | locked / unlocked | App DB |
| **Explanation** | Why an assignment was made (rules satisfied, preferences, fairness effect). Stored as a reason code plus typed parameters and rendered through i18n (INV-7), never stored as prose | — | App DB (produced by engine) |
| **UnfilledReason** | Why a requirement is unmet, and what would fix it. Stored as a reason code plus typed parameters and rendered through i18n (INV-7), never stored as prose | — | App DB (produced by engine) |
| **PublishedVersion** | An immutable, numbered snapshot of a published week, listing the employees affected since the previous version (INV-10) and any manager acknowledgments of adult labor-law overrides (INV-9) | current / superseded | App DB |

```mermaid
stateDiagram-v2
    [*] --> collecting: week opened, links sent
    collecting --> built: "Build schedule"
    built --> edited: manager drags / locks / fixes
    edited --> built: rebuild (locks kept)
    built --> published: publish → PublishedVersion 1
    edited --> published: publish → PublishedVersion 1
    published --> editing_after_publish: change (current PublishedVersion still shown to employees)
    editing_after_publish --> editing_after_publish: drag / lock / rebuild
    editing_after_publish --> published: explicit republish → PublishedVersion n+1, affected employees listed
```

```mermaid
erDiagram
    Business ||--o{ Employee : has
    Business ||--o{ Role : defines
    Business ||--o{ ShiftTemplate : defines
    Business ||--o{ LaborRule : configures
    Business ||--o{ ScheduleWeek : plans
    DemoSandbox ||--|| Business : "is a copy as"
    Employee }o--o{ Role : holds
    ScheduleWeek ||--o{ ShiftInstance : contains
    ShiftTemplate ||--o{ ShiftInstance : "placed as"
    ShiftInstance ||--o{ StaffingRequirement : needs
    StaffingRequirement }o--|| Role : "for role"
    StaffingRequirement ||--o| UnfilledReason : "when unmet"
    Assignment }o--|| StaffingRequirement : fills
    Assignment }o--|| Employee : assigns
    Assignment ||--|| Explanation : "explained by"
    Assignment ||--o| AssignmentLock : "may be locked by"
    Employee ||--o{ ConstraintLink : receives
    ConstraintLink }o--|| ScheduleWeek : "for week"
    Employee ||--o{ AvailabilitySubmission : submits
    AvailabilitySubmission }o--|| ScheduleWeek : "for week"
    ScheduleWeek ||--o{ PublishedVersion : "published as"
```

**Seams**

| System | What crosses | Owner of the other side |
|---|---|---|
| Solver runtime (in-process JS or separate Python service — decided by the E01 ADR) | Problem instance in, assignments + explanations out | This project |
| WhatsApp | Share links only (`wa.me` deep links with text); no API, no bot | Meta (no integration) |
| MongoDB Atlas (free tier) | All records | Atlas |
| Hosting (static frontend + API on free tiers) | Deploy only — no deploy until the project owner approves | Netlify/Vercel, Render/Railway |

## Journeys
*Confirmed by the project owner, 2026-12-03. Dana (17) is in the demo data on purpose: she shows the minors' rules.*

- **UJ-1 — Manager builds the week:** the manager opens next week → defines/reuses shift templates and staffing (E02) → sends each employee their link (E03) → constraints arrive (E03) → presses "Build schedule" (E01) → reads why Saturday evening is unfilled and what would fix it (E01, E04) → drags to adjust with live warnings (E04) → publishes, and shares each employee's link via WhatsApp (E05).
- **UJ-2 — Employee submits and checks shifts:** Dana (student, 17) gets a link → opens it on her phone, no app or signup → marks availability and preferences in under 60 s (E03) → later opens her personal link and sees her published shifts (E05).
- **UJ-3 — Visitor tries the demo:** a portfolio reader lands on the demo → gets a fresh sandbox café (E06) → clicks "Build schedule" (E01) → sees the week, one explanation and one unfilled reason (E04) → optionally switches to English (E06).

## Epic map
*Approved by the project owner 2026-12-03. First epic: E01.*

**Definition of Done for every epic:**
- README updated;
- ADRs written for decisions taken;
- benchmark numbers where relevant;
- case-study notes.

There is no separate docs epic.

### E01 — Scheduling engine
Delivers the solver with hard and soft constraints, an explanation for every assignment and a reason (with a fix hint) for every unfilled requirement, plus the minimal domain model and seed/fixture data the solver needs. Done when OKR-1, OKR-2, OKR-3 and OKR-7 are at Passable or better. Moves OKR-1, OKR-2, OKR-3, OKR-5, OKR-7; carries INV-1, INV-2, INV-8, INV-9. Needs nothing from other epics.
Saved for this epic:
- First artifact: an ADR choosing the solver approach (e.g. OR-Tools CP-SAT as a Python service vs. a custom JS heuristic vs. an in-JS solver), with a spike benchmark on 30×3×7 before deciding.
- Includes the minimal domain model + seed/fixture data (roles, employees, shift templates, requirements, rules); E02 builds the setup UI on top of it.
- Kill/pivot: if the approach cannot reach 30×3×7 in under 10 s, change approach before any UI.
- Edge cases to test: unsatisfiable weeks, holidays/Shabbat, fairness over several weeks.
- ADR driver ranking (the project owner): 1) explanation fidelity, 2) free hosting without cold-start delay (a portfolio reader won't wait 50 s for a sleeping Python service), 3) optimality gap, 4) engineering write-up, 5) speed, 6) operational simplicity.
- Spike measures cold-start time and memory footprint for each candidate. `ortools` and `highs` are approved for the spike only.

### E02 — Business setup
Delivers the manager UI for roles, employees, shift templates, staffing requirements and the labor rule set. Done when a manager can configure the demo café end to end without seed scripts. Moves no OKR directly. Needs E01's domain model.
Saved for this epic:
- Employee form: birthdate, and the "subject to compulsory education" flag with a short tooltip explaining why it matters.
- Shift templates: a configurable break field (display-only; the solver does not schedule breaks).

### E03 — Constraint collection by link
Delivers the mobile employee flow behind a per-employee token link. Done when an employee submits a week's availability on a phone with no app or signup. Moves OKR-6. Needs E01's model and E02's employees.

### E04 — Week board
Delivers the Gantt-style week board with drag and drop, live violation warnings, coverage meter and explanation/unfilled-reason surfaces. Done when a manager can build, inspect and adjust a week entirely on the board. Moves OKR-4, OKR-5. Needs E01.

### E05 — Publish and personal view
Delivers publishing and republishing (PublishedVersion, affected employees listed for re-sharing — INV-10; override acknowledgments — INV-9), each employee's own shifts view, and WhatsApp share links. Done when an employee opens a link and sees exactly their current published shifts. Moves no OKR; carries INV-10. Needs E03's tokens and E04's schedule.

### E06 — Public demo and language
Delivers the per-visitor sandbox (deleted 24 h after creation), the "Build schedule" landing, and the Hebrew/English toggle. Done when a cold visitor builds a schedule with no signup in either language. Moves OKR-4. Needs E01 and E04.

## Deferred decisions and risks

| ID | Decision / question | Settled by | Needed by |
|---|---|---|---|
| **OQ-1 — Solver approach** | CP-SAT (Python service) vs. JS heuristic vs. in-JS solver; must satisfy INV-8 (deterministic with seed) and report a bound for OKR-7 (or define the substitute measure) | E01 ADR + spike benchmark | Before E01 implementation |
| **OQ-2 — Minors' night window** | 22:00–08:00 vs 22:00–06:00; definition of "subject to compulsory education" | Project owner, verifying against official law text | Before the case study |
| **OQ-3 — Single-source labor values** | Verify the 12 h, 16 h, 4 h and 42 h values on gov.il | Project owner | Before the case study |
| **OQ-4 — Field validation** | Interview a real shift manager | Project owner | Before the case study |

**Risks to the whole**
- A Python solver service on a free tier may cold-start slowly and break OKR-1 on the deployed backend. Mitigation: the E01 spike measures on the target hosting.
- Explanations for an optimizing solver are hard to make faithful (why *this* person, not just *a valid* person). Mitigation: the E01 ADR states the explanation method.
