# Code Generation Plan — QA defect fixes (QA-36-01 to QA-36-07)

## Summary

- Builds: fixes for the seven P1 QA defects, delivered as two pull requests (PR 1 screen and app fixes 02/03/04/06; PR 2 database fixes 01/05/07).
- Touches: app/szulo/feladatok/, app/szulo/actions.ts, app/admin/jovahagyasok/, app/admin/adatvedelem/, app/admin/advanced-actions.ts, app/admin/archivum/, src/data/ (parent-port, admin-tasks, admin-records, results, copy), src/application/contracts.ts, one new migration 20261085, tests/database/, tests/browser/.
- Tests: about 25 new tests: unit tests per changed adapter and action, 3 new database test files covering the team's fixed list (allowed, refused, out of reach, outdated screen, repeated click, two at once), and browser regressions for each defect.

## Scope and inputs

- Requirements: `inception/requirements-analysis/requirements.md` (FR1–FR7, NFR1–NFR5). This is a zero-Unit bugfix: there are no design-stage artifacts; the code scan `inception/reverse-engineering/developer-scan.md` and the codekb give the code locations.
- Methodology: test-after (see Testing Contract). Each layer is implemented, then its tests are written and run before the next layer.
- Two pull requests (FR constraint Q8). Each PR is on its own short-lived branch from `main`, squash-merged after `npm run verify:local` is green. PR 1 has no database change. PR 2 starts after PR 1 is merged, from the updated `main`.
- Every test uses invented names and invented e-mail addresses only; every test e-mail address goes into `scripts/verification/privacy-allowlist.json`.
- Time-dependent tests set their own times (fixed `starts_at`, `created_at`, `archived_at` relative to a controlled `now`) and never depend on today's date.
- Database tests run only on separate worker copies, never on the main local data.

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

## Steps

### Part A — Pull request 1: screen and app fixes (QA-36-02, 03, 04, 06), no database change

- [x] **Step 1 — Branch and runner check.** Create branch `fix/qa36-screen-fixes` from `main`. Verify the runners and record the exact scoped commands in `unit-test-instructions.md`: `node --experimental-strip-types --test <file>` for `src/**` tests, `npx vitest run --config vitest.config.ts <file>` for `app/**` tests, `npx playwright test --config playwright.config.ts <spec> --project=chromium` for browser specs. (Contract: runner readiness.)
- [x] **Step 2 — Check the swap-reason assumption.** Read `swap_request` (latest definition) and confirm a null or blank reason is accepted. If it is refused, move FR2.3's swap part to Part B (Step 14) and note it in `code-summary.md`. (FR2.3, Assumption 1)
- [x] **Step 3 — Repository / data access: implement.** (FR3.1, FR4.1–FR4.4)
  - `src/application/contracts.ts`: add optional `reason`, `submittedAt`, `taskStartsAt` fields to the approval item model (or a dedicated approval model) without breaking other `AdminItemModel` users.
  - `src/data/admin-tasks.ts` `listApprovals`: map `reason`, `created_at`, `task_starts_at` from `cancellation_list`.
  - Add a pure helper `isUrgentCancellation(taskStartsAt, now)` returning true for an open request when 0 < time left ≤ 48 hours (exactly 48 h is urgent; started is not), and a sort helper that puts urgent first and keeps the existing order within each group.
- [x] **Step 4 — Repository / data access: write and run tests.** Colocated tests: `listApprovals` maps reason, null reason, times (happy path plus missing-field case); `isUrgentCancellation` at 47 h, exactly 48 h, 49 h, 10 h left for a request sent 5 days early, and started 1 minute ago (expired, not urgent); sort keeps order within groups. (FR3.1, FR4.1, FR4.3, FR4.4; regression for QA-36-03 and QA-36-04)
- [x] **Step 5 — API / endpoint (server actions): implement.** (FR2.1–FR2.4)
  - `app/szulo/actions.ts`: `requestCancellationAction` and `requestSwapAction` accept a blank or whitespace-only reason and pass no reason (undefined/null); a non-empty reason keeps the existing 500-character (cancellation) and existing swap limit and messages. Replace the `normalizeRequiredText` use in `validateProtectedReason` with an optional-text normaliser.
  - `app/admin/advanced-actions.ts` `runLifecycleAction`: return a result that carries the action taken, the family name submitted with the form (FR6.4: from the screen, not stored), and whether it was a `replayed` repeat.
- [x] **Step 6 — API / endpoint: write and run tests.** Action tests: blank reason accepted with no reason passed; spaces-only reason treated as blank; 501 characters refused with the existing message; swap blank reason accepted; lifecycle action returns deleted / anonymized / replayed shapes, and a replay after deletion carries no family name. (FR2.1–FR2.3, FR6.1–FR6.2; regression for QA-36-02)
- [x] **Step 7 — Frontend behaviour: implement.**
  - `app/szulo/feladatok/[id]/lemondas/page.tsx` and `csere/page.tsx`: remove `required` from the reason textarea; keep class names, `maxLength` and labels. (FR2.1, FR2.3)
  - `app/admin/jovahagyasok/page.tsx`: replace the header text with "A jogosult működési kör kérelmei. Az indoklást a kérelem részletei között látod."; show an urgent label ("Sürgős") on urgent items and sort them first; expired items keep "expired" and no label. Reuse existing badge styles and add `data-testid` hooks. (FR3.4, FR4.2–FR4.4)
  - `app/admin/jovahagyasok/[id]/page.tsx`: replace the "no personal data" text with "Indoklás:" followed by the reason or "Nem adott meg indoklást."; show the urgent label. The page still loads the item only through `listApprovals`, so the database's reach rules decide who sees it. (FR3.1–FR3.4, FR4.2)
  - `app/admin/adatvedelem/page.tsx` (+ `AdminMutationForm` usage): render the result message outside the per-family list item, in a page-level status region (`role="status"`), so it survives the family leaving the list; texts "<Család neve>: törölve" / "<Család neve>: anonimizálva" and, on a repeat, "A művelet már megtörtént." with the action and without a name after deletion. The message stays until the page is left or reloaded. (FR6.1–FR6.4)
- [x] **Step 8 — Frontend behaviour: write and run tests.**
  - Component/unit tests (Vitest) for the approval detail (reason shown, empty-reason text), the approvals list (urgent label, ordering, header text) and the lifecycle status region.
  - Browser regressions in `tests/browser/` (Chromium, Firefox, mobile Chrome via the normal config): blank cancellation submitted and pending (QA-36-02); super admin and in-reach group admin see the reason, a teacher and an unrelated family do not (QA-36-03, FR3.3); 47 h urgent and first, 49 h not urgent (QA-36-04); deletion and anonymisation show the result after the family leaves the list, double submit shows "A művelet már megtörtént." (QA-36-06). Include the accessibility check on the changed screens. Update any existing spec that asserted the old header or detail text in the same PR. (NFR2, NFR3, NFR4)
- [x] **Step 9 — PR 1 verification and pull request.** Stop leftover servers (`pkill -f next-server`), set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, load `.env.database.local` and the app settings, run `npm run verify:local`; it must be green with 80/80/80 coverage. Take owner-review screenshots of the changed screens (checked for error pages before sending). Open PR 1 and stop for the owner to merge. (NFR3)

### Part B — Pull request 2: database fixes (QA-36-01, 05, 07)

- [x] **Step 10 — Branch.** After PR 1 is merged, create `fix/qa36-database-fixes` from the updated `main`.
- [x] **Step 11 — Data model / database behaviour: implement.** One new forward-only migration `supabase/migrations/20261085_qa36_signup_notices_restore.sql`; no applied file is edited. Each redefined function keeps its signature, starts with `revoke all` and an explicit `grant execute`, refuses through `U3R00`, keeps idempotency and the fixed lock order.
  - **QA-36-01 (FR1.1–FR1.3):** redefine `coordination_duty_view` (and, if the view's column list must change, `duty_get` / `duty_list` that pass it through) so it returns a sign-up blocking reason for the calling family: `event_cancelled` (from the event's own status, checked first), `started`, `closed`, `rota_managed`, `ineligible`, or none. `state` stays `available` only when sign-up would succeed. The `duty_sign_up` wrapper keeps its existing refusals (`DUTY_CLOSED`, `DUTY_ROTA_MANAGED`, `DUTY_INELIGIBLE`).
  - **QA-36-05 (FR5.1–FR5.5):** change the sign-up, admin assignment and admin removal paths to call `notice_send(rota_notice_parents(family), kind, 'task', task, once_key)` like the M053 rota notices: `sign_up_confirmed` for sign-up, a new registered kind `assigned_by_admin` (with its Hungarian wording saying an administrator assigned the duty) for admin assignment, `place_removed` for removal. The once key is built from the command's own idempotency key, so a replay sends nothing new but a later new sign-up on the same duty sends again. Keep the reminder handling of the old paths: sign-up and assignment still plan reminders; removal still clears the family's planned reminders for that duty.
  - **QA-36-07 (FR7.1–FR7.2, FR7.5):** redefine `family_restore` to take the family row lock first (fixed lock order: family, then tasks, then assignments), then refuse with a new code `RESTORE_WINDOW_PASSED` when `archived_at <= now() - interval '30 days'`, the exact complement of the `lifecycle_blockers` grace check. Add a read helper (or a column on the archive record read) that returns whether restore is still allowed, computed with the same expression, for the screen.
  - Extend `tests/database/identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts` for any new function, kind or changed grant.
- [x] **Step 12 — Data model / database behaviour: write and run tests.** Three new files, each added to its `test:database:*` script in `package.json` and to `scripts/db/shuffled-tests.ts` (and checked that every listed path exists):
  - `tests/database/qa36-signup-state.test.ts` (`test:database:directory`): allowed (open future free duty → available); refused (started, closed, cancelled event shows `event_cancelled` not `closed`, rota-managed, ineligible family); out of reach (teacher / other community); outdated screen (page read before closing, sign-up after → `DUTY_CLOSED`, zero places inserted); repeated click (same key, one place); two at once (two families, last place, exactly one succeeds).
  - `tests/database/qa36-duty-notices.test.ts` (`test:database:notifications`): two active parents get one notice and one queued e-mail each for sign-up, admin assignment and removal; an inactive parent gets neither; replay with the same key adds nothing; sign up → cancel → sign up again gives two sign-up e-mails; removal clears planned reminders; out of reach (no other family notified); two at once (two families signing up concurrently each get only their own notices).
  - `tests/database/qa36-restore-window.test.ts` (`test:database:directory`): 719 h restored; 721 h refused with `RESTORE_WINDOW_PASSED` and still archived; exactly `archived_at + 30 days` (controlled clock) refused and the family is lifecycle-eligible at that moment; out of reach (non-super-admin refused as today); outdated screen (window passes between read and submit → refused); repeated click (same key replays); restore and deletion of the same eligible family at once → exactly one succeeds.
  - Run the existing affected files too: `kernel-signup`, `notifications-handoff`, `notices-send`, `restore-reinvite`, `lifecycle`, `removal-commands`, `identity-catalogue`. (NFR1, NFR2, NFR5)
- [x] **Step 13 — Repository / data access: implement and test.** `src/data/parent-port.ts` `toDetail` / `toListItem` map the blocking reason; `src/data/admin-records.ts` reads the restore-allowed flag; `src/data/results.ts` maps `RESTORE_WINDOW_PASSED` to its own result; `src/data/copy.ts` adds the Hungarian texts. Colocated tests for each mapping, including the unknown/absent value. (FR1.2, FR7.3–FR7.5)
- [x] **Step 14 — API / endpoint: implement and test.** `app/admin/actions.ts` restore path shows "A 30 napos visszaállítási idő lejárt, a család nem állítható vissza." for `RESTORE_WINDOW_PASSED`; the sign-up action shows its existing refusal message for a stale page. If Step 2 found the swap reason needs a database change, add it to the Step 11 migration and test it here. Action tests for both. (FR1.3, FR7.5)
- [x] **Step 15 — Frontend behaviour: implement and test.**
  - `app/szulo/feladatok/[id]/page.tsx`: when not `available`, show the sign-up button disabled (`aria-disabled`, no form submit) with the reason text, in priority order: "Az eseményt lemondták.", "A feladat már elkezdődött.", "A jelentkezés lezárult.", "Ezt a feladatot beosztás alapján osztjuk ki.", "A családod most nem jelentkezhet erre a feladatra." Full duties keep the current display; teachers and signed-out visitors see no button. (FR1.2, FR1.4)
  - `app/admin/archivum/[id]/page.tsx`: show Restore only when the database says it is allowed; otherwise show "A 30 napos visszaállítási idő lejárt." (FR7.3, FR7.4)
  - Tests: Vitest component tests for both screens; browser regressions for QA-36-01 (started duty, closed duty, active duty signs up), QA-36-05 (sign-up produces an e-mail row through the normal delivery run on the local mail catcher), QA-36-07 (721 h family has no Restore button). Accessibility check on both changed screens. (NFR2, NFR3)
- [x] **Step 16 — PR 2 verification and pull request.** Same full check as Step 9, plus `npm run db:migrate` on a fresh local stack. Owner-review screenshots of the duty detail and archive detail. Open PR 2. (NFR3) *Done except the fresh-stack migration: the local main database already had 20261085, so it was not applied from scratch locally; the GitHub `Validate` run on PR 39 starts a fresh stack and covers it (see code-summary.md, "Not run").*

### Part C — Documentation and traceability

- [x] **Step 17 — Summary and traceability.** Write `code-summary.md` (files, decisions, tests run and not run with reasons) and `traceability.json` mapping every FR sub-requirement and NFR to its implementation or test file.

## Requirement-to-step map

| Requirement | Steps |
|---|---|
| FR1 (QA-36-01) | 11, 12, 13, 14, 15 |
| FR2 (QA-36-02) | 2, 5, 6, 7, 8 (swap fallback 14) |
| FR3 (QA-36-03) | 3, 4, 7, 8 |
| FR4 (QA-36-04) | 3, 4, 7, 8 |
| FR5 (QA-36-05) | 11, 12, 15 |
| FR6 (QA-36-06) | 5, 6, 7, 8 |
| FR7 (QA-36-07) | 11, 12, 13, 14, 15 |
| NFR1 | 12 |
| NFR2 | 4, 6, 8, 12, 15 |
| NFR3 | 9, 16 |
| NFR4 | 7, 8, 12 |
| NFR5 | 4, 12 |

## Risks

- Redefining `coordination_duty_view` touches every duty read; the existing directory and swap tests must stay green, and the column change may require recreating dependent functions in the same migration.
- Moving notices to `notice_send` changes who receives them (only active parents with active accounts). This matches FR5 but may change counts in existing notification tests, which are updated in the same PR.
- The restore lock must follow the removal lock order (`removal-lock-order` and `removal-named-locks` tests), or the existing timing tests fail.
