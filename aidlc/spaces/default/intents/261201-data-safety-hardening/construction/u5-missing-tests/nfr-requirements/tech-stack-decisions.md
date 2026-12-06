# Tech Stack Decisions: U5 Missing two-at-once and clock-change tests

## Context

Sources: the code knowledge base's technology stack (Postgres 17 in the Supabase CLI local stack, TypeScript, `node --test` database tests with `pg`), the team code style, and the functional design (`functional-spec.md` D4, D5, test placement).

## Decisions

| Area | Decision | Rationale |
|---|---|---|
| New technology | None | U5 adds tests only |
| Forcing overlap | Existing pattern: hold the lock in one open transaction, start the other command, confirm it waits, commit, run both orders | One way per area (D4); matches `checklist-claims-races.test.ts` and the swap race helpers |
| Shared pick race helpers | Move the helpers the new pick tests reuse out of `tests/database/swaps-races.test.ts` into a shared support file imported by both | They are not exported today; avoids copying |
| Clock-change dates | Computed in the test from the next March and October change after today (Europe/Budapest); `now` passed explicitly | D5, NFR4 |
| Test files | New files in `tests/database/`: checklist and cancellation races, weekend-pick races, checklist clock change, animal-care clock change and give-up limit | Placement in the functional design |
| Lists | Each file added to its `test:database:*` script and `scripts/db/shuffled-tests.ts`; paths checked to exist | Team testing rule |
| Product code and migration | None unless a test finds a defect (BR7.1); then one forward-only migration after `20261083` | Team deployment rule |
