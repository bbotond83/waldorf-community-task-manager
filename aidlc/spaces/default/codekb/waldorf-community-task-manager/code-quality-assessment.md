# Code Quality Assessment

## Quick Assessment

| Aspect | Rating | Note |
|---|---|---|
| Naming clarity | Good | Consistent feature and function names |
| Function and file size | Fair | `app/globals.css` has 5023 lines; some migrations exceed 1500 to 3000 lines |
| Error handling | Good | Result states and typed boundary errors |
| Test presence | Good | Domain, delivery, database and browser suites |
| Duplication | Fair | Replaced SQL functions restate whole bodies |
| Dead code and markers | Good | A search of `app/`, `src/`, `scripts/` found no TODO/FIXME/HACK comments or lint/type suppressions |

Ratings come from a sampled reading at Minimal depth. No tests, coverage or scans were run.

## Test Setup

- `npm test`: domain (`src/`), tooling (`scripts/`) and Vitest delivery tests.
- Coverage: Istanbul, 80% lines, branches and functions over TypeScript and JavaScript; SQL is not measured.
- Database tests run on the real local stack and can empty the `public` schema. Of the 143 files, 141 are in `DATABASE_TEST_FILES` (`scripts/db/shuffled-tests.ts`). The other two run on their own: `current-role-migration.test.ts` (`test:database:roles`) and `identity-bundle.test.ts` (`test:bundle`, needs a build). A new file must be added to the lists by hand.
- Browser tests: Playwright on Chromium, Firefox and mobile Chrome, with axe checks; one worker, 2 retries in CI, one server and worker schema per browser. Safari is not covered. Each spec binds a freshly reset (usually seeded) schema; `tests/unit/browser-harness.test.ts` guards that. Timing and screenshot specs are separate files.

## Date Handling in Tests

| Mechanism | Where |
|---|---|
| Running school year, days from today, next clock change, February/March and December weeks, ordinary week | `tests/database/relative-dates.ts` (running year starts 12 weeks before this week) |
| Day offsets from the JavaScript clock or SQL intervals from `now()` / `school_today()` | Database `*-support.ts` builders (for example `inDays`, `todayOf`, `futureWeek`, `mondayOf`) and many test files |
| Fixed literal dates | Migration, calendar, constraint and validation tests; shared test worlds with school year 2026-09-01 to 2027-06-30; far-future values (2030, 2031, 2099); integration and coverage props and doubles |
| Checks called with a chosen moment | Daily check tests (checklist, to-do, library, recurring, animal care) |
| Moving the seeded year around today | `tests/database/swaps-timing-year.ts`, used by swap timing and by `tests/browser/support/seed-year.ts` (worker copies only) |
| Days relative to today in specs | `tests/browser/support/dates.ts` (`seedDay`) and local helpers |
| Fixed "now" or today passed in | `current-role-session.test.ts`, `rota-weekend.test.tsx` |
| Pretend later date | `scripts/db/moved-clock.ts` with its preload: moves the database and JavaScript clocks, keeps the sign-in service real and re-dates its test sessions. Needs `--wipe-app-data` unless limited to a worker copy and named safe files; arm64 only |

The seed writer clamps recurring occurrences to start no earlier than 2026-09-01.

### Fixed Dates of 2027 or Later (checked 2026-12-01, by reading only)

A pattern search of `tests/` (the binary workbook excluded) found such dates in 44 files. `src/` and `scripts/` tests were not searched.

**Will fail**

| Test | Fails from | Why |
|---|---|---|
| `database/todo-claims.test.ts:93` (`notBefore` 2099-01-01) | 2099-01-01 | It expects `TODO_NOT_YET`; the claim refuses only while `not_before` is after today (`20261072:248`) |
| `database/checklist-edit.test.ts:331` (deadline 2099-12-31) | December 2099 (exact day not traced) | It expects "after the event end"; that stops once the test event, dated from today, ends on or after that day |

No other listed date was found that will make a test fail.

**Safe**

| Dates | Why |
|---|---|
| `community-roles` and `community-structure` 2027-03-01 | `event_save` and `task_save` require only end not before start; a past time just skips change notices and reminder planning. The sign-up in `community-roles` uses another task, and the reminder rows are inserted directly |
| `coordination-functions`, `task-event-link-retired` (2031), `coordination-schema` (2030) | Same save rules, no follow-on action that needs a future time; the schema test checks table limits |
| Shared database worlds whose year ends 2027-06-30 (`directory-support`, `identity-support`, `migration-run-support`) | Until then the year is running, as today; afterwards covered by the later-date runs below |
| `library-for-later-units`, `todo-checks`, `recurring-check` (to 2028-06-30) | The check or due-date function gets the moment or range as an argument |
| `rota-standing`, `info-links-duty-card`, `todo-reads`, `weekend-picks:434`, `rota-calendar` | Pure date arguments or calendar data, no comparison with today found |
| `directory-functions`, `directory-schema`, `todo-tasks`, `todo-migration`, `todo-for-later-units`, `recurring-core`, `schedule` (including invalid 2031 dates) | Validation, table rules or stored text; no dependence on today found for these values |
| `events-migration`, `notices-migration`, `library-core:573`, `rota-migration`, `rota-full-migration` | Rows inserted around a migration replay; no one-time migration statement reads the clock |
| `seed.test` | Expected bottle weeks and picks are computed from the seed day |
| Integration (6 files), coverage `rota-admin-pages`, unit `checklist-form` and `record-payload` | Values passed as props, doubles or form input; no clock read found in the code they exercise that changes the asserted result |
| Browser `directory-coordination` task 2027-03-10 | `task_save` accepts past times, the admin task list has no date filter, `assignment_assign` has no start-time refusal, reminder planning skips past tasks, and the spec asserts only the stored time and success |
| Browser `directory-coordination` and `identity` year ending 2027-06-30 | With one year, `rota_pick_school_year` still picks it after it ends; no page these specs were seen to visit needs a year that holds today |
| Browser `rota.spec` 2027-05-24 and 2027-07-15 | No clock comparison found for adding or removing a break week or saving the changeover |
| Browser `todo.spec` 2031-05-20 | The save only requires "not before" not to be after the deadline |

**Evidence strength**

- Database: commit `7a55e5d` records 3749/3749 database tests passing as if on 2027-07-06 and 2027-10-05 (before a later lockfile-only dependency update). Not re-run here. Two chosen days do not prove the days between or after them; for those the verdicts rest on the reading above, which traced the date-sensitive paths, not every assertion.
- Vitest and browser: reading only. The commit states there was no browser run on a later date.

**Undetermined**: browser tests that use the seed's fixed 2026-09-01 to 2027-06-30 year without moving it (for example the draft, publish, overview and standings tests in `rota.spec`, lines 68 to 222) contain no such literal but depend on that year. No refusal was found for the publish path, but their behaviour after 2027-06-30 was not traced, and other such specs were not examined.

**Safeguard coverage**

| Tests | `test:database:moved-clock` | CI |
|---|---|---|
| Database | A run without file names takes the 142 files in `test:database:*` scripts (all but `identity-bundle`). `current-role-migration` uses its own temporary database, whose clock is not moved | Real date only |
| Browser | Not included | Real date only |
| Vitest, `src/` and `scripts/` tests | Not included; the preload applies only to the processes the command starts | Real date only |

The command is run by hand; `.github/workflows/ci.yml` does not call it. So CI shows a date failure only once that date has arrived (the weekly scheduled run or the next pull request).

Minor: a comment in `tests/browser/support/seeded-schema.ts` names a guard test that does not exist; the guard is `tests/unit/browser-harness.test.ts`.

## Linting and CI

Strict type check, ESLint with zero warnings, Prettier check, Stylelint, privacy, secret, SAST and no-deploy scans, and `npm audit --audit-level=high`, all in `npm run verify:local`. CI runs five parts in parallel behind `Validate` on pull requests, weekly and by hand. The `lint`, `format` and `format:check` path lists leave out `src/access/`.

## Findings for the Current Intent

### Admin weekend pick race (Medium)

`weekend_pick_assign` (`20261053`, lines 1738 to 1801, never redefined) reads the rota week before any lock and later chooses notice recipients from that value. `weekend_pick_step` re-reads the week after its locks and gives the pick to the current holder. A hand-over in between sends the notice to the former family. With no pick yet, the hand-over does not change the slot place, so the version check still passes. This is from reading the code; it was not reproduced.

Constraints on a fix:
- The `20261075` parent fix is a re-check after the locks, followed by a refusal; it applies only to `p_source = 'family'`.
- Locking the rota week row in `weekend_pick_assign` before the step would reverse the order "duties, places, rota week" and risk the deadlock `20261075` removed. The project also has a rule against adding row locks in wrapper functions.
- Reading the family after the step returns (its locks last to the end of the transaction) corrects the recipients. Whether the admin should instead be refused is undecided: the screen shows a family name but sends none, so a before-and-after comparison catches only changes during the call.
- Test gap: no two-at-once case in `weekend-picks-races.test.ts` moves the week during an assign. `swaps-races.test.ts` has the needed technique (`holding`, `queue`, and a held `families` row, around lines 355 to 420 and 747 to 771). The team's fixed list also asks for allowed, refused, out of reach, outdated screen and repeated click.

### Checklist all done wording (Low)

`ChecklistScreens.tsx` line 258 shows "Minden feladat kész! Köszönjük a közösség munkáját." The follow-up list asks for "Minden kész: jöhet a záró kör.", which appears nowhere in the code. `checklist-screens.test.tsx` checks only the test id. The message also shows on finished or cancelled events.

### Sign-up note hint (Medium, privacy)

The add form's hint does not say who can read the note; the change form has no hint. All notes are returned to every account with app access, teachers included. Changing the hint does not change visibility. No test asserting the hint text was found.

### Dependency findings (Low)

`npm audit` confirms 7 moderate and no high or critical findings, from one `minimatch` advisory under typescript-eslint. See `dependencies.md` for the result and the proposed fix, which has not been applied or tested.

## Other Known Debt

The wider open list (removal races, missing two-at-once and clock-change tests, spreadsheet-load proof) is in the team knowledge document `ovis-tabla-open-issues-plan.md`; those items were not re-checked here.
