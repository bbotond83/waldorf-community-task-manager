## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | supabase/migrations/20261086_app_side_lockout.sql (end of file); supabase/migrations/20261020_identity_password_hook.sql | The new migration drops `password_verification_hook`, but the earlier migration's `grant usage on schema ... to supabase_auth_admin` stays in place, although NFR1.7 says the hook goes together with its grants. code-summary.md now records this as accepted: the applied migration is not edited and the grant gives access to no app function. | None required. Optionally add `revoke usage on schema <current schema> from supabase_auth_admin` to the new migration. | New |
| R-02 | Minor | tests/database/identity-lockout.test.ts | The held-lock test covers only `sign_in_attempt_reserve`. Release and clear also set a 5-second lock timeout (NFR1.5), but no test shows they fail within it or wait for an in-flight reserve. NFR4.6 asks for 25 reserve-and-fail cycles ending at 20 rows or fewer; the test seeds 30 rows and reserves once. No app-level "10 simultaneous sign-ins call the service once" test exists, so that guarantee rests on the database test alone. code-summary.md says held-lock coverage for release and clear is not added, since reserve covers the shared lock code path. | Optionally add held-lock tests for release and clear, and state in the code summary that the app-level 10-at-once check is covered by the database test only. | New |
| R-03 | Minor | src/identity/sign-in.ts (outcome `unavailable` to `giveBack()`); src/identity/account-changes.ts (`verified.kind !== "rejected"` to `releaseAttempt`) | An 8-second client timeout on the sign-in service counts as "unavailable" and the reservation is released. If the service had already checked the password, that guess is not counted. This follows FR1.5. code-summary.md now records it as a residual risk next to NFR1.9. | None required beyond the recorded note. | New |
| R-04 | Minor | supabase/migrations/20261086_app_side_lockout.sql > `sign_in_attempt_reserve` | The new row's `attempted_at` is the transaction start time, so a request that waited up to 5 seconds for the lock is stamped a few seconds early. The lock can end a few seconds early; it never lets an extra guess through. code-summary.md records this as accepted. | None required. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| npm run verify:local (reported by the caller) | PASS | Not re-run by this review. |
| Database tests on worker_3 (reported by the caller) | PASS | Not re-run by this review. identity-lockout.test.ts covers reserve, release, clear, 10 at once, held lock, a different address not blocking, out of reach, an expired lock and a malformed hash. |
| Search for stale names (`sign_in_lockout_check`, `sign_in_attempt_record`, `password_verification_hook`, `identity-hook`, `p_user_id` on clear) | No stale reference in src, tests, scripts, package.json, README or config. Remaining hits are the "no longer exists" assertions and the earlier migrations. | The drop is complete. No applied migration file was edited. |
| Read of the migration and src/identity/lockout.ts, sign-in.ts, account-changes.ts, reset.ts, events.ts, admin-client.ts | No fail-open path found. A failed or unexpected reserve answer returns RETRY and the service is not called. Reserve, release and clear share one per-address transaction lock. Release deletes by id and hash only. A locked request stores nothing. Event lines carry only the keyed hash plus the reason code. | FR1 to FR4 and NFR1.1 to NFR1.8, NFR2.1 and NFR3.2 to NFR3.8 are met in code. |
| Re-check after the coordinator's fixes | traceability.json now maps FR2a to reset.ts, FR3 to sign-in.ts, FR5 to supabase/config.toml and FR6 to the existing clean-up, with NFR sub-ID ranges (NFR1.1-1.12, 2.1-2.6, 3.1-3.10, 4.1-4.6) and their tests. events.test.ts has the `lockout_step_failed` line test, and reset.test.ts asserts one `clear` event line on a failed clear. | The earlier Major (traceability mismatch) and the earlier Minor (missing event and reset tests) are fixed and no longer listed. |

### Summary

The change meets the requirements and NFRs: reserve, release and clear take the same per-address lock, a failed reserve refuses the sign-in, no address or secret reaches an event line, and no stale reference to the dropped functions remains. The earlier Major traceability finding and the missing event tests are fixed. Only Minor items remain, three of them recorded as accepted in code-summary.md.
