## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09T15:39:51Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/performance-requirements.md > NFR4.2 (and reliability-requirements.md, which has no row for it) | The successful current-password check is not specified. NFR4.2 says the check in `account-changes.ts` "follows the same counts" as sign-in, which would mean reserve then clear, 2 calls. Today `verifyCurrentPassword` makes 1 call (the lockout check) and never clears on success. `changePassword` clears afterwards, so a success path of reserve, clear, then clear again would make 3 calls against today's 2. That breaks the claim that no path makes more calls than today. If the success path neither clears nor releases, every correct confirmation stays counted as a failure and five correct password or e-mail changes in 15 minutes lock the person out of their own account. | Add an explicit requirement for the success outcome of the current-password check. Either clear on success inside `verifyCurrentPassword` and drop the later clear in `changePassword`, or release the reservation. Then restate the NFR4.2 call counts per outcome and the matching test assertion. | New |
| R-02 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.2 | NFR1.2 says the lock lasts "until 15 minutes after the fifth" attempt. The existing `identity_sign_in_locked` (20261016) and the requirements use the latest attempt that completes a 5-in-15 window. The two readings differ once reservations are released or re-inserted around a lock. | Use one wording: "15 minutes after the latest attempt that completes a 5-in-15-minute window". Keep `identity_sign_in_locked` unchanged and say so. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.1 / NFR1.4, performance-requirements.md > NFR4.3 | The per-address lock is required in reserve only. The artifacts do not say whether release and clear also take it. They do not set a lock wait or statement timeout either. The 8-second client timeout abandons the HTTP call, but the transaction waiting on the lock keeps running in the database. A burst on one address can therefore queue connections server-side. Without the lock, release and clear can interleave with a reserve. That can only bring a lock sooner, never later. | State whether release and clear take the same advisory lock and why that is safe. Set a `lock_timeout` or statement timeout for the reserve function, shorter than 8 seconds, that fails closed with `RETRY`. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.6 | NFR1.6 allows either dropping `sign_in_lockout_check` and `sign_in_attempt_record` or only revoking execute on them. It does not cover the deploy order. A migration that runs before the new app is live makes the old app's calls fail closed with `RETRY` for everyone. | Choose drop or revoke. Add one line on the order of migration and app deploy, or accept the short `RETRY` window explicitly. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Sensors (required-sections, upstream-coverage, linter, type-check, traceability) | Not run by me; I had no sensor runner in this pass. I checked `traceability.json` by hand: NFR1 to NFR4 map to the NFR IDs that appear in the artifacts. | No structural gap seen by hand. Confirm with the engine sensors at the gate. |
| Code cross-check | `sign-in.ts`, `account-changes.ts`, `reset.ts`, `admin-client.ts`, `events.ts`, `20261016`, `20261019` and `20261020` match the claims in the artifacts, except the current-password success path above. `service_role` is the admin client's role. `identity_sign_in_locked` is still needed after the hook is dropped. Only the migrations that define `sign_in_lockout_check` and `sign_in_attempt_record`, and their grants, reference them. | The design is implementable. The one gap is the success path of the current-password check. |

### Summary

The design is sound: one transaction with a per-address lock, release by id, fail closed, and a bounded table. Only one real gap needs a decision, the success path of the current-password check and its call count. That is one Major, so the verdict is READY, but the gap should be closed before functional or code design.
