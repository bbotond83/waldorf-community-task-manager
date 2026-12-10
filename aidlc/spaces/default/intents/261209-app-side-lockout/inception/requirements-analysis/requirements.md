# Requirements: app-side sign-in lockout

## Intent Analysis

The app is moving towards free hosted services (Supabase Free plan). Hosted Supabase offers the password-verification sign-in hook, which today enforces the "5 wrong passwords in 15 minutes" lockout per account, only on its Team plan. The goal is that the app enforces that lockout fully on its own, so the hosted app is as safe against password guessing through the app as the local app is today, without the hook and at no cost.

Sources: the initial request (`project-description.json`), the answers in `requirements-analysis-questions.md` (Q1–Q4), and the code knowledge base: `aidlc/spaces/default/codekb/waldorf-community-task-manager/business-overview.md` (sign-in and identity), `architecture.md` (sign-in-with-lockout sequence, two-lockout finding) and `code-structure.md` (identity module and migration layout).

- Type: security change to an existing feature (brownfield), narrow scope: identity module, its database functions, auth config, and their tests.
- Complexity: standard. The hard part is concurrency: several wrong passwords arriving at the same moment.

## Current State (from the code scan)

- The app already checks the lockout before sign-in (`sign_in_lockout_check`) and records a failure after it (`sign_in_attempt_record`) in `src/identity/sign-in.ts` and in the current-password check of `src/identity/account-changes.ts`, keyed by a keyed hash of the e-mail address.
- The check, the sign-in call and the recording are separate steps with no lock, so simultaneous wrong attempts can all pass the check.
- The hook `password_verification_hook` (migration `20261020_identity_password_hook.sql`, wired in `supabase/config.toml`) records attempts per account under a lock and is the only part that also covers direct calls to the sign-in service.
- The lock rule today: an address is locked when 5 failures fall within 15 minutes, until 15 minutes after the latest of them.

## Functional Requirements

### FR1 Atomic lockout step

- **FR1.1** The system shall decide "locked or allowed" and reserve the attempt in one database step, under a per-address lock, before the sign-in service is called. [Q3]
- **FR1.2** When 5 failed or reserved attempts for the same address fall within 15 minutes, the step shall answer "locked" and reserve nothing; the address stays locked until 15 minutes after the latest of them (unchanged rule).
- **FR1.3** After a successful sign-in, the system shall clear the address's attempts, including the reservation just made (unchanged clearing behaviour). Reservations from other requests still in flight for the same address are cleared too; this is accepted, because the person has just proven they know the password.
- **FR1.4** A reserved attempt that ends in a wrong password, unknown address or deactivated account shall remain counted as a failure; no second record is written for it.
- **FR1.5** When the sign-in service itself is unavailable or rate-limited, the reserved attempt shall be released so an outage never counts against a person. The release removes exactly the reservation that request made (identified by what the reserve step returned), never another request's reservation or failure.
- **FR1.6** If the server stops between the reservation and the outcome call (crash or timeout), the reservation stays counted as a failure and expires with the normal 15-minute rule. This is accepted: it can only make a lockout come one attempt sooner, never let an extra guess through.

Acceptance (Given/When/Then):
- Given an address with 4 failures in the last 15 minutes, when 10 wrong-password requests arrive at the same moment, then exactly 1 reaches the sign-in service and the other 9 get the "locked" answer.
- Given an address with 4 failures, when the correct password arrives, then sign-in succeeds and the address has 0 attempts afterwards.
- Given the sign-in service answers "unavailable", when the attempt ends, then the address's count is unchanged.
- Given an address with 2 failures and two requests in flight at the same moment, when one ends with a wrong password and the other with "unavailable", then the address has 3 attempts afterwards (the wrong password's reservation stays, only the other request's own reservation is released).

### FR2 Same protection for the current-password check

- **FR2.1** The current-password check used before changing e-mail or password (`account-changes.ts`) shall use the same atomic step as sign-in (FR1), so it cannot be used to guess passwords faster.
- **FR2.2** The current-password check and sign-in share one attempt counter per address. Five wrong current passwords therefore also lock sign-in for that address for 15 minutes, and the reverse. This is intended: both are password guesses against the same account. (This is today's behaviour too, since both already use the same e-mail-hash key.)

Acceptance: Given a signed-in person, when they enter a wrong current password 5 times within 15 minutes, then the 6th try answers "locked" without calling the sign-in service, and a sign-in for the same address within the next 15 minutes also answers "locked".

### FR2a Password reset keeps clearing the lockout

- **FR2a.1** After a successful password reset, `src/identity/reset.ts` shall keep clearing the address's attempts (so a locked-out person can sign in with the new password at once). Its clear call keys on the e-mail hash; the account-id argument is kept or dropped together with the other callers of `sign_in_attempt_clear`. The reset flow does not reserve attempts itself.

Acceptance: Given an address that is locked, when the person completes a password reset, then the next sign-in with the new password is not answered "locked".

### FR3 What the person sees (unchanged)

- **FR3.1** A locked address shall get the existing "too many attempts, try later" answer (`SIGN_IN_LOCKED`), the same for known and unknown addresses.
- **FR3.2** Wrong password, unknown address and deactivated account shall keep the one generic answer (`SIGN_IN_INVALID`).

### FR4 Remove the Supabase password hook

- **FR4.1** A new forward-only migration shall drop `password_verification_hook` and anything only it uses; applied migration files are not edited. [Q1]
- **FR4.2** `supabase/config.toml` shall no longer enable `[auth.hook.password_verification_attempt]`, so local and hosted setups behave the same.
- **FR4.3** Tests, test lists and docs that assume the hook (the scan lists them: `identity-hook.test.ts`, `identity-config.test.ts`, `identity-catalogue.test.ts`, `identity-server.test.ts`, `complete-identity.spec.ts`, `package.json` test lists, `scripts/db/shuffled-tests.ts`, `scripts/db/moved-clock.ts`, README) shall be updated or replaced so they test the app-side lockout instead.

### FR5 Supabase's own sign-in limit

- **FR5.1** Recorded decision, no work: `[auth.rate_limit] sign_in_sign_ups` stays at 30 per 5 minutes. Q2 chose to tighten it; the Q4 follow-up reversed that (a lower limit would slow every parent together, because all sign-ins reach Supabase from the server's one address), so Q4 supersedes Q2. [Q2, Q4]

### FR6 Old attempt records are removed

- **FR6.1** Attempt records, including reservations for unknown addresses, shall keep being removed by the existing daily clean-up (`20261045_audit_purge_isolation.sql`: records older than 30 minutes are deleted, and at most 20 are kept per address). The new step shall store nothing beyond the existing `sign_in_attempts` rows, and a locked address gets no new rows (FR1.2), so made-up addresses cannot grow the table by more than 5 rows each within 15 minutes.

## Non-Functional Requirements

- **NFR1 Security:** No sequence of requests through the app can obtain more than 5 password checks per address per 15 minutes (FR1). The new database function follows the project template: starts with `revoke all`, grants execute only to the role the server-only admin client uses, and is listed in `ADMIN_FUNCTIONS`.
- **NFR2 Privacy:** Addresses are stored only as the existing keyed hash; no plain e-mail address or real person's details in code, tests or records.
- **NFR3 Testing:** The fixed database test list applies to the new function: allowed, refused (locked), out of reach (not callable by app roles), outdated screen (a lock that expired), repeated click, and two people (10 simultaneous attempts) at once. Coverage stays at or above 80/80/80, and `npm run verify:local` passes.
- **NFR4 Speed:** Database calls per sign-in, by outcome:
  - locked: 1 (reserve, answers "locked")
  - wrong password, unknown address or deactivated account: 1 (reserve; the reservation is the failure record)
  - success: 2 (reserve, then clear)
  - sign-in service unavailable or rate-limited: 2 (reserve, then release)

  Today a locked address costs 1 call (check) and every other path 2 (check, then record or clear), so no path makes more calls than today.

## Constraints

- Forward-only migrations; never edit an applied file.
- Business rule lives in a named Postgres function; TypeScript only calls it.
- English identifiers, Hungarian user-facing text (no new user-facing text is expected).
- No paid Supabase feature.

## Assumptions

- [assumption] Keying the lock by the e-mail hash alone is enough once the hook (the only per-account key) is gone; the account-id key in `sign_in_attempt_clear` is kept only where still needed for clean-up. Reason: every attempt through the app has an address, and an account cannot be reached without one.
- [assumption] Anyone who knows a person's e-mail address can lock that address for 15 minutes with 5 wrong tries. This is today's behaviour, it is accepted for the test phase, and the password-reset path (FR2a) is the way out.
- [assumption] Direct calls to the sign-in service stay limited only by Supabase's 30-per-5-minutes limit and by the server-only key; this residual risk is accepted for the test phase. Reason: Q2/Q4 answers.

## Out of Scope

- Hosting setup (Vercel, Supabase project, e-mail, scheduled jobs) — separate piece of work.
- CAPTCHA on the sign-in screen.
- Changing the lockout numbers (5 attempts, 15 minutes).

## Open Questions

- Whether direct calls to the sign-in service need more protection before real family data goes online (revisit in the hosting work).
