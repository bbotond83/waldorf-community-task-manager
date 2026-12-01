# Test Instructions: Ovis tábla quick fixes

## Setup

The existing runners are used as they are: Node's test runner for `src/` and `tests/database/`, Vitest (`vitest.config.ts`) for `tests/integration/` and `tests/unit/`. The database tests need the local database stack (`npm run db:start`). Run the commands below before the first change to confirm they work.

## Database tests (worker copy only)

Always keep `--test-name-pattern='in worker_3'`: without it the same files also run on, and empty, the main `public` data.

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern='in worker_3' tests/database/weekend-picks.test.ts tests/database/weekend-picks-races.test.ts tests/database/rota-contracts.test.ts tests/database/data-adapters.test.ts tests/database/identity-catalogue.test.ts
```

Never run `npm run db:migrate` or the `test:database:*` scripts in this step.

If `20261078_weekend_pick_assign_family.sql` has been edited since the `worker_3` copy took it, rebuild that copy first with `npm run db:worker -- worker_3 --reset`. It drops and recreates only `worker_3`.

## Data and middle-layer tests

```bash
node --experimental-strip-types --test src/data/rota.test.ts src/application/rota-facade.test.ts src/data/notification-use-cases.test.ts
```

## Screen and dependency-pin tests

```bash
npx vitest run --config vitest.config.ts tests/integration/rota-weekend.test.tsx tests/integration/checklist-screens.test.tsx tests/integration/event-screens.test.tsx tests/integration/admin-extended-actions.test.ts tests/unit/dependency-pins.test.ts tests/unit/eslint-glob-compatibility.test.ts
```

## Dependency checks (after Step 11)

`npm audit`, `npm run lint`, and the project's format and type checks. Pass: 0 findings, or each remaining one listed with its reason for the owner to accept.

## Coverage

No new coverage floor for this bugfix. The existing 80/80/80 thresholds stay and are checked by `npm run verify:local` in Build and Test. Every fix has a regression test.

## Test data and stubs

Reuse `weekend-picks-support.ts` (weeks relative to today, invented families). No fixed calendar dates. Screen tests stub the server actions as the existing tests do. Any new test e-mail address or phone number goes into `scripts/verification/privacy-allowlist.json`.
