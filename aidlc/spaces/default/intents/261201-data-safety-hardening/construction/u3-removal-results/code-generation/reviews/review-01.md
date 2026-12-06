## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-06
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | supabase/migrations/20261084_removal_outcome_and_leaks.sql:193-204 (lifecycle_outcome_trial) and aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u3-removal-results/code-generation/code-summary.md > Checks run | The 3 s budget is checked only before a trial starts, and a started trial may wait up to 5 s on a lock. So the real ceiling of one list read is about 8 s (the test asserts `< 8000`). The summary reports "worst case 5026 ms", which understates it. The plan promised a stated worst case. | Write the ceiling as roughly 3 s + 5 s in the code summary and Build and Test notes. Optionally lower the trial's lock wait to the remaining budget. | New |
| R-02 | Minor | supabase/migrations/20261084_removal_outcome_and_leaks.sql:28-31 | The "already replaced" guard exits only the DO block with `return`. The `update` and `add constraint` below still run, so a second apply fails with a duplicate constraint. Migrations are applied once, so this is not blocking. | Either remove the dead guard or wrap the update and add in a conditional so the file is re-runnable. | New |
| R-03 | Minor | supabase/migrations/20261084_removal_outcome_and_leaks.sql:433-438 vs 485 | The expected-outcome comparison reads the outcome right after the steps. The deciding read at 485 happens after the invitation, membership and standing deletes. The reference function does not read those tables (checked in 20261082), so they agree today. A future change to that function could silently split them. | Reuse the compared `v_outcome` for the branch at 485, or add a short comment tying the two reads together. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Static read of the migration, TypeScript and tests (database tests deliberately not run) | No blocking issue | Points 1 to 7 below hold; the only gaps are the Minor items above. The recorded test runs in code-summary.md were not re-run by me. |

**Check notes**

1. Rights: every new or replaced function is revoked first, then granted explicitly. The trial, `lifecycle_lock_people` and `lifecycle_removal_apply` have no grant. The migration is forward-only, with functions dropped and recreated and defaults on the new parameters. Lock order is family, then schedules and occurrences ascending in the recurring-duties step, then people ascending. The assign wrapper adds no row lock. `platform_idempotency_check` is the first shared call in the run core, and refusals go through `platform_abort`.
2. Trial and run share `lifecycle_removal_apply('family', id, true)`, `lifecycle_lock_duties_and_places`, `lifecycle_lock_people` and `lifecycle_family_still_referenced`. The trial always ends in a deliberate exception, so it writes nothing, and `when others` returns the plain outcome. Cap 10, newest first, `skip locked`, 3 s budget. A mismatch aborts through the refusal path with the stored answer, steps and audit rolled back, and the key stays usable (tested at lifecycle-outcome.test.ts:230).
3. BR6: for a non-super caller who does not reach the group, the standing check is skipped for missing and existing families alike. Tests at lifecycle-small-leaks.test.ts:134 cover this field by field.
4. BR7: the constraint is replaced after rows already flagged are cleared. The `p_final` flag applies only to the run and the trial, so the family archive stays restorable (D7) and the deviation is consistent. The `*_account_id` guard test is present.
5. BR1 to BR4: `REMOVAL_TEXTS.failed` and `LIFECYCLE_TEXTS.unknown` no longer say nothing changed. "Nothing happened" appears only on the changed-outcome refusal, which stops before any change. `removal-state.ts` is three-way, and the request keys are stable and version-based.
6. `lifecycle_candidate` is a super-admin-only, session-checked, stable read, granted to authenticated and added to the identity catalogue test.
7. Tests: both new files are in the `test:database:directory` script and in shuffled-tests.ts. The six-case list is present for BR5, BR6 and BR7, with a written reason for the BR7 outdated-screen case. Dates are relative and the data is invented. The moved-clock skip is justified in the file.

### Summary

The migration meets the team rules, and the trial and the run execute the same code with a safe rollback and refusal path. The remaining issues are documentation and robustness points and do not block READY. Unexecuted `test:database:shuffled` and the six outstanding provisioned-integration targets stay open for Build and Test.
