# Developer Code Scan: data safety hardening

## Run Record

- Link: reverse-engineering, link 1 (developer code scan)
- Scan breadth: full rescan of the project-root repo at Standard depth, then a revision attempt that read the data-safety tests in full. The revision re-scanned nothing else.
- Revision reason: the reviewer of the stage asked for the tests to be read deeply too.
- head_commit: 1e04093b95636dac2ba8552f4b4f2d35f3e2a9ce
- Method: reading and text search only. No test, build or program was run and the database was not touched. Every verdict below comes from reading code and tests. "Reproduced" means an earlier review record says so, not this scan.

Migration shorthand: `Mnnn` is the file in `supabase/migrations/` whose name starts with `20261nnn` (for example `M073` is `20261073_removal_and_anonymisation.sql`). The newest is `M078`. Test file names without a folder are in `tests/database/`.

## Developer Code Scan Results

### Scan Coverage

- **Analyzed deeply** (read in full, or in the parts the 12 items depend on):
  - supabase/migrations/20261073_removal_and_anonymisation.sql
  - supabase/migrations/20261074_spreadsheet_load.sql
  - supabase/migrations/20261075_swap_pick_race_fixes.sql
  - supabase/migrations/20261078_weekend_pick_assign_family.sql
  - supabase/migrations/20261047_community_foundation.sql (access functions, assignment_assign_core)
  - supabase/migrations/20261049_directory_and_profile.sql (address check, parent removal core)
  - supabase/migrations/20261051_working_groups.sql (grant_change)
  - supabase/migrations/20261056_events_and_signups.sql (sign-up, role and event_get parts)
  - supabase/migrations/20261058_lending_library.sql (owner checks, book commands, removal step)
  - supabase/migrations/20261059_swaps_and_duty_changes.sql (locks, duty_reassign)
  - supabase/migrations/20261062_swap_review_fixes.sql (batch locks)
  - supabase/migrations/20261065_recurring_review_fixes.sql (recurring_lock_holder)
  - supabase/migrations/20261067_checklists_and_templates.sql (claims, checklist_get, checklist_add_task)
  - supabase/migrations/20261071_todo_and_my_tasks.sql (todo_pull_to_event)
  - src/data/session.ts
  - src/runtime/production/access.ts
  - scripts/spreadsheet-load/loader.ts
  - scripts/spreadsheet-load/source-keys.ts
  - app/admin/_lib/removal.ts
  - app/admin/_components/AdminMutationForm.tsx
  - app/admin/_components/RemovalResult.tsx
  - app/admin/nyilvantartasok/[id]/eltavolitas/eredmeny/page.tsx
  - app/admin/adatvedelem/page.tsx
  - .github/workflows/ci.yml
  - package.json, proxy.ts, next.config.ts, vitest.config.ts, eslint.config.mjs, .gitignore, SECURITY.md
  - Read in full in the revision, all in tests/database/: animal-slot-races.test.ts, checklist-claims-races.test.ts, checklist-removal.test.ts, events-removal.test.ts, events-signups-races.test.ts, kernel-race.test.ts, library-races.test.ts, lifecycle.test.ts, relative-dates.ts, removal-commands.test.ts, removal-duties.test.ts, removal-lifecycle.test.ts, removal-races.test.ts, removal-reads.test.ts, removal-same-moment.test.ts, removal-support.ts, removal-texts.test.ts, swaps-races.test.ts, todo-races.test.ts, todo-removal.test.ts, weekend-picks-races.test.ts, working-groups-races.test.ts
- **Skimmed only** (file names, targeted text search, or short excerpts):
  - the other files in supabase/migrations/ (including the earlier parts of M048, M053, M064, M068, M072)
  - supabase/config.toml (section headings and a few settings)
  - the rest of app/
  - the rest of src/access/, src/application/, src/data/, src/identity/, src/runtime/
  - the rest of scripts/ (including scripts/db/, scripts/verification/, scripts/spreadsheet-load/)
  - the rest of tests/, including the other support files the listed tests import (excerpts of some cases, otherwise file names)
  - README.md (earlier lines only in part)
- **Listed or not opened:**
  - verification/, public/, tests/fixtures/, supabase/templates/, supabase/roles.sql
  - DESIGN.md, HASZNALATI_UTMUTATO_HU.md, LICENSE, playwright.config.ts, stylelint.config.mjs, tsconfig.json, .env.example
- **Left out:**
  - dependency folders, build outputs and caches (node_modules/, .next/, coverage/, .verification/, playwright-report/, test-results/)
  - gitignored files, including local environment files and any spreadsheet
  - qa-results/ and source-materials/ (not code; not opened)
  - AI-DLC's own install (.claude/, .agents/, .aidlc-archive/, aidlc.settings.json, the AI-DLC marked sections of shared root files, and the aidlc/ workspace apart from the issue list and the review records of intent 261108)
  - No workbook of any kind was read.

### Packages Found

One npm package (`waldorf-community-task-manager`, private, version 0.2.0). Its logical modules:

- app/ — Next.js delivery layer — TypeScript/TSX — screens, server actions, 3 route handlers, Hungarian copy; areas `admin`, `szulo` (parent), `teacher`, shared `_events`, `_checklists`, `_library`, `_todo`, `_recurring`, `_animal`, `_info`, `_identity`
- src/application/ — application facades — TypeScript — authorization, translation of results, formatting
- src/data/ — data ports — TypeScript — calls to named database functions and reads, error mapping, shared texts (`copy.ts`)
- src/access/ — access policy — TypeScript — role policy and related adapters
- src/identity/ — identity — TypeScript — sign-in, invitations, accounts, password and e-mail change, session cookies
- src/runtime/ — composition and shared UI — TypeScript/TSX — configuration, database client, production access resolution, shell components
- supabase/migrations/ — database — SQL (72 files by listing) — tables, row-level security and the named functions that hold the business rules
- scripts/db/ — tooling — TypeScript — stack start/stop, migrate, seed, reset, worker schemas, shuffled and moved-clock test runners
- scripts/spreadsheet-load/ — one-off load — TypeScript — workbook reading, planning and loading through five service-only database functions
- scripts/verification/ — quality gates — TypeScript — local verification pipeline, privacy, secret, SAST and no-deploy scans
- tests/ — tests — TypeScript — unit, integration, coverage, database, browser

### Build System

- Type: npm (npm 11.x, Node 24.x, enforced by `scripts/validate-toolchain.mjs` in `preinstall`); Next.js build
- Config Files: package.json, package-lock.json, .npmrc, .nvmrc, tsconfig.json, next.config.ts, proxy.ts, vitest.config.ts, playwright.config.ts, eslint.config.mjs, stylelint.config.mjs, .prettierrc.json, supabase/config.toml
- Build Dependencies: layering is app -> src/application -> src/data -> named database functions. src/runtime composes them. The load script bypasses the app and calls the database with a system (service) connection. A new database test file must be added by hand to a `test:database:*` list in package.json.

### APIs Discovered

- Database function API — supabase/migrations/ — not counted. Application roles call named `security definer` functions that return a result envelope; refusals travel through SQLSTATE `U3R00`. This is the real write API.
- Service-only load functions — M074 — 5 (`migration_load_family`, `migration_load_todo`, `migration_load_book`, `migration_find_parent`, `migration_record_run`)
- Next.js server actions — app/ — 21 files with a leading `use server` directive
- HTTP route handlers — 3: `app/api/readiness/route.ts` (ready / 503 with a code), `app/munkatars/beosztas/route.ts` (307 compatibility redirect), `app/munkatars/beosztas/[id]/route.ts` (not opened)

### Frameworks & Libraries

- Next.js — 16.4.6 — web framework
- React / React DOM — 19.2.8 — UI
- @supabase/supabase-js — 2.117.3 — database and sign-in client
- Zod — 4.6.7 — validation
- nodemailer — 10.2.1 — e-mail
- supabase CLI — 2.120.0 — local stack (Postgres major 17 in supabase/config.toml)
- pg — 8.23.1 — tests and tooling
- Vitest and Istanbul coverage — 4.1.12 — delivery tests and coverage
- Playwright / axe — 1.62.1 / 4.13.0 — browser and accessibility tests
- Stylelint — 18.0.0 — CSS lint
- TypeScript — ^5.9.0
- xlsx (SheetJS CDN tarball) — 0.20.3 — workbook reading (dev dependency)
- `latest` ranges: eslint, prettier, jsdom, @testing-library/*, @types/react, @types/react-dom

### Test Coverage

- Test Directories: tests/unit, tests/integration, tests/coverage, tests/database, tests/browser; colocated `*.test.ts` in src/ and scripts/
- Test Frameworks: `node --test` (domain, scripts, database), Vitest (delivery), Playwright (Chromium, Firefox, mobile Chrome)
- Coverage Config: vitest.config.ts:41-54, Istanbul, 80/80/80 lines/branches/functions over app/, src/, scripts/, proxy.ts, next.config.ts. SQL is not measured.
- `test:database:moved-clock` exists in package.json, but scripts/verification/run-local-verification.ts has no step for it (steps at lines 69-85), so the pipeline does not run it.
- Coverage was not measured in this scan.

How the data-safety database tests work (from the 22 files read in full):

- The test files loop over `DIRECTORY_SCHEMAS` and run against the real local stack. The removal tests share one invented world with at least one record of every kind a removal touches (removal-support.ts:31-35, 333-342).
- Three styles of two-at-once test exist, and they prove different things:
  1. **Held transaction** (`crossing`, removal-races.test.ts:102-130 and removal-same-moment.test.ts:186-221; `callAndHold`, removal-support.ts:422-441). The first command has finished and keeps all its locks before the second starts. The order is fixed. It proves the second waits and answers well. It cannot show a deadlock that needs both commands to hold only part of their locks.
  2. **Forced queue** (a third connection holds one row so a command stops part-way: swaps-races.test.ts:355-420 and 747-771; working-groups-races.test.ts:203-224). This is the style that can place a command between two of its own locks.
  3. **Sent at once, order left to chance**, repeated (checklist-claims, events-signups, library, todo, kernel, animal-slot, the first part of swaps-races and most of weekend-picks-races; repeats range from 1 to 50).
- Some cases are weaker than their names:
  - events-removal.test.ts:147-170: the waiting sign-up is by another family's parent, and the closing check counts only the removed parent's sign-ups, so it would hold whether that sign-up succeeded or not. It does prove the wait.
  - library-races.test.ts:168-200: the "wins the lock" variants only change which call is sent first; nothing forces the order.
  - library-races.test.ts:233-253: accepts any outcome with at least one success and at most one open loan.
  - todo-races.test.ts:162-211: both "removal" cases imitate the removal by hand with a fixed sleep and do not call the removal command.
  - working-groups-races.test.ts:144-196: calls two removal steps directly, not `parent_remove`, so no standing lock is involved.

### Code Quality Indicators

- Linting: ESLint (Next core web vitals and TypeScript, `--max-warnings=0`), Prettier, Stylelint. A text search of app/, src/, scripts/, tests/, supabase/ and proxy.ts found no `eslint-disable`, `@ts-ignore` or TODO/FIXME comment. It found three `@ts-expect-error` lines, each with a reason, in tests/coverage/. The `test.skip` hits are all in tests/browser/; the ones read are opt-in (timing, screenshots) or limited to one browser.
- CI/CD: .github/workflows/ci.yml. Parts `checks`, `database-shuffled` and three browser parts, joined by the required `Validate` job (lines 31-180). Actions are pinned to commit SHAs. A push to main only records SBOM and unsigned build evidence (lines 182-256). No deployment job. Changes under aidlc/ start no run (lines 12-17).
- Documentation: README.md, SECURITY.md (states that all repository data is invented), DESIGN.md, a Hungarian user guide. Migration files carry long header comments that cite rule IDs; the data-safety tests cite the same IDs.

### Technical Debt Signals

- Database functions are redefined across forward-only files. Several older definitions of the same function remain in the tree (for example `grant_change` in M018, M033, M047, M051; `swap_request` in M038, M048, M053 and M075 among others). A reader or a fix must start from the latest definition.
- Very large files (over 60 KB or over 1,400 lines): app/globals.css (5,023 lines), M067 (3,486), M047 (2,755), M059 (1,790), M073 (1,474), src/application/contracts.ts (1,473), and several other migrations.
- Links from library, checklist, to-do, event sign-up and food offer rows to people have no foreign key (recorded in review U14 R-01), so only command checks and locks protect them.
- Removal state is partly recognised by a stored display text: `family_restore` reactivates only parents whose name is not `Anonimizált szülő` (M073:958-959).
- The test file lists in package.json are maintained by hand.
- The weaker race cases listed under Test Coverage.

## Per-item Check of the Open Issue List

Source list: `aidlc/spaces/default/knowledge/documents/ovis-tabla-open-issues-plan.md`.

### Summary

No verdict changed category in the revision. The evidence changed for #4, #5, #7, #11, #12, #13, #16, #18 and the account e-mail finding.

| Item | Topic | Verdict |
|---|---|---|
| #4 | Removal races | Partly fixed |
| #5 | Re-load can recreate a deleted family | Still present (narrower than listed) |
| #6 | Restore cannot give sign-in back | Still present |
| #7 | Untrue removal messages, new key per submit | Still present |
| #8 | "Anonymise" can end in deletion | Still present |
| #9 | Database looser than pages for coordinators | Partly: the stated page/database difference was not found |
| #10 | Sign-up note visibility | Partly: text fixed, visibility rule unchanged |
| #11 | Missing two-at-once tests | Partly fixed |
| #12 | Missing clock-change tests | Still present |
| #13 | Lock-order gaps | Partly fixed |
| #16 | Checklist helper limit and empty claim | Still present (the empty claim is used on purpose) |
| #18 | Small leaks | Partly fixed |

### #4 Removal races — partly fixed

Fixed: the removed person's own click. `platform_idempotency_check` takes a shared family-standing lock for the caller's own family (M073:78-101; `swap.respond` exempt at line 85) and the removal takes it for the subject (M073:107-139). `event_signup_add` calls the shared entry (M056:872) before reading the caller (M056:880), so the sign-up part of U10 R-02 is closed.

What the tests cover:

- Six own clicks (sign-up, food offer, loan, return watch, checklist claim, to-do claim) against family removal and parent removal, both orders, checking what is left or flagged (removal-same-moment.test.ts:120-180, 232-263).
- Their swap answer against both removals, both orders (290-337). Two administrators removing each other, and an administrator's own click against their removal (388-469). A lifecycle run by an administrator who is being removed (471-493).
- A guard that every command reads the caller after the shared entry (339-362).
- Removal against removal (removal-races.test.ts:132-165); `swap_request` onto the removed family's place, `slot_give_up` and `duty_sign_up`, both orders (200-259); another family's clicks on records the steps lock (353-406).
- A later family lifecycle run clears a checklist claim, a to-do claim and a return watch left behind; the test comment says the race tests showed such links can survive (removal-lifecycle.test.ts:320-344).

Still present: another person's command that names the removed person or family without locking them. The lock covers only the caller.

- `duty_reassign` (only definition M059:1165-1315): family existence 1222-1224 and status 1250-1252 are unlocked; `dutychanges_lock` (called 1228, defined 388-399) locks tasks and places only. `place_reassign` (M048:727-754) neither locks nor checks family status.
- `library_book_add` (M058:368-439) and `library_book_change` (M058:441-538): the owner check `library_owner_problem` (about M058:176-193) reads parent and family status unlocked. The removal step picks affected books by an unlocked read (M058:1120-1128).
- `event_role_save` (only definition M056:607-710): named-parent check 674-679 is unlocked; only the event is locked. The removal step also picks affected events unlocked first (M073:348-357).
- `checklist_add_task` (only definition M067:2675-2764): claimant read unlocked 2749-2752, claim inserted 2753-2756. Its caller is `todo_pull_to_event` (only definition M071:945 onward; claimant read 1018, call 1034-1040, to-do rows locked later 1051-1052). U14 R-07 records this as reproduced.
- `grant_change` (latest M051:90-188; U14 R-10, not on the plan's list for #4): adding a role checks only the subject account's organisation (136-141), not account or parent status, and the family scope check ignores family status (150-155). Whether reactivating the account would revive such a role was not checked.
- A parent removed alone gets no later clean-up: `parent_remove` (M073:684-774) runs the steps once (758). The later clean-up that the tests show is the family lifecycle run only.

Confirmed by reading the tests in full: none of the 22 files crosses `duty_reassign`, `library_book_add`, `library_book_change`, `event_role_save`, `checklist_add_task`, `todo_pull_to_event` or `grant_change` with a removal. library-races.test.ts has no family or parent removal at all (its "removal" is of a book). working-groups-races.test.ts races join, leave, appoint and revoke, not `grant_change`.

Safe patterns already in the code: family row `for share` with active status in `todo_task_save` (M072:88, function 17-246) and in `migration_load_book` (M074:391-398); family `for update` with active check in `recurring_schedule_save` (M064:804-812); `assignment_assign_core` (M047:1926-1927, refusal 1940). A test imitates a removal holding the family row and expects the waiting hand-over to be refused as owner not found (todo-races.test.ts:162-184).

Tests that limit a new lock: another family's clicks and a co-parent's click must not wait (removal-races.test.ts:261-288, removal-same-moment.test.ts:495-531); refused callers must take no lock (removal-commands.test.ts:373-403, removal-same-moment.test.ts:533-548); the preview and flagged-item reads must take no lock (removal-reads.test.ts:145-160). Note also the project rule against adding row locks in wrapper functions only to check standing.

Tests that limit a new clean-up: the eleven steps and their order are fixed (removal-support.ts:41-53; removal-commands.test.ts:89-95), preview counts must equal what the removal does (removal-reads.test.ts:131-143), and removal timings must stay under 2 seconds (removal-reads.test.ts:340-618).

### #5 Spreadsheet re-load can recreate a deleted family — still present (narrower)

- The delete branch of `lifecycle_run_core` removes the load record (M073:1324) with the parents, children and family (1320-1327).
- The latest `migration_load_family` (M074:44-144) skips a row only when `migration_loads` holds its source key (72-82). With the record gone it inserts the family again (113-137).
- The source key is a hash of the family name from the sheet (scripts/spreadsheet-load/source-keys.ts:14). No "never load again" marker was seen in M074 or loader.ts.
- Narrowing: the one guard left is the address check (M074:113-121; `directory_address_taken`, M049:175-186), which also looks at `accounts` and `auth.users`. The lifecycle run does not delete accounts. So a family whose parent ever had a sign-in account is refused with `EMAIL_UNAVAILABLE`; a loaded family that never accepted an invitation can be recreated.
- Test pins (corrected in the revision): the delete test inserts a load record (removal-lifecycle.test.ts:410-414), then requires that no listed column holds the deleted family's or parent's id, `migration_loads.family_id` among them (203, 421-428), and that no table apart from the audit trail and stored results contains either id (431-437). So what is pinned is "no id left behind", not "no marker". A marker that stores neither id would pass these assertions as written; one that keeps the family id would not. Whether the table allows an empty family id was not checked here.
- Any new column ending in `family_id` or `parent_id` must be added to one of the two lists (removal-lifecycle.test.ts:346-360).
- No re-load after a delete is tested in the 22 files.
- On the anonymise path the record stays, including `payload_hash`, a hash of the loaded personal data.
- Books replay by `books.source_key` (M074:358-362) and to-dos by `todo_tasks.source_key` (M074:181-185). The library removal step clears a book's owner and keeps the book (M058:1149).

### #6 Restore cannot give a parent their sign-in back — still present (owner decision)

- `directory_remove_parent_core` (M049:308-331) clears the address on record (319-323) and revokes invitations (324). `identity_end_parent_sign_in` (M049:284-304) deactivates the account and clears the link, but the account keeps the e-mail.
- `directory_address_taken` (M049:175-186) matches any other account or sign-in user with that address, so it cannot be entered again.
- `family_restore` (M073:909-972) reactivates parents and children (958-960) and restores no sign-in or address.
- Pinned by removal-commands.test.ts:580-609 (address gone, kept by the closed account, refused as `EMAIL_UNAVAILABLE`; the comment says the screen wording rests on it).
- Also pinned by removal-commands.test.ts:509-578: after a restore no parent has an account link, the account stays deactivated, group membership and coordinator grant stay ended, the freed to-do claim stays free, notices stay deleted, and the rota place is still there. A parent removed alone does not come back (611-626). An anonymised family cannot be restored (lifecycle.test.ts:397-408).

### #7 Untrue removal messages and new key per submit — still present

- `removalFailed` (app/admin/_lib/removal.ts:68-77) shows `REMOVAL_TEXTS.failed`, which says nothing changed (src/data/copy.ts:93), for every `retryable` or `terminal` result, without knowing whether the database committed.
- The removal form is a `longForm` (app/admin/_components/RemovalForm.tsx:35), and `AdminMutationForm.send` writes a fresh idempotency key on every submit (AdminMutationForm.tsx:59-65), so a second click does not replay the stored result.
- app/admin/nyilvantartasok/[id]/eltavolitas/eredmeny/page.tsx:27-30 sets `removed` to false whenever the record read is not a success; RemovalResult.tsx:49-53 then says the family is not removed. A failed flagged-items read hides the success message, sign-out warning and group list (RemovalResult.tsx:44-113). The parent result page was not re-read; U14 R-03 reports the same for it.
- What the database tests guarantee for a fix: the same key replays the stored result with the same ended accounts and changes nothing, and the same key with another version is refused (removal-commands.test.ts:437-458); after a `40001` failure nothing has changed and the same key then succeeds (removal-races.test.ts:290-323); a failed audit write or a refusing step leaves every table unchanged (removal-commands.test.ts:464-494); the lifecycle run replays too (removal-lifecycle.test.ts:454-474; lifecycle.test.ts:622-638). So "nothing changed" is true for a failure the database rolled back, but not known when only the answer is lost.
- Screen and action tests for this item were not read.

### #8 "Anonymise" can end in permanent deletion — still present

- `lifecycle_list` computes the label with `lifecycle_family_still_referenced` before any removal step (M073:1405-1411); `lifecycle_run_core` runs the steps (1272) and then asks again (1308), deleting when nothing is left (1320-1330).
- The migration comment states that the run can turn anonymise into delete (M073:1380-1381).
- The screen's button reads "Anonimizálás végrehajtása" with one generic irreversibility tick box (app/admin/adatvedelem/page.tsx:47-60). The success message does not say which outcome happened (app/admin/advanced-actions.ts:80).
- The set of "still referenced" tables is M073:1154-1180; every column in it is exercised one at a time (removal-lifecycle.test.ts:362-377).
- Tests check the label and a matching outcome (removal-lifecycle.test.ts:278-290 anonymise, 416-420 delete after a real removal; lifecycle.test.ts:205-233 list states for hand-archived families). No test in the 22 files makes a family listed as anonymise end in deletion. The run's answer carries `outcome` (removal-lifecycle.test.ts:282-290).

### #9 Database looser than pages for group admins — partly; premise not borne out (owner decision)

- Database: `has_current_role_scope` lets a `group_admin` grant count when `identity_linked_parent()` is set (M047:164-172, line 170), and `has_core_scope` relies on it (175-179). No parent grant is required. `current_parent_id` does require the parent grant (146-156).
- Coordinator pages: `resolveAdminAccess` (src/runtime/production/access.ts:167-205) uses `usableGroupGrants` (109-114), which requires only `context.parent`. `readAccessContext` sets it for an active parent in an active family without looking at grants (src/data/session.ts:77-107). `app/admin/_lib/session.ts:33` uses this function.
- So for the coordinator area the pages and database apply the same condition. `holdsParentRole` (access.ts:94-106), which review U1 R-01 cites, gates only the parent view (144) and the switch link (179).
- A test already has a linked parent with only coordinator grants reaching the admin area (src/runtime/production/access.test.ts:125-139; this file was read in excerpt).
- What remains: whether a coordinator without a parent grant should have any reach at all, in both layers. Not checked: every facade and every parent-area page for a narrower condition. The history search shows `usableGroupGrants` arriving in the U1 commit itself (0cf4757).
- The 22 test files add nothing on this item.

### #10 Sign-up note visibility — partly (text fixed; rule is an owner decision)

- Fixed: both sign-up forms now say the note and name are visible to every signed-in user, teachers included (app/_events/EventForms.tsx:203-204, used at 239 and 282).
- Unchanged: `event_get` (only definition M056:1359-1438) returns every note (1401-1407) to anyone passing `can_read_community()` (1376; M047:196-204), which includes teachers.
- Related, not in the list: `checklist_get` also returns each claim's note to community readers (M067:2578, 2606-2621; organisers' sections are limited to the team at 2637), and the screen shows it (app/_checklists/ChecklistScreens.tsx:111). A text search of ChecklistForms.tsx found no input for a claim note.
- Tests: a removal empties the removed person's own sign-up and claim notes and keeps others' (removal-texts.test.ts:57-79; events-removal.test.ts:84-97), and the history reads, `event_get` and `checklist_get` included, show no removed name (removal-duties.test.ts:146-217). No test in the 22 files states who may read a note.

### #11 Missing two-at-once tests — partly fixed

| Sub-item | State | Evidence |
|---|---|---|
| U11 5.9 two helpers mark one task done | Missing (confirmed) | checklist-claims-races.test.ts has five cases (lines 51, 69, 86, 114, 164); only line 86 uses a done mark, against a claim |
| U11 5.11 delete a task while taken | Missing for a single task (confirmed in this file) | section removal against claim at checklist-claims-races.test.ts:114-162, order left to chance. Outside the 22 files, excerpt only: two deletes in checklist-edit.test.ts:512-544; no task delete against a claim was found |
| U11 5.12 cancel event while a task is taken | Missing | no cancellation case in checklist-claims-races.test.ts; events-signups-races.test.ts:84-111 is sign-up against cancellation |
| U10 R-01 removal pair | Fixed | events-removal.test.ts:147-170 (weaker than its name, see Test Coverage); stronger cases with the real commands at removal-same-moment.test.ts:232-263 and removal-races.test.ts:330-429. Outdated screen declared not applicable (events-removal.test.ts:19-23) |
| U7 R-10 swap of a picking week | Mostly covered | accepted swap against a change of the pick, 20 chance runs and three forced overlaps (swaps-races.test.ts:684-771); reassignment, reversal and approved cancellation against a change of the pick (808-884). All start from an existing pick. Outside the 22 files, excerpt only: swaps-picks.test.ts:71-81 does not assert a new pick request to the new family |
| U7 R-26 first pick against accept, reassign, cancel; both picking weeks | Partly | only an administrator's first pick against a reassignment of the indoor-cleaning week, reassignment first (weekend-picks-races.test.ts:264-313). No parent first pick against acceptance, reassignment or cancellation. The two picking weeks do race each other for one slot (87-100, 127-148, 177-206), but no case crosses the front-garden week with acceptance, reassignment or cancellation |

Also missing: the open commands of #4 against a removal, and lowering `helpers_needed` while a claim is being made.

For reference, two-at-once cases that do exist: three families for two checklist places and a double click (checklist-claims-races.test.ts:51-84), two checklist edits (164-186); to-do claim, done, edit and hand-over pairs (todo-races.test.ts:51-160); library borrow, return, watch, remove and change pairs; duty sign-up capacity (kernel-race.test.ts); animal slot take and give-up (animal-slot-races.test.ts); swap and cancellation pairs (swaps-races.test.ts:95-537); lifecycle run twice (removal-lifecycle.test.ts:476-521).

### #12 Clock-change tests — still present

- Of the 22 files, only weekend-picks-races.test.ts uses a clock change: the spring Sunday for the weekend pick boundaries (337-381). It has no autumn case.
- No clock-change case for checklist dates (U11 7.13): none in checklist-claims-races.test.ts or checklist-removal.test.ts, and an earlier text search of tests/ for the 2025-2028 change dates and DST terms found none.
- No clock-change case for animal-care time limits and reminder windows (U8 7.3): animal-slot-races.test.ts uses a running school year (line 39) and no change date; the same earlier search found none. The one nearby hit, info-links-duty-card.test.ts:46 (excerpt only), uses an autumn date for a different rule.
- Helpers to reuse, all in relative-dates.ts: `nextClockChange(season, daysAhead)` for spring and autumn (54-60), `assertClockChange`, which checks the database agrees that the day has 23 or 25 hours (88-99), `mondayBefore` and `dayAfter` (102-103), `ordinaryWeek` as the control (106-118), `runningSchoolYear`, 80 weeks so the next spring change falls inside (12, 20-33), `daysFromToday` (36-42). The weekend-pick case, which runs once with and once without a clock change, is the shape to copy.
- Other users of the helper outside the 22 files, excerpt only: swaps-for-later-units.test.ts:85-87, notifications-functions.test.ts:379-384. Fixed-date cases for both directions, excerpt only: recurring-check.test.ts:368-397, library-for-later-units.test.ts:132-156, todo-checks.test.ts:138-142.
- The project rule says speed checks must set up their own dates; fixed future dates in new tests would eventually pass into the past.

### #13 Lock-order gaps — partly fixed

- U9 R-01 fixed: `recurring_lock_holder` now locks the `rota_weeks` row (M065:10-29, lock 18-23). A two-at-once case exists (recurring-occurrences.test.ts:270; excerpt only).
- U7 R-24 present: `family_archive_core` locks the family row (M073:838), its own tasks (842) and its own places (851-862). The duty-change step later asks for other families' duties and weekend slots (M073:557-616). From the review, swap and cancellation commands take no family-row lock before duty locks; this scan did not re-read every one of them.
- U7 R-12 present: the batch set is computed before locking in `dutychanges_removal_apply` (M073:582-589) and `dutychanges_swap_expiry_check` (latest M062:329-382; set 342-350, lock 351).
- U14 R-08: recorded as reproduced, a `40P01` deadlock between the removed family's own swap answer and the family removal. The removal's lock passes in M073 are unchanged by M074-M078.
- Test reading: the "no deadlock" cases around a removal (removal-same-moment.test.ts:290-337; removal-races.test.ts:200-259 and 353-429) use the held-transaction style, so one side holds all its locks before the other starts. They cannot reach R-08, R-24 or R-12. "Two administrators at the very same time" is left to chance, five rounds (removal-same-moment.test.ts:411-435). The forced-queue technique that could reproduce these exists in swaps-races.test.ts:355-420. No test for R-24 or R-12 is in the 22 files. The expiry run against an acceptance is covered for both queue orders, with one held place (swaps-races.test.ts:470-537).
- Project bulk lock order: family row, then task rows ascending, then assignment rows ascending.

### #16 Checklist helper limit and empty claim — still present

- `checklist_claims` (M067:132-147) forbids half a parent/family pair (145) and parent plus typed name (146). It has no helper-count limit and allows neither parent nor name. No later migration adds a constraint or trigger (text search of claim writes).
- The limit is enforced by `checklist_claim` (M067:2162) and `checklist_claim_typed` (2240). Lowering `helpers_needed` below the claim count is refused by the task save (about M067:1838-1852). `checklist_add_task` inserts without a count (2753-2761).
- Removal creates the "neither" state on purpose (M073:424-433). Two tests pin it: a claim on a done task keeps its row with no parent and no family (checklist-removal.test.ts:49-80, assertion 68-69), and so does a finished event's claim (81-93). A plain "parent or name required" constraint would break removal and these tests.
- The command-level limit is tested at once: three families, two places, ten rounds (checklist-claims-races.test.ts:51-67). No test in the 22 files expects the table itself to refuse an extra claim. Some tests insert claims directly (removal-support.ts:216-224; removal-lifecycle.test.ts:323-327), so a table-level rule would also apply to those fixtures.

### #18 Small leaks — partly fixed

| Sub-item | State | Evidence |
|---|---|---|
| U1 R-04 family-id existence probe | Present | `assignment_assign_core` M047:1926-1939: for a caller who is not a super admin, a missing family goes to `platform_deny_unless_super` (1928-1930) while an existing one continues. The latest wrapper (M053:333-357) runs its extra check only for admins. The review rated the exposure negligible. No test of it in the 22 files |
| U7 R-25 REQUEST_DUPLICATE reveals another family's open request | Present, and pinned by tests | latest `swap_request` M075:159-268: target only organisation-checked (221-224); duplicate answer (235-237) before the version check. The M075 header cites an owner decision of 2026-11-28 for this order. swaps-races.test.ts:231-265 requires the loser to be told of the open request, and 539-582 includes two different families proposing the same target, where the loser must get `REQUEST_DUPLICATE` |
| U9 R-06 removed parent's account id on recurring rows | Present | column M064:77, written at 946 and 1215; the removal update (M073:490-497) clears parent ids but not `skipped_by_account_id`. The test that guards against forgotten columns matches only names ending in `family_id` or `parent_id`, and `done_by` (removal-lifecycle.test.ts:346-360), so account-id columns fall outside it |
| Parent removed alone keeps name on archived row | Fixed | `parent_remove` sets `Anonimizált szülő` in the same transaction (M073:759-760), asserted at removal-commands.test.ts:119-133. A removed family's names stay until the later run, on purpose (108-115). This scan found no step that renames parents removed before M073 |

### Related finding outside the 12 items: sign-in e-mail is kept after removal and deletion

Corrected in the revision: for anonymisation this is a documented, tested exception, not an oversight.

- `accounts.email` is mandatory and unique (M014:9-18). Removal and the lifecycle run only deactivate accounts (M049:300; M073:1284-1295) and clear the parent link (M049:302; M073:1313) or delete the parent row.
- lifecycle.test.ts calls it the documented exception under BR35.2 to "nothing personal remains": the completeness search leaves out `accounts` (61-62) and the test requires the deactivated account to keep its e-mail (443-452). removal-lifecycle.test.ts:300-302 excludes `accounts` for the same stated reason.
- The delete tests use families without sign-in accounts (removal-lifecycle.test.ts:379-440; lifecycle.test.ts:457-526), so no test in these files states what "permanent deletion" should do for a family that had accounts. From the code read, the accounts stay.
- A search of the migrations for statements that delete accounts or rewrite their address found none other than the e-mail change command (M049:840-844). The `auth.users` delete that was read removes only users with no account row (M047:2700-2703); the other such statements were not each re-read.
- It matters for #5, #6 and #8 and before real data. Worth the owner's confirmation that the exception also covers deletion.

## Handoff Summary

- **Intent-relevant finding**: Item verdicts, from latest definitions and the tests: still present #5, #6, #7, #8, #12, #16; partly #4, #9, #10, #11, #13, #18.
- **Intent-relevant finding**: The common cause in #4 is that the standing lock protects only the caller (M073:78-101). No test in the 22 files crosses any of the open commands with a removal. `todo_task_save` (M072:88) and `migration_load_book` (M074:391-398) show an existing pattern.
- **Intent-relevant finding**: The removal deadlock tests use a held transaction and cannot reach the #13 gaps. A fix needs the forced-queue style of swaps-races.test.ts:355-420.
- **Intent-relevant finding**: #9 as written does not match current code. The owner question should be put again on that basis.
- **Intent-relevant finding**: Part of #18 (removed-alone name), the U9 part of #13, the text part of #10 and the U10 removal-pair part of #11 are already done.
- **Intent-relevant finding**: Keeping a deactivated account's e-mail is a documented, tested exception (BR35.2). No test covers deletion of a family that had accounts.
- **Risks / follow-up**: Owner decisions still needed: #6 (reuse the address or reopen the account), #9 (restated), #10 (who may read notes, including checklist claim notes), the REQUEST_DUPLICATE disclosure in #18, and whether the account e-mail exception covers deletion.
- **Risks / follow-up**: Tests that pin behaviour a fix may change: removal-commands.test.ts:580-609 and 509-578 (#6); swaps-races.test.ts:231-265 and 539-582 (#18); checklist-removal.test.ts:49-93 (#16, empty claim); lifecycle.test.ts:443-452 (account e-mail); access.test.ts:125-139 (#9).
- **Risks / follow-up**: Tests that constrain how a fix is built: removal-lifecycle.test.ts:346-360 and 421-437 (new id columns; no id left after delete, which a marker without ids satisfies, for #5); the step list and order, and preview equal to apply; no lock for refused callers and reads; other families and co-parents must not wait; the command-order guard (U14 R-09 says it misses some violations); no function may delete places or requests (lifecycle.test.ts:546-567); removal timings under 2 seconds.
- **Risks / follow-up**: New locks interact with #13. A project rule records that an added row lock once broke lock timing tests.
- **Risks / follow-up**: Forward-only migrations: each fix goes in a new file after M078, starting from the latest function body, with `revoke all` then explicit `grant execute`, and each database rule needs the six-case test list. New test files must be added to the package.json lists.
- **Risks / follow-up**: Not verified here: any runtime behaviour, current test results, coverage, and the earlier reproductions (U14 R-07, R-08).
