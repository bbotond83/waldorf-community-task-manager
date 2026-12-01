# Code Quality Assessment

## Summary

The code is careful and disciplined, especially around concurrency, privacy and failure states. The main costs are the size of the SQL layer, repeated boilerplate and functions redefined across many files. This scan did not run any checks, so nothing here states a current pass or a coverage figure.

The focused scan of 2026-11-30 added "Date Dependencies in Tests" below: parts of the test suite stop passing on fixed calendar dates, the first on 2026-12-19. Sections it did not cover keep the text of the 2026-11-08 scan and were not re-verified.

## Quality Gates

| Gate | Tool | Blocking in CI |
|---|---|---|
| Format | Prettier | Yes, through `verify:local` |
| Lint | ESLint, zero warnings | Yes |
| CSS | Stylelint on `app/globals.css` | Yes (`lint-css` step in `scripts/verification/run-local-verification.ts`) |
| Types | `tsc --noEmit`, strict | Yes |
| Tests | Node test runner, Vitest | Yes |
| Coverage | 80% lines, branches, functions | Yes |
| Database | Per-group suites, shuffled run, timing | Yes |
| Browser | Playwright with three browsers, axe | Yes |
| Security | Privacy, secret, SAST and no-deploy scans, `npm audit` for high and critical | Yes |

`src/access/` is outside the `lint` and `format` paths in `package.json`.

CI (`.github/workflows/ci.yml`) runs the parts `checks`, `database-shuffled` and one browser part per project behind the required `Validate` job, on pull requests, weekly (`0 3 * * 1`) and by hand; a push to `main` only builds evidence. `aidlc/**` is ignored.

## Rating

| Aspect | Rating | Evidence |
|---|---|---|
| Naming | Good | Clear, consistent identifiers; SQL comments cite business rules |
| Function size | Fair | SQL use cases are long (for example `directory_save`, about 300 lines, and `import_match`) but follow one template |
| Error handling | Good | Explicit result states; no raw database text reaches a screen |
| Test presence | Good | Tests at every layer, including concurrency races and privacy checks |
| Duplication | Fair | The idempotency preamble is copied into every function; `invitation_create` and others repeat whole bodies when replaced |
| Dead code | Fair | Placeholder tables and test-only access classes remain |

## Test Coverage

- Test layers: `src/**/*.test.ts`, `scripts/**/*.test.ts`, `tests/unit`, `tests/integration`, `tests/coverage`, `tests/database`, `tests/browser`.
- Coverage: Istanbul with 80/80/80 thresholds over production source.
- Browser specs assert computed styles, sizes, layouts and class hooks, so visual or structural changes to screens can fail them.
- Database tests run one file at a time against the real local stack, through the explicit file lists of the `test:database:*` scripts and the random-order list in `scripts/db/shuffled-tests.ts` (each file in its own process). They wipe the schemas they use, which include `public` for several suites.
- Browser tests run with one worker, one built app server and one schema per project; most specs reset and seed the "small" seed. Timing specs (except `sign-in-timing`) and screenshot specs are skipped unless an environment switch is set, so CI does not run them.
- Last recorded acceptance report: 33 pass, 0 fail, 6 outstanding, bound to older commit `8f1cefa`. Treat current executable results as authoritative.
- Outstanding evidence: Safari desktop and mobile, hosted Supabase auth and persistence, scheduler and provider, Vercel preview or staging.

## Date Dependencies in Tests

Found by reading code at commit `64187013` on 2026-11-30. Nothing was run, so every date is derived, not observed. Times are Budapest unless marked Z. This is the owning section for these findings; the other artifacts only point here.

### Cause

- The database test year (`YEAR_1`, `tests/database/identity-support.ts`) and the seed year (`scripts/db/seed/data.ts`) are both fixed: 2026-09-01 to 2027-06-30. The last school week starts 2027-06-28.
- Database functions compare with the real clock: `school_today()` and `now()`; `school_year_for` returns nothing outside an active year.
- Four patterns break: a plan for the fixed year from which weeks or slots are picked relative to today; literal "future" task dates; functions that resolve the current year while the test year is fixed; tests on the fixed-year seed (browser specs, the seed test and a large-seed timing test).

### Database tests that will fail

| First failing | Test files (under `tests/database/`) | Rule |
|---|---|---|
| 2026-12-19 | `weekend-picks-races` (fixed weeks 2026-12-14, 2027-03-22; second case from 2027-03-27) | A weekend pick is owed only if the plan was published before that Saturday (`weekend_pick_owed`, `weekend_pick_step`) |
| 2027-03-01T10:00Z | `swaps-propose-answer` | Started duty and expired request (`dutychanges_swap_check`, `swap_respond`) |
| 2027-03-28T03:00Z | `swaps-for-later-units` | Started duty and expiry |
| 2027-03-28T10:00Z | `notifications-functions` (clock-change reminder test) | `reminder_plan` plans nothing for a started task |
| 2027-05-16 | `animal-slot-races` | Needs 32 future weekday morning slots inside the year |
| 2027-05-18 to 06-08 | `weekend-picks`, `rota-contracts`, `swaps-rota`, `swaps-picks` (one part from 07-13), `rota-checks`, `data-adapters` | `futureWeek` finds no school week far enough ahead |
| 2027-06-21 to 06-28 | `animal-checks`, `animal-fair-share`, `animal-calendar-slots`, `animal-sign-up-give-up`, `info-links-duty-card` | No animal slot far enough ahead |
| 2027-07-01 | `info-sections`, `swaps-admin` ("lists swaps"), `library-for-later-units` | No current school year: owner groups are refused, accepted swaps drop out of `swap_list`, the book notice loses its changeover date |
| 2027-07-05 at the latest (probably earlier; the week was not computed) | `removal-reads` (large-seed timing test, lines 471-565) | Every removal step must have work for seeded family 1; the rota planning step counts only that family's weeks and weekend picks from the current week on, all inside the fixed seed year |

`seed.test` depends on the seed year: its six weekend picks fail from about 2027-05-24 (estimate), and its water-week recurring check from about 2027-09-29. Apart from these and the `removal-reads` row, no failing date was found in database tests that use the seed.

### Browser specs that will fail (CI set)

| Spec | First failing | Reason |
|---|---|---|
| `swaps` (admin list check; the parent list check is safe) | 2027-07-01 (derived) | The accepted swap drops out of the admin list |
| `rota`, weekend picker | May or June 2027, late June at the latest | No parent weekend left to pick |
| `animal-care`, first test | About 2027-06-29 | No slot more than 24 hours ahead |
| `animal-care`, teacher test | Likely 2027-07-01 | The latest year has no slot from today on, so the list shows its empty state |
| `recurring`, bottle line | Summer 2027, by about late July | No water-week occurrence in the seeded window |

Outside the CI set, the opt-in `swap-`, `recurring-` and `rota-screenshots` specs are likely to fail late in or after 2026/2027, because they need rota weeks of the seed year that can still be picked or opened. No failing date was found in the timing specs. No failing test was found in the unit, integration and coverage tests or in the tests under `src/` and `scripts/`; some integration and database schedule tests could flake only when a run crosses midnight.

### Checked and found safe

- Rota plan, calendar, draft-grid, four-plan and migration tests: fixed plan facts, or rows already in the past; making, publishing and break weeks have no today rule.
- Literal dates also occur in to-do, notice, notification, recurring, library, community, coordination (May 2031) and spreadsheet-load tests. The rule behind each hit was traced: an explicit `p_now`, a stored or deliberately past value, or a path with no clock comparison.
- Browser: the assignment of a past-dated task in `directory-coordination` has no past check in screen or database; the parent ended-swaps list has an age window and no year filter.
- `library-timing` keeps passing after June 2027 but likely stops checking anything.

### Already date independent

- Patterns to reuse: `tests/database/swaps-timing-year.ts` `prepareSwapTimingYear` (moves the seeded year by whole weeks so today is week 13; it does not move recurring schedules, occurrences or `published_at`); the year set relative to `school_today()` in `swaps-races`; the `dates()` helper in `animal-year-pick`; `recurring-support` date offsets; `tests/browser/support/dates.ts`.
- Checks that take `p_now` (for example `recurring_due_check`, `library_due_check`) are driven with explicit times.
- Moving `YEAR_1` for every test is unsafe: `rota-plan` relies on an early week being past; `rota-draft-grid`, `rota-calendar`, `rota-four-plan`, `animal-year-pick`, information-link season tests and the `community-roles` browser spec assert facts of the 2026/2027 year.

### Running the suite with the clock moved

No suite-wide clock override exists in tests, app code, configuration or CI. One spec does a narrow form of it: `tests/browser/recurring-page-timing.spec.ts` replaces `school_today()` in its own schema with a version reading a session setting, then restores it; the application's JavaScript clock is not moved. `run-local-verification.ts` passes its environment to every step. None of these options was tried.

| Option | What it misses or risks |
|---|---|
| A `now()` stand-in in each test schema (works for unqualified `now()` because functions keep the migration search path) | `current_date`, `current_timestamp`, `clock_timestamp()`, objects bound when created, auth and mail clocks, all JavaScript dates; function-catalogue tests may object. Not reliable alone. |
| libfaketime in the Postgres container | Feasibility with the Supabase CLI unverified; Node, auth and mail keep real time |
| Moving the Docker VM or runner clock | On a Mac the host JavaScript does not move; can break tokens, TLS and caches |
| A test-only preload that shifts JavaScript `Date` (with one of the above) | Not the Playwright browser; both offsets must match |

### Scan limits

Every test file was read line by line: all of `tests/` (the text fixtures included; the binary `workbook.xlsx` only through its text source) and every test file under `src/` and `scripts/`. The migrations and application code were read only where a test led to them, and nothing was run. Dates that depend on the seeded rotation are estimates, and a moved-clock run is still the real inventory.

### Effect outside the tests

With no active school year after 2027-06-30, the app itself shows the same gaps: no changeover text on book notices, owner groups refused on information sections, accepted swaps missing from the admin list. Also derived from code and not run: the starting information sections have an owner group, the editor's owner list would then be empty, and saving a text edit would silently clear the owner (`info_sections_list`, `app/_info/InformationForms.tsx`, `info_section_update`). This is product behaviour, not a test defect.

## Defects Found

| Severity | Finding | Location |
|---|---|---|
| Medium | The reason a parent must type for a swap or cancellation is validated, then dropped: the action never passes it to the facade, so `change_requests.reason` stays empty | `app/szulo/actions.ts` lines 33 to 47 and 136 to 146 |
| Low | Text limit mismatches: contribution note 300 in the screen and 500 in the database; title 120 in the action and 200 in the database | `app/szulo/actions.ts` line 184, `app/admin/actions.ts` line 32 |
| Low | Leftover demo wording on the parent list ("kitalált család") | `app/szulo/feladatok/page.tsx` line 32 |

## Technical Debt

| Item | Effect | Location |
|---|---|---|
| Function bodies spread across files (`lifecycle_run` five times, `identity_housekeeping` four times) | Hard to find the current behaviour, easy to copy an old body | `supabase/migrations/` |
| Copied use-case preamble | Mechanical cost per function; future change touches about 40 functions | `supabase/migrations/` |
| `app_import_runs` still read by `scope_probe` although imports use `import_runs` | The `import_run` probe answers from an empty placeholder | `20261033` |
| `app_audit_events`, `organization_settings` unused by application code (schema tests and privilege statements name them) | Clutter | `20260806`, `20261024` |
| `AccessService` and in-memory adapters only used by tests | Second, unused model of grants | `src/access/` |
| Admin list reads capped at 1000 rows; task detail fetches the whole list | Silent truncation once rotas add thousands of rows | `src/data/admin-tasks.ts`, `src/data/admin-records.ts`, `app/admin/feladatok/[id]/page.tsx` |
| `duty_list` returns all tasks of the group, past included; filtering happens in the browser | Grows with each year of rotas | `20261028`, `app/szulo/feladatok/page.tsx` |
| Group-admin scope picks the first grant only for the page scope | Multi-group admins depend on database reach, not on the chosen scope | `src/runtime/production/access.ts` |
| Page file exports a helper used by others | Fragile with framework rules | `app/szulo/feladatok/page.tsx` |
| Tests tied to a fixed school year (see "Date Dependencies in Tests") | The required check starts failing on fixed dates | `tests/database/`, `tests/browser/`, `scripts/db/seed/` |
| Tests take "today" from `current_date`, `school_today()` or JavaScript | The three can differ around midnight and under a moved clock | `tests/database/` |

## Known Limits Recorded by the Project

From `verification/reports/u5-workbook-and-known-limits.md`:

- Reminders are not re-planned when a family changes group.
- Staged import data expires only when someone signs in or the screen is opened; no scheduler.
- Invitations cannot be sent from a screen.
- Hungarian notice titles have not been reviewed by the owner.

## Risk Notes for the Ovis Tábla Intent

- The group concept reaches into policies, helpers, the import and tests, so its change needs a careful migration and broad test updates.
- A new bulk rota function must follow the fixed lock order and respect the 50-capacity and one-place-per-family rules.
- Adding a role requires updating the constraint, helpers, matrix, navigation and verification manifests together.
- Privacy scan and team rules forbid real names in the repository, and the one-off migration script must be developed against the anonymised copy only.

## Risk Notes for the Date-Independent Tests Intent

- The first failure date leaves little time (see "Date Dependencies in Tests"); from then the required check is expected to fail on pull requests.
- A database-only clock shift does not show that all of `verify:local`, with its seed and browser steps, passes after 2027-06-30.
- Database test runs wipe schema data; use separate worker copies unless the owner approves wiping `public`.
- New or moved test files have guards (see "Cross-Cutting Sync Points" in `dependencies.md`); `scripts/db/seed/data.test.ts` also pins the seed year, so moving that year means changing its assertions.
