## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-06T06:45:00Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-design/reliability-design.md > R2 (and security-design.md > S3) | The moved-clock check is still not runnable as designed. R2 says the new clock-change tests "pass in the moved-clock run" but gives no command. `scripts/db/moved-clock.ts` needs a pretend date, named test files and `--name-pattern "in worker_N"` (otherwise `--wipe-app-data` is required). It also needs the libfaketime package on the Mac. The design says nothing about which date to use, that the new files' test groups must be named so "in worker_3" matches them, or that the run is recorded as evidence. This was prior review point R-02 and it is not settled. | Add to R2 the exact check: run the new files with a named later date (and ideally one that lands after a clock change) and `--name-pattern "in worker_3"`, without `--wipe-app-data`. State the libfaketime package as a prerequisite. State that every new test group name ends in "in worker_3" so the pattern selects it. Say the result goes into the code summary. | New |
| R-02 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-design/security-design.md > S3 | The sign_in_attempts leftover is deferred with "handled as the existing moved-clock tests do", but nothing in `scripts/db/moved-clock.ts` removes those rows; its help text only warns that they can remain. The design therefore names no concrete step, and a developer cannot tell whether new tests must delete them, or the owner must. Also, only `worker_3.` is named, but the unit's tests run in worker copies 1 to 4 under the shuffled run, so the prefix rule for the other copies is unclear. | State the cleanup step in words: which rows (those for the new tests' addresses), who removes them (the test's own teardown or the owner after the run), and whether the prefix is `worker_3.` only or the prefix of the copy the file runs in. If the existing tests have a teardown to copy, name that file. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-design/security-design.md > S2 | NFR5's second half (refusals reveal nothing about whether a record exists) is still not argued, though S1 and S2 are where it belongs. It is probably met because U5 adds no read path and changes no refusal text, but the design does not say so, and traceability marks the NFR5 IDs OK. Prior review point R-01. | Add one sentence to S2: the codes asserted are the current ones, U5 changes no refusal code or text, so no new existence leak can arise. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-design/security-design.md > S4 (and reliability-design.md) | The preconditions for `npm run verify:local` (NFR3.1) are still not in the design: local settings loaded, `TMPDIR` set to the Mac's user temp folder, leftover app servers stopped, owner approval for the main-data wipe. S4 only mentions the owner's approval. Prior review point R-04. | Add one line pointing to these preconditions, or list them, in S4 or R-section for the full check. | New |
| R-05 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-design/logical-components.md > Components (clock-change date helper) | The date helper asks the database for zone rules, but the design does not say what happens when the helper runs under the moved clock (today is shifted, so "next change after today" moves). That is intended, but it means a run could land the same March or October change in both test files with different dates. It is not stated how the unmoved and moved runs are kept comparable. | Add a short note that the helper reads "today" from the database clock, so the dates differ between the normal and the moved run, and that both are expected to pass. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none declared | not run | Checked by hand: all 20 NFR IDs in `traceability.json` resolve to design files here. Checked `scripts/db/moved-clock.ts` for the option rules and for any `sign_in_attempts` cleanup; none found. |

### Summary

The design is coherent and small: forced two-session overlap in both orders, bounded waits, slot-relative give-up moments, no product change. Of the four prior points, the NFR5 second half and the verify:local preconditions are still open as minor wording gaps, and the moved-clock command and the sign_in_attempts leftover are still only gestured at. Two Majors keep the verdict at the limit; neither blocks READY, but the owner should have them closed at the gate.
