# Integration Test Instructions

The test strategy is Minimal, so no new integration test set is added. This file says how the changed database and browser tests are checked (see `code-generation-plan` and `unit-test-instructions`; results so far are in `code-summary`).

## Database Tests

- On spare copies, without wiping app data: the commands in `../code-generation/unit-test-instructions.md`.
- As if on a later date: `npm run test:database:moved-clock -- <YYYY-MM-DD> --wipe-app-data` for all `test:database:*` lists, with 2027-07-06 and 2027-10-05. Each run empties the local app data: ask the owner first. Reset and reseed afterwards, as the README says.
- Expected: every test passes and the command reports the pretend clock removed.

## Browser Tests

`npm run verify:local` runs the browser specs in Chromium, Firefox and mobile Chrome. The screenshot specs are opt-in; their command is in `unit-test-instructions.md`.
