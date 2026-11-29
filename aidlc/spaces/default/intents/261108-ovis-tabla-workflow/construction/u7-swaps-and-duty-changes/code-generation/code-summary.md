# U7 Swaps and duty changes: code summary

Unit U7 lets a family ask another family to swap duties (with a reason), lets the other family accept or decline, lets the asker withdraw, expires open requests daily, lets an administrator reassign a published duty, reverse an applied swap and decide cancellation requests, and adds the functions later units call. Contains no real names or contact details; all test data is invented.

## What changed

- **Database** (`supabase/migrations/20261059_swaps_and_duty_changes.sql`, `20261060_rota_week_duties.sql`): a swap exchanges the family on the two place rows; the duty rows do not move. New commands `swap_request`, `swap_respond`, `swap_withdraw`, `cancellation_request`, `cancellation_decide`, `duty_reassign`, `swap_reverse`; reads `swap_candidates`, `swap_incoming`, `swap_list`, `cancellation_list`, `rota_week_duties`; internal `place_add`, the daily `dutychanges_swap_expiry_check` and the removal pair `dutychanges_removal_preview/apply`. `change_requests` stays closed to direct reads, `swap_decide` loses its grant (BR75.4). New notice kinds and audit actions are listed in the contract summary.
- **Application and data layer**: `src/data` (`parent-port.ts`, `admin-port.ts`, `admin-tasks.ts`, `rota.ts`, `results.ts`), `src/application` (swap and admin facades, payloads, contracts), `src/runtime/navigation.ts` (new "Cserék" item for group admin and super admin). `SwapRequestItemModel` now carries `status`, `endedReason` and `reason`; the rota plan weeks carry `dutyId` and `placeVersion` for published plans.
- **Screens** (designs approved by the owner in Stitch; screenshots reviewed and approved):
  - `/szulo/cserek`: requests to the family, own open requests (swap and cancellation, each with its reason) and a "Lezárt kérések" section with the ended requests.
  - `/admin/cserek` (new): all swaps with status; an applied swap shows the reverse form, a swap whose places changed since shows that it can no longer be reversed.
  - `/admin/beosztas`: hand-over panel per published week (family select, `duty_reassign`); `/admin/jovahagyasok/[id]`: swaps no longer appear there, cancellations do.
  - The parent's swap and cancellation forms now send the reason. New classes use the `admin-` and `parent-` prefixes (`admin-swap-card`, `swap-request-reason`, `swap-status-chip`); Stylelint clean.
  - Not built: the direct-assign pop-up "Család kijelölése" and the search box and statistics panels of the Stitch draft (the owner approved the screens without them).
- **Seed**: the small seed holds one open swap (families 3 and 5, first group) and one open cancellation (family 6, second group), placed on families the older browser specs do not use; the large seed also holds 200 ended cancellation requests in every ended status.
- **Old tests changed with the new rules**: `kernel-swaps.test.ts` was deleted (its cases moved into the six new `swaps-*` files); `rota-four-plan`, `rota-plan`, `rota-standing`, `schedule` and the identity catalogue tests, the browser specs `directory-coordination` (a swap now exchanges families, not tasks) and `visual-overhaul` (menu sizes 15 and 10) were updated.
- **Review fixes (iteration 2)**: `rota_week_duties` now also lists a week left empty by an approved cancellation (the version to send is the duty's own, so `duty_reassign` adds a place with `place_add`) and leaves out duties that have started; indexes on the two family columns of `change_requests`; Hungarian texts for `REQUEST_CONFLICT` and `CANCELLATION_EXPIRED` on the parent and admin screens; `swap_respond`, `cancellation_decide` and `swap_reverse` treat a missing request version as an outdated screen; the daily expiry and the family removal lock every duty and place of the whole batch in order before changing a request; an approved, reversed or administrator-rejected request must carry its decision time.
- **Docs**: U7 deltas appended to `inception/contract-design/contract-summary.md` (C1, C5, C8, C9, C11, C16, C19).

## Checks run

- `npm run verify:local` (with the local settings loaded and no leftover app server): exit 0. Vitest 2,055 in 152 files with coverage 92.19% statements, 85.99% branches, 93.58% functions, 93.64% lines (floor 80/80/80); browser 786 tests in Chromium, Firefox and mobile Chrome; privacy scan over 1,449 files.
- Database suites: every `swaps-*` file (144 tests, both schemas) and the files touched by the review fixes pass; the whole database suite runs inside `npm run verify:local` after migrations 59 to 63.
- Fixed list per database rule: allowed, refused, out of reach, outdated screen and repeated click are covered in `swaps-propose-answer`, `swaps-admin`, `swaps-rota` and `swaps-for-later-units`. Two people at once (20 repeats each, `swaps-races`): opposite proposals, accept against withdraw, accept against refuse, accept against admin reassignment, two decisions on one cancellation, cancellation request against swap request on one place, two reassignments, two reversals; the cases added in Step 24 are in "Two people at once: added cases" below, and the fix of the three defects they found, with three more cases, is in "Repair: three two-at-once defects" after it. Weekend-pick follow-through (pick moves with a reassignment, returns to the weekend family on an approved cancellation, untouched after the Saturday has begun, null family for a weekend place refused) and the hand-over of an emptied week are in `swaps-picks`.

## Problems found and fixed along the way

- The parent's swap and cancellation forms did not send the reason; fixed in `app/szulo/actions.ts` with a test.
- The seeded open swap first sat on the first group, which broke 106 older browser specs; moved so the older specs see clean data. A swap with the "new" family is refused (`new_before_changeover`), so the seed swap pairs families that may take the duty.
- The administrator swap card was squeezed beside the reverse form; fixed with `admin-swap-card`.
- The rota hand-over panel needed one more small read (`rota_week_duties`), added after the owner agreed.

## Repair: missing speed checks (Build and Test loop-back 1, Steps 18 to 23, 2026-11-27)

Tests only: no app code, migration or seed file changed, and no limit was relaxed. Run on the owner's computer against the local database, in the worker copies only; a read-only fingerprint of the main (public) data (66 tables, 64 rows) was identical before and after. Every measured run of a read or command was under 2000 ms (5 runs after one warm-up), and both timed runs of the daily check were under 5000 ms.

**Database** (`tests/database/swaps-timing.test.ts`, section "swap timings on the large seed in worker_1"; large seed with the published rota year, 6 weekend picks, 639 places, 203 change requests at the start). The large seed's 200 past requests are all cancellations (in every ended status of a cancellation), although the NFR9.1 pass criterion says 200 change requests in every status; only the page spec adds past swaps. Figures are from the final run on current dates (Step 22); set-up and undo are not timed.

| Call | Median | Worst | Entries or pick check |
|---|---|---|---|
| Partner list without dates (NFR9.1) | 5.1 ms | 5.1 ms | 285 entries |
| Partner list with dates, today to 56 days ahead (NFR9.1) | 2.8 ms | 2.9 ms | 76 entries |
| Propose (NFR9.2) | 4.2 ms | 4.3 ms | places become pending |
| Accept (NFR9.2) | 5.1 ms | 5.7 ms | pick moved to the other family |
| Reverse (NFR9.2) | 5.0 ms | 6.5 ms | pick moved back |
| Reassign (NFR9.2) | 4.7 ms | 4.9 ms | pick moved to the new family |
| Reject a cancellation (NFR9.2) | 3.0 ms | 3.2 ms | duty and pick stay with the family |
| Approve a cancellation (NFR9.2) | 3.4 ms | 3.6 ms | pick released, slot back with the weekend family |

The speed evidence for the partner list (the first two rows, with and without dates) is in this database test; the NFR9.1 row of `traceability.json` can name only one file and names the page spec.

**Daily check** (`dutychanges_swap_expiry_check`, NFR9.3; timed last in the same section because it changes the data). The test invents 100 overdue open requests in the worker copy: 50 swaps and 50 cancellations on 150 places of 150 different duties (no weekend slot duty), whose duties it then moves to the day before. One timed run and then a second given the same current time, with no warm-up.

| Run | Time | Result |
|---|---|---|
| First | 61.1 ms | all 100 expired, the 150 places active again with the same families, 160 notices, none skipped; the other open requests stay open |
| Second, same day | 0.8 ms | nothing created or skipped; requests, places, duties and notices unchanged |

The number of notices differs by one or two between runs, because the invented requests take whichever free places come first.

**Pages** (`tests/browser/swaps-timing.spec.ts`, new, runs only with `SWAP_TIMING=1`, Chromium, current production build). The spec adds 200 invented ended swaps to its own schema, so both lists show as many entries as their read returns at most. The parent page lists the newest 100, which here are all invented ended swaps (checked with a read-only query after a run), so no open request with its answer or withdraw buttons is on the timed page. The clock runs from the start of the page load until a list entry shows.

| Page | Median | Worst | Entries |
|---|---|---|---|
| `/szulo/cserek` (parent) | 96 ms | 111 ms | 100 |
| `/admin/cserek` (super admin) | 386 ms | 394 ms | 200 |

The 2-second page limit is rechecked only by hand, with `SWAP_TIMING=1`: ordinary runs and the full check skip this spec, so they will not notice a later slowdown. Run it again after a change to either swap page or to `swap_incoming` or `swap_list`.

**Dates** (`tests/database/swaps-timing-year.ts`, used by both timing files). The seed's school year is fixed (it ends on 2027-06-30). After it, the seed would make no weekend pick, every rota and animal care duty would be in the past, and the administrator's list would no longer show newly ended swaps. After seeding, the checks therefore move that year in their own copy by whole weeks (school year, break weeks, rota weeks, animal care slots and the duties of these, keeping Budapest clock times), so that the current week is always its thirteenth, and add weekend picks through the database's own pick function until six lie ahead. No app code, migration or seed file changed.

Proof, with `SWAP_TIMING_YEAR_ENDED=1`: the copy is first moved so that the year ended before today and its picks are removed, and the helper asserts that no pick and no rota duty lies ahead.

| Run | Result |
|---|---|
| Database, ended year (ran 2026-01-27 to 2026-11-25) | 9 passed; partner lists 285 and 76 entries; the picks moved, stayed and were released as above; worst read or command 7.3 ms; daily check 57.0 ms and 0.9 ms |
| Pages, ended year | 1 passed; 100 and 200 entries; worst 99 ms and 390 ms |
| Database, ended year, one-off run with the year's position set to its third week (a net move of 70 days later than the seed's dates; the setting was restored afterwards) | 9 passed; year 2026-11-10 to 2027-09-08; partner lists 300 and 83 entries |

- **Covered:** the data the seed leaves after its year has ended, rebuilt into a running year with non-empty lists and a moved pick. In the two standard ended-year runs the move back and forward cancel out; the one-off run is the one that checks a net forward move.
- **Not covered:** nothing ran with a later real date, and the computer's clock was not changed. So the seed itself, and the database functions it calls, have not run on a date after 2027-06-30; that they still work then comes from reading the code (the seed's date-dependent steps are the weekend picks, the window of the recurring duties and values counted from today). Only today's weekday (a Friday), and the daylight saving positions that these three runs gave, were exercised.
- The seed's other duties are dated from the day it runs, so the 56-day partner range does not depend on the school year for them; its rota and animal care entries come from the moved year.

**Older tests that also depend on that year** (found by reading; not run with a later date and not changed): `tests/database/swaps-propose-answer.test.ts` moves duties to the fixed date 2027-03-01 and is expected to fail from then; `tests/database/swaps-for-later-units.test.ts` proposes a swap on duties starting 2027-03-28 and is expected to fail from then; `tests/database/seed.test.ts` expects six weekend picks from the large seed, which makes picks only for weeks after today, so it is expected to fail once too few such weeks are left, before 2027-06-30. `weekend-picks`, `weekend-picks-races`, `rota-standing` and the browser spec `rota` also contain fixed dates of that year, and other tests and timing specs use the large seed; their dependence was not analysed.

**Checks run:** on current dates, the large-seed section and the unchanged `worker_3` checks of `swaps-timing.test.ts`: 12 tests passed (9 on the large seed, 3 existing; the `public` copy of the existing checks was filtered out and not run). The page spec on current dates: 1 passed (it is skipped without `SWAP_TIMING`; the skip was seen in Step 19's run). The ended-year runs are in the table above. The six other `swaps-*` files on `worker_3`: 72 passed. `tests/unit/browser-harness.test.ts`: 114 passed. Prettier and ESLint on the three changed test files and the type check: clean. A read-only fingerprint of the main data was identical before and after. The full check, `npm run verify:local`, ran for this repair on 2026-11-28 and ended with exit 0, in Chromium only, before the Step 24 change below. It did not include the shuffled database run or the opt-in page timings (`SWAP_TIMING`).

The existing daily-check timing in the `worker_3` and `public` sections is unchanged; it runs with nothing overdue, so the NFR9.3 pass criterion is met by the large-seed test above.

**Where the cases planned for `swaps-schema.test.ts` are tested** (that file does not exist):

| Planned case | Where, or not covered |
|---|---|
| Row checks attacked as the database owner (NFR7.3) | Partly: `coordination-schema` (one open request per place, a swap needs a target, a cancellation has none, a 501-character reason is refused) and `swaps-admin` (the decision time). No direct case for the target family check, the list of ended reasons or each missing swap target field. |
| Conversion of old open and approved rows | Not covered. |
| No signed-in role can read `change_requests` | `coordination-schema` (every viewer role). |
| `place_add` allowed and refused | Allowed through `duty_reassign` on an emptied week in `swaps-picks`; no signed-in grant in `swaps-for-later-units` and `identity-catalogue`. Its own refusals (closed duty, family already on the duty, no room) are not covered. |
| `coordination_withdraw_requests` returns both places | Not covered directly. |
| Change with no new family (C11) | `swaps-rota` (a rota week left empty as cancelled), `swaps-picks` (picking week with a pick, Saturday already begun, error for a weekend slot place). No case for a rota job that has no weekend pick. |
| Facts function for the five new and three existing notice kinds | The titles of the three existing kinds are in `notifications-functions`. For the new kinds the `swaps-*` tests count the notices; their titles and facts are not covered. |
| Migration applied over a seeded database with row counts unchanged | Not covered. |

## Two people at once: added cases (review finding R-20, Step 24, 2026-11-28)

Tests only, all in `tests/database/swaps-races.test.ts`; Step 24 changed no app code or migration. This section records the result as it was at Step 24: **five of the eight new tests failed and showed three defects.** Step 25 fixed them (next section), and all eight tests now pass.

| Case | Runs | Result |
|---|---|---|
| Reversal against reassignment (NFR5.4) | 20, each order in 10 | Passes: the call ahead wins; the other gets `VERSION_CONFLICT` or `SWAP_CHANGED_SINCE` |
| Acceptance against the daily expiry run (Step 9) | 20, each order in 10 | Passes: the request ends once, as applied or expired, with matching places and notices |
| Two proposals, same source place (NFR5.2) | 20 | **Fails (defect 1)** |
| Two proposals, same target place (NFR5.2) | 20 | **Fails (defect 1)** |
| Acceptance that moves a weekend pick against the family's change of it (NFR5.5), sent at once | 20 | **Fails (defect 2)**: a deadlock in 2 of 20, 1 of 20 and 1 of 20 runs in three runs of this test; the other runs ended consistently |
| NFR5.5, the change ahead of the acceptance | 1, order forced | Passes: both succeed and the changed pick moves with the week |
| NFR5.5, the change arrives while the acceptance holds its places | 1, order forced | **Fails (defect 2)** |
| NFR5.5, the change is under way when the acceptance moves the week | 1, order forced | **Fails (defect 3)** |

- **How the order is forced.** A third connection holds one row that a call needs. The test waits until the database shows each sent call waiting for a lock, then lets the row go. For the first two cases both calls wait for the same place, and the one sent first goes first; without this, the reversal won all 20 runs of a first attempt, so the other order never ran. The two proposal cases and the 20-run weekend case are sent at once with the first sender alternating, as the older cases are not forced.
- **Defect 1 (wrong refusal code, NFR5.2).** In all 40 runs there was one open request and no stuck place, but the loser got `REQUEST_VERSION_STALE`, not `REQUEST_DUPLICATE`. `swap_request` compares the place versions before the place statuses, and the winner has already raised the shared place's version. BR71.5 (a version mismatch is refused first) and NFR5.2 disagree here; which one should change is open.
- **Defect 2 (deadlock, NFR5.5 and NFR5.6).** The pick change locks the rota weeks first and the weekend duty and place afterwards. The acceptance locks the duties and places first and the rota week afterwards, inside `rota_adjust_picks_after_change`. When they cross, the database stops one of them with error `40P01`; either side can be the one stopped. The data stayed consistent.
- **Defect 3 (access check, NFR5.5).** `weekend_pick_set` checks that the week belongs to the caller's family before it takes its locks, and `weekend_pick_step` does not check again. If the acceptance finishes in between, the change succeeds although the week now belongs to the other family: a parent of the old family changes the new family's pick. The picks and places still agree. The test widens this short gap with a held lock.
- **Dates.** The first four cases use duties dated from the moment of the run. The weekend cases move the invented school year of their own test data around today before publishing a plan. Nothing was run with a later date.
- **Not covered.** The weekend pick change against a reassignment, a reversal or an approved cancellation: these move picks through the same function, so defect 2 may reach them too, which comes from reading the code and was not tested. A first pick (not a change) against an acceptance. The three forced weekend orders run once each, not 20 times. Nothing ran on the main (`public`) copy.
- **Coverage rows.** At Step 24, `AC8.2.9`, `BR77.1` and `NFR5` were set to `GAP` in `traceability.json`; Step 25 set them back to `OK`.
- **Checks run at Step 24.** The six `swaps-*` files other than the timing file, on `worker_3`: 80 tests, 75 passed, 5 failed (the five above). Prettier and ESLint on the changed test file and the type check: clean. All 139 test file entries in the `test:*` scripts exist. The full check, coverage and the shuffled run were not run after that change.

## Repair: three two-at-once defects (Step 25, owner request, 2026-11-28)

**Database only**, in one new forward-only migration, `supabase/migrations/20261075_swap_pick_race_fixes.sql`. It replaces four functions with the same names, parameters and grants; no function or table was added, so the catalogue and other lists did not change. No app code changed.

| Defect | Cause | Fix |
|---|---|---|
| 3. A former family could change the new family's pick | `weekend_pick_set` tested that the week was the caller's family's only before the locks | `weekend_pick_step` tests it again after its locks and gives the normal denied result (`authorization_denied`). The database owner and service roles, which act for no family, are not tested; the function is granted to nobody |
| 2. Deadlock between a pick change and a swap acceptance | The pick command locked the rota week and pick rows before the duties and places; the swap and duty change commands do the opposite. Their helper `dutychanges_pick_places` also locked only the slot that was picked before the locks, not the slot being picked | One order for both: the weekend's slot duties ascending, their places ascending, then the rota week and pick rows. `dutychanges_pick_places` now returns every slot place of a picking week's weekend, picked or not, as the lock design already said (NFR5.5) |
| 1. The loser of two competing requests got `REQUEST_VERSION_STALE` | Versions were compared before statuses, and the winner had already raised the shared place's version | `swap_request` and `cancellation_request` test for an open request on a place first (`REQUEST_DUPLICATE`), then the versions. An old version with no open request still gives `REQUEST_VERSION_STALE`. Owner decision of 2026-11-28, written into BR71.5, BR76.1 and workflow W1 |

- **Other sibling parent commands** were read for the ownership pattern: `swap_request` and `cancellation_request` already test ownership again after the locks; `swap_respond` tests the request's stored target family, which never changes, and checks the places after its locks; `swap_withdraw` tests the stored proposing family, which never changes. Only `weekend_pick_set` had the defect.
- **Other paths that move a pick** (all through `rota_adjust_picks_after_change`): reassignment, reversal and approved cancellation, as well as acceptance, lock through `dutychanges_lock`, so they now take every slot of the weekend before the rota week and pick rows. The daily expiry check and the family removal do not call it. They use the same lock helper, so they now also lock the weekend's slots, and take no rota week lock through it. A pick command and a removal still take turns on the family rows.
- **Screen text:** `REQUEST_DUPLICATE` already has the Hungarian message "Ehhez a megbízáshoz már van függő kérelem." in `app/szulo/_lib/action-state.ts` ("This assignment already has a pending request"). No text changed. It says "this assignment" also when the busy place is the other family's.
- **Side effect:** two commands on the indoor cleaning week and the front garden week of the same weekend now wait for each other, because both lock that weekend's slots.

**Tests.** No Step 24 assertion was removed or loosened, and the three forced weekend orders needed no change to how they force their order. Changes to tests:

- Three new cases in `swaps-races`, 20 runs each with the pick-and-place and stuck-place checks: a pick change against a reassignment, against a reversal (changed by the new owner) and against an approved cancellation. Both calls wait for the Sunday slot place and the order alternates, so each order runs in 10 runs: with the change ahead it succeeds, with the administrator ahead it is denied. These three were written after the fix and were not run against the earlier functions.
- Two assertions added: the third forced weekend case now also asserts the refusal is `denied`/`authorization_denied`; the older case of a cancellation request against a swap request now also asserts that the loser gets `REQUEST_DUPLICATE`.
- One expectation changed under the owner decision, in `data-adapters.test.ts`: a swap sent with old versions while another request was open expected `REQUEST_VERSION_STALE` and now expects `REQUEST_DUPLICATE`. A new line after the withdrawal asserts that old versions with no open request still give `REQUEST_VERSION_STALE`.
- The shared weekend setup in `swaps-races` was split so the new cases can use it without a swap.

In all three runs, the acceptance came first in all 20 runs of the free-running weekend case (the change was denied each time). The order with the change ahead is covered by its forced case, which runs once.

**Checks run** (database tests on worker copies only, with `--test-name-pattern='in worker_3'` unless stated; a read-only fingerprint of the main data, 66 tables and 64 rows, was identical before and after):

| Check | Result |
|---|---|
| `swaps-races`, three runs | 19 of 19 passed each time |
| The five other `swaps-*` files without the timing file | 64 passed |
| `swaps-timing` (`in worker_(1\|3)`, after `npm run db:worker -- worker_1`) | 12 passed; worst large-seed command 10.9 ms (limit 2000 ms), daily check 79.2 ms and 1.2 ms (limit 5000 ms) |
| The same large-seed section with `SWAP_TIMING_YEAR_ENDED=1` | 9 passed |
| `weekend-picks`, `weekend-picks-races`, and `rota-plan`, `-standing`, `-checks`, `-contracts`, `-four-plan`, `-draft-grid`, `-calendar` | 238 passed |
| `coordination-functions`, `coordination-schema`, `community-duties`, `community-roles`, `data-adapters`, `directory-timing`, `lifecycle`, `kernel-race`, `kernel-family`, `kernel-signup`, `identity-catalogue`, `notifications-handoff`, `notifications-locks` | 213 passed |
| The seven `removal-*` test files | 141 passed (the large-seed removal timings were filtered out) |
| `notices-run`, `notices-send`, `notifications-schema`, `notifications-functions` | 43 passed |
| `npm run test:domain`, `test:scripts`, `test:delivery` (no database) | 786, 407 and 1,388 passed |
| `npm run format:check`, `npm run lint`, `npm run typecheck` | clean |

**Not run:** `rota-migration`, `rota-full-migration`, `notices-migration` (their own schemas, not worker copies), `seed` and `migrations` (they touch the main data), every database suite on the `public` copy, database files that call none of the changed functions, the browser tests, coverage, the shuffled run, `npm run verify:local`, `npm run db:migrate` and the page timings. The main (`public`) schema does not have the new migration yet, so the locally running app keeps the old behaviour until it is applied.

**Remaining risks** (found by reading; not tested and not changed):

- `weekend_pick_assign` (the administrator's pick, not a parent command) reads the week's family before its locks and uses that for the notice. If a swap is accepted at the same moment, the notice about the administrator's pick could go to the former family. The pick itself follows the locked data.
- A family removal takes a second round of locks on the family's places after the duty change step. An administrator reassigning one of that family's duties in the same weekend at that moment could in theory deadlock with it. The pattern existed before; locking more slots widens it slightly. A deadlock would stop one of the two calls with an error and change nothing in that call.
- U6's design text (its NFR5.6 row) lists the rota week and pick rows before the duty and place rows. For the pick command, the order above now replaces it, as U7's lock design describes.

## Not verified or left open

- Functions without a screen (the daily expiry check, the removal pair for U14, the C19 block) are tested directly in the database tests only.
- The hand-over panel on the administrator's rota page uses the emptied-week version; this path is tested in the database (`swaps-picks`) and not in the browser.
- Nothing is committed; the migrations have run on the local stack only.
