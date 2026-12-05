# Code Quality Assessment

All findings come from reading and text search. No test, build or program was run, so test results and coverage are unknown for this commit. "Reproduced" means an earlier review record says so. Test file names without a folder are in `tests/database/`.

## Test Setup

- `node --test` for domain, script and database tests; Vitest for delivery tests; Playwright in Chromium, Firefox and mobile Chrome with axe.
- Coverage thresholds 80/80/80 (vitest.config.ts:41-54) over TypeScript and JavaScript. SQL is not measured.
- Database tests use the real local stack and real database roles. Which database tests were read in full is in `component-inventory.md` (Data Safety Database Tests).
- Team rule: each database rule has six cases (allowed, refused, out of reach, outdated screen, repeated click, two at once).
- `test:database:moved-clock` exists in package.json but is not a step of the local verification pipeline.

## Two-at-once Test Styles

| Style | Where | What it can show |
|---|---|---|
| Held transaction: the first command has finished and keeps all its locks before the second starts | removal-races.test.ts:102-130; removal-same-moment.test.ts:186-221; removal-support.ts:422-441 | Fixed order, waiting and answers. Not a deadlock that needs both sides to hold only some locks |
| Forced queue: a third connection holds a row so a command stops part-way | swaps-races.test.ts:355-420, 747-771; working-groups-races.test.ts:203-224 | Places one command between another's locks |
| Sent at once, order left to chance, repeated 1 to 50 times | checklist claims, event sign-ups, library, to-do, sign-up capacity, animal slots, much of the swap and weekend-pick files | Consistency over the orders that happen to occur |

Cases weaker than their names:

- events-removal.test.ts:147-170 proves a wait, but the waiting sign-up is another family's and the final count looks only at the removed parent.
- library-races.test.ts:168-200 does not force the named order; 233-253 accepts a wide range of outcomes.
- todo-races.test.ts:162-211 imitates the removal by hand with fixed sleeps.
- working-groups-races.test.ts:144-196 calls two removal steps directly, so the standing lock is not involved.

## Gates, CI and Documentation

- ESLint with zero warnings, Prettier, Stylelint and strict type checking are scripts in package.json.
- No `eslint-disable`, `@ts-ignore` or TODO/FIXME comment was found in app/, src/, scripts/, tests/, supabase/ or proxy.ts. Three `@ts-expect-error` lines in tests/coverage/ give reasons.
- CI runs the local verification in parallel parts behind the `Validate` job, with actions pinned to commit SHAs. A push to main records an SBOM and unsigned build evidence. There is no deployment job.
- README.md, SECURITY.md, DESIGN.md and a Hungarian user guide exist; migrations carry long header comments with rule IDs, which the data safety tests also cite.

## Data Safety Findings: Races and Lock Order

Item numbers are from the team's open-issue list (`ovis-tabla-open-issues-plan.md` in the space knowledge documents). Review IDs belong to intent 261108.

### #4 Removal races: partly fixed
- Fixed: the removed person's own clicks (shared standing lock, see `architecture.md`). Tested for six kinds of click against both removals in both orders (removal-same-moment.test.ts:232-263), plus their swap answer (290-337) and administrator pairs (388-493). Swaps onto the family's place, slot give-up and duty sign-up are tested too (removal-races.test.ts:200-259).
- A later family lifecycle run clears a checklist claim, to-do claim and return watch left behind (removal-lifecycle.test.ts:320-344).
- Open, unlocked checks of a named person or family: `duty_reassign` (M059:1222-1224, 1250-1252; `place_reassign` M048:727-754), `library_book_add` and `library_book_change` (M058:368-538, owner check about 176-193), `event_role_save` (M056:674-679), `checklist_add_task` (M067:2749-2756) through `todo_pull_to_event` (M071:1018-1052; reproduced, U14 R-07).
- None of the data safety tests read in full crosses those commands, or `grant_change`, with a removal.
- Removal steps pick affected events and books by unlocked reads (M073:348-357; M058:1120-1128).
- `grant_change` (M051:136-155) can add a role to a removed parent's closed account (from reading; U14 R-10).
- A parent removed alone gets no later clean-up (`parent_remove` runs the steps once, M073:758).

### #13 Lock order: partly fixed
- Fixed: recurring mark now locks the rota week (M065:18-23), with a test (recurring-occurrences.test.ts:270, read in excerpt).
- Open: family removal locks its own duties and places first (M073:838-862) and the duty-change step later takes others (557-616) (U7 R-24).
- Open: batch lock sets computed before locking (M073:582-589; M062:342-351) (U7 R-12).
- Open: swap answer against family removal can deadlock with `40P01` (reproduced, U14 R-08).
- The "no deadlock" cases around a removal use the held-transaction style, so they cannot reach these three gaps. No test of R-24 or R-12 was among the files read in full.

## Data Safety Findings: Removal, Restore and Re-load

### #5 Re-load can recreate a deleted family: still present, narrower
Delete removes the load record (M073:1324); `migration_load_family` skips only while it exists (M074:72-82, insert 113-137). The remaining guard is the address check against surviving accounts (M074:113-121; M049:175-186), so a family that never had a sign-in account can come back. The delete test requires that no row keeps the deleted family's or parent's id, the load record's `family_id` included (removal-lifecycle.test.ts:410-437). A "never load again" marker that stores neither id would pass those assertions; whether the table allows that was not checked. No re-load after a delete is tested in the files read in full.

### #6 Restore returns no sign-in: still present, owner decision
The directory address is cleared (M049:319-323) while the closed account keeps it, so it is refused as `EMAIL_UNAVAILABLE`; `family_restore` restores no sign-in (M073:909-972). Pinned by removal-commands.test.ts:580-609; what else stays ended after a restore is pinned at 509-578. Restore also recognises removed-alone parents by their display text (M073:958-959).

### #7 Untrue messages and new key per submit: still present
"Nothing changed" is shown for any retryable or terminal failure (app/admin/_lib/removal.ts:68-77; src/data/copy.ts:93). The removal form (RemovalForm.tsx:35, `longForm`) gets a new key on each submit (AdminMutationForm.tsx:59-65). A failed record read shows "not removed" (family result page lines 27-30; RemovalResult.tsx:49-53), and a failed flagged-items read hides the success message and warning. The parent result page was not re-read.

The database side already supports a fix: the same key replays the stored result (removal-commands.test.ts:437-458; removal-lifecycle.test.ts:454-474), the same key succeeds after a `40001` failure (removal-races.test.ts:290-323), and a failure inside the transaction changes nothing (removal-commands.test.ts:464-494). A lost answer after commit is the case where "nothing changed" is not known. Screen tests for this item were not read.

### #8 "Anonymise" can delete: still present
The label is computed before the steps (M073:1405-1411) and the run decides after them (1272, 1308-1330). The page offers one generic confirmation (app/admin/adatvedelem/page.tsx:47-60) and the success message does not name the outcome (advanced-actions.ts:80). Tests check labels with matching outcomes; none read in full turns a family listed as anonymise into a deletion. The run's answer carries `outcome`.

### Not on the list: account e-mail is kept
Removal and lifecycle only deactivate accounts (M073:1284-1295) and clear or delete the parent row. For anonymisation this is a documented, tested exception (BR35.2): lifecycle.test.ts:61-62 and 443-452; removal-lifecycle.test.ts:300-302. The delete tests use families without accounts, so no test read in full states what permanent deletion does for a family that had accounts; from the code read, the accounts stay. No migration statement found deletes an account or clears its address (the `auth.users` delete that was read, M047:2700-2703, affects only users without an account; others were not each re-read). Worth the owner's confirmation that the exception covers deletion.

## Data Safety Findings: Access and Privacy

### #9 Coordinator reach: partly; stated mismatch not found
Pages and database use the same condition (see `architecture.md`, Access Model). access.test.ts:125-139 (read in excerpt) already admits a coordinator with a linked parent and no parent grant. Open only as a rule question for both layers.

### #10 Sign-up note visibility: partly
Both sign-up hints now name who can read the note (app/_events/EventForms.tsx:203-204). `event_get` still returns every note to every community reader, teachers included (M056:1376, 1401-1407). `checklist_get` also returns claim notes (M067:2606-2621). Tests cover emptying a removed person's own notes (removal-texts.test.ts:57-79) and hiding removed names (removal-duties.test.ts:146-217); none read in full states who may read a note.

### #18 Small leaks: partly fixed
- Present: family-id existence probe (M047:1926-1939; rated negligible by review).
- Present and pinned: the duplicate-request answer reveals another family's open request (M075:221-237; the order cites an owner decision of 2026-11-28). swaps-races.test.ts:231-265 and 539-582 require `REQUEST_DUPLICATE`, in one case between two different families.
- Present: `skipped_by_account_id` is not cleared by removal (M064:77; M073:490-497). The forgotten-column test matches only family, parent and `done_by` columns (removal-lifecycle.test.ts:346-360).
- Fixed: a parent removed alone is renamed at once (M073:759-760; removal-commands.test.ts:119-133). No step found for parents removed before M073.

### #16 Checklist claim constraints: still present
The helper limit lives only in the claim commands (M067:2162, 2240); the table (132-147) has no limit and allows neither parent nor name. Removal creates that empty state on purpose (M073:424-433), and checklist-removal.test.ts:49-93 pins it, so a new constraint must allow it. The command limit is tested at once (checklist-claims-races.test.ts:51-67). Test fixtures also insert claims directly.

## Missing Tests

### #11 Two-at-once: partly fixed
- Missing: two helpers marking one task done (U11 5.9); deleting a single task while it is claimed (5.11; section removal is covered at checklist-claims-races.test.ts:114-162); cancelling an event while a task is claimed (5.12).
- Fixed: event removal pair (events-removal.test.ts:147-170, with stronger command-level cases in the two removal race files).
- Mostly covered: accepted swap of a picked week against a pick change (swaps-races.test.ts:684-771), plus reassignment, reversal and cancellation against a change (808-884). The new family's pick request after reassignment is not asserted (swaps-picks.test.ts:71-81, read in excerpt).
- Partly (U7 R-26): only an administrator's first pick against a reassignment of the indoor-cleaning week, reassignment first (weekend-picks-races.test.ts:264-313). No parent first pick against accept, reassign or cancel. The two picking weeks race each other for one slot (87-100, 127-148, 177-206), but the front-garden week meets no accept, reassign or cancel.
- Also missing: the open commands of #4 against a removal, and lowering `helpers_needed` during a claim.

### #12 Clock changes: still present
Of the data safety tests read in full, only weekend-picks-races.test.ts:337-381 uses a clock change, in spring only. No boundary test was found for checklist dates or animal-care time limits and reminder windows. Reuse `tests/database/relative-dates.ts`: `nextClockChange` (spring and autumn), `assertClockChange`, `mondayBefore`, `ordinaryWeek` as the control, and `runningSchoolYear`.

## Tests That Pin or Constrain a Fix

| Tests | Effect |
|---|---|
| removal-commands.test.ts:509-609 | Restore brings back no sign-in or address (#6) |
| swaps-races.test.ts:231-265, 539-582 | `REQUEST_DUPLICATE` answers (#18) |
| checklist-removal.test.ts:49-93 | Claims with no parent or family (#16) |
| lifecycle.test.ts:443-452 | Deactivated account keeps its e-mail |
| access.test.ts:125-139 | Coordinator without parent grant (#9) |
| removal-lifecycle.test.ts:346-360, 421-437 | New family or parent columns must be listed; no id survives a delete |
| removal-support.ts:41-53; removal-commands.test.ts:89-95; removal-reads.test.ts:131-143 | Eleven steps, their order, preview equal to removal |
| removal-races.test.ts:261-288; removal-same-moment.test.ts:495-548; removal-commands.test.ts:373-403; removal-reads.test.ts:145-160 | Other families and co-parents do not wait; refused callers and reads take no lock |
| removal-same-moment.test.ts:339-362 | Every command reads the caller after the shared entry (U14 R-09 says it misses some violations) |
| lifecycle.test.ts:546-567 | No function deletes places or requests |
| removal-reads.test.ts:340-618 | Removal operations under 2 seconds |

## Technical Debt

- Many functions have several historical definitions; only the latest is live.
- Very large SQL files and globals.css (see `code-structure.md`).
- Person links without foreign keys (see `dependencies.md`).
- Hand-kept database test lists.
- The weaker two-at-once cases listed above.
- U14 R-06 (not re-checked): that unit's test instructions skip some tests.
