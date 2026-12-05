## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T18:03:59Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/rules.md > BR4.1 and functional-spec.md > "State and lock order" and W3 | The design states one lock order (standing, family rows, duties, places) that every changed path follows. The existing removal takes the family row with `for update` (migration 20261073, lines 482, 504, 838) before any duty. Swap and cancellation commands lock duties first and only touch the family row implicitly, when they write a place that references the family (a foreign-key check on that family row). Those two orders cross, and this is the deadlock FR2.1 and FR2.3 describe. BR4.1 therefore cannot hold literally for those commands, and the actual fix (BR4.3) is left conditional. | Either name the intended fix now: the removal takes the family and parent rows in a mode that does not block those reference checks. Or reword BR4.1 so family rows are excluded from the order for commands that only reference them. Say that the order of D3 is duties then places, and that the family row mode is what keeps the removal from crossing. | New |
| R-02 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > D4, BR4.3, BR4.4, "Assumptions and open points" | The core of FR2 (row mode for family and parent rows, and whether `swap_respond` takes a lock outside the duty, place, request order) is decided only by "if the reproduction shows". A developer cannot tell from this design which functions change or which migration text to write. The fallback for `swap_respond` is to stop and ask the owner, which is a design question handed to code generation. | State a default for each branch, for example the weaker family-row mode as the planned change. State the one trigger that sends the work back to the owner. List which functions each branch touches, so code generation can start without guessing. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/rules.md > BR1.5 and functional-spec.md > W1 step 2 and "Error handling" | The named family ids are read before any lock. For a family in another community the spec says "no lock" and an unchanged answer (NFR5), but not how that read is limited to the caller's own community. If it is not limited, the lock itself (or its timing) could hint that the family exists. The shared lock is also taken before authorization, so a refused caller briefly holds shared locks on families it may not touch. | Say that the id read is limited to the caller's community, and that ids outside it add no lock. Add a test that a cross-community id is indistinguishable from an unknown id. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > D3 and "Assumptions and open points" | The removal now locks, in one pass, the duties and places of every open request involving the subject plus everything a weekend pick can reach, including rows of other families. That is a wider lock set and may lengthen the removal and the wait seen by named commands. The "under 2 seconds" claim relies on existing timing tests, which were written for the narrower set. | Add a timing check for a removal of a family with many open requests and weekend picks, or state the expected upper bound. | New |
| R-05 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > W1 step 3 | The shared idempotency entry is extended to take extra named families. Its function signature is not given, so it is not clear whether the new input is a new overload or a changed one. Every command with a key passes through this entry, so the choice affects all callers and the grant and catalogue tests. | Name the form of the change (an overload or a new optional input, defaulting to none) and confirm that existing callers keep their current behaviour. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none listed | not run | No validation tools were listed. Checked by hand: the shared lock at `platform_idempotency_check` and the exclusive lock at `lifecycle_lock_standing` exist as described (migration 20261073). Family rows are locked `for update`. |

### Summary

The standing-lock approach is sound and matches the existing code: shared for commands, exclusive for removals, taken in key order and before row locks. The main weakness is FR2: the stated lock order does not literally hold for swap commands that reach the family row through a foreign-key check, and the real fix is left to be decided after reproduction. Two Major findings do not by themselves block, but the owner should weigh them before approving.
