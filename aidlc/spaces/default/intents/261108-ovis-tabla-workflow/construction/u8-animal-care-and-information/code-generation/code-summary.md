# Code Summary: u8-animal-care-and-information

Steps 1 to 17 are done. This file contains no names or contact details. The branch and working tree were left as they were (no branch created or switched, nothing committed).

## What was built

- **Database** (`supabase/migrations/20261068_animal_care_and_information.sql`, forward-only): the calendar and slots, sign-up and give-up, the fair share, the daily and monthly checks, the information sections with six starting sections, and the information links on duty cards. Every rule has the fixed test list. A second file, `20261069_schedule_leaves_out_animal_slots.sql`, makes the teacher schedule leave out the daily slots (see Decisions). A third, `20261070_u8_review_fixes.sql`, answers the architecture review: a first save of the calendar by two super admins at once gives the loser a version conflict (not a raw unique error), and `info_section_update` checks the caller before locking the section and refuses a coordinator on a hidden section.
- **Application** (`src/data/animal-care.ts`, `information.ts`, `src/application/animal-care-facade.ts`, `information-facade.ts`, `section-text.ts`, contracts, authorization, role policy, navigation, wiring in `services.ts`): ports and adapters, two facades, and a renderer that turns the stored text into plain blocks (never HTML) and allows only http(s) and in-app links.
- **Screens**: `/szulo/allatok` (fair share, two weeks of days, Elvállalom, Lemondás with confirmation, Csere kérése within 24 hours, button names that include the day and part, a status line, back to the row), `/informacio` for every role (section disclosures; a duty link opens its section; Szerkesztés for those allowed), the section editor (formatting help and the warning about phone numbers, email addresses and children's names; a super admin also sets title, owner, season months and order, adds, hides and restores), `/admin/allatgondozas` (two times, alert group, Időpontok létrehozása with its result), and the "Tudnivalók" links on duty cards. Classes use `parent-`, `admin-` and `info-` prefixes.
- **Navigation**: Állatgondozás for a parent, a group admin (parent page) and a super admin (admin page); Információ for every role (a teacher too).
- **Seed**: starting information sections, a calendar, slots and duties on both sets; held assignments on the large set.

## Final verification (`npm run verify:local`, local settings loaded, no leftover server)

`LOCAL_VERIFICATION_PASS` on the fourth full run. The first three stopped early for reasons listed under Repairs during verification.

| Step | Result |
|---|---|
| Format, ESLint, Stylelint, type check, manifests, toolchain | clean |
| Node tests (`test:domain` and scripts) | 738 and 273 tests, all pass |
| `npm run test:delivery` (Vitest) | 82 files, 1258 tests, all pass |
| Coverage run | Vitest 172 files, 2269 tests; Node 738 tests; all pass |
| Database files (directory 2328, identity 358, notifications 199, seed 61, stack 131, roles 9) | all pass |
| Shuffled database run | all pass (seed 909145660) |
| Build, start smoke | pass |
| Browser, all three projects | 810 passed, 69 skipped (picture and timing specs that need a switch), none failed |
| Evidence, privacy scan, security scans | pass (31 pass, 0 fail, 6 outstanding) |

Coverage over all production source (thresholds 80/80/80, not lowered): statements 91.87%, branches 86.53%, functions 94.02%, lines 93.41%.

## New tests

- `tests/integration/animal-care-actions.test.ts` (13): every action, its refusals and its messages.
- `tests/integration/animal-care-screens.test.tsx` (12): every slot state, the fair share, settings, the information page, the editor for a coordinator and a super admin, and the empty and error states (empty only after a successful read).
- `tests/browser/animal-care.spec.ts` (3 tests per browser, Chromium, Firefox and mobile Chrome, no serious or critical accessibility violation and no sideways scroll): a parent takes a slot and gives it up; a duty link opens its section and a super admin edits it, which a parent then reads; a super admin saves the times.
- `tests/browser/animal-care-screenshots.spec.ts` (runs only with `ANIMAL_SCREENSHOTS` set).
- Database, facade, adapter and seed tests from Steps 2 to 13, plus a regression test that the teacher schedule leaves out the slots.

## Decisions and design deviations

- **Teacher schedule leaves out animal slots** (migration 20261069, kept at the owner's decision): the daily slots number about 440 in the seed and bury the 8 real entries in the default list. Teachers instead get a read-only Állatgondozás page at `/teacher/allatok` (menu entry after Könyvtár) that shows who looks after the animals, with no sign-up, give-up or swap control.
- The browser spec edits a section as a super admin: the seeded coordinator does not coordinate the group that owns the sections. The coordinator-edits-text-only rule is covered by the database tests and the screen tests.
- Edit and hide controls sit inside each section, so a section is opened before they show.
- After a sign-up or give-up the page reloads and the message shows in a status line at the top (the row's form is replaced); a refusal shows in the row's form.
- Notice facts compute their text live. `slot_give_up` sends no notice to the family itself. `rota_duty_card` was not extended to the `animal_slot` origin. Swap behaviour for animal slots is untested.
- Baseline suite counts before this unit were never captured.

## Existing tests changed because of the new objects

Menu lists and counts (parent 12, group administrator 13, super admin 18, teacher 8) in the navigation, shell, copy, runtime-boundaries, access, app-nav, functional-fixes, runtime-foundation, teacher-web, visual-overhaul and navigation-polish tests; the production inventory count (340 to 354); the notice kinds count and daily check count; and the seed tests (task counts exclude slots, information sections excluded from the reset comparison).

## Repairs during verification

1. Six menu-count tests had not been updated (fixed).
2. `APP_PUBLIC_URL` must be `http://127.0.0.1:3000` for the identity configuration test; a value with port 3100 fails it (my setting, not a defect).
3. The teacher schedule listed the slots (migration 20261069, regression test).
4. One checklist race test failed once in a full database run earlier and passed in the later full and shuffled runs; it is a known timing flake.

## Timing

No page-level timing spec was planned for this unit. The daily checks over the large seed run in about 83 ms against the daily window (`animal-checks.test.ts`). Page-level timing of the sign-up page on the large seed was not measured in a browser.

## Owner-review screenshots

Phone width (390 by 844) and one computer-width shot, Chromium, in `code-generation/owner-review/`: sign-up page, information page with a section opened from a duty link, section editor, admin settings. Each was checked and none shows an error, denied or not-found page.

## Differences from the Stitch designs

Not built: the invented school name, family names, key code, extra navigation items, undo button and extra policy panel. The layout follows the designs.

## Not executed

- Provisioned integrations against real targets: nothing was exercised on a hosted site (none exists); this stays outstanding evidence.
- The picture comparison against Stitch is the owner's review of the screenshots.
- `verification/reports/*` were rewritten by the verification run for the tested SHA.


## Owner review changes (after the first approval question)

- Kept the schedule filter and added the read-only teacher page `/teacher/allatok` (new `readOnly` mode of `AnimalCareScreen`, menu entry `teacher-animal-care`, the matrix rows already named this route).
- Migration 20261070 (calendar first-save race, section update order and hidden sections) with new database tests: two first saves at once, a repeated save click, a coordinator on a hidden section, hide repeated click, outdated page and two hides at once.
- New tests: teacher read-only screen (integration) and a teacher browser test; menu expectations updated for the teacher's eighth entry.
- The checklist two-at-once test (`tests/database/checklist-claims-races.test.ts`, from the earlier events unit) failed about one run in five: when the claim wins, the removal correctly reads a version conflict. The test now accepts success or conflict for the removal and still checks that no orphan claim is left.

## Repair: missing speed checks (Build and Test loop-back 1, Steps 21 to 23)

Tests only: no app code, migration or seed-script change, and no limit relaxed. This replaces the statement under Timing above that page timing was not measured. Every measured run was under its limit. Runs used the `worker_1` copy on the large seed; the main data was not emptied or reseeded.

New files: `tests/database/animal-timing.test.ts` (added to `test:database:directory` and the shuffled run) and `tests/browser/animal-care-timing.spec.ts` (runs only with `ANIMAL_TIMING` set).

**Data**: 434 animal slots (281 held, 306 after today), 30 families (29 counted in the fair share), 6 information sections.

**Page loads (NFR9.1, limit 2000 ms, Chromium; one warm-up, then 5 measured loads)**

| Page | Counts asserted on screen | Median | Worst | Ended-year rerun, median / worst |
|---|---|---|---|---|
| Sign-up page | 20 slot rows | 96 ms | 101 ms | 94 / 96 ms |
| Sign-up page with "Minden család" opened | 20 slot rows, 29 family rows | 132 ms | 136 ms | 130 / 137 ms |
| Information page | 6 sections | 117 ms | 120 ms | 113 / 117 ms |

**Database calls (NFR9.2 to NFR9.4)**: one warm-up, then 5 measured runs each. Slot creation from none and each first check run had a fresh set-up for every run (6 set-ups, 5 measured): a new invented school year for creation; for the checks, the notices (and the fair-share round) were removed between runs. The second check run followed each first run.

| Call | Limit | Median | Worst | Ended-year rerun, median / worst | Work asserted |
|---|---|---|---|---|---|
| Sign up | 2000 ms | 5.1 | 5.3 | 5.1 / 5.4 | the family holds the place |
| Give up | 2000 ms | 2.7 | 2.7 | 3.3 / 3.6 | no active place left |
| Save a section (coordinator, 5096 characters) | 2000 ms | 3.0 | 3.4 | 3.3 / 3.5 | text stored, version raised |
| Save the calendar (alert group changed) | 2000 ms | 2.0 | 2.2 | 2.1 / 2.3 | group and version changed, no slot moved |
| Create a year's slots from none | 10000 ms | 9.1 | 9.6 | 9.0 / 9.3 | 434 added |
| Create again | 2000 ms | 2.1 | 2.4 | 2.0 / 2.1 | 0 added |
| Move every coming slot time | 5000 ms | 6.7 | 8.1 | 6.5 / 8.4 | 306 moved, others unchanged, 32 notices |
| Empty-slot check, first run | 5000 ms | 34.9 | 37.0 | 36.8 / 37.9 | 31 parent notices, 1 day-before alert |
| Empty-slot check, second run | 5000 ms | 33.2 | 33.7 | 35.3 / 35.9 | 0 notices |
| Fair-share check (2026-12-01), first run | 5000 ms | 12.8 | 12.9 | 12.8 / 13.2 | 17 families reminded, 19 notices, one round |
| Fair-share check, second run | 5000 ms | 7.7 | 7.8 | 8.0 / 8.0 | 0 notices |

Database times in the table are in milliseconds, from the last two runs (normal, then `SWAP_TIMING_YEAR_ENDED=1`); each run was 10 of 10 passing. A first run, before a wording-only change to one report line, also passed. In the normal run the seeded year needed no move on this date (moved 0 days); the ended-year rerun ended it and moved it 217 days.

**Commands**: `npm run db:start -- --allow-all-interfaces` (owner-approved; the ports were reachable from the network while it ran), `npm run db:worker -- worker_1`, the two commands in `unit-test-instructions.md` (each repeated with `SWAP_TIMING_YEAR_ENDED=1` in front), `npm run build`, `npm run db:stop`. The database is stopped.

**Other checks**: type check, ESLint and Prettier on the changed files, `npm run test:scripts` (407 pass), `npx vitest run tests/unit tests/coverage/production-inventory.test.ts` (355 pass), privacy, secrets and SAST scans pass; every file listed in the `test:*` scripts exists. The page spec is skipped without `ANIMAL_TIMING`. The first `test:scripts` run failed once: my `package.json` edit had joined two file names (a lost space); fixed, then all passed.

**Not run**: full `npm run verify:local`, the other database files, the shuffled run, coverage, the other browser specs, Firefox and mobile Chrome timings. NFR9.5 (calls per page) was not part of this repair.

**Deviations and limits**

- The large seed does not hold section text "of a few thousand characters" in every section: as seeded the six have 452, 504, 463, 746, 1831 and 4704 characters (only the starting sections). The seed was not changed. The page spec fills each shorter section with invented text in its own copy (timed sizes 4242 to 4704 characters), which is a heavier load than the seed's. The database check saves 5096 characters.
- Set-up inside the test copy only: the seed names no alert group, so the check test sets the Állatgondozás group; it frees the next morning slot of the check's window so the day-before alert always has work; the fair-share check uses the first weekday of next month.
- `unit-test-instructions.md` was not edited: it already holds both exact timing commands.

## Repair: reads per page (Build and Test loop-back, Steps 24 to 27, NFR9.5)

The sign-up page now makes two data reads, and the information and animal-care settings pages one each. No limit or coverage target was changed. This replaces the "NFR9.5 was not part of this repair" statement above.

**Apply before use**: the app now needs migration 20261076. It was applied only to test copies, not to the main data. Run `npm run db:migrate` before using the app on the main data.

**The changed reads** (`supabase/migrations/20261076_animal_reads_pick_year.sql`, forward-only; earlier files not edited): `animal_slots_list`, `animal_fair_share` and `animal_calendar_get` now accept no school year id and then choose the year with `rota_pick_school_year` (the year containing today, else the next, else the latest), the same choice the screens made before with a separate read.

- With no year at all they answer success with `school_year_id: null`. The adapter turns that into `noSchoolYear`; an answer that names no year field is still a failure.
- The fair share now also returns `school_year_id`, and the calendar read `school_year_name`.
- Caller checks are unchanged. A given id is answered as before apart from the added field, and another community's id is still refused. With no id, an admin of another community gets only their own community's year. Rights stay: signed-in accounts only.
- The port, facade and adapter take the id as optional. An empty string counts as a given (invalid) id. `AnimalCareScreen` and `AnimalSettingsScreen` no longer call the rota read; the other pages are unchanged.

**Visible differences from before** (no styling change):

- Settings page: any failed read (a wrong `?tanev=`, or a signed-in group admin who is not a super admin) now shows the error panel. Before, it said there was no school year yet. That message now appears only when there is none.
- Settings page: on a failed read the heading no longer includes the year's name.
- Sign-up page: each panel now shows the state of its own read. Before, a failed year read made both show the same general error.
- Sign-up page: the two reads each choose the year, so they could differ if the day changed or a year was added between them.

**Tests**

- New `tests/database/animal-year-pick.test.ts` (7 tests, `worker_3` copy only, never the main data; added to `test:database:directory` and the shuffled run). It compares given-id answers with the previous definitions and checks the choice, refusals and rights. Command: `node --experimental-strip-types --test --test-concurrency=1 tests/database/animal-year-pick.test.ts`
- `tests/integration/animal-care-screens.test.tsx` (13 to 17 tests): renders the four real pages and counts every data call: 2 on sign-up (parent and teacher, also with no year or a failed read), 1 on information, 1 on settings. Sign-in lookups are replaced in the test and not counted. The count test was not run against the old code.
- Adapter and facade tests: 16 to 19.

**Results**

| Check | Result |
|---|---|
| New database file | 7 of 7 |
| Nine related database files, `worker_3` suites only | 59 of 59 |
| `npm run typecheck`, `lint`, `format:check` | pass |
| `npm run test:domain`, `test:scripts` | 789 and 407, all pass |
| `npm run test:delivery` | 90 files, 1394 tests, all pass |
| `npm run build` | pass |
| `tests/browser/animal-care.spec.ts`, Chromium on `worker_1` | 4 of 4 |
| Every file in the `test:*` scripts and the shuffled list exists | yes |

**Speed checks again** (Step 27): the commands of Steps 21 and 22 on the `worker_1` copy, normal and with `SWAP_TIMING_YEAR_ENDED=1`. All runs passed under the unchanged limits (database 10 of 10 each, page spec 1 of 1 each). Times in milliseconds, median / worst.

| Page (limit 2000) | Normal | Ended year |
|---|---|---|
| Sign-up page, 20 slot rows | 88 / 102 | 88 / 92 |
| Sign-up page, family list opened, 29 family rows | 125 / 131 | 126 / 133 |
| Information page, 6 sections | 115 / 120 | 113 / 114 |

| Database call | Limit | Normal | Ended year |
|---|---|---|---|
| Sign up | 2000 | 5.7 / 6.0 | 5.7 / 6.5 |
| Give up | 2000 | 3.3 / 3.6 | 3.1 / 3.4 |
| Save a section | 2000 | 3.9 / 5.1 | 3.3 / 3.9 |
| Save the calendar | 2000 | 3.3 / 5.8 | 2.2 / 2.3 |
| Create a year's slots from none | 10000 | 11.2 / 11.5 | 10.0 / 10.1 |
| Create again | 2000 | 2.6 / 3.6 | 2.1 / 2.4 |
| Move every coming slot time | 5000 | 8.2 / 8.6 | 7.3 / 7.4 |
| Empty-slot check, first run | 5000 | 41.4 / 44.3 | 39.1 / 40.0 |
| Empty-slot check, second run | 5000 | 38.6 / 39.5 | 37.4 / 37.7 |
| Fair-share check, first run | 5000 | 15.0 / 16.1 | 14.5 / 15.0 |
| Fair-share check, second run | 5000 | 9.5 / 9.7 | 8.8 / 9.0 |

The three changed reads have no database timing of their own; the sign-up page load includes two of them, and the settings page load was not timed.

**Not run**: full `npm run verify:local`, coverage, the other database files (including the main-data suites and data adapters), the shuffled run, the other browser specs, Firefox and mobile Chrome. No new screenshots.
