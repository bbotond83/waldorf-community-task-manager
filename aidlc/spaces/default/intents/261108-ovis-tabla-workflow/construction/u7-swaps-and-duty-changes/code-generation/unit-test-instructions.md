# Unit Test Instructions: u7-swaps-and-duty-changes

Standard test strategy: five to eight tests per component, with integration tests at the key boundaries. Security tests are required by NFR1, NFR3 and NFR4, concurrency tests by NFR5, and timing tests by NFR9. Contains no names or contact details.

## Setup

The local stack must be running and migrated, with the local settings loaded (`source .env.database.local`, and `APP_SESSION_SECRET`, `APP_PUBLIC_URL` and `SMTP_FROM` exported for builds). Stop leftover app servers first (`pkill -f next-server`):

```bash
npm run db:start
```

```bash
npm run db:migrate
```

No new test framework or configuration is needed.

## How to Run This Unit's Tests

**Which data a database command empties.** Most database test files hold their suite twice, once for the worker copy `worker_3` and once for the main (`public`) data, and each suite empties its own schema before it runs. The name filter in the first command below keeps the run on worker copies. Without the filter, or through the `npm run test:database:*` scripts, the run **empties the main data**: run it that way only with the owner's approval.

New database files, on the worker copy only (each is also listed in its `test:database:*` script and in `DATABASE_TEST_FILES` in `scripts/db/shuffled-tests.ts`; the speed file has its own commands below). Expected: 83 tests, all passing (as of 2026-11-28, after Step 25: 19 in `swaps-races.test.ts`, 64 in the other five). The tests need the migration `20261075_swap_pick_race_fixes.sql`; the first run applies it to the worker copy by itself. The free-running weekend pick case depends on timing, so run `swaps-races.test.ts` more than once after a change to the lock order.

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' tests/database/swaps-propose-answer.test.ts tests/database/swaps-admin.test.ts tests/database/swaps-rota.test.ts tests/database/swaps-picks.test.ts tests/database/swaps-races.test.ts tests/database/swaps-for-later-units.test.ts
```

Other database files that call the functions changed by Step 25, on the worker copy only (the name filter was checked for each of these files on 2026-11-28). Expected: 238 tests in the first command, 213 in the second, 141 in the third and 43 in the fourth, all passing:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' tests/database/weekend-picks.test.ts tests/database/weekend-picks-races.test.ts tests/database/rota-plan.test.ts tests/database/rota-standing.test.ts tests/database/rota-checks.test.ts tests/database/rota-contracts.test.ts tests/database/rota-four-plan.test.ts tests/database/rota-draft-grid.test.ts tests/database/rota-calendar.test.ts
```

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' tests/database/coordination-functions.test.ts tests/database/coordination-schema.test.ts tests/database/community-duties.test.ts tests/database/community-roles.test.ts tests/database/data-adapters.test.ts tests/database/directory-timing.test.ts tests/database/lifecycle.test.ts tests/database/kernel-race.test.ts tests/database/kernel-family.test.ts tests/database/kernel-signup.test.ts tests/database/identity-catalogue.test.ts tests/database/notifications-handoff.test.ts tests/database/notifications-locks.test.ts
```

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' tests/database/removal-commands.test.ts tests/database/removal-duties.test.ts tests/database/removal-lifecycle.test.ts tests/database/removal-races.test.ts tests/database/removal-same-moment.test.ts tests/database/removal-texts.test.ts tests/database/removal-reads.test.ts
```

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' tests/database/notices-run.test.ts tests/database/notices-send.test.ts tests/database/notifications-schema.test.ts tests/database/notifications-functions.test.ts
```

The earlier coordination, role and rota-function tests and the catalogue test, which this unit changed, are in the first two of the four commands above. Run without the name filter, they empty the main data.

Data port, notification use cases and access policy (Node test files under `src/`):

```bash
node --experimental-strip-types --test src/data/notification-use-cases.test.ts src/data/parent-port.test.ts src/data/admin-port.test.ts src/access/request-actions.test.ts
```

Facade, mapping and screen tests (Vitest, scoped to the new and changed files):

```bash
npx vitest run tests/unit/navigation-access.test.ts
```

Critical browser flow for swaps (all three browsers):

```bash
npx playwright test tests/browser/swaps.spec.ts
```

Speed checks only, on a separate worker copy (leaves the main data alone). Prepare the copy first; this empties that copy:

```bash
npm run db:worker -- worker_1
```

Database timings (expected: 12 tests, 9 on the large seed in `worker_1` and the 3 older checks in `worker_3`; the `public` suite is filtered out):

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_(1|3)' tests/database/swaps-timing.test.ts
```

Never run `swaps-timing.test.ts` without a name filter unless the owner has approved emptying the main data.

Page timings (opt-in; skipped in ordinary runs; needs a current production build made with the local settings from Setup loaded; works in the worker copy of the browser project, `worker_1` for Chromium, and empties it):

```bash
SWAP_TIMING=1 npx playwright test --config playwright.config.ts --project=chromium tests/browser/swaps-timing.spec.ts
```

The large-seed checks move the seeded school year in their own copy so that it is running on any day (`tests/database/swaps-timing-year.ts`). To check that they do not need the real year to be running, add `SWAP_TIMING_YEAR_ENDED=1` before either command: the copy is first put into the state the seed leaves after its year has ended (for the database timings use `--test-name-pattern='in worker_1'`, 9 tests).

Every measured read, command and page load must be under 2000 ms, and each timed run of the daily check under 5000 ms. A test run that reports zero tests does not count as a pass.

## Coverage Targets

Application code keeps 80% line, branch and function coverage (the existing thresholds; never lowered). The new database rules are covered by the fixed list per rule (allowed, refused, out of reach, outdated screen, repeated click, two people at once); a cell that does not apply says "nem értelmezhető" with its reason. Timing targets are those of `nfr-design/performance-design.md` (NFR9.1 to NFR9.3) on the large seed: reads, commands and pages are measured 5 times after one warm-up (every run under the limit, median and worst reported); the daily check is timed once and then a second time, with no warm-up.

## Mocking and Stubbing

Database tests run against the real local stack as real roles and signed-in accounts; nothing is mocked. The audit rollback tests add a temporary failing trigger inside the test and remove it afterwards. Facade and screen tests use the existing in-memory ports. Emails go to the local test mailbox. Race tests repeat each two-at-once case 20 times inside the file. Where an order must be certain, a third connection holds a row until the calls are waiting for a lock; three extra weekend pick tests force one overlap each and run once.

## Test Data

Invented families, parents and duties only. Every phone number or email address used in a test is added to `scripts/verification/privacy-allowlist.json`. Timing tests use the `db:seed:large` set with a published year of rotas, invented event and manual duties and 200 past requests, which are all cancellations in their ended statuses; the page spec adds 200 invented ended swaps to its own copy. No real workbook or person is used.
