# Code Generation Plan: U5 Missing two-at-once and clock-change tests

## Summary

- Builds: new database tests only: checklist and cancellation two-at-once races, weekend first-pick races (both picking jobs), checklist clock-change checks, animal-care clock-change and give-up-limit checks. No product code or migration unless a test finds a defect.
- Touches: four new files in `tests/database/`, a small clock-change support addition if the existing helpers lack one, the `test:database:*` scripts in `package.json`, `scripts/db/shuffled-tests.ts`, `scripts/verification/privacy-allowlist.json`.
- Tests: about 60 database tests (each race case in both orders, each clock-change case on the change day and the days either side), run on worker copies only.

## Sources and scope

- Unit: `u5-missing-tests` (owns FR12.1 to FR12.5, FR13.1, FR13.2). No stories exist, so steps map to requirements and rules BR1.1 to BR7.1.
- Design: `functional-spec.md` (D1 to D5, W1 to W4), `rules.md`, NFR design (`reliability-design.md` R1 to R5, `security-design.md` S1 to S4, `performance-design.md`, `observability-design.md`). Infrastructure Design was skipped (no infrastructure change).
- Test strategy `standard`, scope `classic`. The 80% coverage floor counts TypeScript under `app/`, `src/`, `scripts/`; U5 adds none, so coverage must simply stay at or above its current value.
- Database tests run only on a worker copy (`--test-name-pattern="worker_3"`), never on the main data (project rule). New test groups are named `... in <schema>` through the existing `DIRECTORY_SCHEMAS` loop so the worker pattern selects them.
- Existing helpers found while planning (reuse, do not copy): `callAndHold` and `waitUntilBlocked` in `removal-support.ts`; `pickCommand`, `pickInvariantProblems`, `publishedWeekend`, `slotOf`, `indoorReassignment` in `weekend-picks-support.ts`; `nextClockChange`, `runningSchoolYear`, `mondayBefore`, `assertClockChange`, `daysFromToday` in `relative-dates.ts`; `checklist-support.ts`, `animal-support.ts`, `notifications-support.ts`. This makes the design's "move the pick race helpers into a support file" step unnecessary unless Step 1 finds a helper still private to `swaps-races.test.ts`; then it moves (one deviation, recorded in `code-summary.md`).
- Overlap with existing tests: `weekend-picks-races.test.ts` already has clock-change time-boundary cases for picks in spring; new files add only what rules BR4.x, BR5.x, BR6.x name that no existing test covers (Step 1 lists the gaps).

## Stop conditions (surface to the owner, do not work around)

- S1. A new test fails against a rule kept as current and the fix is not obvious or changes behaviour: stop; the design says a clear defect is fixed here with a regression test (new forward-only migration after `20261083`), an unclear rule goes to the owner first.
- S2. An existing test would have to change its assertion to stay green.
- S3. A forced-overlap case cannot be made to wait on the named lock (the design's lock assumption is wrong): stop and report.

## Steps

### Layer 0: Baseline and gap list

- [x] Step 1. On `worker_3`, run the existing `checklist-claims-races`, `checklist-claims`, `weekend-picks-races`, `swaps-races`, `swaps-picks`, `animal-slot-races`, `animal-sign-up-give-up`, `checklist-timing` files and record they are green. Read them and the helper files above, and list in `code-summary.md` which BR cases are already covered and which are the gaps. Record the exact commands in `unit-test-instructions.md`. (NFR3.1, NFR1.2)

### Layer 1 tests: checklist and cancellation races (test-after, no product change)

- [x] Step 2. `tests/database/checklist-event-races.test.ts` (FR12.1 to FR12.3): for each of BR1.1, BR2.1, BR2.2, BR3.1 and BR3.2, hold the named lock with `callAndHold`, confirm the other call waits with `waitUntilBlocked`, release, and run both orders; assert exact answers (`TASK_DONE`, `CHECKLIST_TASK_UNAVAILABLE`, `TASK_HAS_CLAIMS`, `EVENT_CLOSED`), the final rows, no database error, and for BR3.2 that the claimant is among those told. Each case also states its slot in the fixed list (allowed, refused, out of reach, outdated screen, repeated click, two at once) or a recorded reason it cannot apply. (BR1.1 to BR3.2; NFR1.2, NFR2.3, NFR2.4, NFR5.10, NFR6.15)

### Layer 1 tests: weekend first-pick races

- [x] Step 3. `tests/database/weekend-pick-first-races.test.ts` (FR12.4, FR12.5): for the indoor-cleaning and the front-garden job, and for each of swap acceptance, admin reassignment and approved cancellation, force both orders with the slot places as the held lock (as in W2); assert BR4.1 to BR4.6 (refusal `authorization_denied`, pick moved or undone, slot holder and `source`, one `weekend_pick_reminder` only when no pick existed), then `pickInvariantProblems` is empty (BR4.7). Pick cases whose new family is the weekend's own family are included (BR4.2, BR4.4). Only before the weekend's Saturday. (BR4.1 to BR4.7; NFR2.3, NFR2.4, NFR6.15)

### Layer 1 tests: clock-change checks

- [x] Step 4. `tests/database/checklist-clock-change.test.ts` (FR13.1): using `nextClockChange("spring")` and `nextClockChange("autumn")`, cover the change day, the day before and the day after: deadline against the event's Hungarian end day (BR5.1, field `deadline` / `after_end`); chosen time read back at the same Hungarian clock time and `outside_event` (BR5.2); the daily lead-notice and unclaimed-task checks run with an explicit `now`, one notice per once-key and parent, none before the window, none on a second run (BR5.3). (NFR4.2, NFR6.15)
- [x] Step 5. `tests/database/animal-care-clock-change.test.ts` (FR13.2): slot start at the configured local time and end one hour later on the days around each change (BR6.1); the empty-slot reminders for D+1 to D+3 and the D+1 alert with once-keys, none on a second run (BR6.3); the fair-share check tested on a first weekday of a month, not near a change (BR6.3). Give-up limit pinned (BR6.2, W4): for a Monday slot after each change and a Friday slot before it, the cut-off is the slot's start minus 24 hours (computed from the slot, never from now); allowed one minute before, `SLOT_GIVE_UP_TOO_LATE` one minute after, and the slot list's can-give-up flag agrees at both moments. Create the animal calendar for a school year that has none. Update the existing give-up too-late test only if it pins "now plus 24 hours". (NFR4.2, NFR4.3, NFR6.13)

### Defect handling

- [x] Step 6. If a test in Steps 2 to 5 fails against a current rule: stop that test (S1), write the fix as a new migration `20261084_*.sql` copied from the function's latest definition, keep the failing test as its regression test, extend `identity-catalogue.test.ts` if a function is added, and record it in `code-summary.md`. With no failure, no migration is written. (BR7.1; NFR6.14)

### Registration and checks

- [x] Step 7. Register the four new files by hand in their `test:database:*` script in `package.json` and in `scripts/db/shuffled-tests.ts`; confirm every listed path exists. Add every address or number the new tests use to `scripts/verification/privacy-allowlist.json`. (NFR3.4, NFR5.11)
- [x] Step 8. Run the four new files on `worker_3`, then under the moved clock: `npm run test:database:moved-clock -- <pretend date> --name-pattern "in worker_3" <the four files>`, once with a date before the next March change and once after it. Record the results and whether `public.sign_in_attempts` kept future-dated rows (the owner is told to clear them if so). (NFR4.2, NFR5.11)

### Environment, documentation and traceability

- [x] Step 9. Environment/build: none. Run `npm run typecheck`, `npm run lint`, `npm run format:check` on the changed files; before any full `npm run verify:local` (Build and Test) set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, load `.env.database.local` and the app settings, stop leftover `next-server` processes, and have the owner's approval for the main-data wipe. (NFR3.1)
- [x] Step 10. Documentation and traceability: write `code-summary.md` (gap list, test counts, deviations, any defect), `source-manifest.json`, `traceability.json` (every FR12.x, FR13.x, BR and NFR id with an existing file as target). No screenshots (no screen change).

## Traceability (requirement to step)

| Requirement | Steps |
|---|---|
| FR12.1 to FR12.3 | 2 |
| FR12.4, FR12.5 | 3 |
| FR13.1 | 4 |
| FR13.2 | 5 |
| BR7.1, NFR6.14 | 6 |
| NFR1.2, NFR2.3, NFR2.4 | 1, 2, 3 |
| NFR3.1, NFR3.4, NFR4.2, NFR4.3, NFR5.10 to NFR5.12 | 1, 4, 5, 7, 8, 9 |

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
