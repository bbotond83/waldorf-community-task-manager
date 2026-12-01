# Security Test Instructions

No app code changes. The new local tool changes the database clock, so NFR3 applies: it must work only on the local test database and leave nothing behind.

## Checks

- The privacy, secret, static security (SAST), dependency and no-deploy scans run in `npm run verify:local`. High and critical findings block.
- The tool's safeguards (consent flag for wiping app data, one run at a time, cleanup, clock re-check): `node --experimental-strip-types --test scripts/db/moved-clock.test.ts`.

## Evidence and Limits

The real-database checks of the safeguards are in `code-summary`, including what was only unit tested. The wider test plan is in `code-generation-plan` and `unit-test-instructions`. Test accounts and data are invented.
