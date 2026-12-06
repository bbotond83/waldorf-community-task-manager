## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-05T10:58:14Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/functional-design/rules.md > BR4.4 and functional-spec.md > W4 step 3 and D4 | The reuse of the old sign-in user at acceptance does not say what happens when the acceptance fails. Today `src/identity/invitations.ts` sets the password on a leftover user, then on a failed or unproven `invitation_accept` the compensation step deletes that user once the reservation release proves nothing committed. For a reused old account that compensation would delete the sign-in user that a deactivated account (and its history) still points to. The design also says the ban is lifted and the password replaced but not when. If that happens before the database commit, a failed acceptance leaves a user with a new password and no ban while the account is still deactivated. The reservation today finds only a user with no account row (the orphan lookup in migration 20261021), so a user that has an account is not found by it. | Add to BR4.4 and W4: (1) the reservation returns the held account's user as a reuse target, kept distinct from the orphan case; (2) a failed acceptance never deletes a reused user, it only keeps it banned; (3) the ban is lifted only after the acceptance commits, or the order is stated and shown safe; (4) a test for acceptance failing after the password was set. | New |
| R-02 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/functional-design/functional-spec.md > D1 and rules.md > BR1.2 | The key is made "once by a command" and the check value never changes, with no key change procedure. No rule or workflow owns that command (where it writes, what it does if a key already exists, how it reaches the hosting work). A lost or mismatched key blocks both the load and every anonymise-or-delete run for good, which is accepted but not given a recovery path. | Name the command's owner and behaviour in a rule, and record explicitly that losing the key has no recovery until a later piece of work adds one. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/functional-design/rules.md > BR2.5 and functional-spec.md > W5 step 3 | The per-key fingerprint lock is taken by the run after the family, duty, place, account, parent and membership locks, and by the load before its address check. The team's fixed lock order does not list it, so the order between this lock and the others is implied, not stated. | State the per-key lock's place in the lock order and confirm that the load never takes a family or account row lock after it. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/functional-design/rules.md > BR3.1 | The run takes the current-name fingerprint from the app server, so the database cannot check that it matches the name. That is safe only because an archived family cannot be renamed, which is claimed but not tied to a rule or test. | Add a test or rule that pins that an archived family's name cannot change between the app server's read and the run. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| traceability.json against rules.md (manual check) | PASS: FR3.1 to FR3.5, FR4.1 to FR4.5 and FR5.1 to FR5.9 are all covered, and every BRx.y target exists in rules.md | Coverage is complete. |
| Current-code check, `src/identity/invitations.ts` and `admin-client.ts` | `deleteUser` and `setPassword` exist; the compensation deletes the user on a proven non-commit | Basis for the Major finding. |
| Current-code check, `supabase/migrations/20261074_spreadsheet_load.sql` | `migration_load_family` already takes a per-key advisory lock on the source key | The per-key lock in BR2.5 fits the existing design. |

### Summary

The design is coherent, covers every requirement, and its decisions (keyed fingerprint, kept account links, erasure through the sign-in service with a pending list) trace to the owner's answers. One gap should be closed before code generation: the failure path of reusing the old sign-in user at acceptance, where today's compensation could delete a user that history still points to.
