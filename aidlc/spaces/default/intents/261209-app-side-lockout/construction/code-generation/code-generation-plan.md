# Code Generation Plan: app-side sign-in lockout

## Summary

- Builds: a database step that decides "locked or allowed" and reserves the attempt in one go, used by sign-in and the current-password check, replacing the Supabase password hook.
- Touches: one new migration (`supabase/migrations/20261086_app_side_lockout.sql`), `src/identity/` (sign-in, account-changes, reset, events, admin-client, one new shared helper), `supabase/config.toml`, and the lockout tests, test lists and README note.
- Tests: about 20 tests, mostly real-database tests (10 simultaneous attempts, locked, expired lock, release, clear, out of reach) plus app tests with call lists per outcome and the new event line.

## Sources

- `inception/requirements-analysis/requirements.md` (FR1 to FR6, NFR1 to NFR4) and the approved `construction/nfr-requirements/` files (NFR1.1 to NFR4.6).
- The code scan in `aidlc/spaces/default/codekb/waldorf-community-task-manager/` and the current code: `20261016_identity_signin.sql`, `20261020_identity_password_hook.sql`, `src/identity/sign-in.ts`, `account-changes.ts`, `reset.ts`.
- Decision settled here (review note R-05 of NFR Requirements): the new migration replaces `sign_in_attempt_clear` with a version that takes only the address hash, holds the per-address lock and sets `lock_timeout`; the `p_user_id` argument is dropped, because only the removed hook used it. All three callers are updated in the same change.

## Design Decisions

- New functions in the new migration, all `security definer`, `revoke all` first and then `grant execute` to `service_role` only, each checking `platform_caller_is_system()` and the hash format, each setting `lock_timeout` to 5 seconds and taking `pg_advisory_xact_lock` on the address hash:
  - `sign_in_attempt_reserve(p_email_hash text)`: answers `locked` (reserves nothing) or `reserved` with the new attempt's id in `attempt_id`; inserts one row and trims the address to its newest 20 rows.
  - `sign_in_attempt_release(p_email_hash text, p_attempt_id uuid)`: deletes exactly that row of that address.
  - `sign_in_attempt_clear(p_email_hash text)`: replaces the two-argument version; deletes all rows of the address.
- `identity_sign_in_locked` stays unchanged (NFR1.2). The migration drops `sign_in_lockout_check(text)`, `sign_in_attempt_record(text)`, `sign_in_attempt_clear(text, uuid)` and `password_verification_hook(jsonb)`.
- One shared helper, `src/identity/lockout.ts`, with `reserveAttempt`, `releaseAttempt` and `clearAttempts`. Each writes the `lockout_step_failed` event (reason `reserve`, `release` or `clear`) when its call fails. Sign-in, the current-password check and the reset flow all use it, so the rule exists once.
- Call counts follow NFR4.1 and NFR4.2. A correct current password clears inside `verifyCurrentPassword`, and `changePassword` no longer clears after the update.

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "Implement each testable layer, then write and run its tests before moving to the next layer.",
  "scope": "security-patch",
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
  "input_sha256": "sha256:eb3eb6af80b650a4c831293faac87ef56659bdfb5ce1a69d6a47b220b9c2032c",
  "contract_sha256": "sha256:0939ad43d704929422ca4c7a400d16426b1f317e7e9836b793722be6360cc583"
}
```

## Steps

Layers with nothing to build here: repository / data access (the app reaches the database only through the named functions below), API / endpoint (the server actions stay as they are) and frontend behavior (no screen or text changes). They are listed so the omission is visible.

- [ ] Step 1: Project structure. No new folder or dependency. Add `src/identity/lockout.ts` (empty module skeleton is created in Step 5, with its logic).
- [ ] Step 2: Test runner. Confirm the existing runners work and record the unit-scoped commands in `unit-test-instructions.md`: `node --experimental-strip-types --test <file>` for `src/**` and `tests/database/**`, run on a worker copy of the database (project rule).
- [ ] Step 3: Database, implement. Write `supabase/migrations/20261086_app_side_lockout.sql`: the three new functions, the drops listed under Design Decisions, `revoke all` then `grant execute ... to service_role` for the three functions. Forward-only; no applied file is edited. (NFR1.1 to NFR1.6, NFR1.10, FR1, FR4.1)
- [ ] Step 4: Database, tests. In `tests/database/identity-lockout.test.ts`, replace the check and record helpers with reserve, release and clear, and keep every rule it already tests (lock on the fifth, 15-minute window counted from the latest, no extension while locked, 20-row cap, bad hash refused, out of reach for signed-in accounts and anonymous). Add: 10 simultaneous reserves on an address with 4 attempts give exactly 1 `reserved` and 9 `locked` (NFR1.1, the targeted regression); release removes only its own row; clear removes all rows; a held per-address lock makes reserve fail within the lock timeout (NFR1.5); two different addresses do not block each other (NFR4.4); an old reserved row with no follow-up still counts (NFR3.6). Update `identity-catalogue.test.ts` (elevated-function list, policy list, scope probes: drop the three removed functions, add the three new ones). Run the file and the catalogue test on a worker copy.
- [ ] Step 5: Business logic, implement. Create `src/identity/lockout.ts`. Change `sign-in.ts`: reserve before the service call (locked gives `SIGN_IN_LOCKED`, a failed reserve gives `RETRY` without calling the service), release on a service outage, a rate limit or a retryable session-active failure, keep the reservation as the failure record for a wrong password, an unknown address or an inactive account, clear on success. Change `account-changes.ts`: `verifyCurrentPassword` uses the same helper and clears on success, and `changePassword` drops its own clear. Change `reset.ts` to use `clearAttempts`. Add `lockout_step_failed` to `src/identity/events.ts`. Replace the first two names in `ADMIN_FUNCTIONS` (`src/identity/admin-client.ts`) with `sign_in_attempt_reserve` and `sign_in_attempt_release`. (FR1 to FR3, FR2a, NFR2.4 to NFR2.6, NFR3.2 to NFR3.8, NFR4.1, NFR4.2)
- [ ] Step 6: Business logic, tests. Update `src/identity/sign-in.test.ts`, `account-changes.test.ts`, `reset.test.ts`, `admin-client.test.ts`, `tests/support/identity-fakes.ts` (the default handler for the reserve call answers `reserved` with an id) and add `src/identity/lockout.test.ts` and an events test. Assert the exact call list per outcome (NFR4.1, NFR4.2), fail-closed on a failed reserve, release on outage, retryable session-active failure, a failed clear or release keeps the action and writes `lockout_step_failed`, five correct current-password confirmations never lock (NFR3.5), no address or secret in any event line. Run them, then check coverage stays at or above 80/80/80.
- [ ] Step 7: API layer. No change to the server actions; update `tests/integration/identity-actions.test.ts` handler names (`sign_in_lockout_check` to `sign_in_attempt_reserve`) and run it.
- [ ] Step 8: Frontend. No change; run `tests/browser/identity.spec.ts` and the independent `complete-identity.spec.ts` update in Step 9 as part of the full check.
- [ ] Step 9: Environment and test lists. Remove `[auth.hook.password_verification_attempt]` from `supabase/config.toml` (the rate limit stays at 30). In `tests/database/identity-config.test.ts`, replace the hook assertions with "the hook is not configured" and keep the password-rule check. Rename `tests/database/identity-hook.test.ts` to `tests/database/identity-password-rule.test.ts`, keeping only the weak-password test, and update `package.json` (`test:database:identity`), `scripts/db/shuffled-tests.ts` (if listed) and `scripts/db/moved-clock.ts`. Update the hook-count assertions in `tests/database/identity-server.test.ts` and the hook assertion in `tests/independent/browser/complete-identity.spec.ts`. Check that every path in the edited test lists exists.
- [ ] Step 10: Documentation and traceability. Update the README note about the password hook and worker copies, write `code-summary.md` and `traceability.json` (every `FR`, `NFR` and sub-ID mapped to a file), and run the full check (`npm run verify:local`, with the local settings loaded and `TMPDIR` set, leftover app servers stopped first).
- [ ] Step 11: Review follow-ups (the person asked to fix all four findings). (R-01) New migration `supabase/migrations/20261087_lockout_followups.sql` revokes the schema usage the removed hook had granted to `supabase_auth_admin`; a database test asserts the role no longer has it. (R-04) The same migration re-creates `sign_in_attempt_reserve` stamping the attempt with `clock_timestamp()`; a database test shows a request that waited for the lock is stamped at write time, not at transaction start. (R-02) Add held-lock tests for release and clear, a 25-cycle reserve-and-fail test ending at 20 rows or fewer (NFR4.6), and an app-level test that ten simultaneous sign-ins reach the sign-in service at most five times in total, using a lock-aware fake (NFR1.1). (R-03) The 8-second timeout still releases the reservation, as FR1.5 requires; that risk cannot be removed without changing FR1.5, so it stays recorded in `code-summary.md` next to NFR1.9 and is reported to the person as the one finding not fixable in code. Update `traceability.json` and `code-summary.md`, then re-run `npm run verify:local`.
