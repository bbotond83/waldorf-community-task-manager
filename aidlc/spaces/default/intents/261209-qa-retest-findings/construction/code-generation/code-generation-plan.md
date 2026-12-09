# Code Generation Plan: QA retest findings

## Summary

- Builds: a mail test that waits for its own two emails, a QA reset that retires old queued mail, then a measured fix for the slow unfiltered teacher schedule, chosen by the owner
- Touches: `tests/independent/browser/pilots-duty.spec.ts`, `scripts/qa/cli.ts` (+ new `scripts/qa/*.test.ts`), later possibly `supabase/migrations/` after M085, `app/teacher/schedule`, `verification/independent/config.json`
- Tests: about 6 new tests (regression for the mail wait, regression for the queue retirement, regression for the schedule fix), plus the existing suite kept green

Scope: bugfix, zero-Unit, brownfield. Requirements: FR1-FR5, NFR1-NFR5 in `inception/requirements-analysis/requirements.md`.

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

Layers that do not apply to Part A (database behavior, repository, API, frontend) are omitted there. Part B reopens them only if the owner's schedule fix needs them. The methodology stays test-after: implement a layer, then write and run its tests.

## Part A: mail finding (buildable now)

- [x] Step 1: Verify the test runner. Confirm `node --test` runs `scripts/qa/*.test.ts` and record the exact commands in `unit-test-instructions.md`. (FR1, FR2)
- [x] Step 2: Add a bounded delivery wait. In `tests/independent/browser/pilots-duty.spec.ts` (IQA-02-08), replace the single `timed.main` pass with a loop. It repeats delivery passes until the test's own two emails are `sent`. It stops after at most 5 passes or 20 s in total. If it stops early, the test fails and states how many older emails are still ahead. No change to delivery order, PASS_LIMIT or batch size. (FR1, NFR1)
- [x] Step 3: Extract the wait loop into a small helper (`tests/independent/support/`) so it can be tested without a browser. The helper takes the "deliver one pass" and "count what is sent" actions as parameters. (FR1)
- [x] Step 4: Test the wait helper. Write and run `*.test.ts` next to it. Cases: sent on the first pass; sent only on the 3rd pass; never sent, so it stops at 5 passes and reports the number still ahead; stops at the 20 s limit. (FR1)
- [x] Step 5: Add a QA queue reset. In `scripts/qa/cli.ts` add a function that connects with `DATABASE_URL` from `qaEnvironment()` and retires `email_deliveries` rows with status `queued` or `retry_wait` in `public` and `worker_1` to `worker_4`. Retire by setting status to `cancelled`; if the table forbids that transition, delete instead (decided here, recorded in `code-summary.md`). Call it from `prepare` right after migration, and add a `reset` command so a long-lived stack can be cleaned without a rebuild. Update the usage text and add the script to `package.json` if a `qa:*` entry is needed. (FR2)
- [x] Step 6: Test the queue reset. Write and run `scripts/qa/*.test.ts` that seeds queued, retry_wait, sent and failed rows and shows that only the first two change. Uses the real local QA database on a worker copy, never the main data. (FR2)
- [x] Step 7: Privacy and lists. Add any new test e-mail address to `scripts/verification/privacy-allowlist.json`. Check every file named in the `test:*` scripts exists. (NFR4)

## Part B: schedule finding (measure, stop, ask, then fix)

- [x] Step 8: Measure, read-only. For the unfiltered `/teacher/schedule`, record per browser: entries returned, DOM nodes, axe time. Write the numbers into `code-summary.md`. No product code changes. (FR3)
- [x] Step 9: STOP and ask the owner. Present the numbers and a recommendation among the fixes (page size or paging, render one view instead of two, a longer test timeout only). Also say that the QA app is frozen at `sourceSha`, so a product-side fix needs the QA config SHA moved and `qa:prepare` re-run before the retest can see it. Wait for the answer. (FR3, FR4)
- [x] Step 10: Implement the owner's chosen fix. Cover the layers it touches: if the database read changes, a new migration after M085 (forward-only, named function template, `revoke all` then explicit `grant execute`), plus the database tests on worker copies and the catalogue test updates; if only the page changes, the page and its component. Keep class names, measured sizes and design tokens, or change their tests in the same PR. (FR4, NFR3)
- [x] Step 11: Test the fix. Write and run a regression that seeds its own data volume at or above the figure measured in Step 8, and passes the axe scan within the test timeout. Dates are set up by the test, not taken from today. (FR4)

## Part C: proof and records

- [x] Step 12: Run `verify:local` with the local settings loaded and `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, after stopping leftover servers. (FR5, NFR2)
- [x] Step 13: Run `npm run qa:browser` on a fresh QA stack (reset or re-prepared). Report the result per browser. (FR5)
- [x] Step 14: Write `code-summary.md` and `traceability.json` (requirement to step to test). (documentation and traceability)

## Requirement to step map

| Requirement | Steps |
|---|---|
| FR1 | 1-4 |
| FR2 | 5-6 |
| FR3 | 8-9 |
| FR4 | 9-11 |
| FR5 | 12-13 |
| NFR1 | 2 |
| NFR2 | 12 |
| NFR3 | 10-11 |
| NFR4 | 7 |
| NFR5 | 6, 10 |

## Test files and configuration

- New: the wait helper test (Step 4) and `scripts/qa/*.test.ts` for the reset (Step 6); a schedule regression (Step 11).
- Configuration: no change to `vitest.config.ts` thresholds, `playwright*.config.ts` timeouts, PASS_LIMIT or batch size. If a `qa:*` script entry is added, it goes in `package.json` with its file checked.
