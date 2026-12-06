# Unit Test Instructions: U3 Removal results and small leaks

## Test framework and setup

Database tests use `node --test` with type stripping against the local database stack, on the `worker_3` copy only (a project rule: an unfiltered test file can empty the main data). Unit tests use Vitest with the Istanbul provider (thresholds 80/80/80 in `vitest.config.ts`). Set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` before database runs on the owner's Mac, and stop leftover app servers with `pkill -f next-server` before a full check.

## Run this unit's tests (exact paths)

Database tests for the new and changed files, on the worker copy:

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/lifecycle-outcome.test.ts tests/database/lifecycle-small-leaks.test.ts tests/database/lifecycle.test.ts tests/database/removal-lifecycle.test.ts tests/database/removal-texts.test.ts tests/database/recurring-core.test.ts tests/database/identity-catalogue.test.ts
```

Unit tests for the application layer:

```bash
npx vitest run src/data/admin-port.test.ts src/data/erasures.test.ts src/data/notification-use-cases.test.ts app/admin
```

Shuffled and moved-clock runs for the new files are done once in Build and Test (`npm run test:database:shuffled`, `npm run test:database:moved-clock`). The full check is `npm run verify:local` with `source .env.database.local` and `APP_SESSION_SECRET`, `APP_PUBLIC_URL` and `SMTP_FROM` exported first.

## Coverage targets

At least 80% lines, branches and functions across production source (unchanged, never lowered). SQL is not counted, so each database rule carries the fixed list: allowed, refused, out of reach, outdated screen, repeated click, two at once (or a written reason in the file header).

## Mocking and stubbing

Database tests use the real stack and the real roles; no mocks. The forced-overlap tests hold one action at a named lock using the helper from U5 (`tests/database/two-at-once-support.ts`) and run both orders. Application unit tests fake the data port with the existing test doubles in `src/data/*.test.ts`.

## Test data

Test families, parents and accounts are built by the existing support files with `worker_3.` address prefixes. Dates are set relative to today or through `tests/database/relative-dates.ts` so the moved-clock run passes. Every test address goes into `scripts/verification/privacy-allowlist.json`. No real name or contact detail appears in tests or records.
