## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-06T06:35:00Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-requirements/security-requirements.md > Requirements (NFR5.10) and traceability.json (NFR5 coverage) | The inception requirement NFR5 has two halves: no change widens anyone's reach, and refusals do not reveal whether a record exists (except FR11.3). Rows NFR5.9 to NFR5.12 cover the first half and the exact refusal codes, but nothing says why the second half is met. Refusals such as `CHECKLIST_TASK_UNAVAILABLE` (task deleted) and `authorization_denied` (former family) are asserted by code only, and U5 adds no rule, so this is probably fine; the document just does not say so. Traceability marks NFR5 "OK" without that reasoning. | Add one sentence to NFR5.10 or the threat section: the asserted codes are the current ones, U5 changes no refusal text or code, and so no new existence leak can arise. Or add a check that the refused answers carry no extra detail beyond the code. | New |
| R-02 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-requirements/reliability-requirements.md > NFR4.2 | The "pass under `test:database:moved-clock`" check is not runnable as written. `scripts/db/moved-clock.ts` needs a pretend date argument, a libfaketime package on the machine, and an explicit list of named test files. It also refuses a run unless the pattern is a worker copy (`in worker_1` to `in worker_4`) or `--wipe-app-data` is given. The requirement states no date and no worker pattern. It is also not stated whether the new files must be listed in that script; the script uses the existing `test:database:*` lists. | State the check: run the new files with a named later date and `--name-pattern "in worker_N"`, without `--wipe-app-data`. Say that the library package is a prerequisite and that the result is recorded as evidence. | New |
| R-03 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-requirements/security-requirements.md > NFR5.11 | The note about the `worker_3.` address prefix is brief. A moved-clock run can leave future-dated rows in `public.sign_in_attempts`, and test addresses need the prefix for that worker copy (`tests/database/reset.test.ts` treats `worker_3.` addresses as that copy's own). The requirement does not say which new tests need the prefix. | Say that every test sign-in address in the new files uses the `worker_N.` prefix of its copy, and that each address is added to `scripts/verification/privacy-allowlist.json`. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/nfr-requirements/reliability-requirements.md > NFR3.1 | NFR3.1 requires `npm run verify:local` to pass. The project rules say the full check empties the main local data and needs `TMPDIR`, loaded `.env.database.local`, `APP_SESSION_SECRET` and the other settings, and a stopped leftover server. The Recovery section mentions the data wipe, but the preconditions are not recorded as part of the check. Behaviour is safe because the owner must approve the full check. | Add one line to NFR3.1 listing the preconditions (settings loaded, `TMPDIR` set, leftover servers stopped, owner approval for the data wipe), or point to the project rules that hold them. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| none declared | not run | The brief declares no validation tools. Checked by hand: every NFR ID in `traceability.json` (NFR1.2, 1.3, 2.2 to 2.4, 3.1 to 3.4, 4.2, 4.3, 5.9 to 5.12, 6.12 to 6.16) resolves to a row in the unit's six requirement files. The six upstream NFRs are all mapped. Every rule BR1.1 to BR7.1 in `rules.md` is covered by NFR1.2 and NFR2.3. The `worker_3` schema exists in `tests/database/` and the privacy-allowlist script is wired into `scan:privacy`. |

### Summary

The NFR set is small, measurable and consistent with the functional design: forced two-session overlap in both orders, date-independent clock-change tests, no new reach, and tests only on worker copies. There are no blocking gaps. The four minor points are wording and evidence-recording improvements, mainly how the moved-clock check is actually run and why NFR5's existence-leak half is met.
