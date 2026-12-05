## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T19:12:36Z
**Iteration:** 2
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/security-design.md > Named-family resolution (third bullet) | The design says the to-do pull "can never name more than 50 claimant families" because it already refuses more than 50 to-dos. In the code (`supabase/migrations/20261071_todo_and_my_tasks.sql`) `todo_pull_to_event` calls `platform_idempotency_check` before it checks `cardinality(p_todo_ids) > 50`. A call with 60 to-dos claimed by 60 families therefore reaches the shared entry with 60 families, so the cap in the shared entry is reachable and is the only thing stopping it. The design also does not say what the cap does: the requirement says refuse as an invalid request before any lock, while the design says only "capped" and "a guard". Silently dropping families beyond 50 would leave them unlocked and reopen the race. It also does not say how the new overload reports a refusal (a returned status or a raised error), nor how that maps to the pull's existing `too_many_tasks` answer. | Correct the claim. State that the shared entry refuses a list of more than 50 named families before taking any lock, never truncates it, and name the status the overload returns and the answer each command gives. Say the pull's own 50-to-do check comes after this call, so the shared-entry cap is what actually binds first. Test the 51-family case through the shared entry or the pull. | Resolved (reviewer) |
| R-02 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/performance-design.md > Lock wait limit | The design says the "lock not available" error (55P03) maps to the same result as the existing `40001` path and that code generation will "check" and add it. In `src/runtime/database/client.ts`, `isRetryable` covers `40001` and `40P01`, and codes starting `08`, `53` and `57P`. `55P03` falls in none of these, so it would be reported as a non-retryable unexpected error, not "try again". | Say that `isRetryable` and the application result mapping in `client.ts` get `55P03` as a required change, with a unit test next to the existing mapping tests. Do not leave it as a conditional check. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/performance-design.md > Removal speed with the wider lock set | The 2-second ceiling for the 20-request removal has no stated margin over the baseline. The baseline is measured only at code generation, and the design states no action if the new lock set already uses most of the 2 seconds. | Add a rule that if the baseline is above a stated share of the ceiling (for example half), the design returns to the owner before the fix is applied. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/observability-design.md > Audit and logs | A lock wait that ends at 5 seconds leaves no trace except the caller's "try again". A person or a later test cannot tell a lock timeout from other transient failures, which makes a repeated "try again" hard to diagnose. The no-new-logging choice is stated, but the diagnostic gap it leaves is not. | Record the gap as an accepted limit, or have the removal tests assert the error code so a timeout is distinguishable in results. | Resolved (reviewer) |
| R-05 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/performance-design.md > Lock wait limit | Each of the two `55P03` tests must hold a lock for the full 5-second wait, which adds about 10 seconds to a database suite that runs under both the normal and the moved-clock scripts. This cost is not noted and nothing says how the held lock is released after the timeout. | Note the added test time, and state that the held session is released in test teardown so a failed run cannot leave the lock held for later files. | New |

> R-01 Reviewer note: security-design.md "Named-family resolution" now says the shared-entry cap of 50 binds before the pull's own check, that the shared entry refuses with `too_many_named` and takes no lock, never truncates, and that the pull maps it to its existing too-many-to-dos answer. It adds a 51-family test showing no standing lock is taken. Remaining wording gap: "the same result it already gives" does not name the status code, so code generation should copy the existing code.

> R-02 Reviewer note: performance-design.md now states that `isRetryable` (src/runtime/database/client.ts line 85 to 88, which lists only `40001`, `40P01` and `PGRST00[0-3]`) must gain `55P03`, with a unit test in `client.test.ts`. logical-components.md lists this as a component change.

> R-03 Reviewer note: performance-design.md "Removal speed" now records the baseline first and stops before the fix if the baseline is above 1 second, leaving the ceiling-or-fixture decision to the owner.

> R-04 Reviewer note: observability-design.md records the indistinguishable lock timeout as an accepted limit and adds the two lock-wait-limit tests that assert the exact `55P03` code.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none listed | not run | The one code claim (`isRetryable` lacks `55P03`) was checked by reading src/runtime/database/client.ts and holds. |

### Summary

All four prior findings are fixed in the artifacts, and a developer could build from this design without asking the architect. One minor new point about the extra time and cleanup of the two lock-timeout tests does not block approval.
