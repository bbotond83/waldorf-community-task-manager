# Unit Test Instructions: u10-events-and-signups

Standard test strategy: five to eight tests per component, with integration tests at the key boundaries. Security tests are required by NFR3, NFR1 and NFR10, concurrency tests by NFR5, and timing tests by NFR9. Contains no names or contact details.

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

New database files:

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/events-core.test.ts tests/database/events-notices-roles.test.ts tests/database/events-for-later-units.test.ts tests/database/events-signups.test.ts tests/database/events-signups-races.test.ts tests/database/events-removal.test.ts tests/database/events-list-signups.test.ts tests/database/events-migration.test.ts
```

Changed existing database tests (the catalogue tests and the tests that named the dropped event columns):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-catalogue.test.ts tests/database/coordination-schema.test.ts tests/database/coordination-functions.test.ts tests/database/schedule.test.ts tests/database/data-adapters.test.ts
```

Seed, data adapter and access policy (Node test files under `src/` and `scripts/`):

```bash
node --experimental-strip-types --test src/data/notification-use-cases.test.ts src/access/role-policy.test.ts src/access/access-matrix.test.ts scripts/db/seed/data.test.ts scripts/db/seed/commands.test.ts
```

Facade and screen tests (Vitest, scoped to the changed files):

```bash
npx vitest run src/application/contracts.test.ts src/application/facades.test.ts src/application/authorization.test.ts
```

Critical browser flow for events (all three browsers):

```bash
npx playwright test tests/browser/events.spec.ts
```

Speed check for saving and cancelling an event (loop-back 1), on a separate worker copy only, which leaves the main data alone. Prepare the copy first; this empties that copy:

```bash
npm run db:worker -- worker_1
```

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_1" tests/database/events-timing.test.ts
```

For the speed-check repair, run only on worker copies. The other commands in this section that name no worker copy can empty the main data; run them only with the owner's approval.

## Coverage Targets

Application code keeps 80% line, branch and function coverage (the existing thresholds; never lowered). The new database rules are covered by the fixed list per rule (allowed, refused, out of reach, outdated screen, repeated click, two people at once); a cell that does not apply says "nem értelmezhető" with its reason.

## Mocking and Stubbing

Database tests run against the real local stack as real roles and signed-in accounts; nothing is mocked. Facade and screen tests use the existing in-memory ports. Emails go to the local test mailbox.

## Test Data

Invented families, parents and events only. Every phone number or email address used in a test is added to `scripts/verification/privacy-allowlist.json`. Timing tests use the `db:seed:large` set of 30 families with a school year of events, each with sign-ups and offers. No real workbook or person is used.
