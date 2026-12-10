# Code Summary: app-side sign-in lockout

## What changed
- **Database** (`supabase/migrations/20261086_app_side_lockout.sql`): `sign_in_attempt_reserve` (locks the address, answers `locked` or `reserved` with an attempt id, stores nothing when locked), `sign_in_attempt_release` (removes one reservation) and `sign_in_attempt_clear` (now takes only the address hash). All take a per-address advisory lock with a 5 s lock timeout. The old check and record functions, the two-argument clear and the password hook are dropped.
- **App** (`src/identity/lockout.ts`, `sign-in.ts`, `account-changes.ts`, `reset.ts`, `events.ts`, `admin-client.ts`): one shared helper for reserve, release and clear. A failed reserve refuses the sign-in (fail closed). A failed release or clear never changes the outcome and writes a `lockout_step_failed` event line (reason reserve, release or clear; address hashed). The current-password check clears on success, so correct confirmations never lock; `changePassword` no longer clears a second time.
- **Config and lists:** hook block removed from `supabase/config.toml`; `identity-hook.test.ts` renamed to `identity-password-rule.test.ts` (weak-password test only); test lists, CI config test, moved-clock help and README updated.

## Checks run
- Database tests on worker copy `worker_3`: lockout (17), catalogue (9), housekeeping, identity-server (all pass).
- App tests: sign-in, account-changes, reset, admin-client, lockout helper, integration; type-check and lint clean.
- Coverage (vitest): 90.99% statements, 87.33% branches, 93.36% functions, above the 80% floor.
- Local stack restarted with the new config (owner acknowledged the all-interfaces notice); migration applied to `public`.
- Full `npm run verify:local`: see Build and Test.

## Limits
- `identity-config.test.ts` and `identity-password-rule.test.ts` work on the app data and ran only inside the full check.
- No `source-manifest.json`: the stage is zero-Unit.

## Review follow-up (Step 11)
- R-01 fixed: `supabase/migrations/20261087_lockout_followups.sql` revokes the schema usage the removed hook had granted to the sign-in service's database role; a database test asserts it.
- R-04 fixed: the same migration stamps a reservation with `clock_timestamp()`; a database test holds the lock for 1.5 s and checks the stamp is written after the wait.
- R-02 fixed: held-lock tests for release and clear, a 25-cycle row-cap test (NFR4.6) and an app-level ten-simultaneous-sign-ins test (one reaches the sign-in service).
- R-03 not removable in code: an 8-second client timeout on the sign-in service counts as unavailable and releases the reservation, as FR1.5 requires, so a guess the service had already checked is not counted. Residual risk, recorded next to NFR1.9.
- Earlier follow-up tests: the `lockout_step_failed` event line (events.test.ts) and a failed clear in the reset flow.
