# U15 Spreadsheet migration: business rules

Inputs: `unit-of-work.md`, `unit-of-work-story-map.md`, `stories.md` (US18.1), `requirements.md` (FR18, NFR1, NFR4, A8), `components.md` and `contract-summary.md` (C17). The owner's answers are in `functional-design-questions.md`.

```yaml
rules:
  - id: BR180.1
    statement: The run loads families, then to-do tasks, then books, and nothing else.
    category: policy
    applies_to: [FamilyCandidate, TodoRow, BookRow]
    trigger: a run
    logic: IF a tab is the parent contacts, to-do (Kertfejlesztés) or library tab THEN it is read; every other tab, including the rotas and the ship-repair tab, is ignored. Families go first so that to-do owners and book owners can be matched to loaded records. Where a book is now, the borrower, the due date and the waiting list are not loaded. The to-do who and cost columns are not loaded.
    violation: Not applicable.
    source: FR18.1, AC18.1.1, Q4 of user stories
  - id: BR180.2
    statement: The layout is checked as a whole before anything is written.
    category: validation
    applies_to: [RunReport]
    trigger: a run starts
    logic: Tabs are found by name and columns by header text, not by position. IF a tab or a required header is missing, appears twice, or the workbook or mapping file cannot be read THEN the run stops, names what is missing and writes nothing. Fully empty rows are skipped silently, judged on a row's own cells before merged values are filled in. On the three read tabs, a cell merged down several rows of one column counts as filled with its value in every row it covers; the parent tab merges the child cell, and sometimes the residence cell, because both parents share it (owner-confirmed). A one-column merge that starts on or above the header row fills nothing (a merge over several columns that reaches below the header stops the run wherever it starts), so heading text is never copied into data, and the cells it covers in data rows read as empty. IF a merge below the header row spans more than one column THEN the run also stops and writes nothing.
    violation: Run stops with a non-zero exit.
    source: FR18.1, FR18.4
  - id: BR180.3
    statement: The script runs only against a local database, with exactly one community, and keeps real input files out of the repository.
    category: constraint
    applies_to: [MappingFile]
    trigger: a run starts
    logic: The script connects directly to the database with the project's existing local-stack guard (connectLocalStack in scripts/db/local-guard.ts, with its default checks), which checks the database and service addresses, the local default password and the database's own identity. It adds no weaker check of its own and calls every function over that one connection, as the service and never as a signed-in person. IF the guard refuses, or the database does not hold exactly one community, or the workbook or mapping path is inside the repository other than the invented fixtures folder THEN nothing is written.
    violation: Run stops with a non-zero exit.
    source: NFR1, team.md Deployment
  - id: BR180.4
    statement: A family's name comes from the mapping file.
    category: calculation
    applies_to: [FamilyCandidate, MappingFile]
    trigger: reading a parent row
    logic: A row override wins, otherwise the child cell (compared as in BR180.18) is looked up. A row override is tied to its content. It names the row number, the family, and the parent name and child cell expected on that row (the child cell may be expected empty). Rows with the same family name form one family. All parent rows are mapped, and every row override in the file (parent and to-do) is checked, before anything is written. IF a row override names a row that is empty or missing, or whose expected cells differ in comparison form, THEN the whole run writes nothing (mapping_row_mismatch), so a sorted, inserted or deleted row cannot move an override to another record. IF any non-empty parent row has no entry, or has an empty child cell and no row override, THEN the whole run writes nothing (no family, task or book), because the script cannot tell which family would be left incomplete. Every such row is listed. A name is never derived from a person's name. Because two different families can have child cells that read the same, the mapping file also states a parent count for each family. The count is the number of that family's parents listed in the parent tab, not the number the family has in real life, and the owner works it out from their own knowledge of who is listed, never by copying it from a run. After rows of one parent are counted once (BR180.6), IF any family built from the rows has no stated count, or its number of distinct parents differs from it, THEN the whole run writes nothing (family_parent_count_mismatch) and that family's row numbers are listed. IF a stated count names a family (compared as in BR180.18) that no row maps to THEN the whole run also writes nothing, with the same reason, and the entry's position in the count list is given, never the name. Families that share a child cell text are separated with row overrides. One limit - the count cannot catch an override that exchanges equal numbers of parents between two families. Two different families with the same surname need two different names in the file.
    violation: Run stops with a non-zero exit; each affected row is reported with reason family_not_mapped, mapping_row_mismatch or family_parent_count_mismatch. A parent count that no row maps to has no row, so it is reported by its mapping file position (BR180.14).
    source: FR18.1, AC18.1.4, A8, Q3
  - id: BR180.5
    statement: Children are the distinct names in a family's child cells.
    category: calculation
    applies_to: [FamilyCandidate]
    trigger: building a family
    logic: A cell with several names separated by a comma or "és" gives several children. Names that differ only in case or spacing count once.
    violation: Not applicable.
    source: FR18.1
  - id: BR180.6
    statement: A family loads whole or not at all.
    category: constraint
    applies_to: [FamilyCandidate]
    trigger: loading a family
    logic: Rows of one family with the same parent name and email (compared as in BR180.18) are one parent, for example one row per child. A value filled on only one of those rows is used. Values are compared exactly as they would be sent (BR180.18), so a difference in case alone counts. IF they hold two different phone, residence, occupation, hobby or support values THEN the family is refused with reason parent_rows_conflict. IF any parent has a missing or invalid value, including no valid email or an email already in use, or the family exceeds 10 parents or 20 children THEN no part of it is stored and all its row numbers are reported with the field and reason. Common phone separators are tidied first; a cell holding two numbers is invalid.
    violation: Family reported as refused; other families carry on.
    source: Q4, AC18.1.2, contract C17
  - id: BR180.7
    statement: Optional profile details are loaded and stay unshared.
    category: policy
    applies_to: [FamilyCandidate]
    trigger: migration_load_family
    logic: The family load also accepts occupation (up to 100 characters), hobby (up to 200) and how the parent supports the community (up to 500), each optional. An over-long value refuses the family. The sharing choice is never loaded, so other parents see these only after the parent ticks sharing. No invitation or email is sent. This replaces the "not loaded" part of U3's BR38.1.
    violation: Validation refusal naming the field only.
    source: Q2, FR18.1, NFR2
  - id: BR180.8
    statement: A to-do row gets its text fields from the tab.
    category: calculation
    applies_to: [TodoRow]
    trigger: reading a to-do row
    logic: The topic is the Téma cell and the Részfeladat cell joined with a dash, shortened at a word boundary to 200 characters; if one of the two is empty the other is used. The description is the full Részfeladat. Materials come from the materials column. A row with both Téma and Részfeladat empty is reported.
    violation: Row reported.
    source: FR18.1, FR14.3
  - id: BR180.9
    statement: Unrecognised status or priority text is kept, not guessed.
    category: calculation
    applies_to: [TodoRow]
    trigger: reading a to-do row
    logic: IF the status is "kész" or a listed done phrase, ignoring case and spacing, THEN done; otherwise open. Any other non-empty status text goes into the note, as does a priority that is not exactly 1, 2 or 3, which is left empty. The note holds, in order and labelled, that status text, that priority text, the progress note and the other note. A done row takes the date from the "when" column only if it is one unambiguous full date; otherwise the load date is stored. Any other "when" text is not loaded. A note over 1000 characters refuses the row; nothing is cut silently.
    violation: Row reported.
    source: Q6, FR18.1
  - id: BR180.10
    statement: Every to-do task gets exactly one owner from the mapping file.
    category: validation
    applies_to: [TodoRow, MappingFile]
    trigger: reading a to-do row
    logic: A row override wins over the topic entry. A to-do row override names the row number, the owner, and the Téma and Részfeladat cells expected on that row, and is checked as in BR180.4 before anything is written. A working group must match one active group by name. A family owner is matched by family name against this run's families, using the identifier the family load returned, whether it answered loaded, already loaded or changed. No parent name is used to find a family. The to-do load itself refuses a family that is not active, so a removed or anonymised family gets no new task, even though its load record still returns its identifier. The load takes the same shared lock on the family row, before any task row, as the signed-in command. There is no default owner. IF there is no entry or the owner is not found THEN the script still calls the to-do load, without an owner. A task loaded earlier answers "already loaded" and is not a problem; a new one is refused by the load, stores nothing, and is reported with the script's owner reason.
    violation: Row reported with reason owner_not_mapped or owner_not_found.
    source: Q5, FR14.2
  - id: BR180.11
    statement: A book owner is one matched parent, or typed text only when the mapping file says so.
    category: calculation
    applies_to: [BookRow]
    trigger: reading a book row
    logic: Every distinct owner cell must be resolved in one of two ways. Without a mapping entry, the cell is searched with the parent lookup (BR180.16) among active parents of active families, with or without an account, and must match exactly one. With a mapping entry, the entry says either the full name of a parent, searched the same way and also required to match exactly one, or keep as typed text, in which case the cell text is stored as the typed owner name, and the report counts it and lists its row. Nothing becomes typed text without that entry. IF no single parent is found THEN the row has no owner (owner_not_found), including when that parent's family was refused in this run. A row with no owner is still sent to the book load without one, so an already loaded book answers "already loaded" and a new one is refused and reported. An empty owner cell, title or authors refuses the row.
    violation: Row reported with reason owner_not_found, or the empty field.
    source: FR18.1, contract C17, Q7
  - id: BR180.12
    statement: Running again creates nothing twice and updates nothing.
    category: constraint
    applies_to: [FamilyCandidate, TodoRow, BookRow]
    trigger: a repeated run
    logic: Source keys and the family payload come from content in a fixed order (BR180.18), so sorting or inserting rows does not matter. IF the key was loaded before THEN nothing is stored; a family whose details have changed is reported as "changed, not updated", and the load still returns its identifier. A to-do or book row whose key cells were edited counts as new. A family already loaded still counts as an available owner while it is active (BR180.10). One limit - permanently deleting a family in the app also deletes its load record, so a later run would create it again with its contact details. Its rows must be removed from the sheet, and its parent count from the mapping file, or the script not run again, after such a deletion.
    violation: Not applicable.
    source: FR18.5, AC18.1.3, NFR5
  - id: BR180.13
    statement: One bad row never stops the rest.
    category: policy
    applies_to: [RunReport]
    trigger: any row or family problem
    logic: The problem is added to the report and the run carries on. IF the database or the connection fails THEN the run stops, prints the counts so far and exits non-zero; running it again is safe. IF this happens while a family, task or book load is being sent THEN the report also names that record's tab and spreadsheet row numbers, so a record that fails every time can be found. IF it happens during a book owner's parent lookup THEN the report names the books tab and the rows of the books that use that owner cell.
    violation: Not applicable.
    source: FR18.5, AC18.1.2
  - id: BR180.14
    statement: Output never holds a cell value.
    category: policy
    applies_to: [RunReport]
    trigger: any output, success or failure
    logic: Only counts, fixed tab and field names, row numbers as the spreadsheet shows them, and fixed reason codes are printed. A bad mapping entry is shown by its table's fixed name and the entry's position, counted from 1 in the order written in the mapping file and labelled as a mapping file position, with no tab or row number; this includes a parent count that no row maps to. Unexpected errors print a fixed code, never the raw error or server text. The script writes no log file. A run with any refused row exits non-zero.
    violation: Defect.
    source: FR18.4, AC18.1.2, NFR1
  - id: BR180.15
    statement: Each run that reaches loading is recorded in the audit log.
    category: policy
    applies_to: [MigrationRunAudit]
    trigger: the run ends, completely or after a database failure that still allows writing
    logic: The service-only function migration_record_run(organization id, counts text) writes one migration.run entry whose target is the community. Audit details accept only a short code, so the counts text is families:L.A.C.R_todo:L.A.R_books:L.A.R, each letter a number (L loaded, A already loaded, C changed and not updated, R refused). The function refuses any other text (request_invalid) and any caller but the service, and answers success with the entry's identifier. IF it cannot be written THEN the run says so and exits non-zero. The per-record entries of the family and to-do loads stay as they are; the book load still writes none.
    violation: Non-zero exit.
    source: NFR4
  - id: BR180.16
    statement: The load functions stay closed to signed-in users.
    category: authorization
    applies_to: [FamilyCandidate, MigrationRunAudit]
    trigger: calling the family load, the parent lookup or the run record
    logic: All are callable by the service only. The parent lookup is migration_find_parent(organization id, full name). It compares names as in BR180.18 among active parents of active families in that community. It answers success with that one parent's identifier, or success with no identifier and the code parent_not_single, and nothing else. An empty or over-200-character name or an unknown community answers request_invalid. The family load answers "changed" with the stored family identifier, only when the stored record belongs to the community given.
    violation: Denied.
    source: NFR3, contract C17
  - id: BR180.17
    statement: Automatic checks use only an invented workbook.
    category: policy
    applies_to: [MappingFile]
    trigger: any automatic test
    logic: The invented workbook and mapping file live in the invented fixtures folder, have the same tab names, headers, title rows and awkward cases as the owner-confirmed layout, and hold only invented names and contacts. The cases include an unmapped parent row (nothing written), two families with the same child cell (parent count mismatch, nothing written, then separated with row overrides), a stated count for a family that no row maps to (nothing written), a row override whose row has shifted (nothing written), an owner cell with no match and no entry (refused), an owner cell marked keep as typed text, two rows of one parent differing only in case (conflict), a new task for a removed family (refused), one parent on two rows, a to-do row far over 200 characters, identical rows, rows sharing a key but differing, a second run over a re-sorted sheet (nothing new, nothing "changed"), and a book owned by a loaded parent. No test reads a path outside the repository. The owner's trial run on the anonymised workbook happens by hand, only after the anonymiser is fixed, re-run and checked.
    violation: Defect.
    source: FR18.2, FR18.3, AC18.1.5, NFR1
  - id: BR180.18
    statement: Values, order and source keys are fixed exactly.
    category: calculation
    applies_to: [FamilyCandidate, TodoRow, BookRow]
    trigger: preparing any record
    logic: A sent value is the cell in Unicode NFC form, trimmed. The multi-line fields are hobby, how the parent supports the community, the to-do description, materials and note, and the book description; they keep their line breaks, written as a single line feed. Every other text field (family, parent and child names, phone, residence, occupation, to-do topic, title, authors, typed owner name) is single-line and turns every run of whitespace into one space; email is lowercased; phone separators (slash, dot, brackets, non-breaking space) become one space; an empty optional value is left out. The comparison form of a value is NFC, all whitespace runs (line breaks too) as one space, trimmed, lowercased with the Hungarian locale; accents are kept. In the family payload, parents are ordered by comparison form of email, then of name, and children by comparison form of name, in code point order. Where spellings of one family, parent or child name differ only in case or spacing, the first in code point order is sent. A source key is a prefix plus the SHA-256, in hex, of a JSON array of comparison forms. Family - u15:family:HASH of [family name]. To-do - u15:todo:HASH:N of [full Téma cell, full Részfeladat cell], never the shortened topic. Book - u15:book:HASH:N of [title, authors]. N is 1 for a single row. Rows sharing a key that are identical in every other loaded value, owner included, are numbered 1, 2, 3; their order cannot matter because they are interchangeable. IF rows share a key but differ in any other loaded value THEN all of them are refused (duplicate_key_rows) and the owner makes the key cells different. The format must not change after a load.
    violation: Rows reported with reason duplicate_key_rows.
    source: FR18.5, AC18.1.3, NFR5
  - id: BR180.19
    statement: A loaded parent can own a book before having an account.
    category: authorization
    applies_to: [BookRow]
    trigger: migration_load_book, and any later use of such a book
    logic: The book load accepts an active parent of an active family of the community, with or without an account. For a parent owner it first takes a shared lock on that parent's family row, then checks again that the parent and family are active, and only then inserts, so a removal running at the same time either finishes first (the load refuses) or waits and then clears the new book's owner. The signed-in add and change commands still require an account when they name an owner; a change that keeps the same owner is not re-checked. A book owner has rights only when also holding an account, so until then a super admin can record the book's return and the book page offers it. Others can borrow the book. The owner gets no book notice before having an account. Rights start by themselves when the parent accepts an invitation. This replaces the account requirement in U13's BR140.1 for the load only, and adds the account to U13's meaning of an owner with rights (BR134.1).
    violation: A removed or unknown parent is refused as before.
    source: Q7, FR18.1, NFR3
```

## Rules Summary

| Rules | What they settle |
|---|---|
| BR180.1 to BR180.3 | What is read, the layout check, safety guards |
| BR180.4 to BR180.7 | Families, children, optional profile details |
| BR180.8 to BR180.10 | To-do text, status, priority and owner |
| BR180.11 | Book owners |
| BR180.12 to BR180.15 | Repeat runs, bad rows, output, audit |
| BR180.16, BR180.17 | Access and test data |
| BR180.18 | Value tidying, payload order and source keys |
| BR180.19 | Book owners without an account |
