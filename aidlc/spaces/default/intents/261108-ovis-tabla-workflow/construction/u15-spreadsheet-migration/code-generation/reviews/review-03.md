## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-11-27T14:59:18Z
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

> R-03 Reviewer note: Narrower than before. `code-summary.md` now records that a full check passed on 2026-11-27 on the code before Steps 17-19 (line coverage 94.56, branches 87.98, functions 94.95). It says the figures come from the plan and that the check on the final code is still to run. This review did not confirm that earlier run, and ran no database test, full check or coverage run. For the final code it ran only the script, fixture guard, dependency pin and scan tests, and all passed. Treat the final full check, including database tests and the coverage floor, as outstanding until `npm run verify:local` has run on this code.

### What was checked (Steps 17-19 only)

- **Step 17:** In `runner.ts`, `sendForRows` covers the three loads and the book owner lookup. It records a failure both when sending throws and when reading the answer throws. For a lookup, the row numbers are those of the planned books that use that owner cell. Nothing comes from the error, and counts and the run record are not changed. The `report.ts` comment matches this. `runner.test.ts` covers a thrown lookup and an unexpected answer for an owner used by two books. It checks the tab, rows, counts and run record, and searches the output for invented fixture values. The README "Reading the report" line covers the lookup.
- **Step 18:** The long-number check in `spreadsheet-fixtures.test.ts` now also reads the whole text source and the fixture README, and the e-mail check reads both too. A run of only zeros passes. There are failing cases for an unlisted number in the README and in a source property the workbook leaves out. The committed fixtures pass.
- **Step 19:** `mapping-reader.test.ts` has repeated-entry cases for `ownerByTopic` and `ownerByTodoRow`, and the other lookup tables have cases too. For the five existing database files in `unit-test-instructions.md`, a text search shows that each loops over copies in suites named `in <copy>`. The one separately named suite in `directory-records.test.ts` is the one the instructions say the filter leaves out. That the filter leaves `public` untouched when run was not tried. The new sections of `code-summary.md` agree with the test results below. `traceability.json` and `source-manifest.json` were read, and the summary says neither needed a change.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `node --experimental-strip-types --test "scripts/spreadsheet-load/*.test.ts"` | tests 124, pass 124, fail 0, skipped 0 | Matches the count in `code-summary.md`. |
| `npx vitest run --config vitest.config.ts tests/unit/spreadsheet-fixtures.test.ts tests/unit/dependency-pins.test.ts` | 2 files passed, 21 tests passed (9 fixture and import guard, 12 dependency pin) | Matches the count in `code-summary.md`. |
| `node --experimental-strip-types --test scripts/verification/scan-artifacts.test.ts` | tests 22, pass 22, fail 0 | Matches the count in `code-summary.md`. |
| Database tests, `npm run verify:local` (the full check), coverage, type check, format, lint | Not run in this review | Outside the commands allowed for this review. The reported results for these were not re-checked (see R-03). |

### Summary

The changes from Steps 17-19 are built as the plan describes, and the three allowed test commands pass; I found no new concern in them. This was a narrow review of those changes only. R-03 stays open because the full check on the final code is still to run.
