# Build and Test Summary

Inputs: `code-generation-plan`, `unit-test-instructions` and `code-summary` in `../code-generation/`. Full results: `test-results.md`.

## Status

**Success.** `npm run verify:local` passed on the real date (2026-12-01, exit 0), after two in-stage fixes. The date-shifted database runs passed in Code Generation.

Test files written for this stage: build, integration, performance and security instructions. Test strategy: Minimal. Coverage floor: 80% lines, branches and functions across production code.

## Target Verification Matrix

`CS` is `../code-generation/code-summary.md`; `TR` is `test-results.md`. Requirement IDs are from `../../inception/requirements-analysis/requirements.md`.

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| T-BUILD | FR4.1 | Full check passes on the real date | Exit 0 | TR, run 3 | build-and-test | Met |
| T-DATES | FR1.1, FR1.2, FR1.4, NFR1 | Changed database tests pass, none weaker (FR1.4 is the stated exception) | All database steps pass; review findings fixed | TR; CS; `../code-generation/reviews/review-02.md` | build-and-test | Met |
| T-SEED | FR1.3 | `seed.test` checks what the seed really produces | 18 of 18 on the real date, 2027-05-31 and 2027-10-05 | CS | code-generation | Met |
| T-BROWSER | FR2 | CI browser specs pass with relative dates | 840 passed, 102 skipped, 0 failed | `.verification/logs/browser.log` | build-and-test | Met |
| T-MOVED | FR3.2 to FR3.4 | All `test:database:*` files pass on 2027-07-06 and 2027-10-05 | 3749 of 3749 on both dates; pretend clock removed | CS | code-generation | Met |
| T-COMMAND | FR3.1 | One documented command, named in the README | Present | `README.md` | code-generation | Met |
| T-ADAPTED | FR3.6 | Clock-method failures recorded and accepted by the owner | Two adapted identity tests, accepted | CS | code-generation | Met |
| T-INVENTORY | FR4.2 | Further date-only failures fixed | Fixed, including `removal-reads` | CS | code-generation | Met |
| T-WEEKDAY | NFR2 | No new weekday or time-of-day dependence | Reviewed; only some weekdays run, no midnight case | CS | code-generation | Met |
| T-ISOLATION | NFR3 | Local test database only; nothing left behind | Safeguards tested; limits listed in CS | CS | code-generation | Met |
| T-COVERAGE | team practice | At least 80% lines, branches, functions | 94.54%, 88.15%, 94.58% | `.verification/logs/coverage.log` | build-and-test | Met |
| T-SECURITY | team practice | No high or critical findings | Scans pass; 7 moderate audit findings only | `.verification/logs/security.log` | build-and-test | Met |
| T-A11Y | team practice | No serious or critical accessibility violations in the critical flow | Browser step passed | `.verification/logs/browser.log` | build-and-test | Met |
| T-CI | Testing Contract / org default | Tests run in CI before merge | The plan runs no CI Pipeline | `../../aidlc-state.md` | none | N/A |

## Readiness

- Build-ready: yes.
- Test-ready: yes.
- Deployment-ready: not applicable. No hosted site exists and no deployment workflow is enabled.

## Known Limitations and Outstanding Items

- FR5 (one pull request to `main`) is open: the owner is asked before commit, push and pull request. It must merge before 2026-12-19.
- The three browser timing specs (`swaps-timing`, `animal-care-timing`, `recurring-page-timing`) are opt-in and were skipped. They were not run with the changed date helper. The database timing tests that use that helper did run.
- No browser run used a later date. The moved-clock proof covers database tests only (owner decision).
- Six provisioned checks remain outstanding (see `test-results.md`). Local results do not satisfy them.
