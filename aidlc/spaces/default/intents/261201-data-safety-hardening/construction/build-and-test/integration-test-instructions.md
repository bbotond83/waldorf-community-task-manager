# Integration Test Instructions

Standard strategy: key boundary tests across units.

- Application and screens: `npx vitest run --config vitest.config.ts` (integration tests in `tests/integration/`, coverage tests in `tests/coverage/`). Coverage: `--coverage`, thresholds 80/80/80.
- Database boundary (real roles, real stack), worker copy only: `npm run test:database:directory -- --test-name-pattern="in worker_3"` with `.env.database.local` loaded and TMPDIR set. Never run unfiltered files on the public schema without the owner's approval.
- Moved clock: `npm run test:database:moved-clock -- <future date> --name-pattern "in worker_3" <files>`.
- Test data: invented families and `worker_3.` addresses, listed in `scripts/verification/privacy-allowlist.json`; no real names or contacts.
