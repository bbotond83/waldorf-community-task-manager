# U10 Events and sign-ups: code summary

Unit U10 turns events into a full feature: community and working-group events, notices, roles with an organiser mark, the year's tale, sign-ups with a note, food offers, three event notice kinds, and the functions later units call. Contains no real names or contact details; all test data is invented.

## What changed

- **Database** (`supabase/migrations/20261056_events_and_signups.sql`, `20261057_event_list_signup_counts.sql`): events gain summer flag, sign-up deadline, notice lead, food switch and tale (and lose the three note fields and the coordinator name); tables for notices, roles, sign-ups and food offers; named functions behind row-level security for every change and read; removal preview/apply for C16. The second migration adds the sign-up count and an "is signed up" flag to `event_list` and `event_list_for_group`. Both are forward-only; no applied file was edited.
- **Application layer**: `EventApplicationFacade` (`src/application/event-facade.ts`) over `createEventPort` (`src/data/events.ts`); Hungarian wording in `src/application/event-format.ts` and `src/data/copy.ts`; role policy, authorization, navigation (four "Események" items) and `verification/authorization-matrix.json` extended.
- **Screens** (`app/_events/`, routes under `app/szulo/esemenyek`, `app/teacher/esemenyek`, `app/admin/esemenyek`): events list with past switch, event page (open, closed, finished, cancelled, signed-up), event form with notices, role and tale editors, cancel with confirmation, food-offer add/change/withdraw, and an Események section on the three group pages. New CSS uses the `parent-event-` and `parent-group-events` prefixes.
- **Seed**: invented events with notices, roles, sign-ups and offers in the first group. Each seeded event role now gets its own creation second (see "Found while verifying").

## Tests added in steps 15 and 16

- `tests/integration/event-actions.test.ts` (17 tests): every event action, boundary refusals, Hungarian messages, scope choice for coordinators.
- `tests/integration/event-screens.test.tsx` (22 tests): list, event page states, form editors, group section.
- `tests/browser/events.spec.ts` (2 tests, all three browsers): coordinator creates an event; parent opens the list and the event, signs up with a note, adds, changes and withdraws a food offer, withdraws; coordinator cancels; parent sees it cancelled. Accessibility (axe) and sideways-overflow checks on the new-event form, the list, the open event, the signed-up event, the cancelled event, the group page and the seeded event page.
- `tests/browser/events-timing.spec.ts` and `events-screenshots.spec.ts`: switched on only by `EVENT_TIMING=1` and `EVENT_SCREENSHOTS=<folder>`.
- Spec location: the plan text said `tests/e2e/events.spec.ts`; the project's Playwright folder is `tests/browser/`, so the spec lives there.
- No phone or e-mail was added to tests, so the privacy allowlist is unchanged.

## Found while verifying, and fixed

- `tests/database/notifications-handoff.test.ts`: it said a cancelled event writes no notice. Since BR118 it tells the families, so the test now expects only event-cancelled notices to be new.
- `tests/database/notices-send.test.ts`: the registry holds 19 notice kinds (16 plus the three event kinds).
- `tests/database/notices-failures.test.ts`: the shared leak test now has a case for the new `event` target type.
- `tests/browser/visual-overhaul.spec.ts`: menu counts +1 for every role (13, 8, 8, 5).
- `tests/browser/teacher-web.spec.ts` and `scripts/db/seed/write.ts`: the teacher schedule shows the name of an event's oldest role. The seed inserted all roles in one instant, so which one was oldest depended on random ids and differed between browsers (Chromium showed "Szervező", Firefox "Süteménysütő"). The seed now gives each role its own second, with a regression assertion in `scripts/db/seed/write.test.ts`; the browser test expects "Szervező".
- Browser worker schemas (`worker_1` to `worker_3`) had to be brought up to date with `npm run db:worker -- worker_N`, otherwise the new tables were missing there.

## Checks run (real numbers)

Environment: local stack running, `.env.database.local` loaded, `APP_SESSION_SECRET` set, `APP_PUBLIC_URL=http://127.0.0.1:3000` (the stack's own site address; with 3100 one identity test fails by design), `SMTP_FROM` set, leftover servers stopped first.

`npm run verify:local` was run four times. The last full pass stopped at the `security` step; everything before it passed:

| Step | Result |
|---|---|
| toolchain, manifests (37 scenarios), format, lint, lint:css, typecheck | pass |
| tests (domain 637, scripts 268, Vitest delivery) | pass, 0 failures |
| database roles, stack, identity, directory, notifications (199), seed, shuffled | pass |
| coverage | pass: domain tests 99.38 lines, 94.55 branches, 97.23 functions; Vitest 147 files, 1979 tests, 94.30 lines, 86.69 branches, 94.14 functions, 92.93 statements (thresholds 80/80/80) |
| security: privacy, secrets, SAST, no-deploy scans | pass |
| security: `npm audit --audit-level=high` | **FAIL**: 12 high findings in existing development tools (the `picomatch` chain used by stylelint, vitest, vite, fast-glob, tinyglobby) and 6 moderate (`minimatch` under typescript-eslint). `package-lock.json` is unchanged by this unit, so the advisory is new, not caused by U10. Fixing it means refreshing the lockfile or the pinned tools, which is outside this unit |

Because `verify:local` stops at the first failure, the later steps were run by hand with the same environment: `build` (pass), `test:bundle` (pass), `smoke:start` (pass), `test:browser`: 753 passed, 48 skipped (timing and screenshot specs), 15 failed. The 15 were the five tests described above (teacher schedule, four menu counts) in three browsers. After the fixes, `visual-overhaul`, `teacher-web` and `events` specs were rerun in all three browsers: 66 passed. A complete browser run after the fixes was not repeated, and `verify:local` has not been run to the end in one piece because of the audit step.

Format, lint, Stylelint, typecheck, privacy scan and manifest validation were run again after the last edits: pass.

## Timing against the 2-second target (NFR9.1)

`EVENT_TIMING=1` on the 30-family large seed (schema `worker_1`, Chromium, slowest of three loads, local machine): parent list 86 ms, parent event page 71 ms, group page with events 62 ms, admin edit page 841 ms. All under 2000 ms. Limits: the seed puts only two sign-ups and two offers on an event, so this is not a worst case for a busy event; and a local run says nothing about a hosted site.

## Not verified

- The audit step (above) and therefore one uninterrupted green `verify:local`.
- Real integrations: nothing here was run against a hosted site or real mail provider.
- Look of the screens against the Stitch designs: screenshots were taken and opened to confirm none is an error or sign-in page; the comparison is the owner's.

## Owner-review screenshots

In `screenshots/` (phone 390 px wide for parent screens, desktop 1280 px for the form), all opened and checked: `1-esemenyek-lista-phone.png`, `2-esemeny-nyitott-phone.png` (the seed already holds a sign-up for this parent, so it shows the signed-up layout with the add form), `3-esemeny-jelentkezve-phone.png` (after one more sign-up with a note), `4-munkacsoport-esemenyek-phone.png`, `5-esemeny-szerkesztes-computer.png`.

## Design choices

- Business rules stay in database functions; the application layer authorizes, translates and presents.
- The list count and the "Jelentkeztél" flag come from the database read, so the screen needs no extra queries.
- The manager's scope is derived from the person's own grants (`manageScopeFor`); nothing the browser sends picks it.

## Rework after Request Changes (2026-11-21)

The owner asked for the architecture reviewer's findings to be fixed before approval. Changed:

- **Removal tests:** `tests/database/events-removal.test.ts` gains a "two at once" test (a sign-up made while a removal holds the event waits for it, then lands after it, no deadlock). The file header now says why "outdated screen" does not apply to a step that takes no version.
- **Lengths:** the sign-up note box allows 500 characters and the event title box 200, matching the database and BR108.1 / BR102.1; the note is no longer cut at 300.
- **Refusal words:** `VAL-ARCHIVED` and `VAL-DATE-RANGE` now read as Hungarian sentences (`src/data/copy.ts`, `app/_events/event-result.ts`), with a regression test in `src/data/events.test.ts`.
- **Accessibility:** the withdraw buttons carry an accessible name that says whose sign-up or which offer they act on (`submitAriaLabel` on `ParentMutationForm`), tested in `tests/integration/event-screens.test.tsx`.
- **Documents:** BR110.1 (a repeated withdrawal answers denied) and BR119.1 (`event_list_for_group` readable by every signed-in reader, with the count and own flag) now match the built behaviour; the test instructions point to `tests/browser/events.spec.ts` and list `events-list-signups.test.ts`.
- **Not changed:** the sign-up note stays visible to all signed-in readers; the removal-race note on family locks; `event_role_save` visibility check and role order by `created_at`; focus move to the cancel confirmation; a confirmation for a manager deleting someone else's sign-up. These stay open as advisory notes.

## Repair after Build and Test: speed check for saving and cancelling an event (loop-back 1, 2026-11-28)

Gap U-U10-CMDS (NFR9.2) is covered by the new `tests/database/events-timing.test.ts` (4 tests, including the review fix of Step 20), added to `test:database:directory` and to `DATABASE_TEST_FILES`. No app code, migration or seed-script change; no limit changed.

**Result on the 30-family large seed, schema `worker_1`, local machine.** Final file, 4 of 4 tests passed; one warm-up and 5 measured committed calls per command, each measured call under 2000 ms. Each time includes the transaction, the role switch, the call and the commit.

| Command (as the event group's coordinator) | Median | Worst | Five measured runs (ms) | Asserted in every call, warm-up included |
|---|---|---|---|---|
| `event_save`: new place and times, sends the change notice | 4.6 ms | 4.8 ms | 4.8, 4.5, 4.6, 4.6, 4.6 | success; new values and version stored; 31 notices and 31 e-mail rows, to exactly the expected parents, and no other notice |
| `event_notices_save`: 10 lines of up to 300 characters replacing 10 | 2.5 ms | 2.5 ms | 2.5, 2.5, 2.4, 2.4, 2.5 | success; the 10 new lines stored at positions 1 to 10; version up by one; no notice |
| `event_save` with status cancelled, seed event | 4.3 ms | 4.5 ms | 4.3, 4.5, 4.2, 4.4, 4.1 | success; event cancelled; 2 open tasks closed and no other task; 4 queued reminder jobs cancelled to none queued; one audit row; 31 notices and 31 e-mail rows |
| `event_save` with status cancelled, invented event with 30 open tasks | 5.6 ms | 5.8 ms | 5.5, 5.6, 5.8, 5.7, 5.6 | success; event cancelled; exactly 30 open tasks before and 30 closed after, and no other task; exactly 60 queued reminder jobs before, 60 cancelled and none queued after; one audit row; 31 notices and 31 e-mail rows, to exactly the expected parents |

The first 3-test version of the file also passed (worst 4.7 ms, 2.7 ms and 5.5 ms).

**Second run (review point R-19, 2026-11-28):** the workflow conductor ran the final file again on a freshly emptied `worker_1`, separately from the agent that built it: 4 of 4 passed. Worst times in table order: 5.1 ms, 2.5 ms, 4.5 ms and 6.0 ms. `npm run typecheck` passed on the final file. This was the same machine and day, so it does not test other dates.

- **The seed event** is read from the database. The seed has 4 planned events with 2, 2, 2 and 1 open tasks, so three working-group events tie for the most. The test takes the tied one with the most sign-ups, offers and places. "Most open tasks in the seed" is therefore only 2, so the next case adds a larger one.
- **The many-task event** (review point R-18) is invented by the test in its own copy, in the same group. It is made after the three seed cases, so they still measure the seed. It has 30 open tasks, one family place on each (so 2 planned reminders per task), and a sign-up and a food offer from each of the 32 parents with an account, so the same 31 parents are told. The numbers 30 and 60 are fixed in the test. Both cancellation cases run the same checks.
- **Rows the test adds to the seed event:** one sign-up and one food offer for each of the 32 parents with an account, giving 34 sign-ups and 34 offers with the seeded ones. The caller is one of the 32 and is not told, so 31 parents are told.
- **Starting state:** before each call the test restores the event, removes the event's notices, and for notice lines puts the same 10 earlier lines back. Before each cancellation it reopens the tasks and plans their reminders afresh. The version number and the audit and repeat-protection records still grow from call to call.
- **Dates:** the test gives the event and its tasks its own dates: a Saturday 10:00 Budapest time in the fifth week after the current one. It asserts the Saturday, the clock time and that the start is more than 28 days ahead. A read-only query of the same date formula over every hour from 2026 to 2031 (52,584 moments) gave only Saturday 10:00, 33.40 to 40.44 days ahead.
- **What that does not prove:** the test itself ran on one day only, Saturday 2026-11-28, and the database clock was not moved. The query checks the date formula, not the whole test on other days. The rest of the seed is still dated by the seed script; the three commands were given their own event and task dates.

**Checks:** `npm run typecheck` pass; ESLint on the new file and `scripts/db/shuffled-tests.ts` pass; Prettier on those two and `package.json` pass (the new file was reformatted once); all 142 paths named in the `test:*` scripts and all 140 in `DATABASE_TEST_FILES` exist (wildcard entries not counted).

**Not run:** the whole `test:database:directory`, the shuffled run and `verify:local` (the repair is limited to worker copies). Only `worker_1` was prepared and used. The six main-data tables counted (events, tasks, parents, notifications, sign-ups, audit rows) were already empty before the first run and were still empty after the last one.

**Contract update (Step 12, recorded for review point R-20):** `contract-summary.md` holds the section "Deltas from U10", added with the Unit in commit 7806cf9 (PR #15). It covers the deltas in the ground rules: C1 (the event row comes first in the lock order, sign-up and offer commands lock no family, the seven `event.*` audit actions), C13 (`event_organisers`; `event_is_summer` and `event_deadline` internal), C14 (the event list reads and who may call them), C16 (the removal preview and apply pair) and the new super-admin read `event_typed_roles_list` with `event_role_clear_name`. It also records C4, C8, C6 and the removed items. These points were compared with migration 20261056. The later redefinitions in 20261057 (list reads) and 20261073 (`events_removal_apply`) were not compared. Two wording points remain: the C13 delta does not say that a super admin's parent record needs an active family, and the older C14 text still shows `event_list(group_id)`, which the delta replaces. No contract text was changed in this repair.

**Plan ticks:** Steps 3 to 11, 13 to 15 and 17 are ticked again because this summary records that work. Step 12 is ticked on the record above, and Step 20 (the review fixes) is ticked. Steps 1, 2 and 16 stay unticked: this summary records no baseline count (Step 1) and no separate runner check (Step 2), and it records that `verify:local` did not run to the end in one piece (Step 16).
