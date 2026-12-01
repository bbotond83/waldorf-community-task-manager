# Test Results

Sources: `code-generation-plan.md`, `unit-test-instructions.md`, `code-summary.md`. Run on 2026-12-01.

## Build and checks

`npm run verify:local`: **passed** (exit 0), `LOCAL_VERIFICATION_PASS`, base commit `7a55e5dd28bae579cb83196bb20e0f812e1ca4ad` plus the uncommitted changes. Its steps cover format, lint, CSS lint, type check, unit and screen tests, database suites (including shuffled), coverage, security scans and dependency audit, production build, bundle check, start smoke and browser tests.

## Results

- Browser: 840 passed, 102 skipped, no failures reported (27.2 minutes). The skipped lines seen in the retained output are screenshot and timing specs; the full skip list was not reviewed.
- Acceptance evidence: 31 pass, 0 fail, 6 outstanding.
- Privacy scan: passed (1728 files).
- `npm audit`, run again afterwards: 0 vulnerabilities.
- Only the last 300 output lines were kept, so per-suite counts of the earlier steps are not recorded. The unit-test instruction commands run inside the full check's test steps and were run separately during Code Generation (see `code-summary.md`).

## Coverage

Lines 94.8%, statements 93.25%, branches 88.29%, functions 94.76% (`coverage/coverage-summary.json`).

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| T-COV | team Testing Posture | line, branch and function coverage at least 80% each | 94.8 / 88.29 / 94.76 | `coverage/coverage-summary.json` | build-and-test | Met |
| T-SUITE | Testing Contract (bugfix floor) | targeted regressions and existing suite pass | passed | full check exit 0 | build-and-test | Met |
| T-VERIFY | NFR4 | `npm run verify:local` passes | passed | `LOCAL_VERIFICATION_PASS` | build-and-test | Met |
| T-AUDIT | FR4.3 | 0 findings, or each accepted by the owner | 0 | `npm audit` | build-and-test | Met |
| T-PINS | FR4.2 | pinned versions unchanged, pin test passes | unchanged, passed | `package.json` unchanged; full check | build-and-test | Met |
| T-A11Y | team rule | no serious or critical accessibility violations in the critical flow | browser tests passed | full check browser step | build-and-test | Met |

## Outstanding evidence (outside these fixes)

Six checks need Safari by hand or a hosted target that does not exist yet (`verification/reports/outstanding-targets.md`). They were not run.

## Side effects

The check erased and migrated the local `public` data (approved by the owner) and rewrote three files under `verification/reports/`.
