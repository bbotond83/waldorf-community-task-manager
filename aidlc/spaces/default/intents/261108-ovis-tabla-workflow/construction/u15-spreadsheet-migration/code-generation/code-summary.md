# U15 spreadsheet migration: code summary

Covers plan Steps 1 to 19. Contains no names or contact details. Nothing is committed or pushed.

## What was built

- **Command**: `npm run --silent migration:load -- --workbook <path> --mapping <path>` loads the parent, to-do and library tabs into the local database. The code is in `scripts/spreadsheet-load/`.

| File | Does |
|---|---|
| `main.ts` | Silent entry shell: built-in imports only, then loads the rest |
| `runner.ts` | The run order, the local-stack guard, one community, its own connection with an error listener, the run record |
| `loader.ts`, `answers.ts` | The only database calls (five functions, bound parameters); what each answer means |
| `file-gate.ts`, `mapping-reader.ts`, `repeated-keys.ts` | Input files: repository rule, size limits, mapping shape |
| `workbook-reader.ts`, `layout.ts`, `layout-check.ts` | Reads the three tabs, confirmed headers, merge rule, row limit |
| `tidy.ts`, `source-keys.ts`, `planner-families.ts`, `planner-todos.ts`, `planner-books.ts` | Pure planning (BR180.4 to BR180.11, BR180.18) |
| `report.ts`, `reporter.ts` | Closed report types; the only code that writes output |
| `test-workbook.ts`, `build-fixture.ts` | Test workbook helper and fixture generator; not part of a run |

- **Database**: one forward-only migration, `supabase/migrations/20261074_spreadsheet_load.sql`, applied to the local default and worker schemas. It changes the family, to-do and book loads and `library_owner_has_rights`, adds `migration_find_parent`, `migration_record_run` and the `migration.run` audit action, and a helper `migration_comparison_name`. C17 in `contract-summary.md` is updated.
- **Invented fixtures**: `tests/fixtures/fictitious/` (`workbook-source.json`, generated `workbook.xlsx`, `mapping.json`, `README.md`).
- **Other**: `xlsx` 0.20.3 as a development dependency from the maker's address (pinned in a test); the SAST scan now also reads the non-test files of `scripts/spreadsheet-load/`; new README section "One-off spreadsheet load" with "Starting over".
- All changed application files are listed in `source-manifest.json`; the requirement map is in `traceability.json`.

## Fixes after the unit checkpoint (Steps 15 and 16)

- **Failed record named (R-04; BR180.13, NFR4.2)**: when sending a family, task or book, or reading its answer, stops the run, the report prints `failed while loading: <tab> rows <numbers>` just before the run failure. One helper in `runner.ts` (`sendRecord`) does this for all three kinds. The rows come from the planned record, never from the error. It is not a refusal, so counts and the run record are unchanged. A failed book owner lookup named no row at this point (changed by Step 17 below). The README's "Reading the report" explains the line.
- **Tests added (6)**: in `runner.test.ts`, one for each of the three kinds (a thrown database error whose text repeats the values sent, and an unexpected answer) and one for the owner lookup; in `reporter.test.ts`, the line's place and a bypassed-types case. The output is searched for the invented workbook's values.
- **Database-test warning (R-02)**: the README's test-phases section listed these suites without saying that they empty `public`. It now has the warning and a one-worker-copy command. Its table now lists `public` for the shuffled run too, because that run executes whole files without a filter. `unit-test-instructions.md` already carried the warning.
- No database change, no new dependency and no new path, so `source-manifest.json` is unchanged.

### Checks after the fixes

| Check | Result |
|---|---|
| Load script tests (`scripts/spreadsheet-load/*.test.ts`) | 117 passed before the change; 123 passed after it, none skipped |
| Type check (`npm run typecheck`) | passed |
| Prettier (load scripts, README) and ESLint (load scripts) | passed |
| README command test (`tests/unit/readme-commands.test.ts`) | 46 passed |
| Node coverage over the script tests | `report.ts` 100 lines and branches; `reporter.ts` 100 lines, 98.59 branches; `runner.ts` 100 lines, 97.14 branches |

No database test, database command, full verification or Vitest-adapter run of the script tests was made for these two steps. The new README command was not run. The statement about which suites empty `public` comes from reading the test setup code and the test instructions, not from running the suites. The results under "Test coverage" below were measured before these fixes.

## Last fixes (Steps 17 to 19)

- **Failed owner lookup named (R-17; BR180.13, NFR4.2)**: if looking up a book owner, or reading the answer, stops the run, the report names the books tab and the rows of every planned book that uses that owner cell. The rows come from the plan; a row already refused is not planned, so it is not named. Counts and the run record are unchanged. The helper in `runner.ts` is now `sendForRows` (was `sendRecord`) and covers the three loads and the lookup. The README's "Reading the report" says so. The test that expected no row is replaced by one covering a thrown error and an unexpected answer for an owner used by two books.
- **Fixture contact checks (NFR1.5)**: `spreadsheet-fixtures.test.ts` now also runs the long-number check over the whole text source and the fixture README (the e-mail check already read both). A run of zeros only passes. Two tests added: an unlisted number in the README, and one in a source property the workbook leaves out. One existing expectation changed: a long number in a workbook cell is now reported twice, from the cell and from the source text. The committed fixtures pass.
- **Mapping reader**: `ownerByTopic` and `ownerByTodoRow` had no repeated-entry test; one test now covers both.
- **Test instructions**: the "Existing tests" database command now has the worker filter. All five files support it, judged by reading them.
- No database change, no new dependency and no new path, so `source-manifest.json` is unchanged. The requirement targets in `traceability.json` still hold, so it is unchanged too.

### Full check

A full check on the code **before** Steps 17 to 19 passed on 2026-11-27: line coverage 94.56, branches 87.98, functions 94.95 (percent). **The check on the final code is still to run.** These figures are taken from the approved plan; the full check was not run while building these steps.

### Checks after Steps 17 to 19

| Check | Result |
|---|---|
| Load script tests (`scripts/spreadsheet-load/*.test.ts`) | 124 passed, none failed or skipped |
| Fixture guard and dependency pin tests (Vitest) | 21 passed in 2 files |
| Scan tests (`scan-artifacts.test.ts`) | 22 passed |
| `npm run typecheck`, `npm run format:check`, `npm run lint` | passed |

No database test or database command was run, so the database command in the test instructions was not tried. The README command test, the coverage run and the privacy scan were not run again.

## Key decisions

- **Two layers keep values out of output**: report types with no free-text field, and a shell that silences the console, warnings and uncaught errors before it loads anything.
- **Nothing can be written before every whole-run check has passed**, because the Loader is only created after the files, the layout, the mapping, the guard and the one-community check.
- **Excel library options** (confirmed against real `.xlsx` files, version 0.20.3): the tab names are read first, then only the wanted tabs, with `cellFormula: false`, `cellHTML: false`, `cellDates: false`, `cellNF: true`, `cellText: true`. Merged blocks are exposed as `!merges` with these options. The 1904 setting is `Workbook.WBProps.date1904`. A file without the ZIP signature is refused, because the library would otherwise read any text as a CSV table.
- **Merge rule**: the reader drops whatever a merge hides, an empty row is judged on its own cells, then a one-column merge starting below the header fills the rows that are not empty. A merge over more than one column that covers any row below the header stops the run with `merge_spans_columns`, naming the tab code and at most 20 row numbers.
- **Lost connection**: the script attaches the `error` listener before connecting. The connection-break test holds the books table, ends the run's database session from a second connection during the first book load, then reruns cleanly.
- **Source keys** are SHA-256 over comparison forms; the family key format is pinned by a test against a hash worked out outside the code.

## Test coverage

| Check | Result |
|---|---|
| Load script tests (`scripts/spreadsheet-load/*.test.ts`) | 117 passed, none skipped (the capitals test ran on this Mac); also passed through the Vitest adapter |
| Database tests, `worker_3` only: the 7 new files and 11 existing affected files | 255 passed, 60 of them new |
| Delivery tests (`npm run test:delivery`), including the 7 fixture guard and import tests, the dependency pin and the production file count (413) | 1382 passed in 90 files |
| Notification use-case, shuffled-list, scan and local-guard tests | passed |
| Format, lint, type check | passed |
| Privacy, secret, SAST and no-deploy scans | passed |
| `npm audit --audit-level=high` | passed; 7 moderate findings remain, none under `xlsx` |
| Test paths listed in `package.json` and in the shuffled list | all exist |
| Audit coverage proof (NFR7.1) | passed: with `xlsx` 0.19.2, `npm audit` reported a high finding under `xlsx` (prototype pollution and ReDoS advisories) |

- **Coverage of the new script files** (measured for this folder alone): lines 99.47, branches 96.66, functions 97.64. `answers.ts` and `reporter.ts` are above 98 percent of branches or fully covered. Two files are below 80 percent of branches on their own: `build-fixture.ts` and `main.ts`, because their "started directly" block runs only in a child process (for `main.ts`, the child-process tests do run it). The project-wide 80/80/80 figure was not measured here; no target was changed.
- **Timed run (NFR6.5)**: 20 families, 200 to-do rows and 100 books loaded in 0.19 to 0.20 seconds on the owner's computer.
- **Leftover-account step (R-11)**: tried once on an invented account in the local stack's database container (`supabase_db_waldorf-community-task-manager`): the account was created, deleted by its address in different letter case (`DELETE 1`) and gone.
- **Fixture generator**: it gave the same bytes in three time zones.

## Tests not run

| Not run | Reason |
|---|---|
| Every database suite for the `public` schema, including the `public` half of the files above | Setting those suites up empties the default schema. All database runs after the incident below used `--test-name-pattern="in worker_3"`. This replaces the unfiltered commands in `unit-test-instructions.md` |
| All other database files, the shuffled database run, `test:database:seed`, `test:database:notifications`, `test:database:stack`, `test:database:roles`, `test:database:identity` as whole groups | Same reason, and outside this Unit's checks |
| Full `npm run verify:local` on the final code: project-wide coverage, whole `test:scripts` and `test:domain`, production build, bundle check, start smoke, browser and accessibility tests | Still to run (Build and Test). It passed on the code before Steps 17 to 19; see "Full check" |
| CI (`Validate`) | Nothing is committed or pushed |
| Trial run on the anonymised workbook | The owner's step by hand, after the anonymiser is fixed, re-run and checked. **Whether the command reads the real layout is not verified**; the layout rests on the owner's confirmed list |

**Incident to report**: during Step 2, the runner check ran `tests/database/directory-records.test.ts` without a filter. Its setup emptied the local default `public` schema once and then seeded that test's invented data. It was noticed afterwards. No reset or re-seed was done; restoring the schema is the owner's decision.

## Deviations from the plan

- **Merge rule (owner-agreed change of 2026-11-27, in BR180.2, not in the plan text)**: merged cells fill downward, empty rows are judged before filling, and a multi-column merge below the header stops the run. Choice made where the rule did not say: a multi-column merge that starts at or above the header row but reaches below it also stops the run (the safer reading). A one-column merge starting at or above the header fills nothing.
- **Report additions** for that rule and for the layout check: a `layout` problem kind (tab, fixed header text, reason, including the tab whose row limit was passed), and row reasons `merge_spans_columns` and `too_many` (more than 10 parents or 20 children). The report names tabs by the codes `families`, `todo` and `books`.
- **Row limit**: every non-empty row of a read tab counts, the header and title rows included.
- **R-16**: a bad or unused mapping entry is told as table name and mapping file position.
- **Extra files** beyond those the plan names: `tidy.ts` (in Step 5 already), `repeated-keys.ts`, `layout-check.ts`, `answers.ts`, `tests/database/migration-support.ts`, `tests/database/migration-run-support.ts`.
- **Database helper** `migration_comparison_name`, granted to no role.
- **`migration-run` and `migration-load-timing`** run in `worker_3` only, by design: a run needs exactly one community.
- **Test instructions**: database commands were run with the worker filter (see above), with more existing library and removal files than listed.

## Limits

- A row override on the second row of a merged pair names the shared child cell as that row's child cell.
- A to-do or book row refused for an unreadable cell is left out of the duplicate-row grouping.
- A phone cell with a second plus sign or more than 15 digits counts as two numbers; the database checks the characters and length.
- Permanently deleting a family in the app lets a later run create it again (BR180.12); the README says what to do.
- No automatic check can recognise a real name in the fixtures; a reviewer reads the text files.
