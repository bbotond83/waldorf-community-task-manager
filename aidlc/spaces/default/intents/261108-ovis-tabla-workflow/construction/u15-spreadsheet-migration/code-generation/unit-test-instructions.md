# Unit Test Instructions: u15-spreadsheet-migration

Contains no names or contact details.

## Framework and Setup

- Script tests: Node 24's test runner (`node:test`), colocated in `scripts/spreadsheet-load/`. The coverage run also executes them through Vitest's `node:test` adapter, so use only what that adapter supports.
- Fixture guard, pin and scan tests: Vitest (`tests/unit/`) and the existing script tests in `scripts/verification/`.
- Database tests: Node's test runner against the real local stack, one file at a time. Start and migrate it first with `npm run db:start` and `npm run db:migrate`, with the local settings loaded from `.env.database.local`.
- No new runner or configuration is needed.

## How to Run This Unit's Tests

Runner check before any new test exists (Step 2):

```bash
node --experimental-strip-types --test scripts/db/local-guard.test.ts
```

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/directory-records.test.ts
```

Keep the pattern: without it this suite empties `public` (see "Database tests" below).

Script tests:

```bash
node --experimental-strip-types --test "scripts/spreadsheet-load/*.test.ts"
```

Delivery and scan tests:

```bash
npx vitest run --config vitest.config.ts tests/unit/spreadsheet-fixtures.test.ts tests/unit/dependency-pins.test.ts
```

```bash
node --experimental-strip-types --test scripts/verification/scan-artifacts.test.ts
```

### Database tests

**Warning: setting up these suites empties the database copy they use. An unfiltered file also sets up the `public` copy, which holds your local app data.**

By default, run them on one separate worker copy only, by adding `--test-name-pattern="in worker_3"`. Add the same pattern to the database command under "Runner check" above and to the existing-tests command below. Leave the pattern out only when the owner has agreed to lose the local `public` data, as in the full `npm run verify:local`.

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/migration-load-family.test.ts tests/database/migration-load-todo.test.ts tests/database/migration-find-parent-run.test.ts tests/database/migration-load-book.test.ts tests/database/migration-library-ownerless.test.ts tests/database/migration-run.test.ts tests/database/migration-load-timing.test.ts
```

Unfiltered form (empties `public` too):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/migration-load-family.test.ts tests/database/migration-load-todo.test.ts tests/database/migration-find-parent-run.test.ts tests/database/migration-load-book.test.ts tests/database/migration-library-ownerless.test.ts tests/database/migration-run.test.ts tests/database/migration-load-timing.test.ts
```

Existing tests this Unit changes or relies on. All five files group their tests by copy, so each supports the filter and, with it, leaves `public` alone. The filter also leaves out one test in `directory-records.test.ts` ("the directory structure change over existing rows"), which uses a throwaway copy of its own and so matches no worker name. Without the filter, these files empty `public`.

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/identity-catalogue.test.ts tests/database/directory-records.test.ts tests/database/todo-migration.test.ts tests/database/todo-for-later-units.test.ts tests/database/library-for-later-units.test.ts
```

```bash
node --experimental-strip-types --test src/data/notification-use-cases.test.ts
```

## Coverage Targets

- At least 80% line, branch and function coverage for production source, checked by `npm run test:coverage` in Build and Test. The figure does not see SQL.
- Every new or changed database function has the fixed list: allowed, refused, out of reach, repeated call, two at once. "Outdated screen" is not applicable to service-only functions.
- Standard strategy: 5 to 8 tests per component, more where a requirement lists more cases.

## Mocking and Stubbing

- The Runner takes the file system, readers, database client and output writer as parameters; script tests pass fakes.
- The Planner is pure and needs no fake.
- The lost-connection test and every database rule use the real database, never a fake client.

## Test Data

- Only invented data. Committed fixtures live in `tests/fixtures/fictitious/` and nowhere else.
- Broken phone cells and the timed run's workbook are generated in tests, in a temporary folder.
- Every invented phone number and e-mail address goes in `scripts/verification/privacy-allowlist.json`; e-mail addresses use reserved example domains.
- No test reads a path outside the repository except files it created in a temporary folder.
