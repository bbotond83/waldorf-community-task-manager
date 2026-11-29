# Integration Test Instructions

The per-Unit `unit-test-instructions` and `code-summary` files name each Unit's own tests; each `code-generation-plan` holds its Testing Contract. The full check runs them all together.

## What crosses Unit boundaries

- Database rules on the real local stack, as real roles and accounts: `tests/database/`, grouped in the `test:database:*` scripts. This covers the shared kernel, notices, removal across every kind of record, and the spreadsheet load.
- A shuffled run of the database files (`npm run test:database:shuffled`) finds order dependencies.
- Screen-to-database flows: `npm run test:browser`.

## How to run

All of them run in `npm run verify:local` (see `build-instructions.md`). For one Unit, use the commands in its `unit-test-instructions`, on a separate worker copy where the file allows it (`--test-name-pattern="in worker_3"`). An unfiltered database file can empty `public`.

## Test data

Invented data only. The spreadsheet load uses `tests/fixtures/fictitious/`. The trial run on the anonymised workbook is the owner's manual step and is not part of any automatic run.
