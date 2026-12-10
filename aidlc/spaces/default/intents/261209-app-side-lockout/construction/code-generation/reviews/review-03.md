## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | supabase/migrations/20261086_app_side_lockout.sql (end of file); supabase/migrations/20261020_identity_password_hook.sql | The new migration drops `password_verification_hook`, but the earlier migration's `grant usage on schema ... to supabase_auth_admin` stays in place, although NFR1.7 says the hook goes together with its grants. code-summary.md now records this as accepted: the applied migration is not edited and the grant gives access to no app function. | None required. Optionally add `revoke usage on schema <current schema> from supabase_auth_admin` to the new migration. | Resolved (reviewer) |
| R-02 | Minor | tests/database/identity-lockout.test.ts | The held-lock test covers only `sign_in_attempt_reserve`. Release and clear also set a 5-second lock timeout (NFR1.5), but no test shows they fail within it or wait for an in-flight reserve. NFR4.6 asks for 25 reserve-and-fail cycles ending at 20 rows or fewer; the test seeds 30 rows and reserves once. No app-level "10 simultaneous sign-ins call the service once" test exists, so that guarantee rests on the database test alone. code-summary.md says held-lock coverage for release and clear is not added, since reserve covers the shared lock code path. | Optionally add held-lock tests for release and clear, and state in the code summary that the app-level 10-at-once check is covered by the database test only. | Resolved (reviewer) |
| R-03 | Minor | src/identity/sign-in.ts (outcome `unavailable` to `giveBack()`); src/identity/account-changes.ts (`verified.kind !== "rejected"` to `releaseAttempt`) | An 8-second client timeout on the sign-in service counts as "unavailable" and the reservation is released. If the service had already checked the password, that guess is not counted. This follows FR1.5. code-summary.md now records it as a residual risk next to NFR1.9. | None required beyond the recorded note. | Unresolved |
| R-04 | Minor | supabase/migrations/20261086_app_side_lockout.sql > `sign_in_attempt_reserve` | The new row's `attempted_at` is the transaction start time, so a request that waited up to 5 seconds for the lock is stamped a few seconds early. The lock can end a few seconds early; it never lets an extra guess through. code-summary.md records this as accepted. | None required. | Resolved (reviewer) |
| R-05 | Minor | supabase/migrations/20261087_lockout_followups.sql > schema-usage revoke | The revoke runs once per schema the migration is applied to, but the claim "no other function needs that usage" rests on reading the code and on `verify:local` passing. No test drives the sign-in service's own role through the email-change trigger after the revoke. | None required. Optionally add a note in code-summary.md that this was checked by reading, and re-check when the hosting work wires the real sign-in service. | New |

> R-01 Reviewer note: supabase/migrations/20261087_lockout_followups.sql revokes schema usage from `supabase_auth_admin` with `format('%I', current_schema())`, so it is schema-neutral and covers worker schemas. identity-lockout.test.ts asserts the role no longer has usage. The only other use of that role is the moved-clock redating trigger, which touches only `auth.*` (scripts/db/moved-clock.ts), and the email-change guard trigger on `auth.users` is a `security definer` function with execute already revoked from every role, so neither needs schema usage.

> R-02 Reviewer note: New tests: held lock for release and clear (NFR1.5), 25 reserve-and-fail cycles ending at 20 rows or fewer (NFR4.6), a stamp-after-wait test, and a lock-aware app test where ten simultaneous wrong guesses reach the sign-in service at most as often as the lock allows (NFR1.1).

> R-03 Reviewer note: An 8-second client timeout on the sign-in service still releases the reservation, as FR1.5 requires. It is recorded in code-summary.md next to NFR1.9 as an accepted residual risk and cannot be removed in code without changing FR1.5.

> R-04 Reviewer note: `sign_in_attempt_reserve` is re-created in the new migration and now inserts `clock_timestamp()`. `create or replace` with the same signature keeps owner and grants, and the function keeps `security definer`, `set search_path from current` and `lock_timeout` 5s. The body is otherwise identical to 20261086. No applied migration was edited.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| npm run verify:local and worker_3 database tests (reported by the caller) | PASS | Not re-run by this review. |
| Read of 20261087_lockout_followups.sql | Correct: schema-neutral revoke, grants preserved by `create or replace`, same guards and trim as before | Fixes R-01 and R-04 without touching applied files. |
| Read of the new tests in identity-lockout.test.ts and sign-in.test.ts | Present for held-lock release and clear, 25 cycles, stamp after wait, revoked usage, and ten simultaneous guesses | Fixes R-02. |
| Stale-name search from the earlier pass | No stale reference to the dropped functions, the hook or `p_user_id` on clear | Unchanged. |

### Summary

The follow-up migration is correct and the added tests close the earlier gaps. Only R-03, an accepted residual risk that FR1.5 itself requires, still applies, so the verdict stays READY.
