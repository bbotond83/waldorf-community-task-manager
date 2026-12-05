# Code Generation Plan: U4 Access, privacy and helper limit

## Summary

- Builds: one new migration (note rule in `event_get` and `checklist_get`, two helper-limit guard triggers), a seed fix for re-runs, the new form hint, and coordinator tests.
- Touches: `supabase/migrations/20261080_access_and_limits.sql`, `scripts/db/seed/write.ts`, `app/_events/EventForms.tsx`, `tests/integration/event-screens.test.tsx`, three new database test files, over-filled test setups, the `test:database:*` script and shuffled list, `identity-catalogue.test.ts`, `tests/unit/current-role-session.test.ts`.
- Tests: about 45 database tests (fixed list per rule, forced two-at-once, catalogue check, seed twice) plus about 4 session tests and the updated hint test; no layout change.

## Sources and scope

- Unit: `u4-access-and-limits` (owns FR8.1, FR8.2, FR9.1 to FR9.4, FR10.1, FR10.2). No stories exist, so steps map to requirements and rules.
- Design: `functional-spec.md` (D1 to D4, W1 to W5, test table), `rules.md` (BR1.1 to BR3.4), `entities.md`, NFR design (`security-design.md` S1 to S7, `performance-design.md` P1 to P3, `reliability-design.md` R1 to R6). Infrastructure Design was skipped for this unit (no infrastructure change).
- Review points carried in from the NFR Design review: scope the note check to the two tables and catch whole-row JSON; refuse any `task_id` change; keep both guard functions volatile; fix the `claimDirect` callers and the removal-support setup.
- Test strategy `standard`, scope `classic` (80% floor applies to TypeScript under `app/`, `src/`, `scripts/`; SQL is covered by the database tests).
- Database tests run only on the `worker_3` copy (`--test-name-pattern="worker_3"`), never on the main data (project rule).
- Migration number: `20261080`, after U1's `20261079` (PR #27, not yet merged). Each changed function is copied from its latest definition: `event_get` from `20261056`, `checklist_get` from `20261067`. If U1 merges first, nothing here changes; whichever merges second re-runs the other's checklist two-at-once tests.

## Stop conditions (surface to the owner, do not work around)

- S1. An existing claim, claim race or checklist timing test fails after the guards and the only fix is to change its assertion (not only its setup).
- S2. A design target (timing tests, coverage floor) cannot be met without lowering it.
- S3. A note-column writer turns out to return a note to a reader outside BR2.1/BR2.4 today (would widen the unit).

## Steps

### Layer 0: Structure and test runner

- [x] Step 1. Confirm the baseline on `worker_3`: run `checklist-claims`, `checklist-claims-races`, `checklist-timing`, `checklist-edit`, `checklist-for-later-units`, `checklist-removal`, `events-signups`, `events-core`, `events-timing`, `removal-lifecycle`, `seed`, `identity-catalogue` and record that they are green. Record the exact commands in `unit-test-instructions.md`. Create `20261080_access_and_limits.sql` as an empty `begin; ... commit;` skeleton. (NFR3.1)

### Layer 1: Data model / database behaviour - implement (one migration)

- [x] Step 2. `event_get`: compute once the caller's family (linked active parent, or null) and the team flag through `checklist_in_team`; in the sign-up list, return the note only when the team flag is true or `v_my_family is not null and s.family_id = v_my_family`; everything else unchanged. No lock. (FR9.1, FR9.2, FR9.3; BR2.1, BR2.2; S1, P1, NFR5.1 to NFR5.3, NFR6.1, NFR6.4)
- [x] Step 3. `checklist_get`: reuse its existing team value; return a claim's note only to the team or the claimant's own family (typed-name claims: team only); counts, names, `is_own`, `can_remove` and `can` flags unchanged. (FR9.1, FR9.3; BR2.4; S1, NFR5.2)
- [x] Step 4. `checklist_claims_check_limit` trigger function, `before insert or update of task_id on checklist_claims`, volatile (no `stable` marker, so the count sees rows committed while it waited), `security definer`, fixed `search_path`: on update, refuse any change of `task_id` (`validation`, `request_invalid`: claims are never moved, and this keeps the team lock order); on insert, refuse a row with neither parent nor typed name (`validation`, `request_invalid`), lock the task row `for update`, count its claims including empty ones, refuse `conflict`, `TASK_TAKEN` above `helpers_needed`. An update that leaves `task_id` unchanged (anonymisation) never reaches the trigger body. (FR10.1, FR10.2; BR3.1, BR3.3, BR3.4; S5, S6, P2, R1, R2)
- [x] Step 5. `checklist_tasks_check_limit` trigger function, `before update of helpers_needed on event_checklist_tasks`, volatile, `security definer`, fixed `search_path`: only when the new value is lower, count the claims and refuse `validation`, `field_invalid` with `field: helpers_needed`, `reason: below_claims`, `claims: <count>`. (FR10.1; BR3.2; S6, P2)
- [x] Step 6. Both trigger functions: `revoke all ... from public, anon, authenticated, service_role`, no grant; inline comments name BR3.1 to BR3.3 and the lock order. Raise through `platform_abort`. (NFR5.6, NFR6.11)
- [x] Step 7. Seed: in `scripts/db/seed/write.ts`, replace the generic `insertRows` call for `checklist_claims` with its own statement that inserts only claim ids not yet present (`insert ... select ... where not exists`), so a second seed fires no trigger. (NFR6.7; R3)

### Layer 1 tests: database behaviour - write and run

- [x] Step 8. Fix over-filled test setups (only setup lines change, no assertion): every `claimDirect` caller in `checklist-for-later-units.test.ts` (around lines 128 to 130), `checklist-edit.test.ts` (around 345 and 346) and `checklist-removal.test.ts`; the `removal-support.ts` setup that puts two claims on `CHECK_TASK_OPEN`; the direct inserts in `removal-lifecycle.test.ts`, `checklist-support.ts` and `checklist-timing-support.ts`. Each raises that task's `helpers_needed` before adding more claims than 1. List every changed setup in `code-summary.md`. Stop (S1) if an assertion would have to change. (NFR6.8; R5)
- [x] Step 9. `tests/database/notes-privacy.test.ts` (FR9.1 to FR9.3): for `event_get` and `checklist_get`, the fixed list: allowed (own family both parents, coordinator, event-role organiser parent, super admin with and without a parent record); refused (other family, teacher, organiser of another event, parent whose organiser mark was removed); out of reach (other community: `EVENT_UNAVAILABLE` as today); outdated screen (organiser mark removed, next read hides); repeated read; read while a note is saved (no lock taken). Typed-name claim note: team only, a teacher gets none. Field-by-field comparison of an allowed and a not-allowed answer except `note`. Direct read of `event_signups` and `checklist_claims` as `anon`, `authenticated`, `service_role`: no rows or permission refused. (BR2.1 to BR2.4; NFR5.1 to NFR5.4)
- [x] Step 10. In the same file, the catalogue check (S4): from the migrations in file order, take each function's final body; a function is in scope when it names `event_signups` or `checklist_claims` and the word `note`; each in-scope function must be on a pinned list as reader (`event_get`, `checklist_get`) or writer (filled in from the latest definitions); a writer must not build a `'note',` answer key; any function that turns a whole row of either table into JSON (`to_jsonb`, `row_to_json`, `jsonb_populate_record`, or `.*` from those tables) fails the test. (NFR5.4)
- [x] Step 11. `tests/database/checklist-limit-guard.test.ts` (FR10.1, FR10.2): the fixed list for BR3.1/BR3.3 and BR3.2 from the functional spec's test table, by direct writes as the owner role and through the functions; exact state, code and extra fields asserted (S6); `task_id` change refused; anonymisation of a claimant on a full task, and on an over-limit task, succeeds and keeps the place taken (the test makes the over-limit task by lowering the limit with the limit trigger disabled for that one statement, as the owner role inside the test's setup); the to-do pull with a claimant still succeeds; `checklist_claim`, `checklist_claim_typed` answers unchanged. (BR3.1 to BR3.4; NFR6.5, NFR6.6)
- [x] Step 12. Forced two-at-once in the same file, using the existing lock-hold helpers: two direct inserts for the last place, the first held after its count while the second waits on the task lock, each order: exactly one succeeds, the other `TASK_TAKEN`; a limit lower and a claim for the last place, each order forced: claims never exceed the limit. (NFR2.1; R4)
- [x] Step 13. Seed twice: extend `tests/database/seed.test.ts` (or the seed check it already has) with a second seed run on the worker copy that succeeds and leaves the claim count unchanged. (NFR6.7)
- [x] Step 14. Coordinator database cases (FR8.1, FR8.2) in `tests/database/coordinator-rule.test.ts`: group-admin grant with an active linked parent in an active family and no parent grant passes the group scope checks for its group, not another group; refused when the parent is archived, the family archived, or no parent linked; grant revoked then next request refused; repeated check same answer. (BR1.1, BR1.2; NFR5.5)
- [x] Step 15. Register the three new files by hand in their `test:database:*` script in `package.json` and in `scripts/db/shuffled-tests.ts`; confirm every listed path exists. Extend `tests/database/identity-catalogue.test.ts`: both trigger functions as `INTERNAL` in the elevated-function list. `src/data/notification-use-cases.test.ts` needs no change (S5); run it to confirm. Run all new and Step 1 files on `worker_3`, and the new files under `test:database:moved-clock`. (NFR3.1, NFR4.1, NFR5.6)

### Layers 2 and 3: Repository / data access and business logic (TypeScript)

- [x] Step 16. Not applicable: the data adapters pass the read answers through and already treat `note` as optional; no signature changes. Confirm by reading the event and checklist adapters and record the finding in `code-summary.md`.

### Layer 4: API / endpoint (session reach for coordinators)

- [x] Step 17. Page-level coordinator cases in `tests/unit/current-role-session.test.ts` (or the session reach test beside it): the same account reaches the coordinator pages for its group with no parent grant; with the parent or family not active or no parent linked, the session gives no coordinator reach and the page access check refuses. No production change expected; if a case fails, stop and report it as a defect found (regression test plus fix in this unit). (FR8.1, FR8.2; NFR5.5)

### Layer 5: Frontend behaviour

- [x] Step 18. `app/_events/EventForms.tsx`: change `SIGNUP_NOTE_HINT` to the owner's text "Például mikor érkezel, vagy miben segítenél. A megjegyzést csak a családod, az esemény szervezői és az adminisztrátor látja; a neved mindenki látja." No class or layout change. (FR9.4; BR2.5)
- [x] Step 19. Update the hint text in `tests/integration/event-screens.test.tsx` (line 320) and any browser spec that checks it; run the unit-scoped integration command. (FR9.4)

### Environment, documentation and traceability

- [x] Step 20. Environment/build: none planned. Run `npm run typecheck`, `npm run lint`, `npm run format:check` on the changed files; before any full `npm run verify:local` (Build and Test), set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, load `.env.database.local` and the app settings, and stop leftover `next-server` processes.
- [ ] Step 21. Documentation and traceability: write `code-summary.md` (changed setups, adapter finding, test counts), `source-manifest.json`, `traceability.json` (every FR8.x, FR9.x, FR10.x, BR and NFR id with an existing file as target). Screenshots for the owner: event page and checklist as an allowed reader and as a not-allowed reader, checked for error pages before sending.

## Traceability (requirement to step)

| Requirement | Steps |
|---|---|
| FR8.1, FR8.2 coordinator rule | 14, 17 |
| FR9.1 to FR9.3 note readers | 2, 3, 9, 10 |
| FR9.4 hint | 18, 19 |
| FR10.1, FR10.2 helper limit | 4, 5, 6, 8, 11, 12 |
| NFR6.7 seed twice | 7, 13 |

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
