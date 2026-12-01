# Cross-Unit Traceability

Source: `aidlc engine sensor-traceability --stage build-and-test`, which reads the Code Generation traceability record (`code-generation-plan`, `unit-test-instructions` and `code-summary` are its context). This work has no Units; every item is owned by Code Generation unless stated.

## Verdict

**Fail on one open item: FR5.** The tool reports `pass: false` with FR4.1 and FR5 uncovered, because both were deferred when Code Generation ended. This stage has since met FR4.1. FR5 stays open until the pull request exists.

## Coverage by Requirement

| ID | Status | Target file or evidence |
|---|---|---|
| FR1.1 | Covered | `tests/database/swaps-for-later-units.test.ts` |
| FR1.2 | Covered | `tests/database/library-timing.test.ts` |
| FR1.3 | Covered | `tests/database/seed.test.ts` |
| FR1.4 | Covered | `tests/database/seed.test.ts` |
| FR2 | Covered | `tests/browser/support/seed-year.ts` |
| FR3.1 | Covered | `README.md` |
| FR3.2 | Covered | `scripts/db/moved-clock.ts` |
| FR3.3 | Covered | `scripts/db/moved-clock.ts` |
| FR3.4 | Covered | `scripts/db/moved-clock.ts` |
| FR3.5 | N/A | Its condition did not occur: the clock method works, so no fallback or owner acceptance is needed |
| FR3.6 | Covered | `tests/database/identity-server.test.ts` |
| FR4.1 | Met in Build and Test (not in the tool output) | `test-results.md`, run 3 |
| FR4.2 | Covered | `tests/database/removal-reads.test.ts` |
| FR5 | **Uncovered** | No commit, push or pull request yet; the owner is asked first |
| NFR1 | Covered | `tests/database/seed.test.ts` |
| NFR2 | Covered | `tests/database/relative-dates.ts` |
| NFR3 | Covered | `scripts/db/moved-clock.ts` |

## Uncovered Elements

- FR5: one pull request from `fix/date-independent-tests` to `main`, including the input document.
