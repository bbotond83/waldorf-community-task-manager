# Code Summary: U3 Removal results and small leaks

U3 is built: the data protection list now shows what a run will really do, a run stops if the outcome changed, removal result pages never say "not removed" when the read failed, and three small leaks are closed. Nothing is committed. All steps of the plan are done.

## What changed

- **Migration** `supabase/migrations/20261084_removal_outcome_and_leaks.sql`: rolled-back trial inside `lifecycle_list` (cap 10 families, 3 s budget, `skip locked`); `lifecycle_run` and `lifecycle_run_core` take an expected outcome and abort with `LIFECYCLE_OUTCOME_CHANGED` on a difference; assign wrapper gives one refusal for a missing or out-of-reach family; recurring-duty rows lose the removed parent's account id (constraint replaced); new function `lifecycle_candidate(uuid)`.
- **Application**: three-way removal read and stable request keys (`app/admin/_lib/removal-state.ts`), result and list screens, Hungarian texts, changed-outcome and unknown-outcome messages.
- **Tests**: 24 tests in `lifecycle-outcome.test.ts`, 22 in `lifecycle-small-leaks.test.ts`, `removal-results.test.ts`, plus updates to existing database, unit, coverage and integration tests. Both new database files are registered in `package.json` and `scripts/db/shuffled-tests.ts`.

## Deviations from the plan (for review)

1. Clearing skipped rows for a removed family is done only by the run and the trial (new flag `p_final`), because clearing it for the family archive would break restoring (D7).
2. Added `lifecycle_candidate(uuid)` (super admin only) so a run no longer reads the whole list for one name; added to the identity catalogue test.
3. The changed-outcome refusal carries the actual outcome as two codes (`..._DELETED`, `..._ANONYMIZED`) with their own texts, instead of widening the result types.
4. Lifecycle request key is `lifecycle-<id>-v<version>-<outcome>`; removal keys are `remove:<kind>:<id>:v<version>`.
5. The cancelled-query test uses `pg_cancel_backend`; the 3 s budget time test is skipped only under the moved clock (a lock time limit does not end under a pretend clock).
6. No browser spec was added: the seeded browser data has no removal candidates. Owner-review screenshots come in Build and Test.

## Checks run (all database runs on `worker_3` only)

- Database files for this unit plus lifecycle, identity catalogue, data adapters: 99 pass, 0 fail.
- Whole database directory on `worker_3`: 3523 pass, 0 fail.
- Moved clock (2027-02-15) on both new files: pass (one test skipped, see 5).
- `src/**/*.test.ts`: 833 pass. Full Vitest: 92 files, 1452 tests pass; coverage 94.72% lines, 88.5% branches, 94.34% functions (thresholds untouched).
- Type check, lint, format check: clean. `npm run verify:local`: LOCAL_VERIFICATION_PASS (31 pass, 0 fail, 6 outstanding), privacy scan pass.
- Measured worst case of one list read: 5026 ms (one trial waits the full 5 s lock limit, then the budget stops later trials); normal read of 5 trials about 30 ms each.

## Written but not executed

- `npm run test:database:shuffled`: not run, because it includes the public schema and the project rule forbids it without the owner's approval to wipe main data. Registration is done; the run is left to Build and Test with the owner's decision.
- Provisioned integrations remain outstanding evidence (6 targets), as before.
