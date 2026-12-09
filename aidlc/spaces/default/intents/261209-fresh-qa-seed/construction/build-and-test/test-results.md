# Test Results: Fresh QA stack seed

**Collaborator:** aidlc-quality-agent

## Build status

Success. `npm run typecheck`, `npm run lint` and `npm run format:check` ran on the working tree with no findings. The production build ran inside `npm run verify:local`, which ended `LOCAL_VERIFICATION_PASS` (sha `9396435`, working tree with this change).

## Test results

| Run | Total | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Vitest with coverage (delivery) | 2,847 | 2,847 | 0 | 0 |
| QA helper tests (`qa:test`, includes the 6 new) | 33 | 33 | 0 | 0 |
| `verify:local` browser, 3 projects | 981 | 867 | 0 | 114 |
| `qa:browser`, full independent suite, clean QA stack, one run | 468 | 468 | 0 | 0 |

Per browser in the independent run: qa-chromium 156, qa-firefox 156, qa-mobile-chrome 156, all passed (14.5 min). Log: `.qa/full-retest-fresh.log`.

Coverage (Vitest, Istanbul): lines 92.35, branches 87.30, functions 93.38, statements 90.99; the 80/80/80 floor holds.

`verify:local` evidence: 31 pass, 0 fail, 6 outstanding provisioned-target checks that need real integrations. Privacy scan passed on 2,203 files.

## Clean-stack run

Stack stopped, runtime archived to `.qa/archive/runtime-ce966c7-run2`, volume `supabase_db_waldorf-independent-qa` removed, then `npm run qa:prepare`: large set seeded in about 1 s (target 120 s); `Seed check passed: 30 active families, a future published week`.

## Failures seen on the way (resolved)

- `verify:local` attempt 1: `tests/coverage/production-inventory.test.ts` expected 435 source files, found 437 (the two new QA modules). Fixed the count and comment in the same change.
- `verify:local` attempt 2: `identity-config` test failed because I exported `APP_PUBLIC_URL` with port 3100 instead of 3000. A setting of mine, not a code defect; attempt 3 passed.

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| T1 clean stack has the data | FR1.1, FR1.3 | 20+ active families, future published week | 30 families, week found | `qa:prepare` output | build-and-test | Met |
| T2 seed and actors agree | FR1.2 | one size for seed and actor list | one constant; 3 unit tests | `qa:test` | build-and-test | Met |
| T3 clear failure after the plan year | FR1.4 | message names the date window | unit test passes | `seed-check.test.ts` | build-and-test | Met |
| T4 no spec depends on the draft plan | FR2.1 | none found | none; 468 of 468 pass | code-summary.md, `qa:browser` | build-and-test | Met |
| T5 verify:local | FR3.1 | green | `LOCAL_VERIFICATION_PASS` | `.qa/verify-fresh-seed.log` | build-and-test | Met |
| T6 clean-stack full run | FR3.2 | all browsers pass, one run | 468 of 468, 156 each | `.qa/full-retest-fresh.log` | build-and-test | Met |
| T7 seed time | NFR1 | at most 120 s | about 1 s | `qa:prepare` output | build-and-test | Met |
| T8 quality gates | NFR2 | typecheck, ESLint, Prettier, 80/80/80 | green; 92.35 / 87.30 / 93.38 | command output | build-and-test | Met |
| T9 privacy | NFR3 | no real data | scan pass, 2,203 files | `verify:local` | build-and-test | Met |
| T10 no product change | NFR4 | none | none under `app/`, `src/`, `supabase/` | git diff, reviewer | build-and-test | Met |
| T11 test isolation | NFR5 | no date or leftover-data dependence in new tests | fake clients, own numbers | unit tests | build-and-test | Met |
| T12 CI before merge | contract obligation | n/a | the plan runs no CI Pipeline | stage plan | n/a | N/A |
