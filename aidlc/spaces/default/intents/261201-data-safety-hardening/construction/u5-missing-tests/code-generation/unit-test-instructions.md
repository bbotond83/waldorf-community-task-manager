# Unit Test Instructions: U5 Missing two-at-once and clock-change tests

U5 adds tests only, so the tests are the product of this unit. Database tests run with `node --test` against the local database stack, on the `worker_3` copy only (never the main data).

## Setup

Local stack running; `source .env.database.local`; `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`; stop leftover `next-server` processes before any full check.

## Commands (this unit only)

Replace nothing: run each file by exact path with the worker filter.

```bash
node --test --test-name-pattern="worker_3" tests/database/checklist-event-races.test.ts
node --test --test-name-pattern="worker_3" tests/database/weekend-pick-first-races.test.ts
node --test --test-name-pattern="worker_3" tests/database/checklist-clock-change.test.ts
node --test --test-name-pattern="worker_3" tests/database/animal-care-clock-change.test.ts
```

Baseline files re-run in Step 1 (same pattern): `checklist-claims-races`, `checklist-claims`, `weekend-picks-races`, `swaps-races`, `swaps-picks`, `animal-slot-races`, `animal-sign-up-give-up`, `checklist-timing`. The exact option set matches the `test:database:*` scripts in `package.json`; Step 1 records the final commands here.

Moved clock (Step 8): `npm run test:database:moved-clock -- <pretend date> --name-pattern "in worker_3" <the four files>`; needs the libfaketime package (`~/.cache/waldorf-moved-clock/` or `MOVED_CLOCK_LIBFAKETIME_DEB`).

## Coverage and volume

About 60 tests, standard strategy. The 80% line, branch and function floor counts TypeScript only and must not drop; U5 adds no production TypeScript.

## Mocking and data

No mocks: tests use the real local database and real roles. Data is invented and built per case with the existing support helpers; dates come from `relative-dates.ts` and the moment is passed explicitly where a function takes `now`. Test addresses and numbers go into `scripts/verification/privacy-allowlist.json`.

## Forced overlap

Hold the named lock with `callAndHold`, confirm the other call waits with `waitUntilBlocked`, release, then assert; run each case in both orders. Never send two calls at once and leave the order to chance.
