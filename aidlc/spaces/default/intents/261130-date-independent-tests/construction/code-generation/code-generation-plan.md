# Code Generation Plan: Date-Independent Tests

## Summary

- Builds: tests that set their own dates, plus a hand-run command that runs the database tests on a pretend date.
- Touches: `tests/database/`, `tests/browser/`, a new moved-clock script under `scripts/db/`, `package.json` and `README.md`; no app code, migrations or seed script.
- Tests: the affected database and browser tests are fixed, a small unit test covers the new command, and the full database lists run on two pretend dates (you are asked before each run that wipes local app data).

Requirement IDs refer to `inception/requirements-analysis/requirements.md`. There are no user stories. Merge deadline: before 2026-12-19 00:00 Budapest.

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "Implement each testable layer, then write and run its tests before moving to the next layer.",
  "scope": "bugfix",
  "test_strategy": "minimal",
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
    "strategy": "minimal",
    "strategy_volume": [
      "One verifiable test per requirement at the narrowest effective level.",
      "At least one happy-path unit test per component.",
      "Unit tests are the default; a bugfix/security scope floor may require an integration or E2E regression when that is the narrowest level that reproduces the defect."
    ],
    "scope_floor": [
      "Include a targeted regression for the bug or vulnerability.",
      "Keep the existing test suite green."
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
  "input_sha256": "sha256:2390039bf0456d41c13d316741130eeb575a911e459546cee91ca94701c82ecf",
  "contract_sha256": "sha256:e9c854378bbfecf6be174a1414cf80a79d577dd8488d9613db49a703860232fd"
}
```

There is no app layer to implement. The only layers touched are database tests, browser tests and one local tool.

## Rules for Every Step

- Work on branch `fix/date-independent-tests`. No commit, push or pull request. Leave the older uncommitted audit files alone.
- Do not change app code, migrations, the seed script, seed-year checks or any product or time limit.
- Run database tests on worker copies only. Before running a file, confirm the name filter really keeps it off `public`. If a file or command cannot be kept off `public`, stop and report it; the owner is asked before each such run.
- No test is deleted, skipped or weakened. The one exception is FR1.4.
- Dates come from the current date. Prefer existing helpers (`tests/database/swaps-timing-year.ts`, the year relative to `school_today()` in `swaps-races`, `dates()` in `animal-year-pick`, `recurring-support` offsets, `tests/browser/support/dates.ts`). Do not move the shared `YEAR_1` for all tests.
- For each changed file, add to the change notes (`code-summary.md`): where its dates come from, why no fixed date or school year can make it fail later (FR1, FR2), and the review of all seven weekdays and just before and after midnight for each new date calculation (NFR2).

## Steps

### Moved-clock method first

- [ ] Step 1: Check the runner. Confirm the stack is running, confirm the worker-copy name filter on one file, and record the exact commands in `unit-test-instructions.md`. Record the current result of the in-scope database files on worker copies as the baseline.
- [ ] Step 2: Try ways to move the clock, in this order, and stop at the first that meets FR3.3. Keep each trial short and undo it if it fails.
  - (a) `libfaketime` inside the local stack's database container, so the whole database server sees the pretend date.
  - (b) The same on a throwaway database container made from the same image, leaving the app's database untouched.
  - For the test process's JavaScript time: a test-only preload (`node --import`) that shifts `Date`, set to the same date.
  - A database-only `now()` stand-in does not meet FR3.3 (it misses `current_date` and `clock_timestamp()`), so it is not accepted as proof.
  - Never change the Mac's or Docker's system clock (NFR3). Anything that would need that, or a new download or installed package, is reported before it is done.
  - If neither works, stop and report: the owner decides by 2026-12-07 (FR3.5). Steps 5 to 11 can still go ahead.
- [ ] Step 3: Control run before any test is fixed (FR3.4, the targeted regression): with the pretend date 2027-07-06, run at least one unfixed date-dependent file (for example `weekend-picks` or `info-sections`) on a worker copy and record that it fails because of the date.

### The command

- [ ] Step 4: Build the command (FR3.1, FR3.3, FR3.4, NFR3): `npm run test:database:moved-clock -- <YYYY-MM-DD>` in `scripts/db/moved-clock.ts`.
  - Accept only a valid date and only the local test database; refuse anything else with a clear message.
  - Before any test, check each required clock separately (`now()`, `current_timestamp`, `current_date`, `clock_timestamp()`, `school_today()`, a time-based column default, JavaScript `Date`) and stop if any shows the real date.
  - Remove the pretend clock after success, failure and interruption. At its next start it also clears any leftover; document a manual cleanup step.
  - Allow a named subset of test files, so a single file can run on a worker copy.
  - Then write `scripts/db/moved-clock.test.ts` (date and target validation, command construction, cleanup after failure) and run it. Check cleanup for real after a successful, a failed and an interrupted run.

### Fix the database tests, earliest failure first

After each step, run the changed files on a worker copy on the real date and, if Step 2 worked, on 2027-07-06.

- [ ] Step 5: `weekend-picks-races` (fails 2026-12-19).
- [ ] Step 6: `swaps-propose-answer`, `swaps-for-later-units`, `notifications-functions`. The two clock-change tests keep covering a spring and an autumn clock change calculated from today, including the day-after reminder case (FR1.1).
- [ ] Step 7: `animal-slot-races`, `weekend-picks`, `rota-contracts`, `swaps-rota`, `swaps-picks`, `rota-checks`, `data-adapters` and their shared helpers.
- [ ] Step 8: `animal-checks`, `animal-fair-share`, `animal-calendar-slots`, `animal-sign-up-give-up`, `info-links-duty-card`.
- [ ] Step 9: `info-sections`, `swaps-admin`, `library-for-later-units`, `removal-reads` (its large-data timing test sets up its own dates; no limit changes).
- [ ] Step 10: `library-timing` sets up its own dates; show, for example from the row counts it measures, that it still does real work under the pretend dates (FR1.2).
- [ ] Step 11: `seed.test` (FR1.3, FR1.4). It still runs the unchanged seed and works out expectations from today:
  - weekend picks: expect as many as there are eligible future weeks, up to six (this includes the one-to-five case, review finding R-12), and check that each pick moved one opening; with none left, expect none;
  - treat the water-week check and any other check that needs future weeks of the seed year the same way;
  - in the change notes, list each check that lapses, from which date, and which relative-date database test still covers the rule; add or extend one if none does;
  - run `seed.test` once more on a pretend date inside the one-to-five period (about the end of May 2027; confirm the date from the seed data) and record it (FR3.5 applies if the clock cannot be moved).

### Fix the browser specs

- [ ] Step 12: CI specs `swaps`, `rota` (weekend picker), `animal-care` (first and teacher tests), `recurring` (bottle line) get dates relative to today, set in their own seeded copy. Run them in the normal browser run (FR2).
- [ ] Step 13: Screenshot specs `swap-screenshots`, `recurring-screenshots`, `rota-screenshots`: same fix, run each once by hand, and open the pictures to confirm the intended screens with no error or unexpected empty page (FR2).

### Wrap-up

- [ ] Step 14: Guards and docs: name the new command and its cleanup step in `README.md`; keep both database test lists matching (new database test files go in both); update the pinned production file count only if the new script changes it; run type check, lint, format check and `npm run test:scripts`.
- [ ] Step 15: Moved-clock inventory: run all `test:database:*` list files on 2027-07-06 and 2027-10-05. **This wipes local app data, so the owner is asked before each run.** Fix any further date failure (FR4.2) and rerun. A failure caused only by the clock method is recorded with its cause and needs the owner's acceptance; the test is not weakened (FR3.6). Record both results and which clocks moved and which stayed real (FR3.2, FR3.3).
- [ ] Step 16: Write the change notes and `traceability.json`.

`npm run verify:local` on the real date (FR4.1) runs in Build and Test, after asking the owner because it wipes local app data. The pull request with the input document (FR5) is opened only after the owner agrees.

## Traceability

| Requirement | Plan steps |
|---|---|
| FR1, FR1.1 to FR1.4 | 5 to 11 |
| FR2 | 12, 13 |
| FR3.1 to FR3.6 | 2 to 4, 15 |
| FR4.1 | Build and Test |
| FR4.2 | 15 |
| FR5 | After Build and Test, with the owner's agreement |
| NFR1, NFR2 | Every fix step, 16 |
| NFR3 | 2, 4 |
