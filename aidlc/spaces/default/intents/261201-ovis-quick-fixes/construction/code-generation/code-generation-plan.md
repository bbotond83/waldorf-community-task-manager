# Code Generation Plan: Ovis tábla quick fixes

## Summary

- Builds: refuses an admin weekend pick if the week moved to another family; new "all done" text; privacy hint on both sign-up note boxes; dependency audit update
- Touches: one new database migration, the admin pick list and its layers, two screen files, `package-lock.json`, existing test files
- Tests: about 12 new or extended checks (database on a worker copy, data and screen tests), plus the full `npm run verify:local`

Source: `inception/requirements-analysis/requirements.md` (FR1 to FR4, NFR1 to NFR4, NFR2.1). There are no user stories; each step names its requirements. Open review point R-09 is settled in Step 4.

## How the admin pick fix works

- The admin list also returns the picking family's ID, and the form sends it back with the pick.
- New migration `supabase/migrations/20261078_weekend_pick_assign_family.sql` drops the four-input `weekend_pick_assign` and creates it with a fifth input, `p_expected_family_id uuid`, then `revoke all` and `grant execute ... to authenticated`. A missing family ID is `validation` / `request_invalid`. The ID is part of the repeated-click fingerprint.
- `rota_lock_families` and `weekend_pick_step` are called as today. No lock is added and `weekend_pick_step` is not changed (NFR1).
- After the step returns (its locks still held), the function re-reads the week's family. If it differs from `p_expected_family_id`, it stops with `conflict` / `VERSION_CONFLICT`, which undoes the step's changes. The same applies when the step reports "nothing changed".
- If the step itself refuses, the function re-reads the family and answers `VERSION_CONFLICT` when it differs. The step's row locks are released by then (the family locks stay), so this path reads the latest committed family; it always ends in a refusal.
- Access checks run first as today. The function then checks the slot itself, before calling the step: unknown or missing is `request_invalid`, `shelter_cleaning` is `WEEKEND_SLOT_NOT_PICKABLE`. So input refusals always come first, also for a week that needs no pick (FR1.3).
- The notice then goes to the parents of the verified family.
- The same migration replaces `weekend_unpicked_list` so both of its parts also return `family_id`.

## Steps

- [ ] Step 1: Check the existing test runners with the commands in `unit-test-instructions.md` before changing code. No new test configuration. (NFR3)
- [ ] Step 2: Write the new migration `20261078_weekend_pick_assign_family.sql` as described above. Applied migration files are not edited. (FR1.1 to FR1.4, FR1.6, NFR1)
- [ ] Step 3: Update existing database tests and helpers to the new input: `weekend-picks-support.ts`, `weekend-picks.test.ts`, `weekend-picks-races.test.ts`, `data-adapters.test.ts`, and the signature in `rota-contracts.test.ts`. (FR1.4, NFR2)
- [ ] Step 4: Add database tests to `weekend-picks.test.ts` and `weekend-picks-races.test.ts`, then run them on the `worker_3` copy only. No new test file, so the test lists in `package.json` and the shuffled run stay as they are. (FR1.1 to FR1.5, NFR2, NFR2.1, NFR3)
  - Allowed: the shown family matches; the pick succeeds and that family's active parents get the notice.
  - Refused and out of reach: a non-super-admin and a week of another organisation are refused as today; a missing family ID is refused as invalid.
  - Outdated screen: an old place version is refused as today; a week moved after the screen was loaded gives `VERSION_CONFLICT`, with no pick, no changed duty place, no success audit record and no notice to either family.
  - Which refusal wins: the week has moved to a family that needs no pick; the result is still `VERSION_CONFLICT`.
  - Repeated click: the same request twice gives one pick and one notice. After a family-change refusal, a pick for the new family succeeds.
  - Two at once, forced order: the admin pick waits on the locks while a reassignment of the week commits first; then the pick is refused. Reuse the lock-waiting technique of the existing race tests, with no fixed sleep.
  - List to pick (R-09): for every listed week that is still open and has a free slot, the list's family ID is the picking family, it differs from the weekend family, and a pick sent with it succeeds. The test data has at least one such week.
- [ ] Step 5: Carry the family through the layers: `UnpickedItem` in `src/application/contracts.ts`, the `assignSlot` input in `src/application/rota-facade.ts`, and `src/data/rota.ts` (read `family_id`, send `p_expected_family_id`). (FR1.1)
- [ ] Step 6: Update and run `src/data/rota.test.ts` and `src/application/rota-facade.test.ts`, plus any test data that builds these shapes (for example `tests/support/request-world.ts`). (FR1.1, NFR3)
- [ ] Step 7: In `app/admin/_components/UnpickedList.tsx` add a hidden `familyId` field and include the family ID in the request key (`assign:<week>:<job>:<family>:v<version>`). In `app/admin/rota-actions.ts`, check the ID, pass it on, and confirm the key check accepts the longer key. `VERSION_CONFLICT` must show "Az adatok időközben megváltoztak. Töltse újra az oldalt." The screen looks the same. (FR1.1, FR1.2, FR1.5)
- [ ] Step 8: Extend and run screen tests: the form sends the shown family (`tests/integration/rota-weekend.test.tsx`), and a `VERSION_CONFLICT` answer from the admin action reaches the admin as that sentence. (FR1.2, NFR3)
- [ ] Step 9: In `app/_checklists/ChecklistScreens.tsx` change the `checklist-all-done` box to "Minden kész: jöhet a záró kör.", keeping its class names, test ID and display conditions. Assert the exact text in `tests/integration/checklist-screens.test.tsx` and run it. (FR2.1 to FR2.3)
- [ ] Step 10: In `app/_events/EventForms.tsx` give the note box on `SignupAddForm` and `SignupChangeForm` the approved hint: "Például mikor érkezel, vagy miben segítenél. A megjegyzést a neveddel együtt minden bejelentkezett felhasználó látja, a pedagógusok is." Assert it on both forms in `tests/integration/event-screens.test.tsx` and run it. (FR3.1, FR3.2)
- [ ] Step 11: Run `npm audit fix` without `--force`, then `npm audit`, the pinned-version test, lint, format check and type check. Report any remaining finding with its reason; do not force it. (FR4.1 to FR4.3)
- [ ] Step 12: Run all unit and screen tests (`npm test`) and the type check, and record in the code summary what was run and what was left for Build and Test. The full `npm run verify:local` runs in Build and Test and needs the owner's approval first, because it wipes the local main (`public`) data. (NFR4)

### Changes requested at review ("Fix both in code": R-02, R-03)

- [ ] Step 13: In `20261078_weekend_pick_assign_family.sql` (not yet merged or applied to `public`, so still editable) add the slot check before the call to `weekend_pick_step`, drop the then unneeded input-code exception in the refusal handler, and correct the comments about which locks are held. `weekend_pick_step` is not changed and no lock is added. (FR1.3, NFR1)
- [ ] Step 14: In `tests/database/weekend-picks.test.ts` add a regression: the week has moved to a family that needs no pick, and an unknown, missing and `shelter_cleaning` slot each get the input refusal with nothing changed. Rebuild the `worker_3` copy with `npm run db:worker -- worker_3 --reset` so it takes the edited file, then run the five database files on `worker_3` only. (FR1.3, NFR2, NFR3)
- [ ] Step 15: Run lint, format check and type check. (NFR4)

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
