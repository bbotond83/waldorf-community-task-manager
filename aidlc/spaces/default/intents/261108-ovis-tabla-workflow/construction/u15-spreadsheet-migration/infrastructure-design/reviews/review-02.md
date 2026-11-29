## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-11-26T20:31:38Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u15-spreadsheet-migration/infrastructure-design/cicd-pipeline.md > Deployment and Rollback, row "Wrong records loaded"; infrastructure-specification.md > Running It, row "After a trial run" | "Reset the local database and load again" does not work as one step. In `scripts/db/reset.ts`, resetting the default data needs `npm run db:reset -- --yes`. It empties every table, including the audit log (so the record of the earlier run goes too) and anything entered by hand in the app. It removes only sign-in accounts whose address starts with `public.`. No community is left afterwards, so the next load stops at the one-community check until the database is prepared again. Today only the sample-data seed creates a community (functional spec W2). Removing leftover accounts is already left to the code plan. | Write the way back in full: the exact reset command, what it destroys, then preparing the database again as in W2 (seed, then any missing working groups) before loading. | Resolved (reviewer) |
| R-02 | Minor | aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u15-spreadsheet-migration/infrastructure-design/cicd-pipeline.md > Pipeline, row "Security" | The row lists "SAST scans" among the checks for this Unit. The repository's own SAST scan (`scanSast` in `scripts/verification/scan-core.ts`) reads only files under `app/` and `src/`. It will not look at any of the new code in `scripts/spreadsheet-load/`, which reads an untrusted workbook and handles contact details. The privacy, secret and no-deploy checks are separate. Any code scanning set up outside the CI workflow file was not checked. | Say that the local SAST scan does not cover this Unit's code, and name what covers it instead (for example the script tests and code review, or code scanning on GitHub if it is confirmed to read `scripts/`). Alternatively, decide to widen the scan in this pull request. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u15-spreadsheet-migration/infrastructure-design/infrastructure-specification.md > Infrastructure Services, row "Local Postgres" | The row shows `execute` for the service role on the five load functions. The script does not connect as that role. `connectLocalStack` opens the database owner connection, and `platform_caller_is_system()` accepts that owner. The grants therefore limit other callers but not the script itself. Only the code and its tests keep the script to the five functions. A reader could think the database enforces this. | State that the script connects as the database owner, and that "only the five functions" is enforced by the Loader's code and tests, not by database grants. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u15-spreadsheet-migration/infrastructure-design/monitoring-design.md > Metrics & KPIs, row "Run time"; cicd-pipeline.md > Pipeline | The design does not say where the timed run lives or what starts it. This affects whether it works: in `run-local-verification.ts` the `tests` step, which includes `scripts/**/*.test.ts`, runs before the database is migrated, and the coverage step runs those script tests again. A timed run that loads into the database cannot safely sit there. A new file under `tests/database/` runs only if it is added by hand to both lists. | Name the timed run's file and how it is started: a database test added to both lists, or a hand-run measurement. Also say where its recorded time is written. | Resolved (reviewer) |

> R-01 Reviewer note: "Starting Over" now gives the exact reset command, what it erases (audit log and hand-entered records included), the database preparation that follows, and running the script again. The command, the `--yes` confirmation, the daily checks and the limit to `public.` accounts match `scripts/db/reset.ts` and `scripts/db/worker.ts`. Other leftover accounts stay with the code plan, as already decided.

> R-02 Reviewer note: The design now says the scan reads only `app/` and `src/` today, which matches `scanSast`. It plans to widen it to the non-test files of `scripts/spreadsheet-load/` with a test, and says what the scan does not judge. No component in the design needs any of the scanned patterns.

> R-03 Reviewer note: Both the "Database identity" row and the database service row now say the script connects as the database owner. They say grants do not limit it, and that code, tests and code review keep it to the five functions.

> R-04 Reviewer note: The timed run now has a file, a place in both database test lists (so it runs after migration), a rule that time does not fail it, and a place for the owner's computer time. Its data sizes match NFR6.5. Passing in a connect function fits the design, where the Runner receives the database client from outside.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Manual check: `scripts/verification/scan-core.ts` | Matches | The scan covers `app/` and `src/` only today; the widening is planned work. |
| Manual check: `scripts/db/reset.ts`, `worker.ts`, `seed.ts`, `local-guard.ts`, `package.json` | Matches | The recovery commands exist and behave as described for the points checked. |
| Manual check: `run-local-verification.ts`, `parts.ts`, `package.json` | Matches | Database tests run after the migration step, apart from the script tests. |
| Stage sensors and tests | Not run | This was a short re-check of a design; no test result is claimed. |

### Summary

All four earlier findings are fixed, and the checked parts of the fixes raise no new concern the owner needs to weigh. The scan widening and the timed run are still to be built, so neither is verified in code.
