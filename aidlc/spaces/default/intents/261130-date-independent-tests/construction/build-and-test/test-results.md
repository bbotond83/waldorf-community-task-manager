# Test Results

Inputs: `code-generation-plan`, `unit-test-instructions` and `code-summary` in `../code-generation/`.

## Build Status

**Success.** `npm run verify:local` passed on 2026-12-01 (run 3, exit 0): `LOCAL_VERIFICATION_PASS sha=64187013ab3a1f7e7e8fe60badbe0ff5b1415ebe manifest=waldorf-scenarios-v1`. The tested files were uncommitted changes on top of that commit. The database was stopped afterwards.

## Full Check Runs (real date, each with owner approval)

| Run | Result | Cause |
|---|---|---|
| 1 (2026-11-30) | failed at `database-identity`: 357 of 358 | Setup error in this stage: `APP_PUBLIC_URL` used port 3100; `supabase/config.toml` and CI use 3000. Fixed in the command and `build-instructions.md` (in-stage fix 1). |
| 2 (2026-12-01) | failed at `security` | Critical GHSA-ghv9-86vm-4v8m in `cross-spawn` 7.0.6 (development dependency of `eslint`; Windows only; advisory published 2026-12-01T02:58Z; first patched 7.1.0). |
| 3 (2026-12-01) | **passed** | After the owner approved updating `cross-spawn` to 7.1.2 in `package-lock.json` (in-stage fix 2). |

## Run 3 Results

All failed counts are 0. Counts are per step log; some tests run in more than one step, so they are not added up.

| Step | Passed | Skipped |
|---|---|---|
| Application tests (`coverage`, Vitest) | 2630 (201 files) | 0 |
| `coverage` log, Node tests | 789 | 0 |
| `tests` | 1231 | 0 |
| `database-stack` / `roles` / `notifications` | 131 / 9 / 199 | 0 |
| `database-identity` / `directory` / `seed` | 358 / 2991 / 61 | 0 |
| `database-shuffled` | 3740 | 0 |
| `bundle` | 5 | 0 |
| `browser` (Chromium, Firefox, mobile Chrome) | 840 | 102 |

Build, start smoke, type check, format, lint and style check passed. Evidence check: 31 pass, 0 fail, 6 outstanding. Privacy scan passed.

Coverage: statements 93.02%, branches 88.15%, functions 94.58%, lines 94.54%.

Security: privacy, secrets, SAST and no-deploy scans passed. The audit lists 7 moderate findings (`minimatch` and its dependents); they do not block.

## Date-Shifted Runs

Run in Code Generation (recorded in `code-summary`): 3749 of 3749 passed, 142 files, on 2027-07-06 and on 2027-10-05, repeated after the review fixes. They were not repeated after the `cross-spawn` lockfile update.

## Not Run or Outstanding

- The browser timing specs `swaps-timing`, `animal-care-timing` and `recurring-page-timing` were skipped: each runs only when its timing setting is on. The other skips were not each reviewed.
- Outstanding provisioned checks: `SAFARI-DESKTOP-SMOKE`, `SAFARI-MOBILE-SMOKE`, `TARGET-SUPABASE-AUTH-RLS`, `TARGET-SUPABASE-PERSISTENCE`, `TARGET-SCHEDULER-PROVIDER`, `TARGET-VERCEL-PREVIEW-STAGING`.

## Target Verification Matrix

The finalized matrix is in `build-and-test-summary.md`: 13 targets `Met`, 1 `N/A` (CI obligation: the plan runs no CI Pipeline), none `Not Met` or `Unverified`.

## Failure Handling

Runs 1 and 2 were resolved in this stage with the two in-stage fixes above. No loop-back.
