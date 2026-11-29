# Observability Requirements: u15-spreadsheet-migration

Sources: `functional-spec.md` and `rules.md` of this Unit, `requirements.md` (NFR4), `contract-summary.md` (C17) and `technology-stack.md`.

No monitoring, tracing, dashboard or alert is needed for a hand-run command.

| ID | Requirement | Pass criterion |
|---|---|---|
| NFR4.2 | The printed report gives, for families, to-do tasks and books, the counts loaded, already loaded, changed and refused, and for each problem the tab, row numbers and a fixed reason code, within the output limits of NFR1.1 (BR180.13, BR180.14). When a family, task or book load call fails, the report also gives that record's tab and row numbers; when a book owner's parent lookup fails, it gives the books tab and the rows of the books that use that owner cell. | A test compares the report for the invented workbook with the expected counts, rows and codes. A test forces a failed load call of each of the three kinds and a failed owner lookup, finds the tab and rows, and searches all output for the invented workbook's values. |
| NFR4.3 | The exit code is zero only when nothing was refused or failed and the run record was written (BR180.14, BR180.15). | Tests for a clean run, a run with one refused row and a failed run record. |

The lasting record of a run is the `migration.run` audit entry (`security-requirements.md`, NFR4.1). The script writes no log file.
