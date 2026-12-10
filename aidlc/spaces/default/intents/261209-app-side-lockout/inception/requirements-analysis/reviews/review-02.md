## Review

**Verdict:** READY
**Reviewer:** aidlc-product-lead-agent
**Date:** 2026-12-09T15:19:55Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR1.5 and NFR4 | The release step for an outage and the clear step after success each need a database call after the reserve call. NFR4 says "at most one database call" per sign-in, which cannot hold for the success path or the outage path. A crash or timeout between reserve and outcome is also silent: the attempt stays counted, so a person can be locked by an app fault. | Restate NFR4 as a count of calls on each path (reserve only on locked, reserve plus clear on success, reserve plus release on outage). State what happens to a reservation when the server dies before the outcome call (counted as a failure is fine, but say so). | Resolved (reviewer) |
| R-02 | Major | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR1.1, Assumptions | Reserving an attempt before sign-in means unknown addresses also get stored rows. Nothing says how old attempts are removed, nor that the row count for made-up addresses is bounded. Also, anyone can lock a real person's address with 5 wrong tries; this existing behaviour is not named as accepted. | Add a requirement or an explicit assumption for retention of expired attempt rows. Record the "lock out another person's address" risk as accepted or out of scope. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR4.1 and Assumptions | Removing the per-account key: `reset.ts` also calls `sign_in_attempt_clear` (confirmed in code), and the artifact lists only sign-in and account-changes. The password-reset path is not mentioned as in or out of the lockout. | State whether the reset flow keeps its clear call and what that call keys on once the hook is gone. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR1.3 | A successful sign-in clears all attempts for the address, including reservations from other requests still in flight. Behaviour in that race is unstated. | Add one line saying a success clears only attempts reserved before it, or accept that in-flight ones are cleared. | Resolved (reviewer) |
| R-05 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR5.1 | The requirement keeps the limit at 30 with no change, so it has no testable outcome. Q2 chose to tighten and Q4 reversed that; the artifact does not say that Q2 B is superseded. | Mark FR5.1 as a recorded decision (no work) and note Q4 supersedes Q2. | Resolved (reviewer) |
| R-06 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR1.5 | When several requests for one address are in flight and the sign-in service is unavailable for one of them, "the reserved attempt shall be released" does not say that only that request's own reservation is released. A generic "remove one attempt" could release a different request's failure. | Add that the release removes exactly the reservation made by that request, and add a check for it in the concurrency tests. | New |
| R-07 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR2 and Assumptions | The current-password check and sign-in share one counter per address, so five wrong current passwords also lock sign-in for that person. This is probably intended, but it is not stated. | State in FR2 that the counter is shared, or note it as accepted. | New |

> R-01 Reviewer note: NFR4 now lists database calls per outcome (locked 1, failure 1, success 2, outage 2) and FR1.6 states that a crash between reserve and outcome leaves the reservation counted until the 15-minute rule expires it.

> R-02 Reviewer note: FR6.1 reuses the existing daily clean-up and bounds growth from made-up addresses (locked address gets no new rows, at most 5 rows per address within 15 minutes). The assumptions list records locking another person's address as accepted for the test phase.

> R-03 Reviewer note: FR2a adds the reset path as in scope: it keeps its clear call keyed on the e-mail hash and has an acceptance scenario.

> R-04 Reviewer note: FR1.3 now states that in-flight reservations are cleared on success and why this is accepted.

> R-05 Reviewer note: FR5.1 is a recorded decision with no work, and states that Q4 supersedes Q2.

### Summary

All five prior findings are resolved. The requirements now give testable per-path call counts, crash behaviour, retention bounds, the reset path and the accepted risks. Engineering can start; the two remaining points are minor clarifications.
