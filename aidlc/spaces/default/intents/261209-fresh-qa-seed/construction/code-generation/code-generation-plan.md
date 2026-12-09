# Code Generation Plan: Fresh QA stack seed

## Summary

- Builds: `qa:prepare` seeds the large set and builds the QA actor list from the same size; a data check after seeding that proves the stack holds what the independent suite needs; an audit of the independent specs for draft-plan or 6-family assumptions
- Touches: `scripts/qa/cli.ts`, new `scripts/qa/seed-plan.ts` and `scripts/qa/seed-check.ts` (+ their tests), possibly `tests/independent/browser/*.spec.ts` (only where FR2.1 finds a draft-plan assumption), `package.json` test list
- Tests: about 6 new unit tests (seed size and actor-list drift, data-check pass and each failure), plus the existing suite kept green; real proof is one clean-stack `qa:browser` run
- No product code, migration or database function changes.

Scope: bugfix, zero-Unit, brownfield. Requirements: FR1-FR3, NFR1-NFR5 in `inception/requirements-analysis/requirements.md`.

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

Layers that do not apply (database behavior, repository, API, frontend) are omitted: this change touches QA tooling and test code only. The methodology stays test-after: implement a layer, then write and run its tests.

## Steps

- [x] Step 1: Verify the test runner. Confirm `node --test` runs `scripts/qa/*.test.ts` and which `test:*` script lists them; record the exact commands in `unit-test-instructions.md`. (FR1, NFR2)
- [x] Step 2: Single source for the seed size. New `scripts/qa/seed-plan.ts` exports `QA_SEED_SIZE = "large"`, `seedArguments(schema)` (the `seed.ts` argument list, with `--large` for the large size) and `actorTags`/`actorsFor(fixture, schema)` that builds the actor list with the same size. `scripts/qa/cli.ts` `prepare` uses both, replacing the literal `"small"` and the hand-written argument list. (FR1.1, FR1.2)
- [x] Step 3: Test it. `scripts/qa/seed-plan.test.ts`: arguments contain `--large` and the schema; the actor list asks the fixture for `QA_SEED_SIZE`; changing the size changes both (the drift test fails if only one follows). (FR1.2)
- [x] Step 4: Data check after seeding. New `scripts/qa/seed-check.ts`: with a database client and the schema, count active families (at least 20) and find an active assignment for parent-1's family on a published rota-week task that starts in the future (the condition of `complete-routes.spec.ts` line 49). On failure it throws a message that names the counts and, for the week case, the plan's date window (`2026-09-01` to the `2027-07-01` changeover). `prepare` runs it right after seeding. (FR1.3, FR1.4)
- [x] Step 5: Test the check. `scripts/qa/seed-check.test.ts` with a fake client: passes with 30 families and a future week; fails with 6 families (names the count); fails with no future week (message names the date window). The real proof is the live check in Step 8. (FR1.3, FR1.4)
- [x] Step 6: Audit the independent specs (FR2.1). Search `tests/independent` for assumptions that the plan is a draft or that the family count is 6 (plan status, `rota`, `draft`, family counts); change any case that expects the small set, in the same pull request, and list changes in `code-summary.md`. If none, record "none found" with the search used. (FR2.1)
- [x] Step 7: Lists and privacy. Add the new test files to the `test:*` script that runs `scripts/qa/*.test.ts` if it lists files by hand, check every listed file exists, and add any new e-mail address to `scripts/verification/privacy-allowlist.json`. (NFR2, NFR3, NFR5)
- [x] Step 8: Run `verify:local` with the local settings loaded and `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, after stopping leftover app servers. (FR3.1, NFR2)
- [x] Step 9: Clean-stack proof. Stop the QA stack, archive `.qa/runtime`, remove the `supabase_db_waldorf-independent-qa` volume, run `npm run qa:prepare` (time the seed, report next to the 120 s target), then one full `npm run qa:browser`. Report per browser as it is. (FR3.2, NFR1)
- [x] Step 10: Write `code-summary.md` and `traceability.json` (requirement to step to test). (documentation and traceability)

## Requirement to step map

| Requirement | Steps |
|---|---|
| FR1.1 | 2 |
| FR1.2 | 2-3 |
| FR1.3 | 4-5, 9 |
| FR1.4 | 4-5 |
| FR2.1 | 6 |
| FR3.1 | 8 |
| FR3.2 | 9 |
| NFR1 | 9 |
| NFR2 | 1, 7, 8 |
| NFR3 | 7 |
| NFR4 | 2, 4 (no product code touched) |
| NFR5 | 5, 7 |

## Test files and configuration

- New: `scripts/qa/seed-plan.test.ts` (Step 3) and `scripts/qa/seed-check.test.ts` (Step 5).
- Configuration: no change to `vitest.config.ts` thresholds, Playwright timeouts, `verification/independent/config.json` (`sourceSha` stays) or the seed code. A `test:*` script entry changes only if it lists files by hand (Step 7).
