# shift-scheduler

Guidance for coding agents working in this repository. Start with [README.md](README.md); product rules are in the
[PRD](_bmad-output/initiative-shift-scheduler-v1/prd-shift-scheduler-v1/prd-shift-scheduler-v1.md), module boundaries in the
[architecture spine](_bmad-output/initiative-shift-scheduler-v1/arch-spine-shift-scheduler-v1/arch-spine-shift-scheduler-v1.md).

## Rules

1. The solver in `packages/engine` is frozen. If its code changes, run `npm run bench:gate`; never tune on the held-out weeks.
2. Minors' labor rules can never be overridden, in the engine, the API or the UI.
3. Labor rules are data (`packages/shared/rules/il-v1.json`), with a source and a confidence. Legal wording in the UI must map to a
   rule id (`tests/ui-legal-strings.test.mjs`).
4. Every user-facing string exists in Hebrew and English. Use logical CSS properties, so every screen works in RTL and LTR.
5. The API runs TypeScript directly in Node 24 (type stripping): no enums and no constructor parameter properties.
6. Prefer the simplest implementation that meets the PRD. Ask before adding a dependency.

## Checks

- `npm run typecheck`, `npm test`, `npm run test:e2e` must pass before a commit. For a bug, write the failing test first.
- Verify UI behavior with headless Playwright: both languages, 375 and 1280 px, pointer and keyboard.
