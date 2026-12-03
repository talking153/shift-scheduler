---
title: "Shift Scheduler v1 — Initiative PRD"
template: prd
version: 1.4.0
status: draft
created: "2026-12-03"
updated: "2026-12-03"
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
<!-- open -->
*All bands below are John's proposal, awaiting the project owner's reaction.*

**Objective 1 — The engine is real, correct and explained** (judge: engineer)

| ID | Key result | Today | Passable | Good | Excellent | Measured by / when | Epics |
|---|---|---|---|---|---|---|---|
| **OKR-1 — Solve time** | Wall time to build 30 employees × 3 shifts × 7 days, incl. explanations, on the deployed free-tier backend | — | ≤ 10 s | ≤ 5 s | ≤ 1 s | Benchmark script in CI + timed call on deploy; every PR | E01 |
| **OKR-2 — Proven correctness** | Random instances checked by an independent validator with zero hard-constraint violations | — | 1,000 | 10,000 | 100,000 + named edge-case suite | Property-based test run in CI; every PR | E01 |
| **OKR-3 — Fairness spread** | Over a 4-week simulated horizon, max − min Friday/closing shifts between comparable employees | — | ≤ 2 | ≤ 1 | ≤ 1 with preferences honored ≥ 80% | Multi-week simulation test; every PR | E01 |

**Objective 2 — A cold visitor gets it in two minutes** (judge: portfolio reader)

| ID | Key result | Today | Passable | Good | Excellent | Measured by / when | Epics |
|---|---|---|---|---|---|---|---|
| **OKR-4 — Time to first schedule** | Landing → built schedule on screen, cold visitor | — | ≤ 2 min | ≤ 60 s | ≤ 30 s | Moderated tests with 5 people + client timing event; before the case study | E06, E04 |
| **OKR-5 — Value understood** | Testers who can say, unprompted, why one assignment was made and why one shift is unfilled | — | 3 / 5 | 4 / 5 | 5 / 5 | Same moderated tests; before the case study | E04, E01 |
| **OKR-6 — Employee submission time** | Open link → constraints submitted, on a mid-range phone | — | ≤ 90 s | ≤ 60 s | ≤ 30 s | Moderated tests + client timing event; before the case study | E03 |

**Counter-metrics**
- OKR-1 (speed) is kept honest by OKR-3 (quality). A faster solver that worsens fairness does not count.
- OKR-4 (speed to schedule) is kept honest by OKR-5 (understanding). Skipping the explanation to save seconds does not count.

## Scope and non-goals
<!-- open -->
**In now**
- Everything in the [Brief's v1 scope](../../brief-shift-scheduler/brief-shift-scheduler.md#scope), across E01–E06.
- Per-visitor isolated demo sandbox, session-scoped, auto-reset after 24 h.
- Real employee constraint links: unguessable per-employee tokens, with expiry, and revocable.

**Later (and what would bring it in)**
- Manager login / real accounts: a first real café that wants to use it.
- Multi-tenancy UI, signup, billing: more than one real business.
- Multi-branch, employees moving between branches: a chain customer.
- Solver-chosen flexible shift hours (v2): the fixed-template model proves too rigid for real use.
- Women's 12 h night-rest rule: a decision to store gender (known gap).

**Never** *(to confirm with the project owner)*

## Invariants
<!-- open -->
*Stated by the project owner so far. More to collect (see the open question in chat).*

- **INV-1 — Hard rules never broken:** a schedule produced by the engine contains zero hard-constraint violations; when a requirement cannot be met, the shift is left unfilled with a reason. The engine never violates a rule to fill it.
- **INV-2 — Every decision explained:** every assignment has an explanation and every unfilled requirement has a reason.
- **INV-3 — Business-scoped data:** every document carries `businessId`; no read or write crosses businesses.
- **INV-4 — Demo isolation:** each demo visitor works on their own sandbox copy; one visitor's actions are never visible to another; sandboxes are deleted after 24 h.
- **INV-5 — Constraint links are capabilities:** each employee link is an unguessable per-employee token, expires, and can be revoked; a link only reads/writes that employee's own constraints for its week.
- **INV-6 — Rules are cited data:** every labor rule carries `value`, `unit`, `sourceUrl`, `sourceType`, `confidence` and `enabled`, and is shown as "default, not legal advice".
- **INV-7 — Bilingual and bidirectional:** every user-facing string goes through i18n (Hebrew and English); every screen works in RTL and LTR.

## Shared nouns and seams
<!-- open -->
*Draft from the Brief and the project owner's answers. The project owner to correct what is wrong, missing or owned elsewhere.*

| Noun | What it is | Major states | Record held by |
|---|---|---|---|
| **Business** | The tenant (one demo café in v1, or a sandbox copy) | — | App DB |
| **DemoSandbox** | A per-visitor copy of the demo business | active → expired (24 h) | App DB |
| **Role** | Shift lead, barista, waiter, cook, dishwasher | — | App DB |
| **Employee** | A person with roles, birthdate, "subject to compulsory education" flag, max hours, preferences | active / inactive | App DB |
| **ShiftTemplate** | A named shift with weekday(s), start/end time and break field | — | App DB |
| **ShiftInstance** | A template placed on a concrete date in a week | open → filled / unfilled | App DB |
| **StaffingRequirement** | Count per role per shift instance (incl. mandatory shift lead) | — | App DB |
| **LaborRule** | A cited, configurable rule (adult or minor set) | enabled / disabled | App DB |
| **ConstraintLink** | Per-employee token for one week | active → expired / revoked | App DB |
| **AvailabilitySubmission** | An employee's availability and preferences for a week | draft → submitted | App DB |
| **ScheduleWeek** | One week's schedule for a business | collecting → built → edited → published | App DB |
| **Assignment** | Employee ↔ shift instance ↔ role, with explanation | proposed → manual / locked | App DB |
| **Explanation / UnfilledReason** | Why an assignment was made / why a requirement is unmet, and what would fix it | — | App DB (produced by engine) |

```mermaid
stateDiagram-v2
    [*] --> collecting: week opened, links sent
    collecting --> built: "Build schedule"
    built --> edited: manager drags / fixes
    edited --> built: rebuild
    built --> published: publish
    edited --> published: publish
    published --> edited: change after publish (re-notify)
```

**Seams**

| System | What crosses | Owner of the other side |
|---|---|---|
| Solver runtime (in-process JS or separate Python service — decided by the E01 ADR) | Problem instance in, assignments + explanations out | This project |
| WhatsApp | Share links only (`wa.me` deep links with text); no API, no bot | Meta (no integration) |
| MongoDB Atlas (free tier) | All records | Atlas |
| Hosting (static frontend + API on free tiers) | Deploy only — no deploy until the project owner approves | Netlify/Vercel, Render/Railway |

## Journeys
<!-- open -->
*Structured from the project owner's kickoff description. The project owner to confirm.*

- **UJ-1 — Manager builds the week:** the manager opens next week → defines/reuses shift templates and staffing (E02) → sends each employee their link (E03) → constraints arrive (E03) → presses "Build schedule" (E01) → reads why Saturday evening is unfilled and what would fix it (E01, E04) → drags to adjust with live warnings (E04) → publishes, and employees are notified via WhatsApp links (E05).
- **UJ-2 — Employee submits and checks shifts:** Dana (student, 17) gets a link → opens it on her phone, no app or signup → marks availability and preferences in under 60 s (E03) → later opens her personal link and sees her published shifts (E05).
- **UJ-3 — Visitor tries the demo:** a portfolio reader lands on the demo → gets a fresh sandbox café (E06) → clicks "Build schedule" (E01) → sees the week, one explanation and one unfilled reason (E04) → optionally switches to English (E06).

## Epic map
<!-- open -->
*Approved by the project owner 2026-12-03. First epic: E01.*

**Definition of Done for every epic:**
- README updated;
- ADRs written for decisions taken;
- benchmark numbers where relevant;
- case-study notes.

There is no separate docs epic.

### E01 — Scheduling engine
Delivers the solver with hard and soft constraints, an explanation for every assignment and a reason (with a fix hint) for every unfilled requirement, plus the minimal domain model and seed/fixture data the solver needs. Done when the 30×3×7 benchmark and the property-based suite pass at OKR-1/OKR-2 Passable or better. Moves OKR-1, OKR-2, OKR-3, OKR-5. Needs nothing from other epics.
Saved for this epic:
- First artifact: an ADR choosing the solver approach (e.g. OR-Tools CP-SAT as a Python service vs. a custom JS heuristic vs. an in-JS solver), with a spike benchmark on 30×3×7 before deciding.
- Includes the minimal domain model + seed/fixture data (roles, employees, shift templates, requirements, rules); E02 builds the setup UI on top of it.
- Kill/pivot: if the approach cannot reach 30×3×7 in under 10 s, change approach before any UI.
- Edge cases to test: unsatisfiable weeks, holidays/Shabbat, fairness over several weeks.

### E02 — Business setup
Delivers the manager UI for roles, employees (birthdate, compulsory-education flag with tooltip), shift templates (incl. break field), staffing requirements and the labor rule set. Done when a manager can configure the demo café end to end without seed scripts. Moves OKR-4 indirectly. Needs E01's domain model.

### E03 — Constraint collection by link
Delivers the mobile employee flow behind a per-employee token link. Done when an employee submits a week's availability on a phone with no app or signup. Moves OKR-6. Needs E01's model and E02's employees.

### E04 — Week board
Delivers the Gantt-style week board with drag and drop, live violation warnings, coverage meter and explanation/unfilled-reason surfaces. Done when a manager can build, inspect and adjust a week entirely on the board. Moves OKR-4, OKR-5. Needs E01.

### E05 — Publish and personal view
Delivers publishing, each employee's own shifts view, and WhatsApp share links. Done when an employee opens a link and sees exactly their published shifts. Needs E03's tokens and E04's schedule.

### E06 — Public demo and language
Delivers the per-visitor sandbox (24 h reset), the "Build schedule" landing, and the Hebrew/English toggle. Done when a cold visitor builds a schedule with no signup in either language. Moves OKR-4. Needs E01 and E04.

## Deferred decisions and risks
<!-- open -->

| ID | Decision / question | Settled by | Needed by |
|---|---|---|---|
| **OQ-1 — Solver approach** | CP-SAT (Python service) vs. JS heuristic vs. in-JS solver | E01 ADR + spike benchmark | Before E01 implementation |
| **OQ-2 — Minors' night window** | 22:00–08:00 vs 22:00–06:00; definition of "subject to compulsory education" | Project owner, verifying against official law text | Before the case study |
| **OQ-3 — Single-source labor values** | Verify the 12 h, 16 h, 4 h and 42 h values on gov.il | Project owner | Before the case study |
| **OQ-4 — Field validation** | Interview a real shift manager | Project owner | Before the case study |

**Risks to the whole**
- A Python solver service on a free tier may cold-start slowly and break OKR-1 on the deployed backend. Mitigation: the E01 spike measures on the target hosting.
- Explanations for an optimizing solver are hard to make faithful (why *this* person, not just *a valid* person). Mitigation: the E01 ADR states the explanation method.
