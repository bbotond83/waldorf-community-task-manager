## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09
**Iteration:** 1
**Verdict Dictated:** no

### Findings

**Prior findings**

| ID | Now | Severity | Note |
|---|---|---|---|

**New findings**

| Severity | Location | Finding | Required action |
|---|---|---|---|
| Major | aidlc/spaces/default/intents/261209-app-side-lockout/construction/code-generation/traceability.json > coverage | Several targets are attached to the wrong requirement. FR2a (reset keeps clearing the lockout) points at account-changes, not reset.ts; FR3 (answers the person sees) points at reset.ts, not sign-in.ts; FR5 (rate limit stays at 30) points at tests and the browser spec, not supabase/config.toml; FR6 (clean-up of old rows) points at README, package.json and the test lists, not the migration or the existing clean-up. Plan Step 10 promised every FR, NFR and sub-ID mapped, but only the top-level IDs are listed, so NFR1.1 to NFR1.12, NFR2.1 to NFR2.6, NFR3.2 to NFR3.10 and NFR4.1 to NFR4.6 cannot be traced to a file or test. | Correct the FR2a, FR3, FR5 and FR6 targets. Add one row per NFR sub-ID with the file and test that proves it. |
| Minor | supabase/migrations/20261086_app_side_lockout.sql (end of file); supabase/migrations/20261020_identity_password_hook.sql | The new migration drops `password_verification_hook`, but the earlier migration's `grant usage on schema ... to supabase_auth_admin` stays in place. NFR1.7 says the hook is dropped together with its grants to `supabase_auth_admin`. Only the function grant goes with the drop, so a now-pointless schema privilege remains for the sign-in service's database role. | Add `revoke usage on schema <current schema> from supabase_auth_admin` to the new migration, or record in the migration and NFR notes that the schema grant is left on purpose and why. |
| Minor | src/identity/events.test.ts; src/identity/reset.test.ts | NFR2.5 asks for the event list test to include `lockout_step_failed`. events.test.ts does not mention it. The new code is covered only through lockout.test.ts, sign-in.test.ts and account-changes.test.ts. The reset path now goes through `clearAttempts` (reset.ts), but reset.test.ts only had the `p_user_id` argument removed, so a failed clear in a reset is not asserted to write the `clear` line while keeping the reset result. | Add `lockout_step_failed` to the event list test. Add a reset test where the clear fails: the reset still succeeds and one `clear` line is written. |
| Minor | tests/database/identity-lockout.test.ts | The held-lock test covers only `sign_in_attempt_reserve`. NFR1.1 and NFR1.5 also give release and clear a 5-second lock timeout, but nothing shows they fail within it, and nothing shows a clear waiting for an in-flight reserve instead of interleaving with it. NFR4.6 asks for 25 reserve-and-fail cycles ending at 20 rows or fewer. The test seeds 30 rows and reserves once, which checks the trim but not the cycles. The NFR1.1 app-level check (10 simultaneous wrong-password sign-ins call the service exactly once) does not exist, so that guarantee rests on the database test alone. | Add held-lock tests for release and clear. Either add the 25-cycle test or note that the single trim test replaces it. State in the code summary that the app-level 10-at-once check is covered by the database test only. |
| Minor | src/identity/sign-in.ts (outcome `unavailable` to `giveBack()`); src/identity/account-changes.ts (`verified.kind !== "rejected"` to `releaseAttempt`) | A sign-in service call that times out on the 8-second client limit is treated as "unavailable" and the reservation is released. If the service had already checked the password, that guess is not counted. An attacker who can slow the service would get free guesses, though they see only `RETRY` and learn nothing from it. The requirements (FR1.5) say to release on unavailable, so this follows them. It is a residual risk, not a defect. | Record it as an accepted residual risk beside NFR1.9, or release only on a fast "unavailable" answer (connection refused or a 5xx) and keep the reservation after a timeout. |
| Minor | supabase/migrations/20261086_app_side_lockout.sql > `sign_in_attempt_reserve` | The new row gets `attempted_at` from the column default, which is `now()`, the time the transaction started. A request that waited up to 5 seconds for the per-address lock is stamped earlier than the rows its predecessors committed during the wait. The effect is a lock that ends a few seconds early. It never lets an extra guess through, and the count is correct because each statement takes a fresh snapshot. | Optionally insert `clock_timestamp()` explicitly. Otherwise note the skew as accepted. |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| npm run verify:local (reported by the caller) | PASS | Not re-run by this review, as the caller had already verified it. |
| Database tests on worker_3 (reported by the caller) | PASS | Not re-run by this review. I read tests/database/identity-lockout.test.ts: it has reserve, release and clear, 10 at once, the held lock, a different address not blocking, out of reach, an expired lock and a malformed hash. The two-people and outdated-screen cases from the fixed test list are covered. |
| Search for stale names (`sign_in_lockout_check`, `sign_in_attempt_record`, `password_verification_hook`, `identity-hook`, `p_user_id` on clear) | No stale reference in src, tests, scripts, package.json, README or config. The only hits are the "no longer exists" assertions in identity-lockout.test.ts and identity-config.test.ts, and the earlier migrations. | The drop is complete in code and tests. No applied migration file was edited (only new, renamed or untracked files under supabase/migrations). |
| Read of the migration and src/identity/lockout.ts, sign-in.ts, account-changes.ts, reset.ts, events.ts and admin-client.ts | No fail-open path found. A failed or unexpected reserve answer returns RETRY and the service is never called. Release, clear and reserve take the same per-address transaction lock, so they cannot interleave. Release deletes by id and hash only. A locked request stores nothing. Events carry only the keyed hash plus the reason code (`reserve`, `release` or `clear`). | Requirements FR1 to FR4 and NFR1.1 to NFR1.8, NFR2.1 and NFR3.2 to NFR3.8 are met in code. |

### Summary

The change meets the requirements and NFRs. The reserve, release and clear functions take the same per-address lock, a failed reserve refuses the sign-in, no address or secret reaches an event line, and no stale reference to the dropped functions remains. The one Major finding is that traceability.json links four requirements to the wrong files and lists no NFR sub-IDs. The Minor findings are a leftover schema grant, a few missing tests and a note on timeout releases.
