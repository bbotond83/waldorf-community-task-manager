## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T18:31:37Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/security-design.md > Named-family resolution (third bullet) | The design says the to-do pull "can never name more than 50 claimant families" because it already refuses more than 50 to-dos. In the code (`supabase/migrations/20261071_todo_and_my_tasks.sql`) `todo_pull_to_event` calls `platform_idempotency_check` before it checks `cardinality(p_todo_ids) > 50`. A call with 60 to-dos claimed by 60 families therefore reaches the shared entry with 60 families, so the cap in the shared entry is reachable and is the only thing stopping it. The design also does not say what the cap does: the requirement says refuse as an invalid request before any lock, while the design says only "capped" and "a guard". Silently dropping families beyond 50 would leave them unlocked and reopen the race. It also does not say how the new overload reports a refusal (a returned status or a raised error), nor how that maps to the pull's existing `too_many_tasks` answer. | Correct the claim. State that the shared entry refuses a list of more than 50 named families before taking any lock, never truncates it, and name the status the overload returns and the answer each command gives. Say the pull's own 50-to-do check comes after this call, so the shared-entry cap is what actually binds first. Test the 51-family case through the shared entry or the pull. | New |
| R-02 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/performance-design.md > Lock wait limit | The design says the "lock not available" error (55P03) maps to the same result as the existing `40001` path and that code generation will "check" and add it. In `src/runtime/database/client.ts`, `isRetryable` covers `40001` and `40P01`, and codes starting `08`, `53` and `57P`. `55P03` falls in none of these, so it would be reported as a non-retryable unexpected error, not "try again". | Say that `isRetryable` and the application result mapping in `client.ts` get `55P03` as a required change, with a unit test next to the existing mapping tests. Do not leave it as a conditional check. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/performance-design.md > Removal speed with the wider lock set | The 2-second ceiling for the 20-request removal has no stated margin over the baseline. The baseline is measured only at code generation, and the design states no action if the new lock set already uses most of the 2 seconds. | Add a rule that if the baseline is above a stated share of the ceiling (for example half), the design returns to the owner before the fix is applied. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/nfr-design/observability-design.md > Audit and logs | A lock wait that ends at 5 seconds leaves no trace except the caller's "try again". A person or a later test cannot tell a lock timeout from other transient failures, which makes a repeated "try again" hard to diagnose. The no-new-logging choice is stated, but the diagnostic gap it leaves is not. | Record the gap as an accepted limit, or have the removal tests assert the error code so a timeout is distinguishable in results. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none listed | not run | No validation tools were named for this stage. Cross-checks were done by hand: all 28 upstream NFR IDs in `traceability.json` resolve to a design target, and `client.ts`, M071 and M073 were read for the findings above. |

### Summary

The design is implementable: locks are taken in one ordered pass, there is a bounded wait, an all-or-nothing rollback, and each upstream NFR maps to a design target. One Major gap remains. The 50-family cap rests on a false premise about the to-do pull, and its refuse-versus-truncate behaviour is unspecified. It is not blocking on its own, but the human should have it fixed before approving.
