# Code Summary: U1 Removal races and lock order

## Files created and modified

Created:

- `supabase/migrations/20261079_removal_races_lock_order.sql`: the whole database change.
- `tests/database/removal-lock-support.ts`: shared helpers (hold a row from a third connection, forced-order runner, 20-request fixture).
- `tests/database/removal-named-locks.test.ts` (31 tests per schema), `tests/database/removal-complete-sets.test.ts` (5), `tests/database/removal-lock-order.test.ts` (18).

Modified:

- `package.json` (three new files added to `test:database:directory`) and `scripts/db/shuffled-tests.ts`; every listed path exists.
- `tests/database/identity-catalogue.test.ts` (three new internal helpers listed).
- `src/runtime/database/client.ts` (`55P03` is retryable) and `client.test.ts`.
- Record files only: ticks in `code-generation-plan.md`, a worker-copy section in `unit-test-instructions.md`.

## Key implementation decisions

- New four-input `platform_idempotency_check` overload takes the caller's and every named family's standing lock shared, in one ascending-key pass; the three-input form is unchanged. The overload is internal: like the existing form it has no grant, so it gets `revoke all` only.
- Helpers `platform_named_family_of_parent`, `lifecycle_removal_lock_set` and `lifecycle_lock_duties_and_places`.
- `duty_reassign`, `library_book_add`, `library_book_change`, `event_role_save`, `todo_pull_to_event` and `grant_change` (add only) pass their named families and re-read status after the locks, with their existing refusals. `too_many_named` falls into the pull's existing `too_many_tasks` answer.
- Choose-lock-choose loop (five tries, then `VERSION_CONFLICT`) in `events_removal_apply`, `library_removal_apply`, `dutychanges_removal_apply` and `dutychanges_swap_expiry_check`.
- Removals lock duties then places in one pass and take family and parent rows `for no key update`; `lock_timeout = '5s'` on every changed function.
- The swap answer is unchanged (BR4.4); stop conditions S1, S2 and S3 did not fire.

## Test coverage summary

- Ten baseline files before any change: 156 pass. Final combined run on worker copy `worker_3` (baseline, the three new files, identity catalogue): 219 pass, 0 fail.
- `removal-named-locks` 31, `removal-complete-sets` 5, `removal-lock-order` 18, `identity-catalogue` 9; `notification-use-cases` and `client` 28 pass together.
- `npm run typecheck`, `npm run lint` and `npm run format:check` are clean.
- Baseline on the original code: two swap-answer tests deadlocked with `40P01` after about 1.1 s (the removal waiting on the other family's duty via `dutychanges_lock` while the answer held it). After the migration both pass. The 20-request removal took about 56-59 ms before and 52-282 ms after, against the 2000 ms ceiling.

## Tests written but not executed in this stage

- The full `npm run verify:local`, the browser runs and the shuffled whole-database run: left to Build and Test.
- The `public` copies of the new describe blocks were never run, by design (worker copies only). `public` row counts were not re-checked after the final runs because the check could not connect.

## Deviations from the plan

- D4's stated reason does not reproduce for family rows: `assignments` and `change_requests` have no foreign key to `families`. The real deadlock was the lock-order cross, fixed by the single duties-then-places pass; the lighter lock mode was applied as designed.
- `notification-use-cases.test.ts` needed no extension, and no TypeScript adapter needed a change (Steps 24 and 25); no frontend change.
- Extra tests beyond the plan: an open removal holds the standing lock exclusively (FR2.4), and a forced five-round `VERSION_CONFLICT` that leaves everything unchanged and succeeds on retry.
- Applying the migration to `worker_3` needed `npm run db:worker -- worker_3 --reset` because the empty skeleton had already been applied there.
