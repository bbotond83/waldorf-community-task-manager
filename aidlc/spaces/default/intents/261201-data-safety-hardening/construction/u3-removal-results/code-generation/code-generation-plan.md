# Code Generation Plan: U3 Removal results and small leaks

## Summary

- Builds: a predicted outcome in the data protection list, a run that refuses a changed outcome, honest removal messages and result pages, and three small leak fixes (FR6, FR7, FR11)
- Touches: one new migration after `20261083`, `src/data/admin-settings.ts`, `src/data/copy.ts`, `app/admin/_lib/removal.ts`, the data protection page and the two removal and result page pairs
- Tests: two new database test files (fixed six-case lists), updated lifecycle, recurring and catalogue tests, unit tests for messages and keys, and one browser flow update

## Decisions carried from design and its reviews

- **Trial = the run's own steps.** The trial for a family the plain check calls "anonymise" runs `lifecycle_removal_apply('family', id)` and then `lifecycle_family_still_referenced(id)` inside a sub-block that always ends in a deliberate exception carrying the outcome. The rest of `lifecycle_run_core` (key check, locks, account erasure, deletes of rows that `lifecycle_family_still_referenced` does not read) cannot change the outcome, so the trial skips it. The clearing of the family's parents' skipped rows lives inside `recurring_duties_removal_apply` (family branch), so trial and run execute the same code (design review, major).
- **Time bound (NFR6.2, design review).** The existing steps carry their own `set lock_timeout = '5s'`. The trial therefore (1) tries the family row with `for no key update skip locked` and falls back to the plain outcome when it is busy, (2) checks a 3 second budget before each trial (clock read once per list call), (3) caps the trials at 10 families, newest removal first, after the state filter. Worst case stated: 3 seconds of budget plus one trial whose waits are at most 5 seconds each, measured in a test and written into `code-summary.md`. `lifecycle_list` is recreated `volatile`.
- **Cancelled queries.** A statement timeout is not caught by `when others`; the read errors and the screen shows a failed read. A test covers it.
- **Expected outcome.** `lifecycle_run` and `lifecycle_run_core` gain `p_expected_outcome text default null` as the last parameter: drop the six-argument versions and create the seven-argument ones, as `20261081` did. After the steps, when the actual outcome differs, `platform_abort('conflict', 'LIFECYCLE_OUTCOME_CHANGED', {expected, actual})` rolls back everything. The expected outcome joins the repeated-click content, so the same key with another expected outcome is a reused key.
- **Outcome words.** `deleted` and `anonymized` in the run's input and answer; `eligible-delete` and `eligible-anonymize` stay the list's `state`. The application maps between them in one place (`admin-settings.ts`).
- **Past-the-cap family.** The refusal's actual outcome is carried back to the form: the action returns it in the refusal state, the screen shows the changed-outcome message and the next form's expected outcome is the actual one. No new screen.
- **Name lookup.** `candidateName` stops calling the whole `lifecycle_list` before a run: it reads the one family's display name through the existing per-family read (`removal_preview` or the family record), so a run click starts no trials.
- **Assign wrapper (D6).** For a caller who is not a super admin and does not reach the task's group, the standing check is skipped and the command's one denial answers for every family. For a caller who reaches the group, the standing check is scoped to the caller's community. No row lock is added.
- **Constraint.** The recurring-rows constraint over `skipped_by_account_id` is found from the catalogue and replaced by a named one: an account id is required only while the removed flag is false. Rows already flagged removed that still hold an account id are cleared in the same file.

## Steps

### Project structure and production configuration skeleton

- [x] Step 1: Create `supabase/migrations/20261084_removal_outcome_and_leaks.sql` (begin/commit like its neighbours) with sections: the constraint and the data fix, the recurring step, the outcome trial helper, the list, the run and its core, the assign wrapper, function rights.

### Verify the existing test runner and record the unit-scoped command

- [x] Step 2: Confirm the database test command on the `worker_3` copy and the unit test command (see `unit-test-instructions.md`); confirm every file named there exists.

### Data model / database behavior: implement

- [x] Step 3: Constraint (BR7.3): drop the old `recurring_occurrences` check found by catalogue lookup, add the named replacement (account id required only while `skipped_by_removed` is false), clear `skipped_by_account_id` on rows already flagged removed.
- [x] Step 4: `recurring_duties_removal_apply`, parent branch: also set `skipped_by_account_id = null` for rows the parent skipped (BR7.1). Family branch: for rows skipped by any parent of the family, clear `skipped_by_parent_id` and `skipped_by_account_id` and set `skipped_by_removed = true` (BR7.2), keeping the family's lock order (family row, schedules ascending, occurrences ascending). Check which existing tests pin the old family-branch rule.
- [x] Step 5: Helper `lifecycle_outcome_trial(p_family_id uuid, p_budget_started timestamptz)` (volatile, security definer, no grant): skip when the 3 second budget is spent or the family row is busy (`skip locked`); otherwise open a sub-block, run `lifecycle_removal_apply('family', id)`, read `lifecycle_family_still_referenced`, raise a deliberate exception with the outcome, catch it and return the outcome; on any other caught error return null (plain outcome).
- [x] Step 6: Recreate `lifecycle_list(text)` as `volatile`: same checks and filter, plus, for the first 10 `eligible-anonymize` rows (newest first), the trial's outcome as the row's `state`; the state filter applies to the final state (read plain first, then trial, then filter).
- [x] Step 7: Drop and recreate `lifecycle_run_core` and `lifecycle_run` with `p_expected_outcome`; add the comparison after the steps and the outcome decision; include the expected outcome in the repeated-click content; the answer carries `outcome`, `expected_outcome` and `actual_outcome` where relevant.
- [x] Step 8: `assignment_assign` wrapper (from `20261053`): skip the standing check for a non-super caller who does not reach the task's group; scope the standing check to the caller's community otherwise.
- [x] Step 9: Function rights: `revoke all` then explicit `grant execute` for every new or replaced function, same roles as before (`lifecycle_run` and `lifecycle_list` to `authenticated`; helpers to nobody).

### Data model / database behavior: tests

- [x] Step 10: `tests/database/lifecycle-outcome.test.ts` (new): BR5 fixed list (allowed: delete family, anonymise family, a family whose only reference is a skipped row shown as delete and run as delete; refused: blocked, no confirmation, changed outcome with nothing stored and no audit row and the key reusable; out of reach: a non-super caller denied list and run; outdated screen: `LIFECYCLE_STALE`; repeated click: same key replays with `outcome`, another expected outcome is a reused key; two at once: forced overlap of a reference-adding command between list and run, trial against a removal command both orders, two list reads at once, list against a run of the same family), the trial leaves nothing behind (rows, audit, notices, locks, a forced failing trial, a statement timeout), the cap and its order, the past-the-cap refusal then success, and the outcome words matching the application type.
- [x] Step 11: `tests/database/lifecycle-small-leaks.test.ts` (new): BR6 (allowed for super admin and a reaching coordinator; refused; out of reach with missing, existing and other-community family compared field by field; outdated screen; repeated click; family removed during the assign), BR7 (clear and flag, constraint passes and refuses a row with neither, skip against removal of the same parent both orders, guard test matching every column ending in account id, backfill row), BR8 (the open-request answer body holds the code only).
- [x] Step 12: Update existing database tests that pin the old behaviour: `tests/database/lifecycle.test.ts`, `removal-lifecycle.test.ts`, `removal-texts.test.ts`, `recurring-core.test.ts`, and any caller of the six-argument run signature (`family-fingerprint-block.test.ts`, `sign-in-erasure.test.ts`, `load-and-sign-in-flows.test.ts`, `restore-reinvite.test.ts`, `removal-support.ts`); extend `tests/database/identity-catalogue.test.ts` (elevated-function list, policy tests, scope-probe decisions) and `src/data/notification-use-cases.test.ts` for the new helper and the changed signatures.
- [x] Step 13: Register both new files in `test:database:directory` in `package.json` and in `scripts/db/shuffled-tests.ts`; check every listed file exists; add any test e-mail address to `scripts/verification/privacy-allowlist.json`; use `worker_3.` address prefixes and dates relative to today so `test:database:moved-clock` passes.

### Repository / data access: implement and test

- [x] Step 14: `src/data/admin-settings.ts`: carry `expectedOutcome` in the run request, map list states to run outcome words in one place, return the changed-outcome refusal with both outcomes, and replace the whole-list name lookup (`candidateName`) with the one-family read.
- [x] Step 15: Tests next to it: `src/data/admin-port.test.ts` (request carries the expected outcome; refusal carries both outcomes; name lookup does not call the list), `src/data/erasures.test.ts` only if its fixtures use the run signature.

### Business logic: implement and test

- [x] Step 16: `src/data/copy.ts`: Hungarian texts: unknown-outcome message (says the outcome is unknown, where to check, that trying again is safe), changed-outcome message (nothing changed, reload), named confirmation and button for "törlés" and "anonimizálás", success messages per outcome. No names, addresses or record text.
- [x] Step 17: `app/admin/_lib/removal.ts`: `removalFailed` says unknown outcome for unexpected failures; refusals the database chose keep their own words; the log line keeps operation, code and request key only; a three-way record read helper (removed, not removed, could not check) with each page part on its own read.
- [x] Step 18: Tests: unit tests for `removal.ts` and `copy.ts` (messages, no personal data, the log call, the three-way read, each part standing alone).

### API / endpoint: implement and test

- [x] Step 19: `app/admin/advanced-actions.ts` and the removal actions: stable key `remove:<kind>:<id>:v<version>` built from the record's id and version (no `randomUUID` in the form), expected outcome sent with the run, changed-outcome refusal returned to the screen with the actual outcome.
- [x] Step 20: Tests: the key is the same on a redraw and changes with the version; the action sends the expected outcome; the repeated send replays the stored answer with the sign-out and erasure follow-up.

### Frontend behavior: implement and test

- [x] Step 21: Screens: the data protection page `app/admin/adatvedelem/page.tsx` and `app/admin/_components/RemovalForm.tsx`, `RemovalResult.tsx` (named confirmation and button, changed-outcome state), the family and parent removal pages and their `eredmeny` result pages (three-way read, independent parts). Keep class names and measurements.
- [x] Step 22: Tests: update the browser flow and component tests that pin the old fixed confirmation or result text; add cases for the named confirmation, the unknown-outcome message and the changed-outcome state. Owner review screenshots of the changed messages and labels are produced in Build and Test; check them for error pages before sending.

### Environment/build configuration

- [x] Step 23: Run on `worker_3` copies only: the two new files, the updated files, `test:database:shuffled` and `test:database:moved-clock` for the new files; then `npm run verify:local` with TMPDIR and env set and leftover `next-server` stopped.

### Documentation and traceability

- [ ] Step 24: Write `code-summary.md`, `source-manifest.json` and `traceability.json` (every `FR6.x`, `FR7.x`, `FR11.x`, `BR` and `NFR` id of this unit mapped to an existing file).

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
      "text": "- ALWAYS treat current executable test and coverage results as authoritative when historical summaries contain stale counts (learned 2026-08-06) \n- ALWAYS include security and performance instructions when explicit NFR or privacy risks require them, even under Standard strategy (learned 2026-08-06) \n- ALWAYS report provisioned environment checks as outstanding evidence until they are executed against real integrations (learned 2026-08-06) \n- ALWAYS block CI on high and critical dependency vulnerabilities (learned 2026-08-06) \n- ALWAYS stop leftover app servers (pkill -f next-server) before a full npm run verify:local, because a leftover server on port 3100 can block the browser runs. (learned 2026-11-14) \n\n- ALWAYS add every phone number or e-mail address used in a test to scripts/verification/privacy-allowlist.json, or the privacy scan fails the verification run. (learned 2026-11-14) \n\n- ALWAYS check owner-review screenshots for error pages before sending them, because a wrong address in the screenshot script silently shows an error screen instead of the intended screen. (learned 2026-11-14) \n\n- ALWAYS extend tests/database/identity-catalogue.test.ts (elevated-function list, policy-test list, scope-probe decisions) and src/data/notification-use-cases.test.ts when a new database function or table is added, or they fail on the new objects. (learned 2026-11-17) \n\n- ALWAYS check that every file listed in the test:* scripts exists after editing those lists, because node --test skips a mistyped path without failing. (learned 2026-11-26) \n\n- ALWAYS set TMPDIR=\"$(getconf DARWIN_USER_TEMP_DIR)\" before the full check on the owner's Mac, because a long session TMPDIR likely stops the temporary test database from starting. (learned 2026-11-27) \n\n- ALWAYS run a unit's database tests only on separate worker copies unless the owner approves wiping the main (public) data, because an unfiltered test file can empty it. (learned 2026-11-27) \n\n- Speed checks must not depend on today's date: set up the dates they need in their own test data (learned 2026-11-28)"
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
  "input_sha256": "sha256:cb618ee4f559bf842694cbdd82431988b1746fea2e40bb69cbc91f11ebfa30df",
  "contract_sha256": "sha256:6d190d6612e9ec935d897ff07ba758c6e53617d1c0a48f0b837c98d14b2a16dc"
}
```
