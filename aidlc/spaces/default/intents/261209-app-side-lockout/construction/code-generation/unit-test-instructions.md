# Test Instructions: app-side sign-in lockout

## Setup

- Runner: Node's built-in test runner for `src/**` and `tests/database/**`, Vitest for `tests/integration/**`, Playwright for the browser specs. No new dependency and no new configuration.
- Load the local settings first: `export PATH=...` for the project's Node version, then `source .env.database.local` and export `APP_SESSION_SECRET`, `APP_PUBLIC_URL` and `SMTP_FROM`; on the owner's Mac also `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`.
- Database tests run only on a separate worker copy of the local database (`npm run db:worker`), never on the main (public) data, unless the owner approves wiping it. Stop leftover app servers (`pkill -f next-server`) before the full check.
- Test data: invented addresses on `example.test` only. Every address or phone number a test uses is added to `scripts/verification/privacy-allowlist.json`. Tests set up their own attempt times (they move rows back in time) and never depend on today's date.

## Commands (this change only)

- Database rules (reserve, release, clear, locked, expired lock, 10 at once, out of reach): `node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-lockout.test.ts`
- Function catalogue and privileges: `node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-catalogue.test.ts`
- Auth config and password rule: `node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-config.test.ts tests/database/identity-password-rule.test.ts`
- Server-side clear in the other flows: `node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-server.test.ts`
- App logic: `node --experimental-strip-types --test src/identity/lockout.test.ts src/identity/sign-in.test.ts src/identity/account-changes.test.ts src/identity/reset.test.ts src/identity/admin-client.test.ts src/identity/events.test.ts`
- Server actions: `npx vitest run tests/integration/identity-actions.test.ts`
- Browser flows: `npx playwright test --config playwright.config.ts tests/browser/identity.spec.ts`
- After the last edit of a test list: check that every file named in `package.json` `test:*` scripts, `scripts/db/shuffled-tests.ts` and `scripts/db/moved-clock.ts` exists.

## Expected results

- About 20 new or changed tests (one per requirement, plus the targeted regression: 10 simultaneous wrong attempts on an address with 4 attempts let exactly 1 through).
- The existing suite stays green; coverage stays at or above 80% lines, branches and functions (`npm run test:coverage`).
- `npm run verify:local` passes at the end of the build.

## Review follow-up (Step 11)

- After the new migration, rebuild the worker copy (`npm run db:worker -- worker_3 --reset`) and run the lockout and catalogue database tests with `--test-name-pattern="in worker_3"` only. Apply the migration to `public` with `npm run db:migrate`.
- `node --experimental-strip-types --test src/identity/sign-in.test.ts` for the app-level ten-at-once test.

## Mocking and stubbing

- App tests use the existing fakes in `tests/support/identity-fakes.ts` (admin, service, database, events). The default admin answer for `sign_in_attempt_reserve` is `reserved` with an attempt id; a test overrides it to answer `locked`, a refusal or an outage.
- Database tests call the functions as the real `service_role`, a signed-in account and `anon`, as the existing lockout tests do. Nothing about the database is mocked.
