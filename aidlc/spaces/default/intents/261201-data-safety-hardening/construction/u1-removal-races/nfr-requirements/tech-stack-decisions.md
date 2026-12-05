# Tech Stack Decisions: U1 Removal races and lock order

## Context

Sources: the code knowledge base's `technology-stack.md` (Postgres 17 in the Supabase CLI local stack, TypeScript, `node --test` database tests with `pg`), the team code style, and the functional design (`functional-spec.md` D1 to D5; `rules.md` BR1.1, BR4.3). Requirements: NFR2, NFR5 and NFR6 in `requirements.md`.

## Decisions

| Area | Decision | Rationale |
|---|---|---|
| New technology | None | U1 changes existing database functions and tests only |
| Named-family lock | Postgres transaction-scoped advisory locks in shared mode, the same per-family key the standing lock already uses | Already the mechanism for "may this command overlap a removal"; not a row lock, so row lock timings are unchanged (project rule) |
| Removal family and parent rows | Postgres `FOR NO KEY UPDATE` row lock instead of `FOR UPDATE` | Still blocks updates and share-mode standing checks, but not the key-share lock a reference check takes, so the removal and swap orders cannot cross (D4) |
| Lock wait limit | Postgres `lock_timeout` of 5 seconds set on each changed function (function-level setting, so it applies only while that function runs) | One existing database setting, already used at 5 seconds by the verification script. Its error (lock not available) is mapped at the application boundary to the same "try again" result as the existing give-up error, which code generation checks and extends if needed (NFR6.10) |
| Stable-set loop | Existing choose-lock-choose pattern in PL/pgSQL, at most five rounds | Already used in `family_archive_core`, `coordination_lock_assignments`, `reminder_lock_family_tasks` |
| Shared entry change | New overload of `platform_idempotency_check` with a list of named family ids; the three-input form unchanged | Commands that name nobody else are untouched; each overload has its own `revoke all` and `grant execute` (NFR5.4) |
| Migration | One new forward-only migration after `20261078`, each function copied from its latest definition | Team deployment rule |
| Forced-overlap tests | Existing helpers in `tests/database/` (`removal-support.ts`, the third-connection hold of `swaps-races.test.ts` 355-420) | Proven technique that can place a command between two of its own locks (NFR2) |

## Alternatives rejected

- Family row `FOR SHARE` locks in each named command: adds row locks to frequently used commands (functional design D1).
- Serializable isolation for the affected commands: would turn waits into `40001` retries across many unrelated paths and change existing test expectations (NFR6).
