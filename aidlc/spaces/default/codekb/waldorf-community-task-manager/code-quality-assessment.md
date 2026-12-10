# Code Quality Assessment

All findings come from reading and text search at commit 7646f32. No test, build or program was run, so test results and coverage figures are unknown. Test file names without a folder are in `tests/database/`.

## Test Setup

- `node --test` for domain, script and database tests; Vitest (jsdom) for delivery tests; Playwright (Chromium, Firefox, mobile Chrome) with axe.
- Coverage: Istanbul, thresholds 80/80/80 (lines, branches, functions) over app/, src/, scripts/, proxy.ts, next.config.ts (vitest.config.ts); `test:coverage:domain` enforces 80 through node's flags. SQL is not measured.
- Database tests use the real local stack and real roles (189 files). Team rule: each database rule has six cases (allowed, refused, out of reach, outdated screen, repeated click, two at once).
- `test:database:moved-clock` exists but is not a step of `verify:local`.

## Gates, CI and Documentation

- Format (Prettier), lint (ESLint, zero warnings), Stylelint on app/globals.css, strict typecheck, manifest checks, privacy, secret, SAST and no-deploy scans, `npm audit --audit-level=high` are steps of `verify:local`.
- CI (ci.yml) runs the steps in parts behind the `Validate` job with actions pinned to commit SHAs; a push to main records build evidence; there is no deployment job. independent-qa.yml prepares the QA environment on request.
- README.md, SECURITY.md, DESIGN.md and a Hungarian user guide exist; migrations and identity source carry long header comments with rule IDs.

## Sign-in and Identity Findings (this intent's area)

- **Two enforcement places, two keys.** The lockout rule runs in the app (HMAC of the address, src/identity/sign-in.ts, account-changes.ts) and in the database hook (SHA-256 of the account id, M020). Both write `sign_in_attempts`. The app's own doc comment calls its lockout advisory and screen-only; the hook is the only one that covers direct calls to the sign-in service. See `architecture.md`, Sign-in Lockout.
- **App path is not atomic.** Check (`sign_in_lockout_check`), service call and record (`sign_in_attempt_record`) are separate calls; no lock is taken in M016. Parallel wrong attempts can all pass the check and each records a row (the keep-newest-20 trim bounds the table, not the guesses). The hook path is serialised by an advisory lock and proven to count exactly five (identity-hook.test.ts, parallel test). No test of the app path under parallel attempts was seen in the files read (not searched exhaustively).
- **Sensitive fact: the public key can reach the service directly.** `[auth.rate_limit]` (30 per window) is the only limit left for direct calls once the hook is gone; the person-level 5-in-15 rule would then rely on the app being the only way in. Not measured.
- **Coverage of the rule by tests is good and split.** Function behaviour with a movable clock (identity-lockout.test.ts), the app flow with fakes (sign-in.test.ts: lock before service, one generic answer for wrong, unknown and banned, rate limit records nothing, deactivated account ends its session), end-to-end with the real service and hook (identity-hook.test.ts), configuration and container environment (identity-config.test.ts), catalogue and privileges (identity-catalogue.test.ts), screen (browser identity spec, five wrong attempts then the locked text), independent QA (complete-identity.spec.ts expects 5 app rows and 5 hook rows).
- **Hand-kept lists mention the hook:** package.json `test:database:identity`, scripts/db/shuffled-tests.ts:27, scripts/db/moved-clock.ts:39 and 177, README.md lines 411 and 418. A removed test file left in a list fails or is skipped silently (`node --test` skips a mistyped path without failing).
- **Wording debt:** the header comments of M016 (lines 1-4) and M020 (lines 1-9) and the doc comment in sign-in.ts (lines 10-14) describe the current split and would be wrong after a move.
- Secrets handling in this area looks careful: the service-role key is read in one server-only module, never logged; events carry keyed hashes only (not exhaustively checked).
- Test data rule: every phone number or e-mail address used in a test goes into scripts/verification/privacy-allowlist.json.

## Earlier Findings (carried, not re-verified)

- IQA-02-08 (notice mail not delivered in one pass because of an old queue), COMP-A11Y (unfiltered teacher schedule too heavy for the axe scan) and the fresh-QA-seed failures (COMP-NFR, COMP-ROUTE) were the subjects of intents 261209-qa-retest-findings and 261209-fresh-qa-seed. Git history at this commit shows fixes: PR 43 pages the teacher schedule in the app (50 per page; `schedule_get` itself stays unpaged) and makes the mail test queue-independent; commit 7646f32 makes `qa:prepare` seed the large set, with a seed check, a queue retire step and a delivery-until loop in scripts/qa/. Whether the independent suite now passes was not run.
- The QA-36 fixes (M085, approval-urgency.ts) and earlier data-safety findings (removal races, lock order, restore) were not re-verified in this run.
- Teacher test ids, classes and the both-layouts-in-DOM rule still constrain schedule changes (tests/browser/teacher-style.spec.ts, teacher-web.spec.ts); a limit must keep seed entries `task:1:1` and `task:1:3` visible.

## Technical Debt

- Many functions have several historical definitions; only the latest is live.
- Very large files: app/globals.css (5,104 lines), M067 (3,486), M047 (2,755), M053 (2,506), M049 (2,102).
- `schedule_get` is unpaged; the app pages the result after reading it all, and the page renders each entry twice (table and cards).
- One global 30 s Playwright timeout in the independent config.
- Hand-kept database test lists in the `test:database:*` scripts, the shuffled run and moved-clock.
- Eight development packages are `latest`, fixed only by the lockfile.
- Suppression markers: 0 `eslint-disable`; 4 for `eslint-disable`, `@ts-ignore` and `@ts-expect-error` together (not itemised); 0 FIXME or HACK.
