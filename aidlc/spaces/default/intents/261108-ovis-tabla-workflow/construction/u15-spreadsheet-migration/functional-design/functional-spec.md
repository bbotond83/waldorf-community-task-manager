# U15 Spreadsheet migration: functional specification

Implements US18.1. Inputs: `unit-of-work.md`, `unit-of-work-story-map.md`, `stories.md`, `requirements.md`, `components.md`, `contract-summary.md` and the answers in `functional-design-questions.md`.

A one-off command the owner runs by hand: `workbook + mapping file -> local database + report`. It has no screens.

## W1. A run

1. Check the guards: the existing local-stack guard, one community, input files outside the repository or in the invented fixtures folder (BR180.3).
2. Read the workbook and mapping file and check the whole layout (BR180.2). Map every parent row to a family and check every row override against its row and every family against its stated parent count (BR180.4, BR180.10). Stop here, writing nothing, on any failure, unmapped parent row, mismatched override or mismatched parent count.
3. Build the families (BR180.5, BR180.6, BR180.18) and load each whole (BR180.7, BR180.12). Remember the family identifier from every loaded, already loaded or changed answer.
4. Build each to-do row (BR180.8, BR180.9, BR180.18), resolve its owner (BR180.10) and load it.
5. Build each book row, resolve its owner (BR180.11, BR180.19) and load it.
6. Record the run in the audit log (BR180.15).
7. Print the report (BR180.14). Exit zero only if nothing was refused or failed.

In steps 3 to 5 a bad row is reported and the next one carries on (BR180.13).

## W2. The owner's use of it

1. Confirm the layout checklist below.
2. Prepare the database: the local stack, migrated, with exactly one community and every working group the mapping file names (a super admin can add a missing group in the app). Today only the sample-data seed creates a community locally, so a trial run sits beside the invented sample families. Setting up a real community without sample data belongs to the later hosting work.
3. No sign-in account may use an address that appears in the parent tab, or that parent's whole family is refused (and the tasks it owns). Give an administrator account a separate address before the run.
4. Write the mapping file outside the repository. For each family, state how many of its parents are listed in the parent tab (not how many it has in real life). Work this out from your own knowledge of who is listed, and do not copy it from the run's report. Where two families have the same child cell, give their rows row overrides. Each row override repeats the cells expected on its row. Each book owner cell that is not exactly one parent's name gets an entry: that parent's full name, or keep as typed text. After sorting, inserting or deleting rows, update the row numbers the run reports as mismatched.
5. Run the script, fix the reported rows or mapping entries, and run again until nothing is refused. Records already loaded are left alone, so a change to a loaded record is made in the app.
6. After permanently deleting a family in the app, remove its rows from the sheet, and its parent count from the mapping file, before any later run, or do not run again (BR180.12).

## State

The script keeps no state between runs. Repeat safety rests on the source keys the database already stores (BR180.12). Each family, task and book is stored in its own all-or-nothing step, so a stopped run leaves only whole records.

## Layout checklist for the owner

From the tab review. Confirm or correct the tab names and header texts only. Send no cell values. Also say how many rows sit above the header row on each tab, and whether the two parents of a family share exactly the same child cell.

| Tab | Columns |
|---|---|
| Szülők elérhetősége | parent name, child name, phone, email, place of residence, occupation, hobby, "Amivel a közösséget támogatod" (exact texts of the first seven needed) |
| Kertfejlesztés | Téma, Státusz, Prio, Részfeladat, Eszköz / anyagszükséglet, who, when, cost, progress note, other note (exact texts of the last five needed) |
| Könyvtár | Cím, Író(k), Miről szól? (röviden), Kinek a könyve?, Kinél van?, Meddig?, Várólistára jelentkezik |

Confirmed by the owner (2026-11-27, from an emptied copy): all header texts match; the header row is row 1 on the parent tab, 3 on the to-do tab and 2 on the library tab; on the parent tab a family's two parents share a merged child cell, and sometimes a merged residence cell (BR180.2). The to-do "when" column can hold a date written as text in year.month.day form.

The invented workbook is built to the confirmed list. Only the later trial run proves that the script reads the real layout.

## Changes to earlier units

Delivered by new forward-only migrations, with `contract-summary.md` updated in the same pull request:

- `migration_load_family` accepts the three optional profile details (BR180.7) and returns the stored family identifier in its "changed" answer (BR180.16).
- `migration_find_parent`, a service-only parent lookup by full name, used for book owners only (BR180.16).
- `migration_record_run`, a service-only run record adding the audit action `migration.run` (BR180.15).
- `migration_load_book` accepts a parent owner without an account, with its own check made under a shared lock on the owner's family row; the shared owner check used by the signed-in commands is not changed (BR180.19). Its tests include a load running at the same time as a removal of the owning parent and of the owning family.
- `library_owner_has_rights` also requires an account (BR180.19).

- `migration_load_todo` accepts only an active family as owner, share-locked before any task row (BR180.10). Its tests cover a removed family, an anonymised family, a replay for a task loaded before the removal, and a load running at the same time as the removal.

Each new or changed database function gets the fixed test list; "outdated screen" has no meaning for the service-only functions and is recorded as not applicable. For the account-less owner, library tests cover: a super admin records the return; the book page offers it; the owner gets no notice; borrowing works; a signed-in command still cannot name a parent without an account; an administrator's edit keeps the owner; rights start once the account is linked; and family removal still clears the owner. The identity catalogue test and the notification use-case test are extended for the new functions.

## Assumptions

- The to-do topic combines Téma and Részfeladat, because Téma alone repeats on many rows (BR180.8).
- The ship-repair tab is not part of the to-do list and is not loaded.
- Working groups already exist in the database before a run, with the names the mapping file uses.
- How the workbook file is read (an added library or the project's own reader) is decided in the NFR stages, with dependency scanning in view.

## Derived view: entities

```mermaid
erDiagram
  MappingFile ||--o{ FamilyCandidate : names
  FamilyCandidate ||--o{ TodoRow : "may own"
  FamilyCandidate ||--o{ BookRow : "parents may own"
  RunReport ||--|| MigrationRunAudit : "counts recorded in"
```

Text fallback: the mapping file names the families; a family may own to-do rows, and its parents may own books; each run report's counts are recorded in one audit entry.

## Derived view: rules

| Area | Rules |
|---|---|
| Scope, layout, guards | BR180.1 to BR180.3 |
| Directory | BR180.4 to BR180.7 |
| To-do list | BR180.8 to BR180.10 |
| Books | BR180.11, BR180.19 |
| Repeat, errors, output, audit, access, tests | BR180.12 to BR180.18 |
