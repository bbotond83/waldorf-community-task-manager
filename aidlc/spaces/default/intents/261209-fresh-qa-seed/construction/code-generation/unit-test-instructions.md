# Unit Test Instructions: Fresh QA stack seed

Strategy: minimal, scope bugfix, methodology test-after. About 6 new tests, each at the narrowest level that reproduces the defect.

## Runner

Existing runners are used: `node --test` for `scripts/` tests, Playwright for the independent browser suite. No new framework or dependency. Run with the local settings loaded and `export PATH` set before any `&&` chain. Step 1 of the plan records the exact script that lists the QA tests.

## Commands (scoped to this work only)

Seed size, actor-list drift and the fresh-stack data check:

```bash
node --experimental-strip-types --test scripts/qa/seed-plan.test.ts scripts/qa/seed-check.test.ts
```

Existing suites that must stay green (full gate, run once at the end): `npm run verify:local`, then `npm run qa:browser` on a fresh QA stack (stopped, runtime archived, volume `supabase_db_waldorf-independent-qa` removed, then `npm run qa:prepare`). These are the whole-suite proof, not per-step commands.

## Coverage

The 80/80/80 floor in `vitest.config.ts` stays. It counts TypeScript under `app/`, `src/` and `scripts/`, so the two new QA modules are covered; SQL is not. No threshold is lowered.

## Mocking and test data

- Seed size and actors (`seed-plan`): pure functions and a fake fixture that records the size it was asked for; no database.
- Data check (`seed-check`): a fake database client returns counts; cases for pass, too few families (names the count) and no future week (names the date window). The real-database proof is the live check that `qa:prepare` runs after seeding on the clean stack.
- The tests set up their own numbers; nothing depends on today's date or on data left by earlier runs.
- Every phone number or e-mail address used goes into `scripts/verification/privacy-allowlist.json`. No real names or contacts.

## Before running

Stop leftover servers (`pkill -f next-server`), and set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` before the full check.
