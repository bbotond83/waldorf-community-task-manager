# Unit Test Instructions: U1 Removal races and lock order

## Framework and setup

- Database tests: Node's built-in test runner (`node --experimental-strip-types --test --test-concurrency=1`) against the real local database stack, acting as the real database roles and signed-in accounts. Files live in `tests/database/`.
- TypeScript unit tests: the same Node runner on `src/**/*.test.ts` (`test:domain`). Vitest (`test:delivery`) is only for the delivery scripts and is not used by this unit.
- Prerequisites before any run: the local database stack is up; `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` is set; no leftover app server (`pkill -f next-server`).
- Run database tests only on separate worker copies, never on the main (public) data, unless the owner approves wiping it (project rule). Every test uses the shared date helpers; none depends on today's date (NFR4).

## Worker-copy runs (recorded in Step 1)

The existing and new database test files loop over `DIRECTORY_SCHEMAS` (`worker_3` and `public`). To keep every run off the main (`public`) data, add `--test-name-pattern="worker_3"` to each command below; the describe names carry the schema name, so only the `worker_3` copy runs. Before the baseline run: `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, `set -a; source .env.database.local; set +a`, `pkill -f next-server`. Checked: the `public` row counts were identical before and after the baseline run.

Baseline of the ten files below on `worker_3` before any change: 156 tests, 156 pass, 0 fail (about 53 seconds).

## Commands (all scoped to this unit)

Runner readiness (Step 1, baseline before any change):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/removal-races.test.ts tests/database/removal-same-moment.test.ts tests/database/removal-commands.test.ts tests/database/removal-reads.test.ts tests/database/swaps-races.test.ts tests/database/swaps-timing.test.ts tests/database/library-races.test.ts tests/database/events-signups-races.test.ts tests/database/todo-races.test.ts tests/database/checklist-claims-races.test.ts
```

New unit files:

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/removal-named-locks.test.ts tests/database/removal-complete-sets.test.ts tests/database/removal-lock-order.test.ts
```

Extended catalogue and notification checks:

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/identity-catalogue.test.ts
node --experimental-strip-types --test src/data/notification-use-cases.test.ts
```

Retry mapping:

```bash
node --experimental-strip-types --test src/runtime/database/client.test.ts
```

Each new file is also added by hand to the `test:database:directory` script and to `scripts/db/shuffled-tests.ts`; after editing, check every listed path exists.

## What the tests cover (standard strategy)

| File | Covers | Approx. tests |
|---|---|---|
| `removal-named-locks.test.ts` | FR1.1 to FR1.5, FR1.7: each named command against removal of the named person, both orders and afterwards; fixed list per rule (allowed, refused, out of reach, outdated screen, repeated click, two at once); 51-claimant pull; three-input entry without ambiguity; parent-never-changes-family guard | about 20 |
| `removal-complete-sets.test.ts` | FR1.6, FR2.2: record written between choosing and locking; unstable set after five tries; swap expiry run; removal replay | about 8 |
| `removal-lock-order.test.ts` | FR2.1, FR2.3, FR2.4: forced two-connection tests (written first against the current code to prove `40P01`, then green); lock order; removal timing with 20 open requests under 2 seconds | about 10 |
| `client.test.ts` (extended) | `55P03` is retryable; unrelated code is not | 2 |

## Forced overlap (NFR2)

A test counts only when overlap is forced: a third connection holds one row so the command stops between two of its own locks (the style of `swaps-races.test.ts` 355-420), or each order is run on purpose. Sending two actions at once and leaving the order to chance does not count.

## Expected results

Written before the tests, in the functional spec's "Expected results stated before writing the tests" table. Where a result observed on the current code differs from that table, or a rule is unclear, ask the owner before changing code.

## Coverage and quality targets

- 80% line, branch and function coverage on `src/` code (`client.ts` change is covered by its unit tests); SQL is covered by the database tests above, not by the coverage figure.
- Removal timing under 2 seconds with the wider lock set; baseline of the 20-request fixture recorded first, stop above 1 second.
- Existing lock timing tests stay green; no target is relaxed to make a step pass.

## Mocking and test data

- No mocks for the database: tests use the real stack and worker copies.
- Test data uses invented people only. Any phone number or e-mail address used in a test is added to `scripts/verification/privacy-allowlist.json`.
- Update `tests/database/identity-catalogue.test.ts` (elevated-function list, policy-test list, scope-probe decisions) and `src/data/notification-use-cases.test.ts` for the new overload.
