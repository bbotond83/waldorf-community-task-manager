# Code Generation Plan: u15-spreadsheet-migration

Implements US18.1 (AC18.1.1 to AC18.1.5). Inputs: the Unit's functional, NFR and infrastructure design files and C17. Contains no names or contact details.

## Summary

- Builds: a hand-run command that loads the parent, to-do and library tabs into the local database, and the database changes it needs.
- Touches: new `scripts/spreadsheet-load/`, one new migration, invented fixtures, the local code scan, `package.json` (adds the `xlsx` 0.20.3 reader from its maker).
- Tests: about 60 script tests, about 40 database tests, fixture guard checks and one timed run.

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "Implement each testable layer, then write and run its tests before moving to the next layer.",
  "scope": "classic",
  "test_strategy": "standard",
  "project_type": "brownfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra`, `classic` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "- **Methodology**: test-after\n- **Ordering**: Implement each testable layer, then write and run its tests before moving to the next layer.\n- **Methodology evidence**: Unchanged. Tests sit next to the code or in `tests/` in the same pull request, and each fix commit carries its regression test. Recent merges show this for screens (#2, #3, #6) and for the database (#45 added its migration and its test file together). No history shows tests written ahead of the code as a rule.\n\nWe write tests in the same change as the code and add a regression test for every defect. We enforce at least 80% line, branch, and function coverage across all production source (Vitest with the Istanbul provider, thresholds 80/80/80 in `vitest.config.ts`). That figure counts application code, meaning TypeScript and JavaScript under `app/`, `src/` and `scripts/`; it does not see SQL.\n\nBefore merge, we require strict type checking, tests, a production build, deterministic start smoke, the critical browser flow, and dependency scanning that blocks high and critical findings. All of these run through `npm run verify:local`, which the `Validate` job runs on every pull request in Chromium, Firefox and mobile Chrome. The critical browser flow must have no serious or critical automated accessibility violations. Provisioned integrations do not count as verified until they are exercised against their real targets.\n\nOur database rules are tested on the real local database stack in `tests/database/`, with the tests acting as the real database roles and signed-in accounts. Each new test file must be added by hand to its `test:database:*` script and to the shuffled run; a file listed in neither never runs.\n\nBecause the coverage figure cannot see the database, every database rule gets a fixed list of must-have tests: allowed; refused; out of reach; outdated screen; repeated click; and two people acting at once.\n\nThe one-off spreadsheet migration script lives in the repository. Its automatic checks use only an invented workbook in `tests/fixtures/fictitious/`. The owner additionally does trial runs against the anonymised workbook, on the owner's computer only, to prove the script reads the real layout. The anonymised workbook stays outside the repository and is not used for anything until the anonymiser has been fixed and re-run and the owner has checked the result.\n\nThe existing gates react to styling: browser specs assert computed styles, element sizes, layout at several widths and class hooks, and `tests/unit/design-tokens.test.ts` reads colour tokens only in the form `--name: #rrggbb` inside `:root` of `app/globals.css`. Changed screens keep those class names, measurements and token format, or the matching tests change in the same pull request. New screens follow `DESIGN.md`.\n\nWe design new screens in Stitch before building them. We check how new or restyled screens look by owner review: the owner compares each built screen with its Stitch design using screenshots provided by the assistant. We do not add automatic picture-comparison tests.\n\nStylelint checks `app/globals.css` as a blocking step of `npm run verify:local`. `react`, `react-dom`, `zod`, `@axe-core/playwright`, `@playwright/test`, `stylelint` and `stylelint-config-standard` stay on exact versions, guarded by `tests/unit/dependency-pins.test.ts`. CI installs from `package-lock.json`, so the development tools still marked `latest` change only when the lockfile is refreshed."
    },
    {
      "layer": "project",
      "text": "- ALWAYS treat current executable test and coverage results as authoritative when historical summaries contain stale counts (learned 2026-08-06) \n- ALWAYS include security and performance instructions when explicit NFR or privacy risks require them, even under Standard strategy (learned 2026-08-06) \n- ALWAYS report provisioned environment checks as outstanding evidence until they are executed against real integrations (learned 2026-08-06) \n- ALWAYS block CI on high and critical dependency vulnerabilities (learned 2026-08-06) \n- ALWAYS stop leftover app servers (pkill -f next-server) before a full npm run verify:local, because a leftover server on port 3100 can block the browser runs. (learned 2026-11-14) \n\n- ALWAYS add every phone number or e-mail address used in a test to scripts/verification/privacy-allowlist.json, or the privacy scan fails the verification run. (learned 2026-11-14) \n\n- ALWAYS check owner-review screenshots for error pages before sending them, because a wrong address in the screenshot script silently shows an error screen instead of the intended screen. (learned 2026-11-14) \n\n- ALWAYS extend tests/database/identity-catalogue.test.ts (elevated-function list, policy-test list, scope-probe decisions) and src/data/notification-use-cases.test.ts when a new database function or table is added, or they fail on the new objects. (learned 2026-11-17) \n\n- ALWAYS check that every file listed in the test:* scripts exists after editing those lists, because node --test skips a mistyped path without failing. (learned 2026-11-26) \n\n- ALWAYS set TMPDIR=\"$(getconf DARWIN_USER_TEMP_DIR)\" before the full check on the owner's Mac, because a long session TMPDIR likely stops the temporary test database from starting. (learned 2026-11-27) \n\n- ALWAYS run a unit's database tests only on separate worker copies unless the owner approves wiping the main (public) data, because an unfiltered test file can empty it. (learned 2026-11-27)"
    }
  ],
  "obligations": {
    "strategy": "standard",
    "strategy_volume": [
      "Five to eight tests per component.",
      "Unit tests plus integration tests for key boundaries.",
      "Add E2E, performance, or security tests when requirements demand them."
    ],
    "scope_floor": [
      "Keep the existing test suite green.",
      "This scope adds no extra new-test floor beyond the selected test strategy."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "test-after",
    "runner_step": "Verify the existing test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Verify the existing test runner/configuration and record the exact unit-scoped command.",
      "Data model / database behavior - implement.",
      "Data model / database behavior - write and run its tests after implementation.",
      "Repository / data access - implement.",
      "Repository / data access - write and run its tests after implementation.",
      "Business logic - implement.",
      "Business logic - write and run its tests after implementation.",
      "API / endpoint - implement.",
      "API / endpoint - write and run its tests after implementation.",
      "Frontend behavior - implement.",
      "Frontend behavior - write and run its tests after implementation.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:bb3097fa8b91051507fb188bbe73cf88d6f97cbc5e8a9aa2c021b482eb17656a",
  "contract_sha256": "sha256:00911ee8da7f92fd7a3c3ee55efe9722a278d12e24d8ba9c4152f95aeb6d4aeb"
}
```

## Settled Here (carried review points)

| Point | Decision |
|---|---|
| Mapping file format (R-10) | Every mapping table is a JSON **list** of entries, not an object keyed by cell text, so written order is kept. Entries: `familyByChildCell` {childCell, family}; `parentCountByFamily` {family, count}; `familyByParentRow` {row, family, parentName, childCell}; `ownerByTopic` {topic (the Téma cell), ownerKind: group or family, owner}; `ownerByTodoRow` {row, ownerKind, owner, tema, reszfeladat}; `doneStatusPhrases` list of text; `bookOwnerByCell` {ownerCell, then either parentName or keepAsText: true}. Two entries with the same key in comparison form stop the run (`mapping_repeated_entry`). A repeated property name in any JSON object, which the standard reader would silently drop, is found by a small scan of the raw text and stops the run (`mapping_repeated_key`). Both write nothing and print only the fixed table name and positions |
| Unused parent count (R-16) | The report's problem record gets a separate field, "mapping file position": fixed table name and entry position, from 1 in written order, with no tab or row number. The Reporter prints it labelled as a mapping file position. It is the only form used for any bad mapping entry, and counts as an allowed output value under BR180.14 |
| Hidden workbook content (R-08) | The folder guard regenerates the invented workbook from its text source and requires the committed file to match the whole generated file, byte for byte, so any author name, comment, link, defined name or hidden sheet fails it. If the library's output proves not repeatable, it compares every part inside the file instead. A failing case adds an invented author name |
| Numeric phones (R-09) | The guard checks, digits only, every non-empty phone-column value of any type, and every whole number of 8 or more digits anywhere in the workbook and mapping file, against the privacy allowlist. Deliberately broken phone cells (lost zero, scientific notation) are built only inside tests with the test workbook helper, never in the fixtures |
| Leftover sign-in accounts (R-11) | "Starting Over" gets one more step after the reset: delete each leftover account by its exact address on the local stack, with `psql` inside the stack's database container (`docker exec`), `delete from auth.users where lower(email) = lower('<address>')`. The step confirms the container name and is tried once on an invented account. The local admin web page is switched off, so it is not an option. The README says the reset keeps accounts whose address does not start with `public.` |
| Audit coverage (NFR7.1) | Step 1, before the reader is added |
| How the owner starts it | `npm run --silent migration:load -- --workbook <path> --mapping <path>`; `--silent` stops npm repeating the paths |

## Layout Input Needed From the Owner

Step 7 (header texts and the invented workbook) needs the owner's layout checklist: exact tab names and column headers, no cell values; rows above each header row; whether a family's two parents have exactly the same child cell. Steps 1 to 6 can be built without it. If it has not arrived by Step 7, the work stops there and asks; header texts are not guessed.

## Steps

- [ ] **Step 1: Audit coverage proof and structure.** In a throwaway folder under `.verification/` (ignored by Git), install `xlsx` 0.19.2, a version with listed advisories, from `https://cdn.sheetjs.com/xlsx-0.19.2/xlsx-0.19.2.tgz` and run `npm audit`. It must report those advisories under `xlsx`. **If it does not, stop and bring the choice back to the owner.** If it does, delete the folder, add `xlsx` 0.20.3 from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` as a development dependency, run `npm audit --audit-level=high`, pin the exact address in `tests/unit/dependency-pins.test.ts`, and create `scripts/spreadsheet-load/`. (NFR7.1)
- [ ] **Step 2: Verify the runners** with the commands in `unit-test-instructions.md` on one existing script test and one existing database test.
- [ ] **Step 3: Database behaviour.** One new migration, `supabase/migrations/20261074_spreadsheet_load.sql`, each function starting from its latest body, with `revoke all`, pinned search path and an explicit grant to the service role only (BR180.16; NFR3.1):
  - `migration_load_family`: optional occupation, hobby and how_i_support with their length limits; "changed" returns the stored family identifier only for the same community; never sets sharing (BR180.7, BR180.16; NFR2.1). The shared parent check used by signed-in commands is not changed.
  - `migration_load_todo`: a family owner must be active and is share-locked before any task row; replay still comes first (BR180.10).
  - `migration_find_parent` (new): one active parent of an active family by full name in comparison form (BR180.16).
  - `migration_record_run` (new) and the `migration.run` audit action, added to the full latest action list; counts text checked exactly (BR180.15).
  - `migration_load_book`: accepts an account-less active parent of an active family, share-locks the family row and checks again before insert (BR180.19). `library_owner_problem` stays unchanged for signed-in commands.
  - `library_owner_has_rights`: also requires an account; stays granted to no role (BR180.19).
  - Update C17 in `contract-summary.md`.
- [ ] **Step 4: Database tests.** New `tests/database/migration-load-family.test.ts`, `migration-load-todo.test.ts`, `migration-find-parent-run.test.ts`, `migration-load-book.test.ts` and `migration-library-ownerless.test.ts`: the fixed list for each changed or new function ("outdated screen" recorded as not applicable), removal at the same moment (family and parent), the account-less owner cases of `functional-spec.md`, hidden optional profile details, signed-in and anonymous refusals. Add each to `test:database:directory` and `DATABASE_TEST_FILES`; check every listed path exists. Extend `identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts`; update only those existing load tests whose expected behaviour changes. (NFR3.1, NFR3.3, NFR3.4, NFR11.1)
- [ ] **Step 5: File and output layer.** `report.ts` (closed report types with fixed tab, field and reason codes), `reporter.ts` (stable order, exit code), `file-gate.ts` (identity-based repository rule, named fixtures only, size limits, one read into memory), `mapping-reader.ts` (the format above, `zod`, repeated-key scan, fixed codes only). (NFR1.1 to NFR1.3, NFR1.6, NFR1.8, NFR4.2, NFR4.3)
- [ ] **Step 6: Tests for Step 5**, colocated `*.test.ts`: repository, relative, linked and differently capitalised paths (the real capitals case skips where the file system tells them apart; a faked one always runs); size limits; invented names as mapping values and misplaced keys, searched for in all output; repeated key and repeated entry; mapping positions; report order and exit code.
- [ ] **Step 7: Reader and fixtures** (needs the layout input). `layout.ts` (tab and header constants), `workbook-reader.ts` (only the three tabs, plain cells, no formulas evaluated, dates from the stored number and the workbook's 1900 or 1904 setting; confirm the library options that do this), `test-workbook.ts`, `build-fixture.ts`; `tests/fixtures/fictitious/` with `workbook-source.json`, the generated `.xlsx`, `mapping.json` and a short `README.md`; every BR180.17 case; invented contacts on the privacy allowlist, reserved example domains only. (BR180.2; NFR1.4, NFR1.7, NFR6.1 to NFR6.3)
- [ ] **Step 8: Tests for Step 7**: reader cases (text, formatted number, lost zero, scientific notation, both date systems in two time zones, accents and line breaks, formula-like text); `tests/unit/spreadsheet-fixtures.test.ts` (file list, whole-file match, contact checks, and failing cases for an extra file, a changed cell, a hidden author name, a non-example address and an unlisted numeric phone); the `xlsx` import allowlist (`workbook-reader.ts`, `build-fixture.ts`, `test-workbook.ts`, the guard test; never `app/` or `src/`). (NFR1.5)
- [ ] **Step 9: Planning logic (pure).** `tidy.ts` and `source-keys.ts` (BR180.18); `planner-families.ts` (BR180.4 to BR180.7, mapping and parent-count stops, row limit, layout check); `planner-todos.ts` (BR180.8 to BR180.10); `planner-books.ts` (BR180.11, the four-phase order, duplicate rows).
- [ ] **Step 10: Tests for Step 9**: each rule's accept and stop cases, a re-sorted sheet giving identical keys and payloads, shifted row overrides, identical and differing duplicate rows, typed-text owners.
- [ ] **Step 11: Command.** `loader.ts` (only the five functions, bound parameters, one at a time, fixed codes), `runner.ts` (W1 order, guard through `connectLocalStack`, exactly one community, injected seams, own `pg` connect function with the error listener, run record, no retry), `main.ts` (silent shell importing only built-ins, then a dynamic import). Add the `migration:load` script to `package.json`. (BR180.1, BR180.3, BR180.13 to BR180.15; NFR1.1, NFR3.2, NFR5.1 to NFR5.3)
- [ ] **Step 12: Tests for Step 11.** Script tests with fakes: guard refusals, zero and two communities, forced reader, database, connection, unexpected and background errors with all output searched for fixture values, no new file left, run record rules. Database tests `migration-run.test.ts` (full run over the invented workbook, second and re-sorted run, a real connection break then a clean rerun, removal of loaded records, loaded details hidden from another parent) and `migration-load-timing.test.ts` (20 families, 200 to-do rows, 100 books; prints the time, no time limit). Add both to both lists. (NFR5.1, NFR5.2, NFR6.5, NFR11.1)
- [ ] **Step 13: Local code scan and settings.** Widen `scanSast` in `scripts/verification/scan-core.ts` to the non-test files of `scripts/spreadsheet-load/`, with a test in `scan-artifacts.test.ts`.
- [ ] **Step 14: Documentation, traceability and checks.** README section: preparation, mapping format with invented examples, the start command, reading the report, "Starting Over" with the leftover-account step, and the permanent-deletion limit (check `readme-commands.test.ts`). Then `code-summary.md`, `traceability.json`, `source-manifest.json`, and the checks in `unit-test-instructions.md`, including the timed run's measured time. The full `npm run verify:local` belongs to Build and Test.

## Fixes After the Unit Checkpoint

Steps 1 to 14 are built. The owner asked for the two open review points R-02 and R-04 to be fixed. No database change and no new dependency.

- [ ] **Step 15: Name the record that failed to load (review point R-04; BR180.13, NFR4.2).**
  - `report.ts`: the run report gets one optional value, the failed load: tab code and row numbers only. It is not a refusal and changes no count, so the run record is unchanged.
  - `runner.ts`: one helper covers both sending a family, task or book and reading its answer, so an unexpected answer is named too. The rows come from the planned record, never from the error. A failed book owner lookup was left naming no row; Step 17 changes that.
  - `reporter.ts`: one line, `failed while loading: <tab> rows <numbers>`, just before the run failure.
  - Tests (`runner.test.ts`, `reporter.test.ts`): a forced failure for each of the three kinds and an unexpected answer; each checks tab and rows and searches all output for the invented workbook's values; counts and the run record are unchanged. Run the script tests only.
  - README "Reading the report": explain the new line.
- [ ] **Step 16: Warn before the database tests (review point R-02).** The warning and the one-worker-copy command are now in `unit-test-instructions.md`; confirm the README does not tell anyone to run these suites without the same warning. Then update `code-summary.md`, `traceability.json` and `source-manifest.json`.
- [ ] **Step 17: Name the rows when a book owner lookup fails (review point R-17; BR180.13, NFR4.2).**
  - `runner.ts`: if the parent lookup, or reading its answer, throws, record the books tab and the rows of every planned book that uses that owner cell, taken from the plan, never from the error.
  - Tests (`runner.test.ts`): replace "names no row when a book owner lookup fails" with a thrown lookup and an unexpected lookup answer, with an owner used by two books; check tab and rows, unchanged counts and run record, and that no cell value is printed. README "Reading the report": cover the lookup.
- [ ] **Step 18: Check every fixture text file for contacts (design review points on NFR1.5).** `tests/unit/spreadsheet-fixtures.test.ts`: the e-mail and long-number checks also read the whole text source (extra properties included) and the README; a digit run made only of zeros is a cell number format and passes. Add tests showing it fails for an unlisted number in the README and in an extra source property. If a committed fixture file then fails, report it; do not weaken the check.
- [ ] **Step 19: Finish the documents.** `unit-test-instructions.md`: print the "Existing tests" database command with `--test-name-pattern="in worker_3"` if every file in it supports that filter; where one does not, say which and that it empties `public`. Add a mapping reader test only if a lookup table lacks a repeated-entry test. Update `code-summary.md` and `traceability.json` (and `source-manifest.json` if the file list changes). `code-summary.md` records that a full check on the code before Steps 17 to 19 passed on 2026-11-27 (line coverage 94.56, branches 87.98, functions 94.95) and that the check on the final code is still to run.

## Not in This Plan

- No screen, no hosted loading, no change to who may sign in.
- No use of the real or anonymised workbook. The owner's trial run happens later by hand, after the anonymiser is fixed, re-run and checked; until then, reading the real layout is **not verified**.
- Nothing is committed or pushed without the owner asking.

## Story Traceability

| Acceptance criterion | Steps |
|---|---|
| AC18.1.1 (what is read and loaded) | 3, 7, 9, 11, 12 |
| AC18.1.2 (bad rows reported without values) | 5, 6, 9, 11, 12 |
| AC18.1.3 (running again creates nothing twice) | 3, 4, 9, 10, 12 |
| AC18.1.4 (families come from the mapping) | 5, 7, 9, 10 |
| AC18.1.5 (invented data in automatic checks) | 7, 8 |
