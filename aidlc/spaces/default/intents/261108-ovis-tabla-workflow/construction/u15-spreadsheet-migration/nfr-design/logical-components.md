# Logical Components: u15-spreadsheet-migration

Sources: `security-requirements.md`, `performance-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`, `tech-stack-decisions.md`, `functional-spec.md` and `contract-summary.md` (C17).

One local process and the existing local database. No service, queue or cache is added. The script lives in its own folder, `scripts/spreadsheet-load/`.

| Component | Does | Touches outside |
|---|---|---|
| Entry shell | Silences output, installs error handlers, loads the Runner, sets the exit code | Process |
| Runner | Runs the steps of W1 in order; owns the connection and decides when the Loader calls | Local-stack guard |
| File gate | Path rules and size limits; reads each input once | File system (read only) |
| Workbook reader | Turns the three tabs into plain cells | `xlsx` library |
| Mapping reader | Checks the mapping file's shape | `zod` |
| Planner (pure) | Layout check, row limit, tidying, families, owners, source keys, whole-run stops | Nothing |
| Loader | Makes all calls to the five database functions (loads, owner lookup, run record), one at a time | `pg` connection |
| Reporter | Formats the closed report types | Standard output |
| Load functions | The rules inside the database | Database |
| Fixture generator (not part of a run) | Builds the invented workbook from its text source | `xlsx` library, file system |
| Test workbook helper (tests only) | Builds generated workbooks, including the timed run's | `xlsx` library |
| Folder guard test (tests only) | Checks the invented fixtures folder | `xlsx` library, file system |

```mermaid
flowchart LR
  Shell --> Runner
  Runner --> FileGate
  FileGate --> WorkbookReader
  FileGate --> MappingReader
  Runner --> Planner
  Runner --> Loader
  Loader --> LoadFunctions
  Runner --> Reporter
```

Text fallback: the entry shell starts the Runner; the Runner reads the inputs through the File gate and the two readers, plans with the Planner, loads through the Loader into the database functions, and prints through the Reporter.

## Boundaries

- The Runner receives the file system, the readers, the database client and the output writer as parameters. The coverage figure does not count database tests, so tests of the script use fakes for these seams.
- The Planner takes plain cells and the checked mapping and returns the records to load or a whole-run stop. It imports no library, so most rules are tested without a file or database.
- To-do and book owners depend on earlier results. The Runner passes the family identifiers from the family loads back into the Planner's to-do owner step.
- The book phase has a fixed order, because which rows are duplicates, and their numbers, depend on every loaded value including the owner (BR180.18): (1) the Planner collects the distinct owner cells, with their mapping entries; (2) the Loader looks up each name needed with `migration_find_parent`, and none for a typed-text entry; (3) the Runner passes all results back, and the Planner resolves the owners, then numbers the rows and refuses differing duplicates; (4) only then does the Loader load the books. If a lookup fails with a database or connection error, no book is loaded.

## Reading cells (NFR6.1 to NFR6.3)

The Workbook reader hands each cell to the Planner with its kind, stored value, shown text and, for a date, its calendar day. The Planner applies the phone leading-digit rule to number cells. A number cell is a date when its number format is a date format. The reader works out the calendar day from the stored number and the workbook's date system setting (Excel's 1900 or 1904 start date), never through the computer's local time. A number that is not one full calendar day gets no day. Invented cases cover both date systems, run in two time zones; the code plan confirms the library calls for the format and the setting. Text passes through unchanged, including accents and line breaks, until the Planner's tidying.

## Failure effects

A failure before the Loader writes nothing. A failure during loading leaves the records already stored, each whole. The only parts shared with the running app are the database functions: the changed removal-related ones (`library_owner_has_rights`, the two loads) are covered by database tests.
