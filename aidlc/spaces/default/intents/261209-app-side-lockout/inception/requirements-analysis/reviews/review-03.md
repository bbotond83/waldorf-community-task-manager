## Review

**Verdict:** READY
**Reviewer:** aidlc-product-lead-agent
**Date:** 2026-12-09T15:29:30Z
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
| R-06 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR1.5 | When several requests for one address are in flight and the sign-in service is unavailable for one of them, "the reserved attempt shall be released" does not say that only that request's own reservation is released. A generic "remove one attempt" could release a different request's failure. | Add that the release removes exactly the reservation made by that request, and add a check for it in the concurrency tests. | Resolved (reviewer) |
| R-07 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR2 and Assumptions | The current-password check and sign-in share one counter per address, so five wrong current passwords also lock sign-in for that person. This is probably intended, but it is not stated. | State in FR2 that the counter is shared, or note it as accepted. | Resolved (reviewer) |
| R-08 | Minor | aidlc/spaces/default/intents/261209-app-side-lockout/inception/requirements-analysis/requirements.md > FR1.6 and FR6.1 | A reservation left by a crash expires through the 30-minute clean-up, but the 15-minute lock rule is stated separately. The text does not say plainly that the lock rule ignores a row's age beyond 15 minutes even before the clean-up runs. | In Functional Design, state that the lock decision reads only rows from the last 15 minutes, so the daily clean-up affects table size only, not lock behaviour. Not blocking. | New |

> R-06 Reviewer note: FR1.5 now says the release removes exactly the reservation that request made, and the fourth FR1 acceptance scenario (one wrong password and one "unavailable" in flight) gives a testable check for it.

> R-07 Reviewer note: FR2.2 states that the current-password check and sign-in share one counter per address, says this is intended, and gives an acceptance check for both directions.

### Summary

Both earlier minor findings are resolved. The requirements are testable, scoped, traced to Q1 to Q4 and the code scan, and cover the concurrency, outage, crash and reset corners. Engineering can start without further questions.
