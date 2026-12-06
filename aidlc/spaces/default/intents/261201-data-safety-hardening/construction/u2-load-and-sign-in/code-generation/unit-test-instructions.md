# Unit Test Instructions: U2 No re-load, restore and e-mail erasure

## Framework and setup

- Database and end-to-end tests: Node's built-in test runner (`node --experimental-strip-types --test --test-concurrency=1`) against the real local database stack and its sign-in service, acting as the real database roles and signed-in accounts. Files live in `tests/database/`.
- Load script, fingerprint module, key commands, identity code and server actions: the same Node runner on `scripts/**/*.test.ts` and `src/**/*.test.ts`.
- Screens (removal, restore, invitation texts, data protection page): Vitest integration tests under `tests/integration/`.
- Prerequisites before any run: the local database stack is up; `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`; `set -a; source .env.database.local; set +a`; no leftover app server (`pkill -f next-server`).
- Fingerprint key in tests: each test that needs one generates an invented 64-hex key (or reads the generated test key); no real key is ever used or written to the repository.
- Database tests run only on the `worker_3` copy: add `--test-name-pattern="worker_3"` to every database command below. Never run them on the main (`public`) data unless the owner approves wiping it (project rule).
- Every new test builds its dates from today through the shared date helpers; none depends on today's date (NFR4.1).

## Commands (all scoped to this unit)

Runner readiness and baseline (Step 1, before any change):

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="worker_3" tests/database/migration-load-family.test.ts tests/database/migration-run.test.ts tests/database/migration-load-timing.test.ts tests/database/removal-commands.test.ts tests/database/removal-lifecycle.test.ts tests/database/removal-lock-order.test.ts tests/database/lifecycle.test.ts tests/database/identity-invitation.test.ts tests/database/identity-housekeeping.test.ts tests/database/identity-email-change.test.ts tests/database/directory-functions.test.ts tests/database/directory-profile.test.ts tests/database/identity-catalogue.test.ts
```

```bash
node --experimental-strip-types --test scripts/spreadsheet-load/*.test.ts src/identity/invitations.test.ts src/identity/admin-client.test.ts src/identity/events.test.ts src/data/notification-use-cases.test.ts
```

Baseline recorded on 2026-12-05 at `main` 9ea9d26 (before any U2 change): the database command passed 192 of 192 tests on `worker_3`; the TypeScript command passed 167 of 167.

New database and end-to-end files:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="worker_3" tests/database/family-fingerprint-block.test.ts tests/database/sign-in-erasure.test.ts tests/database/restore-reinvite.test.ts tests/database/load-and-sign-in-flows.test.ts
```

New and changed TypeScript tests:

```bash
node --experimental-strip-types --test src/data/family-fingerprint.test.ts src/data/erasures.test.ts src/data/directory.test.ts scripts/fingerprint-key/*.test.ts scripts/spreadsheet-load/runner.test.ts scripts/spreadsheet-load/reporter.test.ts scripts/spreadsheet-load/tidy.test.ts src/identity/erasures.test.ts src/identity/invitations.test.ts src/identity/admin-client.test.ts src/data/notification-use-cases.test.ts
```

Screens (the integration files chosen in Steps 24 and 30):

```bash
npx vitest run tests/integration/erasure-page.test.tsx tests/integration/removal.test.tsx tests/integration/removal-screens.test.tsx
```

Moved clock for the new files, on the worker copy only:

```bash
npm run test:database:moved-clock -- 2027-03-15 --name-pattern "in worker_3" tests/database/family-fingerprint-block.test.ts tests/database/sign-in-erasure.test.ts tests/database/restore-reinvite.test.ts tests/database/load-and-sign-in-flows.test.ts
```

Owner screenshots (Chromium, worker copy `worker_1`; the folder is git-ignored):

```bash
DATA_SAFETY_SCREENSHOTS=.verification/u2-screenshots npx playwright test --project=chromium tests/browser/data-safety-screenshots.spec.ts
```

`npm run verify:local` also runs the database lists once in the default schema (`public`), which empties the owner's local app data. Run it only with the owner's approval; otherwise run its other stages one by one (see `code-summary.md`).

Each new database file is added by hand to its `test:database:*` script and to `scripts/db/shuffled-tests.ts`; after editing, check that every listed path exists.

## What the tests cover (standard strategy)

| File | Covers | Approx. tests |
|---|---|---|
| `family-fingerprint-block.test.ts` | FR3: key check, load block, run blocks both names and deletes the load record, R-09 at database level, direct table reads, forced load-against-run and first-use races | about 24 |
| `sign-in-erasure.test.ts` | FR5: kept links, run and parent-alone erasure, done/failed/retry with forced overlap, pending list without addresses, address check steps per caller | about 26 |
| `restore-reinvite.test.ts` | FR4: restore keeps links, held address for own parent only, acceptance reuse and replacement, forced overlap with a second removal and with the run | about 16 |
| `load-and-sign-in-flows.test.ts` | End-to-end with the sign-in service: R-09, FR4 sign-in with new password only, FR5.9 no address left, FR5.6/FR5.7 service down then retry | 4 flows |
| `family-fingerprint.test.ts` | Key format, fingerprint, check value, comparison form, no key in error text | about 10 |
| `fingerprint-key/*.test.ts` | Create writes once and never prints; replace refused with blocks unless confirmed | about 5 |
| Load runner and reporter (extended) | Missing key and mismatch stop before any write; `family_blocked` row; key not in the report | about 5 |
| `erasures.test.ts` | Answer mapping per row, 20-second budget with injected clock, counts | about 9 |
| `invitations.test.ts` (extended) | Reuse order, failure after commit, repeat, different address | about 6 |
| Screen integration tests | Pending list, retry messages, BR4.6 texts, super-admin codes | about 6 |

Existing tests that pin the replaced behaviour (BR35.2, address staying taken after removal, plain-hash family key, deactivation over parent links) change in the same pull request and are listed in `code-summary.md`.

## Forced overlap (NFR2.1)

A test counts only when overlap is forced: one session holds the named lock (the per-key fingerprint lock, the key-check row or fixed key, the erasure row, the family's standing lock) while the other starts, and each order is run on purpose. Sending two writes at once and leaving the order to chance does not count.

## Security and performance instructions

- Security (NFR5): the key never appears in logs, messages, reports or test output; assert it on the load report and the run messages. Assert exact refusal codes, and that only the super admin sees `EMAIL_HELD_BY_REMOVED_FAMILY` and `EMAIL_ERASURE_PENDING`. Check the four new tables are unreadable by every application role and the new functions are on the identity catalogue with the right grants. The pending list shows no address, name or family.
- Performance (NFR6): the existing load timing, removal lock-order and directory timing tests run unchanged as the budget; the 20-second deletion budget is tested with an injected clock and in the end-to-end flow with the sign-in service stopped. No target is lowered.

## Coverage and quality targets

- 80% line, branch and function coverage on TypeScript under `app/`, `src/`, `scripts/`; SQL is covered by the database tests.
- Existing suites stay green; only the tests listed in `code-summary.md` change.

## Mocking and test data

- No mocks for the database: real stack, `worker_3` copy.
- The erasure runner and acceptance unit tests use a fake `AdminAccess` and an injected clock; the end-to-end file uses the real local sign-in service and stops it for the unavailable case.
- Invented people and families only. Any e-mail address or phone number used in a test goes into `scripts/verification/privacy-allowlist.json`.
- The load tests use only the invented workbook in `tests/fixtures/fictitious/`.
