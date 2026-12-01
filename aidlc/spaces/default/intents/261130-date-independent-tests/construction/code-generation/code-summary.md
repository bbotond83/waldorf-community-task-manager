# Change Notes: Date-Independent Tests

Covers plan steps 1 to 16 and the fixes for review findings R-01 to R-06 (2026-11-30). After the review fixes, the main session repeated both full moved-clock runs (3749 of 3749 on each date) and ran `seed.test` three times, 18 of 18 each (see "Verification After the Review Fixes"). The developer itself ran only the worker-copy and live-lock checks after the fixes. **`npm run verify:local` has not been run: FR4.1 is not met yet; Build and Test runs it.** Nothing is committed or pushed, and there is no pull request (FR5 is open).

The sections up to "Date Review (NFR2)" record steps 1 to 4. The test-file changes follow from "Test Changes" on. The sign-in re-dating (added later) is in "Command" and "Sign-in Re-dating". "Not Run" and "Deviations from the Plan" are at the end.

## Files Created and Modified

No app code, migration or seed script changed.

| Kind | Files |
|---|---|
| New | `scripts/db/moved-clock.ts`, `scripts/db/moved-clock-preload.ts`, `scripts/db/moved-clock.test.ts`, `tests/database/relative-dates.ts`, `tests/browser/support/seed-year.ts` |
| Database tests (`tests/database/`) | `animal-calendar-slots`, `animal-checks`, `animal-fair-share`, `animal-sign-up-give-up`, `animal-slot-races`, `data-adapters`, `identity-server`, `info-links-duty-card`, `info-sections`, `library-for-later-units`, `library-timing`, `notifications-functions`, `removal-reads`, `rota-checks`, `rota-contracts`, `seed`, `swaps-admin`, `swaps-for-later-units`, `swaps-picks`, `swaps-propose-answer`, `swaps-rota`, `weekend-picks`, `weekend-picks-races` (all `.test.ts`); helpers `animal-support.ts`, `swaps-timing-year.ts` |
| Browser specs (`tests/browser/`) | `swaps`, `rota`, `animal-care`, `recurring`, `swap-screenshots`, `rota-screenshots`, `recurring-screenshots` (all `.spec.ts`) |
| Other | `README.md`, `package.json` (the moved-clock command), `tests/coverage/production-inventory.test.ts` (pinned count) |

## Key Decisions

- The pretend clock is put inside the local database container only, plus a preload for the test processes. The Mac and Docker clocks never change.
- The sign-in service's clock cannot move, so new test sign-in records are re-dated for the length of a run (owner's choice).
- Dates in tests are calculated from today. A file moves its own copy of the school year; the shared fixed year is unchanged.
- `seed.test` calculates what to expect from the day the seed ran and the seed's fixed calendar, because the seed script does not change (FR1.4).

## Test Coverage Summary

- Full database lists with the pretend clock: 142 files, 3749 of 3749 passed on 2027-07-06 and on 2027-10-05 (see "Full Moved-Clock Runs").
- Moved-clock command unit tests: 35 passed.
- Project-wide coverage (latest run, after the review fixes): lines 94.54%, branches 88.16%, functions 94.55%; floor 80%. See "Guards and Checks".

## Baseline (Step 1)

- 21 in-scope database files, `in worker_3` groups, real date: 257 of 257 passed.
- `removal-reads` large-data timing suite (`worker_4`): 3 of 3 passed.
- `seed.test`: not run. Its `before` step prepares `public`, which empties the app data.
- Name filter: checked on `weekend-picks-races` (11 tests ran). `public` row-change counters and per-table row counts were the same before and after that run and after the full baseline. All 21 files pick their schema from the same `worker_3` / `public` list.

## Clock Method (Step 2)

- Method (a): Debian `libfaketime_0.9.10-2.1_arm64.deb` preloaded into the local stack's database container through `/etc/ld-nix.so.preload` and `/etc/faketimerc`, then a database restart. A Node preload (`scripts/db/moved-clock-preload.ts`) moves the test processes' JavaScript date by the same amount. Method (b) was not needed.
- Package check, by the main session: size (44952 bytes) and SHA-1 `5ca103475bb3d58c206a5b9eaba9ee14424214f6` match snapshot.debian.org's record, read over https. This is the verification relied on. The main session obtained no published SHA-256.
- SHA-256 `2e09e24e85c77bdc555a04b4a6dd4523092066135d08ef233396e8f984a3daf2`: the developer agent computed it locally from the downloaded file. Two automated page summaries (the web fetch tool, which has a model summarise the page) of the packages.debian.org download page, requested over https before and after the download, reported the same value. Nobody read the page directly, and the developer at first did not trust the first summary, so this is weak extra evidence and not a verification of the published SHA-256. The command pins this value, so it accepts only this same file.
- The library was first tried in throwaway containers without a network.
- Moved (FR3.3): `now()`, `current_timestamp`, `current_date`, `clock_timestamp()`, `school_today()`, column defaults using `now()` and `current_date`, JavaScript `Date.now()` and `new Date()`.
- Left real: the clocks of the sign-in service, data API, API gateway and mail catcher containers (separate containers); the Mac and Docker clocks (NFR3); JavaScript `performance` and `hrtime` and timers (they measure durations); `Intl.DateTimeFormat().format()` called without a date (no use found by a search of `tests/database`, `scripts/db` and `src`).
- Side effects found in the trial: sign-in sessions written by tests get pretend-date times in the shared `auth.sessions` table (73 after the trial; deleted, all of shared test accounts). The command now deletes future-dated sessions of test accounts. With Docker's 10-second restart limit the database was once killed and recovered on start; its usage counters reset, and `public` row counts were unchanged. The command writes a checkpoint and allows 60 seconds; no later restart in the checked logs needed recovery.
- Other rows written during a pretend-date run (worker copies) keep pretend-date times until the next test run empties that copy.

## Control Run (Step 3, FR3.4)

Pretend date 2027-07-06, unfixed files, `worker_3`:

| File | Result | Cause |
|---|---|---|
| `weekend-picks`, `weekend-picks-races` | fail | the fixed school year has no week left ("the school year has a week that far ahead") or the fixed weeks are past |
| `info-sections` | 7 fail (`validation` instead of `success`) | the pretend date is after the fixed school year ends on 2027-06-30 |

Through the finished command: 51 tests, 10 passed, 41 failed. The same three files pass on the real date (baseline). On the same pretend date, `directory-functions` and `identity-session` pass (23 of 23). Not every one of the 41 failure messages was read.

## Command (Step 4)

`npm run test:database:moved-clock -- <YYYY-MM-DD> [--name-pattern <text>] [--wipe-app-data] [files...]`, and `--cleanup [--override-lock]`.

- Consent (R-02): `--wipe-app-data` is required unless the pattern is exactly `in worker_1` to `in worker_4`, files are named, and none is `seed`, `reset`, `identity-config`, `identity-email-change` or `identity-hook` (`.test.ts`). The last three work on the app data or on its sign-in records in their own setup or admin calls (from reading them). The list is kept by hand; a unit test fails if a file that prepares `public` in the recognised ways is missing from it. It cannot recognise every way a new file could touch `public`. The 63 of 63 worker-copy run recorded below included `identity-email-change` and would now need the flag.
- Clocks after the tests (R-04): all nine are checked again before the cleanup, also when tests failed. If one is back on the real date, the run fails and cannot print "passed". An interrupted run skips this check and already fails.
- One run at a time (R-04): a lock file, `~/.cache/waldorf-moved-clock/run.lock`, is created in one step before the command changes anything. A second start or `--cleanup` refuses and changes nothing. A killed run leaves its lock; `--cleanup --override-lock` takes it over. The command does not test whether the recorded process is alive, so the person checks that first. A run releases only its own lock. This changes the earlier behaviour: after a kill, a plain next start now refuses instead of cleaning up (NFR3 is met by the documented override cleanup).

Real checks on the local stack (made before the sign-in re-dating, the lock and the second clock check were added):

| Run | Exit | Pretend-clock files left | Database time after | Future sessions left |
|---|---|---|---|---|
| passing (23 tests) | 0 | 0 | real | 0 |
| failing (41 failures) | 1 | 0 | real | 0 |
| Ctrl-C, sent twice | 130 | 0 | real | 0 |
| force-killed, before cleanup | killed | 3 | pretend | 0 |
| after `--cleanup` | 0 | 0 | real | 0 |

A failed setup (checkpoint command refused, during development) also left nothing behind. That a start clears leftovers is covered by the unit tests; the real check used `--cleanup`.

Unit tests (`scripts/db/moved-clock.test.ts`): 35 passed, with stand-ins for Docker, the database and the test process; the lock file is also tested on a real temporary folder. Coverage numbers for the whole project and this file are under "Guards and Checks".

## Sign-in Re-dating (owner's choice, relayed by the main session)

The sign-in service keeps the real clock, and the app counts a session older than 30 days (by the database clock) as signed out. For the length of a moved-clock run only, a trigger on `auth.sessions` (in its own schema `moved_clock`) moves `created_at` and `refreshed_at` by the clock offset. It acts only when all of these hold: the writer is the sign-in service's database role, the session belongs to a test account (`identity.` or `worker_1.` to `worker_4.` addresses at `example.test`; `public.` addresses too, only with `--wipe-app-data`), and the value is within 300 seconds of the real time. So old or hand-set values, including a test's own 31-day-old session, are not touched. No app code, migration or the 30-day limit changed.

- Check before any test: a rolled-back probe must show a fresh session moved and a 31-day-old one left old. If not, the command prints `NOT RE-DATED`, runs no test and exits 1.
- Proof it cannot look like a pass: with only the trigger creation suppressed (scratch copy of the run), the output was `sign-in records: NOT RE-DATED (probe -18810447|-18810447|-2678400|-2678400)`, `FAILED step=sign-in: No test was run`, exit 1, no clock files left.
- Cleanup (NFR3): the schema is dropped with the pretend clock after success, failure and interruption, at the next start, and by `--cleanup`. Test sessions dated more than 1 hour ahead are deleted (the earlier 1-day margin would have missed a clock moved by less than a day). `README.md` names the manual command.

| `data-adapters` run | Result |
|---|---|
| real date | 33 of 33 |
| 2027-07-06 | 33 of 33 (`re-dated (probe 0\|0\|-2678400\|-2678400)`, 20 test sessions removed) |
| 2027-10-05 | 33 of 33 |

This replaces the earlier `data-adapters` FR3.6 record. The sign-in service's own clock still stays real. For the two adapted identity tests, see the next section.

### Owner's acceptance under FR3.6 (R-07)

At the Code Generation gate the owner accepted the two clock-adapted tests in `identity-server.test.ts` (relayed by the main session; the developer did not hear it directly).

- Both failed only because of the clock method: they compared the sign-in service's real time with the moved clock (a fresh token's expiry; the age of a recovery code). The test code now counts both on the real clock. One side effect: the 2-hour age now starts from the test computer's clock instead of the database's.
- **In the pretend-date runs, sign-in session times were simulated:** the re-dating trigger rewrote them. Those runs therefore do not prove how the real sign-in service's session times behave against the 30-day rule.

## Date Review (NFR2)

`targetInstant`: the clock starts at 12:00 Budapest time on the given date, so the date is the same in UTC and Budapest and a short run is far from midnight. The weekday follows the given date; no weekday is assumed. "After today" is judged on the Budapest date; the unit test covers 23:30 UTC and both summer and winter time. The clock runs on from noon.

## Test Changes (Steps 5 to 10)

No app code, migration, seed script, seed-year check or limit changed. No test was deleted or skipped; the 21 files still run 257 tests. The shared fixed year `YEAR_1` itself is unchanged; a file moves its own copy only when it asks.

### Results

`in worker_3` groups, 21 files (all in scope except `seed.test`):

| Clock | Weekday | Result |
|---|---|---|
| real, 2026-11-30 | Monday | 257 of 257 passed |
| 2027-07-06 | Tuesday | 225 passed, 32 failed, all in `data-adapters` |
| 2027-10-05 | Tuesday | 225 passed, 32 failed, all in `data-adapters` |
| 2027-03-19 (extra; shortly before the spring change), 20 files without `data-adapters` | Friday | 224 of 224 passed |
| 2027-10-31 (extra; the autumn change day), same 20 files | Sunday | 224 of 224 passed |

The 32 `data-adapters` failures in the table were from before the sign-in re-dating; after it the file passes 33 of 33 on all three dates (see above). The table shows the results at that stage. All these files ran again, with the re-dating, in the final full runs on 2027-07-06 and 2027-10-05, and passed.

`removal-reads` large-data timing suite (`worker_4`), after its last change: 3 of 3 on the real date, 2027-03-19, 2027-07-06, 2027-10-05 and 2027-10-31.

### Shared helpers: `tests/database/relative-dates.ts` (new) and `animal-support.ts`

All dates come from today (`school_today()`, the Budapest date, or `Date.now()`), so no fixed date or school year can expire (FR1, FR2).

| Calculation | Rule | NFR2: weekdays and midnight |
|---|---|---|
| `runningSchoolYear` | starts on the Monday 12 weeks before this week; ends on the Friday 67 weeks after this week; changeover the next day | ISO week: every weekday, Sunday included, gives the same Monday. At Sunday to Monday midnight the year moves one week; today stays 12 weeks after the start. |
| `daysFromToday` | Budapest date plus n days | No weekday used. A date taken just before midnight is off by one day afterwards; callers use 29 to 60 day distances, and the library window edges are passed to the check as explicit moments. |
| `nextClockChange` | last Sunday of March or October that begins more than 8 days from now (at most about 54 weeks ahead, inside the running year) | Works from the instant, not the weekday. The Monday before is at least 2 days ahead and the Sunday at least 8, so midnight cannot make it past. |
| `nextFebruaryMarchTurn` | last Monday of February more than 8 days ahead, and the Monday after | Month end found by weekday arithmetic, leap years included. 8-day margin. |
| `nextDecemberWeek` | next Monday from 11 to 17 December more than 8 days ahead | Covers all seven weekdays of 11 December. 8-day margin. |
| `ordinaryWeek` | Monday about 4 weeks ahead whose week lasts 168 hours in Budapest | Same Monday from every weekday of a week; checked by the database's time zone rules. |
| `mondayBefore`, `dayAfter` | 6 days before and 1 day after a clock-change Sunday | Pure date arithmetic. |
| `assertClockChange` | the day lasts 23 hours (spring) or 25 (autumn) | Guards against a wrong computed Sunday. |

`seedAnimalWorld` takes `runningYear: true`, applied before slots are made. It is opt-in because other files state facts about the fixed year. The existing `sundayNoon`, `wednesdayNoon` and `futureWeek` helpers were already relative and are unchanged.

Only Monday, Tuesday, Friday and Sunday were actually run. Other weekdays and the midnight cases are reviewed by reasoning, not run.

### Per file

| File | Change: where dates now come from | Why it cannot expire; NFR2 |
|---|---|---|
| `weekend-picks-races` | running year; boundary tests use `ordinaryWeek` and the Monday before the next spring change (checked) | All computed. Pick moments come from `rota_week_times` of the chosen week, so no weekday or midnight assumption. |
| `swaps-propose-answer` | running year; changeover today + 30, duty now + 58 days (replaces 2027-02-01 and 2027-03-01) | Duty is about 4 weeks after the changeover on any day or hour. |
| `swaps-for-later-units` | next spring and autumn change, same UTC times of day as before (FR1.1) | Both changes asserted; see `nextClockChange`. Other fixed dates: only the shared 2026/27 year that `seedSwapWorld` makes; see "Remaining fixed dates". |
| `notifications-functions` | next spring and autumn change, and the day after the spring change (FR1.1) | All three cases kept. The 8-day margin keeps the 7-day and 24-hour reminders ahead of now. Other fixed dates: the shared 2026/27 year, and two notification creation times (2026-01-01 and 01-02); see "Remaining fixed dates". |
| `weekend-picks` | running year; watering cases use the February to March turn and a December week. Year lookups now name `YEAR_1` | The old lookups ("earliest year", "any year with this date") could pick the other community's year once the two years differed. The remaining fixed weeks in the week-times table are pure calculations, not compared with today. |
| `rota-contracts`, `rota-checks`, `swaps-rota`, `swaps-picks`, `swaps-admin` | running year after the seed world | Duties and weeks are already relative; see `runningSchoolYear`. |
| `data-adapters` | running year in two setups; the school year one test creates is today + 500 to today + 800, and the dates in its refused request are today + 900 to today + 1200 (R-06; they replace the fixed 2027/28 and 2030 dates) | The running year ends at most 473 days from today, so the created year is always after it and never shares a day with it, as before. NFR2: Budapest date plus whole days, no weekday; the 27-day gap covers every weekday and a midnight between two queries. Other fixed dates: see "Remaining fixed dates". |
| `animal-slot-races`, `animal-calendar-slots`, `info-links-duty-card`, `info-sections` | `runningYear: true` | The fixed 2027 days in `info-links-duty-card` are arguments whose month alone decides the watering link (`info_links_for_duty`); they are not compared with today. |
| `animal-checks`, `animal-fair-share`, `animal-sign-up-give-up` | `runningYear: true`; past changeover is today - 30 | Always after the year's start (about 84 days back) and before every upcoming slot. |
| `library-for-later-units` | only the first reminder test: running year, changeover today + 60, check moments 31 and 30 days before it | Its text reads the year holding today. The assertion is stricter: the full changeover date instead of "2027". The other tests pass fixed moments to the check, which does not read today, so their fixed year and dates stay (including its own clock-change test). Noon UTC is the same Budapest date. |
| `removal-reads` | timing suite only: after seeding `worker_4`, moves the seeded rota, the animal slots and their duties (same Budapest clock times) so the rota starts 12 weeks before this week | Same week arithmetic as above. The 2-second limit is unchanged. Without the move, the rota and duty steps had less or nothing to do on pretend dates. |
| `library-timing` | daily check: running year and changeover today + 10 (FR1.2) | See below. |

### Remaining fixed dates in `data-adapters`, `swaps-for-later-units` and `notifications-functions` (R-06)

Found by searching the three files and their directory, rota and swap seed helpers for four-digit years and ISO dates.

- **Shared 2026/27 year** (`directory-support.ts`, 2026-09-01 to 2027-06-30). It is used unmoved by all of the two clock-change files and by the `data-adapters` suites other than the two moved setups. Compared with today it has two states: today is inside or before its end, or the year is over. These three files passed in the first state (real date, 2026-11-30; `data-adapters` after re-dating) and in the second (final full runs, 2027-07-06 and 2027-10-05). Once over, it stays over, so 2028-06-30 or any later day is the same state. This is reasoning from those two states; no run after 2027-10-05 was made.
- `data-adapters` also holds the text `2026/2027` as the expected name of that year (a label, not compared with today) and a comment with a date.
- `notifications-functions`, creation times 2026-01-01 and 2026-01-02: `notification_list` uses the creation time only to order the list, with no age limit (from reading the function), and both are already in the past, older than the third notification, which is created now.
- `swaps-for-later-units`: `dutychanges_swap_expiry_check` compares the duty times with the moment passed to it and does not read the school year (from reading the function).

### Evidence of real work in the timing tests

- `library-timing` (FR1.2): on the real date, 2027-07-06 and 2027-10-05 alike, the leaving family had 60 open loans; the first check created 60 notices and each of the three later runs went through all 60 and sent nothing (`skipped: 60`). The test now asserts these counts; before, it did not check that the daily check did anything, and the check does nothing when no year holds today. Median about 21 ms against the unchanged 5000 ms limit.
- `removal-reads` duties (NFR1): the earlier gap (13 items to flag on the real date, 7 on pretend dates) was the animal-care slots. They lie in the seed's fixed year, so on pretend dates the family had none ahead (6 on the real date). The suite now moves them with the rota. On all five dates the family has ahead: 7 animal slots, 4 manual duties, 2 rota weeks, 5 weekend slots; `duties` has 14 to flag and 4 to clear; the other steps are identical too. So it measures at least the earlier real-date work. The test now asserts that all four duty kinds are ahead. Removal about 11 ms against the unchanged 2000 ms limit.

## `seed.test` (Step 11)

Changed again after the runs below (R-01); the changed version's runs are under "Verification After the Review Fixes". Runs by the main session of the earlier version (the file empties `public`):

| Run | Result |
|---|---|
| real date | 18 of 18 (6 picks expected) |
| 2027-05-31, moved-clock command | 18 of 18 (4 picks expected: inside the one-to-five period) |

Before those runs, the developer did not run any of the file. The two new queries (bottle weeks, weeks that can take a pick) and the "pick moved one opening" query were read out of the test file by a scratch script and run once on a `worker_4` copy seeded with the large set on the real date: bottle weeks expected 3, made 3, same dates; 27 eligible weeks, 6 picks, 6 moved. This is not a run of the test.

After R-01, the expected numbers come from the seed day and two date lists written into the test from the seed's fixed calendar, never from the rows the seed wrote. A seed that publishes no families or no later weeks now fails while the sample year still has them. The only value read from the database for the expectation is the seed day (`rota_plans.published_at`, after asserting there is one published plan). The seed is one transaction, so this is the value its own `current_date` had: no midnight or weekday case can differ (NFR2).

- Bottle weeks: every 4th of the year's 44 weeks from 2026-08-31, without the break week of 2026-12-21: 2026-08-31, 09-28, 10-26, 11-23, 2027-01-18, 02-15, 03-15, 04-12, 05-10, 06-07. The test expects those from max(2026-09-01, seed day - 365) to seed day + 14.
- Picks: the number of the last six teaching Mondays (2027-05-24, 05-31, 06-07, 06-14, 06-21, 06-28) that are after the seed day.

The cut-off dates below were confirmed from the seed's year and four break weeks (`scripts/db/seed/data.ts`) and the database's week rules (`school_weeks`, `recurring_due_dates`) with a small calculation of the calendar. On 2026-11-30 that calculation gives 3 bottle weeks and 27 teaching weeks ahead, the same as the worker-copy query run above (3 bottle weeks, 27 weeks able to take a pick).

| Check | Before this work | Now | Lapses from | Rule still covered by |
|---|---|---|---|---|
| weekend picks | exactly 6 | exactly 6 for a seed day before 2027-05-24, then the calendar count; each pick moved one opening to the picking family | fewer than 6 from 2027-05-24 (5), none from 2027-06-28 | `weekend-picks.test.ts` (a pick moves the opening to the picking family; dates relative to today) |
| bottle weeks | at least 2, and no gap since 2026-09-01 | exactly the calendar list for the seed day (so at least 2 before 2028-05-10), each held | fewer than 2 from 2028-05-10, none from 2028-06-07 | `recurring-check.test.ts` (every Nth published water week, a week nobody holds has none; relative Mondays); 32 of 32 on `worker_3` on the real date and 2027-07-06 |

The old gap check ignored the seed's one-year look-back, so by the seed data it would have failed from about the end of September 2027. No new relative-date test was needed. "Every held bottle week" and "all held" check nothing once no week is in the window (FR1.4).

The one-to-five period is 2027-05-24 to 2027-06-27.

## Full Moved-Clock Runs (Step 15, FR3.2)

All were run by the main session with `--wipe-app-data`. The files are all those named by the `test:database:*` lists. The runs in this table were made before the review fixes, which changed `seed.test.ts`, `data-adapters.test.ts` and the command; the repeat is under "Verification After the Review Fixes".

| Round | Pretend date | Files | Tests | Passed | Failed |
|---|---|---|---|---|---|
| first (before the `identity-server` fix) | 2027-07-06 | 142 | 3749 | 3726 | 23 |
| first | 2027-10-05 | 142 | 3749 | 3726 | 23 |
| final (after the fix) | 2027-07-06 | 142 | 3749 | 3749 | 0 |
| final | 2027-10-05 | 142 | 3749 | 3749 | 0 |

Final runs, checked by the developer in the run logs: none cancelled, skipped or todo; all nine clock checks showed "moved"; both sign-in probes (`identity.` and `public.`) showed "re-dated"; each cleanup removed 1463 future-dated test sessions and reported "the database shows the real time". The clocks listed under "Clock Method" as left real stayed real (FR3.3). The `in public` groups, including the one in `identity-server`, and `seed.test` were part of these runs.

In the first round all 23 failures were in `identity-server.test.ts`, and cleanup reported the real clock. Both causes came from the clock method (the sign-in service's clock cannot move), not from a real date dependency: after the fix the file passes on the real date (`worker_3`) and in the final runs, and on a real later date all clocks agree.

| Failures | Group | Cause | Fix |
|---|---|---|---|
| 21 | `in public` | The re-dating matched `identity.` and `worker_N.` addresses only. This group signs in with `public.` addresses, so its new sessions looked more than 30 days old (`denied`). | The command also re-dates `public.<name>@example.test`, only with `--wipe-app-data`; it then probes that address kind too. Cleanup always covers it (it only removes future-dated sessions). |
| 2 | `in worker_3` | The test compared the sign-in service's real time with the moved clock: (a) a fresh token's expiry against `Date.now()` (`renew` instead of `none`); (b) a recovery code made "2 hours old" by the database's moved now, which for the service lies in the future (`success` instead of `denied`). | In the test only: `serviceNow()` (the time minus the command's offset; exactly `Date.now()` without the command) for token expiry, and as the base of the 2-hour age. |

- Reproduction of the 21 on a worker copy: with the trigger made to miss `worker_N.` addresses, `worker_3` failed 21 of 26 on 2027-07-06, with the same 21 test names as the full run's `public` group.
- The idle-session part of R-04 (not reached before, because the test stopped earlier) now checks both clocks: 31 days idle by the database's clock must be refused by the database (with a token still valid), then 31 days idle by the service's clock must be refused by the service and again by the database. On the real date both times are the same. No assertion was removed or loosened; one was added. The 30-day limit and app code are unchanged.
- NFR2: only distances from the current instant; no weekday or calendar day is used.
- Real check of the `public.` address pattern without a run that may change app data (scratch wrapper, `worker_3` tests only, probe address changed to `public.`): with the public-inclusive trigger the rolled-back probe gave `0|0|-2678400|-2678400` and 8 of 8 tests passed (the log label still read `identity.`); with the ordinary trigger it gave `NOT RE-DATED`, ran no test and exited 1.
- The developer did not run the `in public` group (it empties `public`). The main session's final full runs did, on both pretend dates, and it passed.

Worker-copy runs after the fix:

| Files | Real | 2027-07-06 | 2027-10-05 |
|---|---|---|---|
| `identity-server` | 26/26 | 26/26 | 26/26 |
| `data-adapters`, `identity-operator`, `library-adapter`, `notifications-adapters`, `identity-email-change` (the other files using the sign-in service that have worker groups run here) | 63/63 | 63/63 | 63/63 |

Without `--wipe-app-data` the installed trigger is the same as before; only the probe's log line changed. `seed-timing` (`worker_4`) was not in these worker-copy runs; it was part of the final full runs.

Side effect: the sign-in service's password hook always writes to `public.sign_in_attempts`, whichever schema is under test, so the `identity-server` worker runs left 11 rows there (hashed keys of test users). Nothing else in the `public` tables' row total changed (2601 to 2612 over this round; a row total would not show a changed row). The developer did not delete the rows; the later full runs reset `public`.

## Pretend-Dated Rows Left in the App Data (R-03)

The cleanup removes the pretend clock, the re-dating trigger and future-dated test sessions, nothing else. The smallest safe option was chosen: no new row deletion, because the cleanup cannot prove from a future date alone that a pretend-date run created a row. `README.md` states what can remain and the reset step. No reset was run in this round.

| After | What can remain in `public`, possibly dated in the future | Reset step |
|---|---|---|
| a worker-copy run | rows in `sign_in_attempts` from wrong password attempts by test users | not needed to keep using the app; `db:reset` then `db:seed` removes them with all other app data |
| a run with `--wipe-app-data` | rows in any table the last tests used, including daily-check, reminder, email and sign-in records | required before using the app: `npm run db:reset -- --yes`, then `npm run db:seed` (empties the local app data) |

Effect, from reading the code (`identity_sign_in_locked`, `password_verification_hook`, `identity_housekeeping` and the later purge functions); not tried on a running app:

- **Sign-in:** the lock counts rows with the same key only. A future-dated row stays "recent", so five or more within 15 minutes for one key would keep that key locked until the pretend date. The hook's key is made from the sign-in user's id, and the app's screen uses a keyed hash of the e-mail address. Rows from a worker-copy run belong to test users; seeded app accounts have other ids (made per schema) and other addresses.
- **Daily checks:** after a worker-copy run, the only leftover is in `sign_in_attempts`; the cleanup parts of the daily checks delete old rows from it and so leave future-dated ones. No other use by a daily check was found.
- **After a full run:** the effect of the leftover test data on the daily checks or sign-in was not checked. The required reset empties every table of `public` except the migration-written registries and removes the `public.` sign-in users; `db:reset` first runs the daily checks once over the leftovers, then empties.
- Test users in the shared sign-in tables (`identity.` and `worker_N.` addresses) can keep pretend-dated values written by test SQL; they are not app accounts.

## Browser Specs (Steps 12 and 13)

The app server keeps the real clock, so these specs cannot use the moved-clock command. Cause in all of them: the seed's school year is fixed.

Fix: `tests/browser/support/seed-year.ts` (new) moves the spec's own seeded copy so this week is the 13th week of the seeded year, using `moveSeedYearAroundToday` (split out of `prepareSwapTimingYear` in `swaps-timing-year.ts`). It refuses any schema but `worker_1` to `worker_4`. For the bottle line it also remakes the water-week occurrences from today - 28 to today + 14 with the database's own function. Before any browser run it was checked that the shared setup resets and seeds only the project's worker copy.

| Spec | Change | Why it cannot expire (FR2) |
|---|---|---|
| `swaps` | move after each reseed | the admin list shows this school year's swaps; the changeover stays ahead of the swap duties |
| `rota` (weekend picker) | move before publishing | there are always weekends ahead |
| `animal-care` (first and teacher tests) | move first | there are always slots ahead |
| `recurring` (bottle line) | move and remake water-week duties | by the layout, the water week starting the next Monday is always a bottle week |
| `swap-screenshots`, `rota-screenshots` | move in `beforeAll` | as above |
| `recurring-screenshots` | move and remake in `beforeAll` | as above |

NFR2, `moveSeedYearAroundToday`: it takes whole weeks between the ISO Monday of `school_today()` and the Monday of the year's start. Every weekday, Sunday included, gives the same layout. At Sunday to Monday midnight the layout shifts by one week; a copy moved just before midnight then has today in week 14, still inside the year. The occurrence window (today - 28 to today + 14) depends on the weekday: the bottle week 28 days before the current Monday drops out from Tuesday, while the next Monday's stays on every day. Only Monday was run; other weekdays and midnight are reviewed by reasoning. Not examined: the weekend picker around its Friday-noon deadline on a Friday to Sunday run (later weekends stay open).

Evidence:

- Control, "later date" simulation (temporary code that ended the seed year after seeding, chromium): without the fixes 7 failed, 8 passed (animal-care 2, recurring bottle line, rota picker, swaps 2, rota "Tanév"). With them 14 passed, 1 failed: only rota "Tanév", which types fixed 2027 dates into the year form. That failure comes from the simulation (in reality the seeded year does not move), and the test is unchanged. The "confirm swap" failure is probably the changeover rule (inference). The temporary code is removed. This is a simulation, not a run on a real later date.
- Real date, the four specs, chromium, firefox and mobile chrome: 45 passed.
- Screenshot specs, real date, chromium: 3 passed, 31 pictures. All were looked at (the tallest also as cropped copies): each shows the intended screen, with no error, denied or not-found page. The only empty screen is "4-attekintes-nincs-kozzetett" ("Még nincs közzétett beosztás."), which is intended. Very tall pictures were checked at reduced size, so fine detail in them was not read. The screenshot specs were not run under the ended-year simulation.
- After the `prepareSwapTimingYear` refactor: the database timing files that use it (`swaps-timing.test.ts`, `animal-timing.test.ts`) are in the lists of the final full runs and passed on both pretend dates. The three browser timing specs that use it (`swaps-timing`, `animal-care-timing`, `recurring-page-timing`, all `.spec.ts`) were not run.

## Guards and Checks (Step 14)

- `README.md` names the command, the re-dating and the manual cleanup.
- Database test lists: unchanged; no database test file was added (`relative-dates.ts` is a helper). `package.json` only gains the moved-clock command.
- Pinned production file count: 413 to 415 (the command and its preload); it failed before the update.
- Passed: type check (run before the one-number count edit), lint, format check, `test:scripts` 430 of 430, `test:domain` 789 of 789, `test:delivery` 1399 of 1399, privacy, secrets, SAST and no-deploy scans.
- `test:coverage` passed: all production files lines 94.51%, branches 88.15%, functions 94.5%. `moved-clock.ts` alone: lines 83.55%, branches 90.38%, functions 58.92% (its Docker and process adapters are exercised by the real runs; the 80% floor is project-wide).
- `npm run verify:local` has not been run, so FR4.1 is not verified. Build and Test runs it.
- Follow-up, not changed here: `tests/browser/support/seeded-schema.ts` mentions a guard file `uses-seeded-schema.test.ts` that does not exist.

- After the `identity-server` fix: type check, lint, format check, `test:scripts` 432 of 432, `test:delivery` 1399 of 1399, coverage (lines 94.52%, branches 88.16%, functions 94.5%; `moved-clock.ts` functions 59.64%), privacy, secrets, SAST and no-deploy scans passed.
- After the review fixes (latest): type check, lint, format check, `test:scripts` 442 of 442, `test:delivery` 1399 of 1399, privacy, secrets, SAST and no-deploy scans passed. `test:coverage` passed: lines 94.54%, branches 88.16%, functions 94.55%; `moved-clock.ts` alone lines 86.31%, branches 91.17%, functions 67.16% (its Docker, database and process adapters are only exercised by real runs; the 80% floor is project-wide). Type check and lint cover the two changed database test files, but do not run them.

## Review Fixes

The owner chose "Request Changes" at the gate (relayed by the main session). The review is `reviews/review-01.md`.

| Finding | Change | Verified by | Still to run |
|---|---|---|---|
| R-01 `seed.test` could pass while checking nothing | expectations from the fixed calendar and the seed day (see "`seed.test`") | calendar calculation, type check, lint | `seed.test` |
| R-02 any pattern passed the consent check | exact worker pattern, named files, blocked files | unit tests | none needed for the refusals (they stop before anything is touched) |
| R-03 leftover pretend-dated rows | documented, with reset step | code reading | none |
| R-04 no after-run clock check, no second-copy guard | second check; lock with `--override-lock` | unit tests and real-stack checks | none |
| R-05 FR4.1 marked OK | now `Deferred` | traceability check | `verify:local` |
| R-06 fixed years | created year from today; reasons for the rest (see "Remaining fixed dates") | reasoning, type check, lint; `data-adapters` on `worker_3`, real date and 2027-07-06 | the full lists |
| R-07 | owner's acceptance recorded | not applicable | none |

### Worker-copy and live checks after the fixes (2026-11-30, developer; the main session started the stack)

All passed; no fix was needed. These are rows 1, 2 and 5 of the table below.

| Check | Result |
|---|---|
| `data-adapters`, `in worker_3`, real date | 33 of 33 |
| moved-clock 2027-07-06, same file and pattern | 33 of 33, exit 0; all 9 clocks moved before the tests and again after them; `identity.` probe re-dated; 20 test sessions removed |
| second `--cleanup`, and a second run, while a run was in its tests | both exit 1 (`step=lock`, naming the first process); the first run's 3 clock files and pretend date stayed; it then passed 33 of 33, exit 0, and left no clock files or lock |
| force-killed run (SIGKILL to the command process) | left 3 clock files, the pretend date and its lock; its test process was still there and was stopped by the check script |
| then plain `--cleanup` | exit 1, refused; clock and lock unchanged |
| then `--cleanup --override-lock` | exit 0, "taking over the lock"; no clock files, real date, no lock; 11 test sessions removed |

Afterwards every table in `public` had the same row count and content as before these checks (no new `sign_in_attempts` rows), with no `public.` sign-in users, no pretend-clock files, no `moved_clock` schema, no future-dated sessions, database time equal to the Mac's, and no leftover command or test process. The stack was left running. Not tried on the real stack: a clock removed during a run (the failing side of the second clock check; unit test only).

Database runs needed (rows 1, 2 and 5 are done, see above; the others are the main session's and were not run by the developer):

| Run | Verifies | Empties `public`? |
|---|---|---|
| `data-adapters`, `--test-name-pattern="in worker_3"`, real date | R-06 | no (can add rows to `sign_in_attempts`) |
| moved-clock 2027-07-06, `--name-pattern "in worker_3"`, `data-adapters` | R-06; R-04 second clock check on the real stack | no (same note) |
| `seed.test`, real date | R-01 (6 picks, 3 bottle weeks on 2026-11-30) | **yes** |
| moved-clock 2027-05-31 and 2027-10-05, `seed.test`, `--wipe-app-data` | R-01 after the cut-offs (4 picks; then none) and the new bottle expectation | **yes** |
| during a worker-copy moved-clock run: start `--cleanup`; separately force-kill a run, then `--cleanup` and `--cleanup --override-lock` | R-04 lock on the real stack | no (same note) |
| full moved-clock runs 2027-07-06 and 2027-10-05 | FR3.2 for the changed code | **yes** |
| `npm run verify:local`, real date | FR4.1 | **yes** |

After the step 12 to 14 runs, `public` tables were unchanged (2166 rows, same fingerprint). The main session's first full runs reset them. After the developer's last worker-copy run: no `public.` sign-in users, no pretend-clock files, no `moved_clock` schema, no future-dated sessions, database time equal to the Mac's. The final full runs came after that check and emptied `public` again; for them the evidence of cleanup is the run log (see above). The local database stack is now stopped.

## Verification After the Review Fixes

Run by the main session on 2026-11-30 with the owner's approval, each once, on the code with the review fixes. Each run empties `public`.

| Run | Files | Result |
|---|---|---|
| `seed.test`, real date | 1 | 18 of 18 (6 picks, 3 bottle weeks expected) |
| `seed.test`, moved-clock 2027-05-31 | 1 | 18 of 18 (4 picks, 9 bottle weeks expected) |
| `seed.test`, moved-clock 2027-10-05 | 1 | 18 of 18 (0 picks, 8 bottle weeks expected) |
| full lists, moved-clock 2027-07-06 | 142 | 3749 of 3749 |
| full lists, moved-clock 2027-10-05 | 142 | 3749 of 3749 |

No test was failed, cancelled or skipped, and each moved-clock run reported the pretend clock removed. This covers rows 3, 4 and 6 of the "Database runs needed" table. The stack was stopped afterwards.

## Not Run

- The failing side of the second clock check has run only in unit tests (see "Review Fixes").
- `npm run verify:local` (FR4.1, not verified; Build and Test). This also means that in this work the developer ran no full run of the database lists on the real date and knows of none.
- `test:bundle` (`identity-bundle.test.ts`) and the shuffled-order run (`test:database:shuffled`). The moved-clock command includes neither: it takes the files of the `test:database:*` scripts that call the test runner directly.
- Browser specs on a real or moved later date. Only the chromium "ended year" simulation was run, and not for the screenshot specs.
- The three browser timing specs named under "Browser Specs".
- Weekdays and midnight: test runs were made only with today or a pretend date on a Monday, Tuesday, Friday or Sunday, all away from midnight. Other weekdays and the midnight cases (NFR2) are reviewed by reasoning.
- The real-stack check of an interrupted (Ctrl-C) run (see "Command") was made before the sign-in re-dating was added and was not repeated. The force-killed check was repeated after the review fixes. The re-dating's cleanup is covered by unit tests, and by real passing, failing, killed-then-cleaned and `NOT RE-DATED` runs.
- A normal run with `--override-lock` after a kill: unit test only (the real check used `--cleanup --override-lock`). A plain next start after a kill refuses by design.

## Deviations from the Plan

- A temporary `data-adapters` diagnostic was applied and removed with a script rather than the file tools. This was a process slip. Prettier's write mode was also used to format changed files.
- Library check: the brief asked for the SHA256 to be checked against Debian's published value before use. The main session verified size and SHA-1 instead (see "Clock Method").
- Sign-in re-dating was added after the first plan, as the owner's choice relayed by the main session.
- The `identity-server` test change came out of the first full runs (step 15).
