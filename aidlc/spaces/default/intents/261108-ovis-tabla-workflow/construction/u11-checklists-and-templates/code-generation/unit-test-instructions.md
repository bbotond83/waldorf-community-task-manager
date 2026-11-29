# Unit Test Instructions: u11-checklists-and-templates

Standard test strategy: five to eight tests per component, with integration tests at the key boundaries. Security tests are required by NFR3, NFR1 and NFR10, concurrency tests by NFR5, and timing tests by NFR9. Contains no names or contact details.

## Warning: Your Main Local Data

Some commands below can **erase the main (`public`) local data**: preparing `public` for a test applies pending migrations, empties the data tables and deletes the test accounts. `npm run db:migrate` also changes the main data. Get the owner's approval to wipe it before running `db:migrate` or any unfiltered database command in this file.

Only these database commands are known to leave the main data alone:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' --test-skip-pattern='in public' tests/database/checklist-templates.test.ts tests/database/data-adapters.test.ts tests/database/identity-catalogue.test.ts
```

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/checklist-timing.test.ts
```

`migrations.test.ts` was run only with a filter that selected its worker-copy tests; it also has tests that change `public`. Treat every other database file as able to erase the main data until it has been checked.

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

New database files (**can erase the main data**; owner approval needed):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/checklist-templates.test.ts tests/database/checklist-starting-templates.test.ts tests/database/checklist-copy-read.test.ts tests/database/checklist-edit.test.ts tests/database/task-event-link-retired.test.ts tests/database/checklist-claims.test.ts tests/database/checklist-claims-races.test.ts tests/database/checklist-checks.test.ts tests/database/checklist-for-later-units.test.ts tests/database/checklist-removal.test.ts tests/database/checklist-migration.test.ts
```

Changed existing database tests (the catalogue test and the tests that touch the task form's event link or the event notices; **can erase the main data**, owner approval needed):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-catalogue.test.ts tests/database/coordination-schema.test.ts tests/database/coordination-functions.test.ts tests/database/events-core.test.ts tests/database/events-signups.test.ts tests/database/events-removal.test.ts tests/database/data-adapters.test.ts
```

Seed, data adapter and access policy (Node test files under `src/` and `scripts/`):

```bash
node --experimental-strip-types --test src/data/notification-use-cases.test.ts src/access/role-policy.test.ts src/access/access-matrix.test.ts scripts/db/seed/data.test.ts scripts/db/seed/commands.test.ts
```

Facade and screen tests (Vitest, scoped to the changed files):

```bash
npx vitest run src/application/contracts.test.ts src/application/facades.test.ts src/application/authorization.test.ts
```

Critical browser flow for checklists (all three browsers):

```bash
npx playwright test tests/browser/checklists.spec.ts
```

## Speed Checks (Loop-back 1 Repair)

The repair builds and runs these tests and the group template list tests below. Both speed tests load the 30-family set into their own worker copy and leave the main (`public`) data alone. The local stack must be running, with the settings loaded.

Database commands (copy and save under 2 seconds; take, give up and done under 1 second):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/checklist-timing.test.ts
```

Pages (each under 2 seconds), after stopping leftover app servers and making a fresh production build:

```bash
CHECKLIST_TIMING=1 npx playwright test --config playwright.config.ts --project=chromium --workers=1 tests/browser/checklists-timing.spec.ts
```

The full check skips the page speed test; Build and Test adds `CHECKLIST_TIMING=1` and this file to its opt-in page timing command.

## Group Template List Fix (Step 21)

Database tests. Run as written, this command **can erase the main data**; for worker copies only, use the filtered command in the warning at the top:

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/checklist-templates.test.ts tests/database/data-adapters.test.ts tests/database/identity-catalogue.test.ts tests/database/migrations.test.ts
```

Check before running that each file works only on a worker copy or test schema; stop and report if one would touch the main (`public`) data.

Browser check of the group templates page and tab, in all three browsers, after a fresh production build:

```bash
npx playwright test tests/browser/checklists.spec.ts
```

## Coverage Targets

Application code keeps 80% line, branch and function coverage (the existing thresholds; never lowered). The new database rules are covered by the fixed list per rule (allowed, refused, out of reach, outdated screen, repeated click, two people at once); a cell that does not apply says "nem értelmezhető" with its reason, for example two people at once on a read.

## Mocking and Stubbing

Database tests run against the real local stack as real roles and signed-in accounts; nothing is mocked. Facade and screen tests use the existing in-memory ports. Emails go to the local test mailbox.

## Test Data

Invented families, parents, templates and events only. Every phone number or email address used in a test is added to `scripts/verification/privacy-allowlist.json`. Timing tests use the `db:seed:large` set of 30 families with a school year of events, plus the big-cleaning event with a mostly taken checklist added by this Unit. No real workbook or person is used.
