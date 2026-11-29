## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-11-27T12:41:12Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | scripts/spreadsheet-load/planner-todos.ts > function fullDay | A text date counts only without spaces and with two-digit month and day (pattern `^(d{4}).(d{2}).(d{2}).?$`). The usual Hungarian form "2026. 04. 18." keeps its spaces after tidying, so it is rejected. A done task then silently gets the load date as its done date. The report has no line for it, and a rerun answers "already loaded", so it is not corrected. The owner confirmed only "year.month.day form", and the tests in planner-todos.test.ts accept only unspaced dates. Whether the real sheet uses spaces is not verified. | Ask the owner how these dates are typed. Either also accept the spaced form (and, if wanted, one-digit month and day) with a test, or record that such dates are not taken. Also consider listing, by row number, the done rows whose non-empty "when" cell was not used, so the owner can act before relying on a load. | Resolved (reviewer) |
| R-02 | Minor | aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u15-spreadsheet-migration/code-generation/unit-test-instructions.md > How to Run This Unit's Tests | The database commands have no filter and no warning, including the "runner check" on directory-records.test.ts. The code summary reports that this command emptied the local default `public` schema. It also says the `worker_3` filter replaces these commands, but the instructions were not updated. The warning appears only in a comment in tests/database/migration-support.ts. Anyone following the file, Build and Test included, can lose local data again. | State at the top of the database section that setting up these suites empties the schema they use, `public` included. Give the `--test-name-pattern="in worker_3"` form for use when local data must be kept, and say when an unfiltered run is intended. | Resolved (reviewer) |
| R-03 | Minor | aidlc/spaces/default/intents/261108-ovis-tabla-workflow/construction/u15-spreadsheet-migration/code-generation/code-summary.md > Test coverage | Part of the reported evidence is not confirmed by this review. The 255 database tests (60 new) were not run, because database tests were excluded here for safety. The summary says they ran in `worker_3` only, so the `public` half is unrun. The full delivery run (1382 tests) was not repeated. Project-wide 80/80/80 coverage was not measured by the builder or by this review, and the per-folder coverage figures were not re-measured. | Treat the database results, the `public` half and the coverage floor as outstanding until Build and Test runs `npm run verify:local`. Decide about local data before that run. | Unresolved |
| R-04 | Minor | scripts/spreadsheet-load/runner.ts > functions load and loadAll | If one record makes the database raise an error instead of returning a refusal, the run stops with only `database_failed` and the counts. It gives no tab or row number. Rerunning would stop at the same record, and the owner could not tell which row to fix. This follows the stop-on-database-failure rule, but a row number is an allowed output. | When a load call fails, add the tab code and the row number or numbers of the record being sent to the report, with a test that searches the output for cell values. Alternatively, record this as a known limit in the README and code summary. | Resolved (reviewer) |
| R-05 | Minor | README.md > One-off spreadsheet load, Reading the report | The code table does not explain the run failures `layout_invalid`, `mapping_incomplete` and `too_many_rows`, or the layout reasons `tab_missing`, `tab_repeated`, `header_repeated` and `too_many_rows` (only `header_missing` appears, as an example). The first two failures are likely on a first trial against the real layout. | Add these codes, each with what the owner should do. | Resolved (reviewer) |

> R-01 Reviewer note: `fullDay` in `planner-todos.ts` now takes a space after each dot and one-digit months and days, and still rejects days the calendar does not have. `planner-todos.test.ts` covers the spaced and short forms and the rejected ones. It agrees with BR180.9 (one unambiguous full date). The script tests pass.

> R-02 Reviewer note: The database section of `unit-test-instructions.md` opens with the warning, gives the `in worker_3` form and says when to leave it out. The runner check carries the filter. The README test section has the warning and a one-copy command. The "Existing tests" command is still printed without the filter, so the filter must be added by hand, as the text above it says. Which suites empty `public` was not proven by running them.

> R-03 Reviewer note: The database results (measured before these fixes, on `worker_3` only), the `public` half, the full delivery run after the fixes and the project-wide coverage floor are still not confirmed. `code-summary.md` says so. Treat them as outstanding until `npm run verify:local` has run.

> R-04 Reviewer note: `sendRecord` in `runner.ts` records the tab and planned rows when sending a family, task or book, or reading its answer, fails, and `reporter.ts` prints them just before the run failure. Tests cover all three kinds with a thrown error and with an unexpected answer. They check counts and the run record and search the output for a pattern of invented fixture values. A failed book owner lookup names no row, as the plan and README say.

> R-05 Reviewer note: I compared the README code tables with the run failure, row, layout and mapping lists in `report.ts`. Each code is listed, either by name or through a `…` suffix pattern, with what to do.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `node --experimental-strip-types --test "scripts/spreadsheet-load/*.test.ts"` | tests 123, pass 123, fail 0, skipped 0 | Matches the count in `code-summary.md`. These tests use fakes and temporary files only. |
| `node --experimental-strip-types --test scripts/verification/scan-artifacts.test.ts` | tests 22, pass 22, fail 0 | The code scan test, including its coverage of the load scripts, passes. |
| Database tests, `npm run verify:local`, type check, lint, coverage, README command test | Not run in this review | The database and full-check commands were excluded because they empty local data or belong to the check that follows this review. The other results in `code-summary.md` were not re-checked. |

### Summary

The changes since the earlier review close R-01, R-02, R-04 and R-05, and I found no new concern in the places reviewed. This was a narrow, advisory check of those changes only. R-03 stays open: the full check, which runs after this review, is still outstanding evidence.
