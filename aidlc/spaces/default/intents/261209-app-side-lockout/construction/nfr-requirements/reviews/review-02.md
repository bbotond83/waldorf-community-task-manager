## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09T15:45:15Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/performance-requirements.md > NFR4.2 (and reliability-requirements.md, which has no row for it) | The successful current-password check is not specified. NFR4.2 says the check in `account-changes.ts` "follows the same counts" as sign-in, which would mean reserve then clear, 2 calls. Today `verifyCurrentPassword` makes 1 call (the lockout check) and never clears on success. `changePassword` clears afterwards, so a success path of reserve, clear, then clear again would make 3 calls against today's 2. That breaks the claim that no path makes more calls than today. If the success path neither clears nor releases, every correct confirmation stays counted as a failure and five correct password or e-mail changes in 15 minutes lock the person out of their own account. | Add an explicit requirement for the success outcome of the current-password check. Either clear on success inside `verifyCurrentPassword` and drop the later clear in `changePassword`, or release the reservation. Then restate the NFR4.2 call counts per outcome and the matching test assertion. | Resolved (reviewer) |
| R-02 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.2 | NFR1.2 says the lock lasts "until 15 minutes after the fifth" attempt. The existing `identity_sign_in_locked` (20261016) and the requirements use the latest attempt that completes a 5-in-15 window. The two readings differ once reservations are released or re-inserted around a lock. | Use one wording: "15 minutes after the latest attempt that completes a 5-in-15-minute window". Keep `identity_sign_in_locked` unchanged and say so. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.1 / NFR1.4, performance-requirements.md > NFR4.3 | The per-address lock is required in reserve only. The artifacts do not say whether release and clear also take it. They do not set a lock wait or statement timeout either. The 8-second client timeout abandons the HTTP call, but the transaction waiting on the lock keeps running in the database. A burst on one address can therefore queue connections server-side. Without the lock, release and clear can interleave with a reserve. That can only bring a lock sooner, never later. | State whether release and clear take the same advisory lock and why that is safe. Set a `lock_timeout` or statement timeout for the reserve function, shorter than 8 seconds, that fails closed with `RETRY`. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.6 | NFR1.6 allows either dropping `sign_in_lockout_check` and `sign_in_attempt_record` or only revoking execute on them. It does not cover the deploy order. A migration that runs before the new app is live makes the old app's calls fail closed with `RETRY` for everyone. | Choose drop or revoke. Add one line on the order of migration and app deploy, or accept the short `RETRY` window explicitly. | Resolved (reviewer) |
| R-05 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/construction/nfr-requirements/security-requirements.md > NFR1.1 / NFR1.5 (clear function) | `sign_in_attempt_clear` exists today in `20261016_identity_signin.sql` without the per-address lock or `lock_timeout`, and with an optional `p_user_id` that clears the password hook's per-account rows. The requirements say clear takes the lock and sets `lock_timeout`, but not that the existing function is replaced by a new migration, nor what happens to `p_user_id` once the hook is removed (NFR1.7). | Add one line to NFR1.1 or NFR1.6 saying the new migration replaces `sign_in_attempt_clear` with the lock and timeout, and whether `p_user_id` is kept or dropped. Design can settle this; it does not block. | New |

> R-01 Reviewer note: NFR4.2 now gives call counts per outcome (success is reserve plus clear, 2 calls). The clear moves into `verifyCurrentPassword` and `changePassword` drops its later clear (matches `account-changes.ts` line 144 today). NFR3.5 adds the five-correct-confirmations test, and the test assertion is stated.

> R-02 Reviewer note: NFR1.2 now says the lock lasts until 15 minutes after the latest attempt that completes a 5-in-15 window, and keeps `identity_sign_in_locked` unchanged.

> R-03 Reviewer note: NFR1.1 says release and clear take the same per-address lock and hold it for one short delete. NFR1.5 sets `lock_timeout` to 5 s, below the 8 s client timeout, and fails closed with `RETRY`. NFR4.3 agrees and a database test is named.

> R-04 Reviewer note: NFR1.6 chooses drop and removal from `ADMIN_FUNCTIONS`, and records that the migration and app ship together with no hosted app yet.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Cross-reference check: IDs in `traceability.json` against the artifacts | PASS | NFR1.1-1.12, NFR2.1-2.6, NFR3.1-3.10 and NFR4.1-4.6 all exist across the seven artifacts. |
| Code spot-check: `account-changes.ts` and `20261016_identity_signin.sql` | Consistent | The current clear sits in `changePassword`, which is what NFR4.2 moves. The clear function has no lock today, which is the point of the new finding. |

### Summary

All four prior findings are addressed: the current-password success path is now fully specified, the lock-wording matches the existing function, lock waits fail closed inside the client timeout, and the drop and deploy order are decided. One minor gap remains, on how the existing clear function is replaced, and it can be settled in design.
