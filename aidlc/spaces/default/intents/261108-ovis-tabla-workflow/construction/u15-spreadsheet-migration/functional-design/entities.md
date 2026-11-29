# U15 Spreadsheet migration: entity model

Inputs: `unit-of-work.md` (U15), `unit-of-work-story-map.md` (US18.1), `stories.md`, `requirements.md` (FR18), `components.md` (SpreadsheetMigration) and `contract-summary.md` (C17).

The unit adds no stored record. It reads two files, calls the load functions and prints a report. The entities below exist only while the script runs, except the audit entry.

```yaml
entities:
  - name: MappingFile
    description: The owner's corrections and assignments. Holds real names, so it stays outside the repository.
    owner: SpreadsheetMigration
    change: new
    attributes:
      - { name: familyByChildCell, type: list, required: true, note: "child cell text, as written, to a family name" }
      - { name: parentCountByFamily, type: list, required: true, note: "family name to the number of that family's parents listed in the parent tab; every family built from the rows needs one, and every entry needs rows (BR180.4)" }
      - { name: familyByParentRow, type: list, required: false, note: "row number to family name, expected parent name and expected child cell; wins over familyByChildCell (BR180.4)" }
      - { name: ownerByTopic, type: list, required: true, note: "to-do topic cell to one owner: a working group name or a family name" }
      - { name: ownerByTodoRow, type: list, required: false, note: "row number to owner, expected Téma cell and expected Részfeladat cell; wins over ownerByTopic (BR180.10)" }
      - { name: doneStatusPhrases, type: list, required: false, note: "extra status texts that mean done" }
      - { name: bookOwnerByCell, type: list, required: false, note: "book owner cell to either the full name of a loaded parent or keep as typed text; needed for every cell that does not match exactly one parent (BR180.11)" }
    constraints:
      - Each owner value says which kind it is (working group or family); the two are never guessed from the text.
      - An unknown top-level key stops the run, so a mistyped key is not ignored silently.
  - name: FamilyCandidate
    description: One family built from the parent rows that map to the same family name.
    owner: SpreadsheetMigration
    change: new
    attributes:
      - { name: familyName, type: text, required: true, min: 1, max: 200 }
      - { name: parentRows, type: list, required: true, min: 1, max: 10, note: "full name, email, phone, residence, occupation (max 100), hobby (max 200), how they support (max 500), row number" }
      - { name: children, type: list, required: false, max: 20, note: "distinct names from the family's child cells" }
      - { name: sourceKey, type: text, required: true, unique: true, note: "u15:family:HASH (BR180.18)" }
  - name: TodoRow
    description: One task from the to-do tab.
    owner: SpreadsheetMigration
    change: new
    attributes:
      - { name: rowNumber, type: integer, required: true }
      - { name: topic, type: text, required: true, min: 1, max: 200 }
      - { name: description, type: text, required: false, max: 2000 }
      - { name: materials, type: text, required: false, max: 500 }
      - { name: priority, type: integer, required: false, min: 1, max: 3 }
      - { name: status, type: enum, required: true, allowed: [open, done] }
      - { name: note, type: text, required: false, max: 1000 }
      - { name: doneDate, type: date, required: false }
      - { name: owner, type: reference, required: true, note: "exactly one working group name or loaded family" }
      - { name: sourceKey, type: text, required: true, unique: true, note: "u15:todo:HASH:N (BR180.18)" }
  - name: BookRow
    description: One book from the library tab.
    owner: SpreadsheetMigration
    change: new
    attributes:
      - { name: rowNumber, type: integer, required: true }
      - { name: title, type: text, required: true, min: 1, max: 200 }
      - { name: authors, type: text, required: true, min: 1, max: 200 }
      - { name: description, type: text, required: false, max: 1000 }
      - { name: owner, type: reference, required: true, note: "a loaded parent, with or without an account, or, only when the mapping file says so, a typed name of 1 to 200 characters (BR180.11)" }
      - { name: sourceKey, type: text, required: true, unique: true, note: "u15:book:HASH:N (BR180.18)" }
  - name: RunReport
    description: What the run prints. Counts, tab names, row numbers, field names and reason codes only.
    owner: SpreadsheetMigration
    change: new
    attributes:
      - { name: countsPerTab, type: map, required: true, note: "read, loaded, already loaded, changed and not updated, refused; for books also typed owners" }
      - { name: problems, type: list, required: false, note: "tab, row numbers, field, reason code; or, for a bad mapping entry, the table's fixed name and the entry's position from 1 in written order, with no tab or row (BR180.14)" }
      - { name: failedLoadRows, type: list, required: false, note: "tab and row numbers of the record being sent when a load call failed, or of the books using the owner being looked up when a parent lookup failed (BR180.13)" }
    constraints:
      - Holds no cell value, no mapping value and no server message text.
  - name: MigrationRunAudit
    description: One audit log entry per run that reached the loading step.
    owner: Platform
    change: new
    attributes:
      - { name: action, type: enum, required: true, allowed: [migration.run] }
      - { name: communityId, type: reference, required: true, references: Community }
      - { name: counts, type: text, required: true, max: 500, note: "numbers only, as families:L.A.C.R_todo:L.A.R_books:L.A.R (BR180.15)" }
relationships:
  - { from: MappingFile, to: FamilyCandidate, cardinality: "1 to many", direction: names }
  - { from: FamilyCandidate, to: TodoRow, cardinality: "1 to many", direction: may own }
  - { from: FamilyCandidate, to: BookRow, cardinality: "1 to many", direction: its parents may own }
  - { from: RunReport, to: MigrationRunAudit, cardinality: "1 to 1", direction: counts recorded in }
```

## Summary

The stored records the load creates (families, parents, profiles, children, to-do tasks, books) are the existing ones from U3, U12 and U13, with no new attributes.
