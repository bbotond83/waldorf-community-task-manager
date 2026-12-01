# Build and Test Summary

Sources: `code-generation-plan.md`, `unit-test-instructions.md`, `code-summary.md`.

## Status

Passed. `npm run verify:local` succeeded on 2026-12-01; details in `test-results.md`.

## Test types

Database, data and middle-layer, and screen tests from Code Generation; the full `npm run verify:local`.

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| T-COV | team Testing Posture | line, branch and function coverage at least 80% each | 94.8 / 88.29 / 94.76 | `coverage/coverage-summary.json` | build-and-test | Met |
| T-SUITE | Testing Contract (bugfix floor) | targeted regressions and existing suite pass | passed | full check exit 0 | build-and-test | Met |
| T-VERIFY | NFR4 | `npm run verify:local` passes | passed | `LOCAL_VERIFICATION_PASS` | build-and-test | Met |
| T-AUDIT | FR4.3 | 0 findings, or each accepted by the owner | 0 | `npm audit` | build-and-test | Met |
| T-PINS | FR4.2 | pinned versions unchanged, pin test passes | unchanged, passed | `package.json` unchanged; full check | build-and-test | Met |
| T-A11Y | team rule | no serious or critical accessibility violations in the critical flow | browser tests passed | full check browser step | build-and-test | Met |

## Readiness

Build-ready and test-ready. Nothing is deployed (no hosted site). Open: six Safari and hosted-target checks not run; no screen was reviewed by eye; two paragraphs of `code-summary.md` are outdated (review finding R-04, accepted at approval).
