# Code Summary: u9-recurring-duties

Steps 1 to 20 are done (19 and 20 are the repair after Build and Test, see Page speed check). This file contains no names or contact details. The branch and working tree were left as they were (no branch created or switched, nothing committed).

## What was built

- **Database** (`supabase/migrations/20261064_recurring_duties.sql`, forward-only): schedules and occurrences, the reads (group page, my duties, one occurrence, one schedule, admin list, the bottle line for a duty card), the commands (save and switch a schedule on or off, mark done, undo, skip), the daily check with its notice window, the removal preview and apply pair, the notice kinds and the registry row. Every rule has the fixed test list. A second file, `20261065_recurring_review_fixes.sql`, follows the review: `recurring_lock_holder` now also locks the rota-week row (the real swap path locks that row and no family), and `can_undo` also needs the right to mark. The swap race test now takes the same lock as the real swap. `20261066_recurring_overdue_cap.sql` caps the overdue notice at 60 days past the due date (owner decision).
- **Application** (`src/data/recurring.ts`, `src/application/recurring-facade.ts`, `recurring-format.ts`, contracts, authorization, role policy, navigation): a port and adapter, a facade with the Hungarian text for every refusal, and the date and state wording.
- **Screens** (`app/_recurring`, eight pages, the duty card and school calendar changes, `recurring-` classes in `app/globals.css`): the group page, the schedule form (new and change), my duties, the bottle-cleaning line on the duty card with Kész, Mégsem and Kihagyom as native buttons, and the bottle interval on the school calendar. A teacher sees the list with no button. The empty text shows only after a successful read.
- **Seed**: the starting list with invented Hungarian titles, on the small and large sets.
- **Navigation**: "Ismétlődők" for a parent (so also a coordinator, via the parent page) and for a group administrator; teacher and super admin menus are unchanged (a super admin reaches the lists from each group page).

## Final verification (`npm run verify:local`, local settings loaded, no leftover server)

`LOCAL_VERIFICATION_PASS`, 39 minutes 20 seconds in total. The run was made after four repairs of existing tests that the new objects change (see Existing tests changed).

| Step | Result |
|---|---|
| Format, ESLint, Stylelint, type check, manifests, toolchain | clean |
| `npm run test:domain` (Node) | 690 tests, all pass |
| `npm run test:scripts` (Node) | 270 tests, all pass |
| `npm run test:delivery` (Vitest) | 77 files, 1183 tests, all pass |
| Coverage run | Vitest 160 files, 2143 tests; Node 690 tests; all pass |
| Database files (directory 1978, identity 358, notifications 199, seed 60, stack 131, roles 9) | all pass |
| Shuffled database run | 94 files, all pass (seed 398888348) |
| Build, start smoke | pass |
| Browser, all three projects | 795 passed, 63 skipped (picture and timing specs that need a switch), none failed |
| Evidence, privacy scan, security scans | pass (31 pass, 0 fail, 6 outstanding) |

Coverage over all production source (thresholds 80/80/80, not lowered): statements 92.61%, branches 86.61%, functions 94.02%, lines 94.03%.

After the final run the duty-card read was added to `tests/database/recurring-timing.test.ts`; that file was run on its own (4 tests, pass), with Prettier, ESLint and the type check clean. It was not part of the 39-minute run.

## New tests of Steps 15 and 16

- `tests/integration/recurring-screens.test.tsx` (20 tests): group page for a manager and a teacher, all states in words, empty only after a successful read, denied and error, my duties, the form in four cases, the bottle line, `loadBottleLine`, the bottle interval, the skip button.
- `tests/integration/recurring-pages.test.tsx` (5 tests): the eight thin pages, and a not-found answer for an address that is not an id.
- `tests/integration/recurring-actor.test.ts` and `recurring-actions.test.ts`: the three areas' person, the group page addresses, and the rota-week save message.
- `src/application/recurring-format.test.ts` (Node).
- `tests/browser/recurring.spec.ts` (3 tests per browser, run in Chromium, Firefox and mobile Chrome, with no serious or critical accessibility violation and no sideways scroll): a coordinator adds a schedule (with the interval error shown first), a member marks done and takes it back, the coordinator skips with a reason, a teacher has no button; my duties and the duty card with the bottle line (Kész then Mégsem); the school calendar interval.
- `tests/browser/recurring-screenshots.spec.ts` (runs only with `RECURRING_SCREENSHOTS` set).

## Existing tests changed because of the new objects

Menu lists and counts (parent 10, group administrator 11) in the navigation, shell, copy, runtime-boundaries, access, functional-fixes, navigation-polish and visual-overhaul specs; the production inventory count (304 to 315); the Tanév page test (the recurring facade is mocked away); the notice kinds count (26 to 28) in `notices-send.test.ts`; the daily check count (six to seven) in `notifications-timing.test.ts`; and `reset.test.ts` (the daily check that the reset itself runs now creates the due recurring notices, so that test makes the run once before its snapshot).

## Timing on the large seed (median of 5 after one warm-up, database level)

| Target | Result |
|---|---|
| Group page (`recurring_list_for_group`) under 2 s | about 29 ms |
| Family page (`recurring_my_occurrences`) under 2 s | about 31 ms |
| Duty card (`recurring_bottle_for_duty`) under 2 s | about 4 ms |
| Save a schedule, new and change, under 2 s | about 4 to 5 ms |
| Mark done under 2 s | about 5 ms |
| Daily check, first run under 5 s | 576 to 700 ms |
| Daily check, second run under 2 s | about 16 ms |

These are the database calls; a full page also loads the screen. The pages themselves are timed in a browser by the check below.

## Page speed check (Steps 19 and 20, loop-back 1, gap U-U9-PAGES)

`tests/browser/recurring-page-timing.spec.ts` (new; runs only with `RECURRING_TIMING` set). It seeds the 30-family set into the Chromium project's worker schema, moves the school year so it is running, and replaces that schema's occurrences with a year of them made by `recurring_due_dates`, dated from the database's own today (302 occurrences on the recorded Saturday, from 362 days back to 9 ahead: 96 done, 102 skipped, 10 open up to 60 days overdue, 85 open older than 60 days, 248 older than 60 days in any state). As the schema owner, in that schema only, it also adds one invented weekly duty for the signed-in family. It signs in as the first parent of a family that holds a water week with an open bottle cleaning (family 1 on the recorded day). After every load (the warm-up too) it compares the ids and states of the cards on screen with those read from the tables, and checks that no card is older than 60 days. Each page has one warm-up and 5 measured loads, and each measured load must be under 2000 ms. No app code, migration or seed script changed, and no limit was relaxed.

| Page | Asserted on every load | Median / worst (ms) | The 5 loads (ms) |
|---|---|---|---|
| Group recurring duties (the group with the most duties) | 18 cards (6 overdue, 6 due or upcoming, 3 done, 3 skipped) and 50 folded history entries; 132 occurrences older than 60 days, none a card | 84 / 85 | 84, 77, 85, 80, 85 |
| Family recurring duties | 11 cards (4 overdue, 3 due or upcoming, 1 done, 3 skipped); 77 older than 60 days, none shown | 73 / 80 | 80, 69, 72, 77, 73 |
| Duty card of a water week | the card's details, 1 bottle-cleaning card (overdue) with its button | 75 / 77 | 77, 75, 75, 73, 64 |

The figures are from the last run, after the changes for R-07 and R-09 (below), on Saturday 2026-11-28. After the weekday fix and before the R-09 change, a run with `SWAP_TIMING_YEAR_ENDED=1` (the year is first put into its ended state, then moved 217 days) passed with the same counts; its worst load was 86 ms. It was not repeated after the R-09 change, which does not touch that path. The computer's clock was not changed. Without `RECURRING_TIMING` both tests of the file are skipped (checked).

On the group page, older occurrences can appear in the folded "Korábbi bejegyzések" list (up to 50), which is how the page is designed; the check counts those entries and requires that none older than 60 days is a card.

### Weekday fix (review finding R-07)

The first version of the fill gave each past date a state from a count that included the order of the schedule ids. Run against the new weekday check, it failed on Monday ("family: skipped cards", 0) and passed Tuesday to Sunday in `worker_1`, which confirms the finding. The state now depends only on how recent a past date is within its own schedule: the latest is skipped, the one before done, the third open, and so on in threes; the latest past bottle cleaning stays open. No id is involved. The added family duty is filled by the same rule. Being weekly and without a season, it always gives the family list a skipped, a done and an overdue card; the group list gets them from the group's weekly all-year duties, and the setup now asserts that the group has one. The setup also now asserts an "ahead" (due or upcoming) card on both lists, one assertion more than before. The 2000 ms limit is unchanged.

The second test in the file (opt-in: `RECURRING_TIMING_WEEKDAYS=1` together with `RECURRING_TIMING=1`) reseeds the schema and runs the whole setup with all its assertions for Monday to Sunday of the current week. For this, `school_today()` of that worker schema is replaced for the run: it answers the chosen day only on the check's own database connection (through a session setting) and the real date everywhere else. The original is put back afterwards, and the test asserts that its definition is unchanged. It reseeds that project's worker schema, so run it once per browser project:

```bash
RECURRING_TIMING=1 RECURRING_TIMING_WEEKDAYS=1 npx playwright test tests/browser/recurring-page-timing.spec.ts --project=chromium -g "every day of the week"
RECURRING_TIMING=1 RECURRING_TIMING_WEEKDAYS=1 npx playwright test tests/browser/recurring-page-timing.spec.ts --project=firefox -g "every day of the week"
RECURRING_TIMING=1 RECURRING_TIMING_WEEKDAYS=1 npx playwright test tests/browser/recurring-page-timing.spec.ts --project=mobile-chrome -g "every day of the week"
```

#### Putting the replaced function back (review finding R-09)

The original definition is now saved before anything is replaced, and put back in a `finally` block around everything that follows, on a new database connection, so a failed or dropped connection cannot prevent it. If it cannot be put back, the error names the repair. A saved "original" that contains `recurring_timing` (left by a killed run) is refused before anything is reseeded or replaced, with the message to run `npm run db:worker -- <schema> --reset`. A worker reset by `db:worker --reset` drops and rebuilds the schema; an ordinary table reset keeps functions.

Both behaviours were proved on `worker_1` with temporary forced failures behind a `FORCE_PROOF` variable. The forcing code was then removed, and the file's checksum matched the copy saved before it was added.

| Forced case | Result |
|---|---|
| Error inside `pretendWeekday`, right after the replacement | all 7 days failed with the forced error; the function in `worker_1` was the original afterwards |
| SQL error in a later setup step (after the year is filled) | all 7 days failed (division by zero); the original was back |
| The check's database connection ended right after the replacement | all 7 days failed (connection terminated); the original was back |
| Test process killed (SIGKILL) right after the replacement | the stand-in stayed in `worker_1`, as a killed run would leave it |
| Next run without forcing | refused with the schema name and the repair command; the stand-in was left as it was |
| `npm run db:worker -- worker_1 --reset` | the original was back; the weekday check then passed |

"Original" was checked twice: by the test's own comparison with the saved definition, and by reading the function's definition in the database directly before and after (same checksum, no `recurring_timing`). At the end, `public` and all four worker schemas held the original. A forced failure of the restore step itself was not tried.

All 7 days passed in each of `worker_1` (chromium), `worker_2` (firefox) and `worker_3` (mobile-chrome), with the same counts in all three schemas.

| Pretended day | Signed-in family | Group cards: overdue / ahead / done / skipped | Family cards: overdue / ahead / done / skipped | Bottle card |
|---|---|---|---|---|
| Monday | 1 | 6 / 9 / 3 / 3 | 3 / 7 / 1 / 2 | due today |
| Tuesday to Friday | 15 | 9 / 6 / 3 / 3 | 13 / 8 / 4 / 4 | overdue |
| Saturday, Sunday | 1 | 6 / 6 / 3 / 3 | 4 / 3 / 1 / 3 | overdue |

What this covers: the database side of the setup (moving the school year, the fill, the choice of group, family and water week, the expected cards and every setup assertion) for the seven days of the week of 2026-11-23. What it does not cover:

- No page is opened or timed on a pretended day, because the app takes its own today from the computer's clock. The pages were opened and timed on the real Saturday only. The larger family list of Tuesday to Friday (29 cards, family 15, a member of the busiest group) has therefore not been timed in a browser.
- Only `school_today()` is pretended. `now()` stays real (done and skip times are capped at it, and the weekend-pick step of the year preparation receives it), and the seed script runs on the real date.
- Other weeks are not run. The year is moved so that the current week is always its 13th, so the layout repeats weekly, but season months and the calendar month do change over the year. The required states come from weekly duties without a season, which do not depend on them. A run that crosses midnight is not covered.
- The weekday check was run with Chromium, Firefox and mobile Chrome project names to reach their schemas; it opens no browser. The timed page test was run in Chromium only.

Other checks of the new file, repeated after the fix: Prettier, ESLint and `npm run typecheck` clean; `tests/unit/browser-harness.test.ts` 118 tests pass. The build used was the existing `.next` build; no file under `app/`, `src/`, `proxy.ts` or the Next settings was newer than it. The full `npm run verify:local` was not run for this repair.

## Owner-review screenshots

Phone width (390 by 844), Chromium, in `code-generation/owner-review/`: group page, new-duty form, my duties, duty card with the bottle line, school calendar with the bottle interval. Each was opened after taking and none shows an error, denied or not-found page. The duty-card shot shows the line in its done state (an earlier water week of the seed); the due state is covered by the browser spec.

## Differences from the Stitch designs

Not built, as instructed: the bottom tab bar, weekly summary, key-handover boxes, location and description text. The schedule controls (Szerkesztés, Kikapcsolás) are in an "Ütemezések" section of the group page for managers rather than on each occurrence card; the cards keep a Szerkesztés link for managers.

## Functions no screen calls yet, tested directly

The daily check (`recurring_due_check`, run by the scheduled command), the removal preview and apply pair, and `recurring_list` have no screen; they are tested directly in `recurring-check.test.ts` and `recurring-for-later-units.test.ts`. `recurring_my_occurrences` is read by my duties; the remaining recurring functions are used by the screens above.

## Not executed

- Provisioned integrations against real targets: nothing was exercised on a hosted site (none exists); this stays outstanding evidence.
- The picture-comparison against Stitch is the owner's review of the screenshots.
- The page speed check runs only on request, in Chromium; it is not part of `npm run verify:local` or CI.

## Notes for the record

- Two small file rewrites were made with a short Python script instead of the file tools (a rename in `RecurringForms.tsx`, and edits to four test files); the results were checked by the test runs.
- `.env.database.local` was loaded with `APP_PUBLIC_URL=http://127.0.0.1:3000`; the identity configuration test expects that default, and a value with port 3100 makes it fail.
