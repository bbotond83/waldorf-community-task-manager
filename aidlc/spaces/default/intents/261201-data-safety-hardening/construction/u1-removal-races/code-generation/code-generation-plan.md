# Code Generation Plan: U1 Removal races and lock order

## Summary

- Builds: one new migration (the new named-family standing lock, status re-checks, the complete clean-up loops and the single lock order for removals) and the retry mapping for "lock not available".
- Touches: `supabase/migrations/20261079_removal_races_lock_order.sql`, `src/runtime/database/client.ts` and its test, three new database test files, the `test:database:directory` script, the shuffled list, `identity-catalogue.test.ts`, `notification-use-cases.test.ts`.
- Tests: about 40 database tests (forced two-at-once, both orders, fixed list per rule, timing) plus 2 unit tests for the retry mapping; no screen changes.

## Sources and scope

- Unit: `u1-removal-races` (owns FR1.1 to FR1.7, FR2.1 to FR2.4). No stories exist, so steps map to requirements and rules.
- Design: `functional-spec.md` (D1 to D5, W1 to W4, test design), `rules.md` (BR1.1 to BR4.5), `entities.md`, `performance-design.md`, `security-design.md`.
- NFR targets carried in: NFR1 (fixed test list), NFR2 (forced overlap), NFR3 (tests listed in scripts and shuffled run), NFR4 (date helpers), NFR5.1 to NFR5.8 (security design), NFR6.1 to NFR6.5, NFR6.8, NFR6.10 (performance design: 5 s lock wait limit, removal under 2 s).
- Test strategy `standard`, scope `classic` (80% floor applies to `src/` code; SQL is covered by the database tests below).
- Database tests run only on separate worker copies (project rule); never on the main data.

## Stop conditions (surface to the owner, do not work around)

- S1. The forced reproduction shows the swap answer still waiting on a lock outside duties, places, the request and reference checks, and the only remedy is to give the swap answer the standing lock (BR4.4).
- S2. The baseline time of the 20-request removal fixture on the current code is above 1 second (performance design).
- S3. Any target in the design cannot be met without lowering it (timing ceiling, coverage floor, lock timing tests).

## Steps

### Layer 0: Structure and test runner

- [x] Step 1. Confirm the baseline. On a worker copy run the existing removal and lock timing tests: `removal-races`, `removal-same-moment`, `removal-commands`, `removal-reads`, `swaps-races`, `swaps-timing`, `library-races`, `events-signups-races`, `todo-races`, `checklist-claims-races` and note they are green before any change. Record the exact commands in `unit-test-instructions.md`. Create `20261079_removal_races_lock_order.sql` as an empty `begin; ... commit;` skeleton. (Covers: NFR3, constraint "forward-only migration after 20261078".)
- [x] Step 2. Add the shared test helpers the new files need next to the existing ones (a "hold a row from a third connection" helper in the style of `swaps-races.test.ts` 355-420, a helper that runs one removal and one named command in a forced order, and the 20-request fixture builder), reusing the shared date helpers (NFR4). No production code.

### Layer 1: Reproduction before the lock-order fix (D4 "How it is checked")

- [x] Step 3. Write the forced two-connection tests for FR2.1 (family removal vs swap request, swap answer, cancellation request and decision) and FR2.3 (removed family's own swap answer vs the family removal) in `tests/database/removal-lock-order.test.ts`, with the expected results from the functional spec stated in the test names. Run them against the current code and record that they deadlock (`40P01`) and on which rows. This is the only step that runs a test ahead of its implementation; the design requires it so the deadlock is proven before the fix. (FR2.1, FR2.3, NFR2)
- [x] Step 4. Run the 20-request removal fixture on the current code and record the time as the baseline in `code-summary.md`. Stop (S2) if it is above 1 second.

### Layer 2: Data model / database behaviour - implement (all in the one migration)

- [x] Step 5. `platform_idempotency_check` overload with named family ids (D5, BR1.1, BR1.5): new four-input form (no default on the fourth input), de-duplicated list capped at 50 with `too_many_named` taking no lock at all, caller's own and every named family's standing lock taken shared in one ascending-key pass, then the idempotency key lock; the three-input form stays unchanged and behaves as today (the swap-answer exemption stays). `revoke all` then explicit `grant execute` to the same roles as the existing form. (FR1.1 to FR1.5, FR1.7, FR2.4, NFR5.2, NFR5.4, NFR5.8, NFR6.4)
- [x] Step 6. Add the function-level `lock_timeout = 5s` setting to every function changed by this migration (performance design), without changing callers or untouched functions. (NFR6.10, NFR6.3)
- [x] Step 7. `duty_reassign` (from M059): resolve the target family inside the caller's community, pass it to the new entry, read the family status again after the locks, refuse with `DUTY_INELIGIBLE` / `family_inactive` (BR1.2, BR2.1, BR2.6). (FR1.1)
- [x] Step 8. `library_book_add` and `library_book_change` (from M058): resolve the owner parent's family, pass it, and check "active parent with an account in an active family" after the locks, with the existing owner refusal (BR2.2). (FR1.2, FR1.3)
- [x] Step 9. `event_role_save` (from M056): resolve the named parent's family, pass it, re-check after the locks, existing `person_invalid` (BR2.3). (FR1.4)
- [x] Step 10. `todo_pull_to_event` (from M071), reaching `checklist_add_task` (from M067): resolve the claimants' families of the to-dos being pulled, pass them, answer `too_many_named` with the existing "more than 50 to-dos" result, and keep the to-do version check refusing a whole pull whose claim a removal cleared (BR1.5, BR2.4). Do not add a row lock in a wrapper to check standing (project rule). (FR1.5, NFR6.8)
- [x] Step 11. `grant_change` (from M051): pass the subject's family and the scope's family; on `add`, refuse with `account_not_found` for a deactivated account or a subject whose parent or family is not active, and `scope_not_found` for a parent role in a family that is not active (BR2.5). (FR1.7, NFR5.5)
- [x] Step 12. Complete clean-up sets (D2, BR3.1, BR4.5): add the choose-lock-choose loop, at most five tries then `VERSION_CONFLICT` with nothing changed, to `events_removal_apply`, `library_removal_apply`, `dutychanges_removal_apply` and `dutychanges_swap_expiry_check` (M062), each starting from its latest body. (FR1.6, FR2.2)
- [x] Step 13. One pass over duties then places in a removal (D3, BR4.2): before the clean-up steps, `parent_remove`, `family_archive_core`, `lifecycle_run`, `lifecycle_run_core` lock every duty they will touch ascending, then every such place ascending, with the BR3.1 loop; later steps lock only rows already held. (FR2.1, FR2.3, FR2.4)
- [x] Step 14. Lighter row lock (D4, BR4.3): the same removal functions plus `recurring_duties_removal_apply` and the library step take the family row (and the parent row for a parent removed alone) in the no-key-update mode. The swap answer is not changed (BR4.4). If Step 3's tests still deadlock after Steps 13 and 14, apply S1. (FR2.1, FR2.3)
- [x] Step 15. Every new or replaced function gets `revoke all` followed by an explicit `grant execute`, stays schema-neutral, and follows the use-case template (active session, idempotency before the caller check for anything that records something about the calling parent, result envelope, refusals through `U3R00`). (NFR5.4)

### Layer 2 tests: database behaviour - write and run

- [x] Step 16. `tests/database/removal-named-locks.test.ts` (FR1.1 to FR1.5, FR1.7): for each command, both orders and the "afterwards" case from the expected-results table, plus the fixed list (allowed; refused; out of reach with the other-community id taking no lock and not waiting; outdated screen; repeated click; two at once). Include the 51-claimant pull (existing too-many answer, no lock taken, nothing changed), the three-input entry call resolving without ambiguity, and the guard test that fails if a later change ever lets a parent move between families. (BR1.1 to BR1.5, BR2.1 to BR2.6, NFR1, NFR2, NFR5.2, NFR5.4)
- [x] Step 17. `tests/database/removal-complete-sets.test.ts` (FR1.6, FR2.2): a matching record written by a held third session between a step's choosing and locking: cleaned up, or `VERSION_CONFLICT` with nothing changed; the set that never becomes stable after five tries; the swap expiry run with a request added between choosing and locking; removal replay with the same key. (BR3.1, BR4.5)
- [x] Step 18. Finish `tests/database/removal-lock-order.test.ts` (from Step 3) now that the fix is in: the same forced tests pass with no `40P01`; the removal held after its family row; each of swap, cancellation request and decision, and the swap answer held between its duty and place locks; the lock-order check (FR2.4, BR4.1). Add the removal timing test with 20 open swap and cancellation requests and both picking weeks reached, under 2 seconds. (FR2.1 to FR2.4, NFR6.1, NFR6.2)
- [x] Step 19. Re-run the "tests that must stay green" list: other families' and co-parents' clicks do not wait (`removal-races` 261-288, `removal-same-moment` 495-531), refused callers take no lock (`removal-commands` 373-403), reads take none (`removal-reads` 145-160), removal step list and order, existing lock timing tests, and the `40001` retry behaviour (`removal-races` 290-323). (BR1.4, NFR6.4)
- [x] Step 20. Register the new test files by hand in the `test:database:directory` script in `package.json` and in `scripts/db/shuffled-tests.ts`; confirm every path in the edited lists exists (project rule: a mistyped path is skipped without failing). (NFR3)
- [x] Step 21. Extend `tests/database/identity-catalogue.test.ts` (elevated-function list, policy-test list, scope-probe decisions for the new overload) and `src/data/notification-use-cases.test.ts` for the changed or new database functions (project rule).

### Layer 3: Repository / data access and business logic (TypeScript)

- [x] Step 22. `src/runtime/database/client.ts`: add `55P03` (lock not available) to `isRetryable` beside `40001` and `40P01`, so a wait that passes 5 seconds gives the same "try again" result. (NFR6.10, NFR6.3)
- [x] Step 23. `src/runtime/database/client.test.ts`: tests that `55P03` is retryable next to the existing retryable-code tests, and that an unrelated code is still not. Run the unit-scoped command. (NFR6.10)
- [x] Step 24. Check whether any TypeScript data adapter or use case maps `too_many_named` or needs the new overload (the TypeScript layers only call the named functions by name). Change nothing if not; record the finding in `code-summary.md`.

### Layers 4 and 5: API/endpoint and frontend behaviour

- [x] Step 25. Not applicable: no endpoint, screen or text changes (the refusals use each command's existing result codes and screen texts, BR2.6). Record "no frontend change" in `code-summary.md`.

### Environment, documentation and traceability

- [x] Step 26. Environment/build configuration: none planned; run `npm run typecheck`, `npm run lint` and `npm run format:check` on the changed files; set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` and stop leftover `next-server` processes before any full `npm run verify:local` (Build and Test runs it).
- [x] Step 27. Documentation and traceability: write `code-summary.md`, `source-manifest.json`, and `traceability.json` (every FR1.x, FR2.x, NFR and BR id with an existing file as its target; anything left out is listed as `Deferred` with the owner's words). Add inline comments in the migration where a lock order or lock mode is chosen, naming BR4.1 to BR4.3.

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
