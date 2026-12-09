# Unit Test Instructions: QA retest findings

Strategy: minimal, scope bugfix, methodology test-after. About 6-10 new tests, each at the narrowest level that reproduces the defect.

## Runner

Existing runners are used: `node --test` for `scripts/` tests, Playwright for the independent browser suite. No new framework or dependency. Run with the local settings loaded and `export PATH` set before any `&&` chain.

## Commands (scoped to this work only)

Mail delivery helper and queue retirement:

```bash
node --experimental-strip-types --test scripts/qa/deliver-until.test.ts scripts/qa/retire-queued-mail.test.ts
```

Schedule paging regression (3,000 synthetic entries, dates set in the test):

```bash
npx vitest run tests/integration/teacher-schedule-paging.test.tsx
```

Existing suites that must stay green (full gate, run once at the end): `npm run verify:local`, then `npm run qa:browser` on a fresh QA stack. These are the whole-suite proof, not per-step commands.

## Coverage

The 80/80/80 floor in `vitest.config.ts` stays. It counts TypeScript under `app/`, `src/` and `scripts/`, so the QA reset and any page change are covered; SQL is not. No threshold is lowered.

## Mocking and test data

- Delivery helper (`deliver-until`): pass fake "deliver one pass" and "count sent" actions; use a fake clock for the 20 s limit. No real mail, no database.
- Queue retirement: a fake database client records the statements; the real-database proof is the live QA stack run (`qa:prepare` / `qa:reset`).
- Schedule regression: the test seeds its own entries at or above the measured count, with dates it sets up itself (nothing depends on today).
- Every phone number or e-mail address used goes into `scripts/verification/privacy-allowlist.json`. No real names or contacts.

## Before running

Stop leftover servers (`pkill -f next-server`), and set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` before the full check.
