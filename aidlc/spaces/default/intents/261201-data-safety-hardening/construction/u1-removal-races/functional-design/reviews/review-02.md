## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01T18:15:10Z
**Iteration:** 2
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/rules.md > BR4.1 and functional-spec.md > "State and lock order" and W3 | The design states one lock order (standing, family rows, duties, places) that every changed path follows. The existing removal takes the family row with `for update` (migration 20261073, lines 482, 504, 838) before any duty. Swap and cancellation commands lock duties first and only touch the family row implicitly, when they write a place that references the family (a foreign-key check on that family row). Those two orders cross, and this is the deadlock FR2.1 and FR2.3 describe. BR4.1 therefore cannot hold literally for those commands, and the actual fix (BR4.3) is left conditional. | Either name the intended fix now: the removal takes the family and parent rows in a mode that does not block those reference checks. Or reword BR4.1 so family rows are excluded from the order for commands that only reference them. Say that the order of D3 is duties then places, and that the family row mode is what keeps the removal from crossing. | Resolved (reviewer) |
| R-02 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > D4, BR4.3, BR4.4, "Assumptions and open points" | The core of FR2 (row mode for family and parent rows, and whether `swap_respond` takes a lock outside the duty, place, request order) is decided only by "if the reproduction shows". A developer cannot tell from this design which functions change or which migration text to write. The fallback for `swap_respond` is to stop and ask the owner, which is a design question handed to code generation. | State a default for each branch, for example the weaker family-row mode as the planned change. State the one trigger that sends the work back to the owner. List which functions each branch touches, so code generation can start without guessing. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/rules.md > BR1.5 and functional-spec.md > W1 step 2 and "Error handling" | The named family ids are read before any lock. For a family in another community the spec says "no lock" and an unchanged answer (NFR5), but not how that read is limited to the caller's own community. If it is not limited, the lock itself (or its timing) could hint that the family exists. The shared lock is also taken before authorization, so a refused caller briefly holds shared locks on families it may not touch. | Say that the id read is limited to the caller's community, and that ids outside it add no lock. Add a test that a cross-community id is indistinguishable from an unknown id. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > D3 and "Assumptions and open points" | The removal now locks, in one pass, the duties and places of every open request involving the subject plus everything a weekend pick can reach, including rows of other families. That is a wider lock set and may lengthen the removal and the wait seen by named commands. The "under 2 seconds" claim relies on existing timing tests, which were written for the narrower set. | Add a timing check for a removal of a family with many open requests and weekend picks, or state the expected upper bound. | Resolved (reviewer) |
| R-05 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > W1 step 3 | The shared idempotency entry is extended to take extra named families. Its function signature is not given, so it is not clear whether the new input is a new overload or a changed one. Every command with a key passes through this entry, so the choice affects all callers and the grant and catalogue tests. | Name the form of the change (an overload or a new optional input, defaulting to none) and confirm that existing callers keep their current behaviour. | Resolved (reviewer) |
| R-06 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u1-removal-races/functional-design/functional-spec.md > D5 and W1 step 2 | The named family ids are worked out by an unlocked read before the shared idempotency entry takes the locks. The spec does not say whether a parent's family can change between that read and the lock, for example through a move between families. If it can, the lock could be taken on the wrong family. The overload also needs its own `revoke all` and `grant execute` and a check that a call with three inputs does not become ambiguous. | State that a parent's family never changes, or add a re-read of the family id after the locks are held. In code generation, give the overload its own revoke and grant and add a call with three inputs to the tests. | New |

> R-01 Reviewer note: BR4.1 now covers only the locks a command asks for, and says reference checks are not bound by it. BR4.3 is no longer conditional: removals take the family and parent rows in the no-key-update mode. That mode does not conflict with the key-share lock a reference check takes, so the two orders cannot cross.

> R-02 Reviewer note: D4 and BR4.3 now make the lighter row mode and the one-pass duty and place lock the default, and the changed functions are listed. The only escalation to the owner is one trigger: the reproduction shows the swap answer waiting on a lock outside duties, places, the request and reference checks (D4, BR4.4).

> R-03 Reviewer note: BR1.5 and W1 step 2 limit the named-id read to the caller's own community. The NFR5 test row checks that another community's id takes no lock. The edge-case list covers the case. The assumptions state that locks are taken before authorization and accept that cost.

> R-04 Reviewer note: The test design adds a removal timing case: 20 open requests and both picking weeks, completing in under 2 seconds.

> R-05 Reviewer note: D5 names a new overload of the shared entry that takes a list of named family ids. The existing three-input form stays and behaves as an empty list.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none listed | not run | No validation tools were listed for this stage. |

### Summary

All five prior findings are addressed: the lock order and the row lock mode are now settled decisions with one narrow escalation to the owner, and the community limit, timing test and overload form are written down. One minor gap remains and does not block the design.
