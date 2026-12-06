# Code Summary: U5 Missing two-at-once and clock-change tests

U5 adds tests only. No product code, no migration, no change to an existing test. All 59 new tests (per schema group) pass on `worker_3`, normally and under the moved clock on two pretend dates. No defect was found (BR7.1 did not fire), so no `20261084_*.sql` file exists.

## Step 1: baseline and gap list

Baseline, run on `worker_3` before any new file (commands below): `checklist-claims-races`, `checklist-claims`, `weekend-picks-races`, `swaps-races`, `swaps-picks`, `animal-slot-races`, `animal-sign-up-give-up`, `checklist-timing` gave 78 tests, 78 passed, 0 failed.

Exact commands used (all from the repository root, with `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"` and `.env.database.local` loaded):

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="worker_3" \
  tests/database/checklist-claims-races.test.ts tests/database/checklist-claims.test.ts \
  tests/database/weekend-picks-races.test.ts tests/database/swaps-races.test.ts tests/database/swaps-picks.test.ts \
  tests/database/animal-slot-races.test.ts tests/database/animal-sign-up-give-up.test.ts tests/database/checklist-timing.test.ts
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="worker_3" \
  tests/database/checklist-event-races.test.ts tests/database/weekend-pick-first-races.test.ts \
  tests/database/checklist-clock-change.test.ts tests/database/animal-care-clock-change.test.ts
npm run test:database:moved-clock -- 2027-02-15 --name-pattern "in worker_3" <the four files>
npm run test:database:moved-clock -- 2027-04-15 --name-pattern "in worker_3" <the four files>
```

(`unit-test-instructions.md` lists the same files without the `--experimental-strip-types` and `--test-concurrency=1` options the `test:database:*` scripts use; it was left as approved.)

Gap list (what existing tests already cover, read in the files above):

| Rule | Already covered | Gap closed by U5 |
|---|---|---|
| BR1.1 | `checklist-claims.test.ts`: a done task answers `TASK_DONE` on a stale screen (one caller). `checklist-claims-races.test.ts`: ten unforced runs of a claim against a done mark | Two done marks at once, forced, both orders, helper against helper and team against helper |
| BR2.1, BR2.2 | `checklist-claims-races.test.ts`: a claim against a section removal, unforced, accepts several outcomes | Delete against claim of one task, forced, both orders, exact answers |
| BR3.1, BR3.2 | `events-core.test.ts`: cancellation, notices (no claim involved); `events-signups-races.test.ts`: sign-up against removal | Claim against cancellation, forced, both orders; claimant told |
| BR4.1 to BR4.7 | `swaps-races.test.ts`: the change of an existing pick against acceptance, reassignment, reversal and cancellation (forced and 20 unforced runs); `weekend-picks-races.test.ts`: slot collisions and one admin pick against a moved week; `swaps-picks.test.ts`: sequential behaviour | The first pick (no pick yet) against swap acceptance, reassignment and approved cancellation, both picking jobs, both orders, plus the weekend's own family as new family |
| BR5.1 to BR5.3 | `checklist-edit.test.ts` (deadline `after_end` on one date), `checklist-claims.test.ts` (time inside the event), `checklist-checks.test.ts` (notices, dates counted from today, no clock change) | Deadline, chosen time and the two daily checks on the day before, the change day and the day after, spring and autumn |
| BR6.1, BR6.3 | `animal-calendar-slots.test.ts` (start times in a normal week), `animal-checks.test.ts` (empty slots and fair share with a fixed `+01:00` Sunday noon) | Slot start times and the empty-slot checks around both changes; fair share on a first weekday away from a change |
| BR6.2 | `animal-sign-up-give-up.test.ts`: `SLOT_GIVE_UP_TOO_LATE` for a slot 5 hours away | The limit pinned at the 24-hour edge, with the list flag, for a Friday before and a Monday after each change |

The plan's condition for moving race helpers out of `swaps-races.test.ts` did not arise: every helper the new files need (`callAndHold`, `waitUntilBlocked`, `pickCommand`, `pickInvariantProblems`, `publishedWeekend`, `slotOf`, the `relative-dates.ts` helpers) is already exported.

## Step 2: `tests/database/checklist-event-races.test.ts` (FR12.1 to FR12.3), 8 tests

Each case runs in two orders as two tests. The call that is ahead runs inside an open transaction (`callAndHold`); the test proves that call holds the event row and the task row (a `for update nowait` on another connection is refused), sends the other call, proves it is waiting on the first call's transaction, then commits.

| Rule | Order | Asserted |
|---|---|---|
| BR1.1 | helper A ahead, helper B ahead | first mark `success`; second `conflict/TASK_DONE`; one done mark recording the first helper; both claims stay |
| BR1.1 | team ahead, helper ahead | same, recorded parent is the first caller |
| BR2.1 | delete ahead | delete `success`; claim `denied/CHECKLIST_TASK_UNAVAILABLE`; task gone, no claim |
| BR2.2 | claim ahead | claim `success`; delete `conflict/TASK_HAS_CLAIMS`; task and claim stay |
| BR3.1 | cancellation ahead | cancellation `success`; claim `conflict/EVENT_CLOSED`; no claim; nobody told |
| BR3.2 | claim ahead | both `success`; claim stays; the claimant has one `event_cancelled` notice, another parent none |

Fixed list slot: every case is "two at once"; the other five slots (allowed, refused, out of reach, outdated screen, repeated click) are covered for these commands by `checklist-claims.test.ts`, so none is repeated.

## Step 3: `tests/database/weekend-pick-first-races.test.ts` (FR12.4, FR12.5), 20 tests

Indoor-cleaning and front-garden week x five moves (swap acceptance, swap acceptance by the weekend's own family, reassignment to another family, reassignment to the weekend's own family, approved cancellation) x two orders. The call that is ahead holds the weekend's slot duties and every slot place (proved with `for update nowait`), the other call waits on it.

- Pick ahead (BR4.2, BR4.4, BR4.6): both succeed; for a new family that is not the weekend's own, the picked slot is held by it with source `weekend_pick`, one pick row, no new `weekend_pick_reminder`; for the weekend's own family or an approved cancellation the pick is undone and every slot is back with the weekend family (`rota_publish`); the former family holds no slot.
- Move ahead (BR4.1, BR4.3, BR4.5): the former family's first pick answers `denied/authorization_denied`, no pick exists, every slot is with the weekend family, the former family holds none; the new family gets exactly one `weekend_pick_reminder` only when it owes a pick, and can then pick (BR4.1) with the slot passing to it.
- BR4.7 after every case: `pickInvariantProblems` is empty and the week has at most one pick.

## Step 4: `tests/database/checklist-clock-change.test.ts` (FR13.1), 22 tests

Spring and autumn change days come from `nextClockChange` and are confirmed by `assertClockChange`; every moment is a Budapest local day and time turned into an instant by the database. 2 BR5.1 tests (events ending 00:30 and 23:30 local on the day before, the change day and the day after: deadline on the end day accepted and stored, the day before accepted, the day after `validation/deadline/after_end`); 14 BR5.2 tests (chosen time the evening before, early on the change day and the morning after read back at the same Hungarian clock time; exactly the start and end accepted; one minute before the start and after the end `chosen_at/outside_event`, nothing stored); 6 BR5.3 tests (lead notice, unclaimed alert opening on its first Hungarian day from 00:10, still sent on the deadline day at 23:50, none the next day, none before the window, one notice per once-key and parent, none on a second run).

## Step 5: `tests/database/animal-care-clock-change.test.ts` (FR13.2), 9 tests

- BR6.1 (2): Thursday and Friday before and Monday and Tuesday after each change, both parts: local start is the calendar's time on the slot day, UTC start matches +1 or +2 hours, one hour long; Saturday and Sunday have no slot (the premise behind BR6.2).
- BR6.2 (4): a Friday before and a Monday after each change. (a) For the real slots of both parts, start minus 24 hours is the same local clock time on the previous day. (b) The same slots moved to start 24 hours 1 minute and 23 hours 59 minutes from now: the list's `can_give_up` flag is true and false, the give-up is allowed and `conflict/SLOT_GIVE_UP_TOO_LATE`, and the refused slot stays with the family.
- BR6.3 (3): the empty-slot check run at noon on each of the five days from the Thursday before to the Monday after a change: every family with an active account gets one message with once-key `animal_empty_slots:<day>`, the alert goes to the alert group's coordinator only when the next day is a weekday, created count equals notices, a second run creates none; the fair-share check on the first weekday of a month that is not March, April, October or November: reminders only to families below their share, round recorded on that day, once-key with the month, a second run creates none.

## Step 6: defects

None. Every new test passed against the current rules. No migration, no change to `identity-catalogue.test.ts`.

## Step 7: registration

`tests/database/two-at-once-support.ts` is a support file. The four test files are registered by hand in `test:database:directory` in `package.json` (after the neighbouring files of their area) and in `scripts/db/shuffled-tests.ts`. A script check of all 157 paths listed in the `test:*` scripts and the 4 added names in the shuffled list found none missing. `scripts/verification/privacy-allowlist.json` needed no entry: the new files contain no e-mail address or phone number (`npm run scan:privacy` passes).

## Step 8: moved clock

- `npm run test:database:moved-clock -- 2027-02-15 --name-pattern "in worker_3" <four files>`: 59 passed, 0 failed (before the March 2027 change).
- `npm run test:database:moved-clock -- 2027-04-15 --name-pattern "in worker_3" <four files>`: 59 passed, 0 failed (after it).
- Both runs removed 48 future-dated test sessions themselves. A query afterwards found `public.sign_in_attempts` with 6 rows and 0 dated in the future, so the owner has nothing to clear.

## Step 9: checks run

- `npm run typecheck`: passed. `npm run lint`: passed (0 warnings). `npm run format:check`: passed. `npm run scan:privacy` and `npm run scan:sast`: passed.
- Not run: `npm run verify:local` and the full shuffled database run (they need the owner's approval for the main-data wipe, coverage is unaffected because U5 adds no TypeScript under `app/`, `src/` or `scripts/` other than the one-line list in `shuffled-tests.ts`).

## Deviations from the plan

1. New support file `tests/database/two-at-once-support.ts` (not named in the plan). `forcedOverlap` wraps `callAndHold`, then proves the first call holds the named rows (`for update nowait` is refused), proves the second call is blocked by the first call's connection (`pg_blocking_pids`), commits, and returns both answers. It fails, rather than hangs, if the second call finishes without waiting or never waits within 10 seconds (NFR3.2). Two test files share it.
2. BR6.2 is pinned in two parts (see Step 5) because `slot_give_up` and the slot list read the database clock, which a test cannot put at "start minus 24 hours" for a slot weeks away. The limit check itself (`start minus now > 24 hours`) is exercised exactly at both edges on the real slots of the day, moved to start 24h 1min and 23h 59min from now.
3. The plan expected the two changes to fall in different school years and an animal calendar to be created for one that has none. The test world's `runningSchoolYear` is one 80-week year holding both, and `seedAnimalWorld` already makes its slots, so no extra calendar is created.
4. The fair-share case is tested once (one first weekday away from a change); the day before the first weekday is not tested because, when the first weekday is the 1st, that day belongs to the previous month and the check legitimately runs for it.
5. No existing test was edited. The existing give-up too-late test uses 5 hours, not the 24-hour edge, so it did not need to change (plan Step 5 condition).

## Observation (no defect, no action)

`animal_notice_facts` builds the "Még üres" text from the notice's real creation date, not from the `now` the check was given, so with an explicit past or future `now` the stored notice's text can differ from the window the check used. In production the two are the same moment. The new tests count notices by kind and once-key (NFR6.15) and do not assert that text.
