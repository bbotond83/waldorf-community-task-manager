# Tech Stack Decisions: U4 Access, privacy and helper limit

## Context

Sources: the code knowledge base's `technology-stack.md` (Postgres 17 in the Supabase CLI local stack, TypeScript, Next.js screens, `node --test` database tests with `pg`), the team code style, and the functional design (`functional-spec.md` D1 to D4; `rules.md` BR2.1, BR2.3, BR3.1 to BR3.3). Requirements: NFR1 to NFR6 in `requirements.md`.

## Decisions

| Area | Decision | Rationale |
|---|---|---|
| New technology | None | U4 changes existing database functions, adds guard functions and tests, and changes one hint text |
| Note rule | Inside `event_get` and `checklist_get` (PL/pgSQL), using the existing organising-team check | The screens read only through these functions; one definition of the team (functional design D1, D2) |
| Direct table reads | Keep row-level security on with no read policy | Already blocks every application role; a test pins it (NFR5.4) |
| Helper-limit guard | Postgres row triggers: before insert, and before an update of the task, on `checklist_claims`; before an update of `helpers_needed` on `event_checklist_tasks`. Trigger functions run with the owner's rights and a fixed search path | Holds on every write path (FR10.1); a check constraint cannot count rows (functional design D4) |
| Guard refusal | Raise through the shared refusal code with the existing answers | Callers already catch it and answer with their envelope (NFR6.11) |
| Seed re-run | Decided in code generation: either the guard skips a row whose id already exists, or the seed's claim insert skips existing claims | Both keep the second seed harmless (NFR6.7); the choice depends on the seed code |
| Hint text | Change the shared hint constant in `app/_events/EventForms.tsx` and the browser spec that checks it | Same text on both forms (BR2.5); no class or layout change |
| Migration | One new forward-only migration after the latest file, each function copied from its latest definition | Team deployment rule. If U1's `20261079` is not yet merged, U4's file number still goes after it |
| Tests | New files in `tests/database/` with the existing checklist and event support helpers; page-level coordinator tests beside the existing authorization tests | Existing patterns |

## Alternatives rejected

- A counter column on the task: a second number that could disagree with the rows (functional design D4).
- Column-hiding view or separate note table: a larger change with no gain (functional design D2).
