# Test Results: app-side sign-in lockout

Run on 2026-12-09, git base `7646f32` plus the uncommitted change.

## Build

`npm run verify:local` passed: format, lint, style lint, type check, tests with coverage, production build, start smoke, browser flows, dependency scan, secret and privacy scans. Final line: `LOCAL_VERIFICATION_PASS`.

Four earlier runs failed on stale tests or setup and were fixed, with no target weakened:
1. A CI-config test still listed the renamed hook test file; it now lists `identity-password-rule`.
2. The production-inventory test counted 437 source files; it now counts 438 (new `lockout.ts`).
3. A directory-screen test fake answered the lockout reserve step with the wrong shape; it now returns an attempt id.
4. One run used the wrong public address (port 3100 instead of 3000) and failed the identity config test; the rerun with the right address passed.

## Scoped results

| Command | Total | Passed | Failed |
|---|---|---|---|
| App tests (`src/identity` lockout, sign-in, account-changes, reset, admin-client, events) | 74 | 74 | 0 |
| Database tests on `worker_3` (lockout, catalogue, housekeeping, server) | 71 | 71 | 0 |
| Server actions and directory screens (vitest) | 60 | 60 | 0 |
| Whole vitest suite with coverage | 2859 | 2859 | 0 |

## Coverage

Statements 90.99%, branches 87.34%, functions 93.36%, lines 92.36% (thresholds 80/80/80 met).

## Failures

None open.

## Target verification

All applicable targets are `Met`; the CI-before-merge obligation is `N/A` because the plan runs no CI Pipeline. See the matrix in `build-and-test-summary.md`.
