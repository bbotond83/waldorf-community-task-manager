# Performance Requirements: u15-spreadsheet-migration

Sources: `functional-spec.md` and `rules.md` of this Unit, `requirements.md` (NFR9), `contract-summary.md` (C17) and `technology-stack.md`.

A hand-run, one-off command. NFR9 (list pages) does not apply: this Unit adds no page.

| ID | Requirement | Pass criterion |
|---|---|---|
| NFR6.5 | The automatic run over the invented workbook is quick enough to stay in the normal checks. A full run on data sized for 20 families, 200 to-do rows and 100 books finishes within 60 seconds on the owner's computer. | Timed once in the Unit's test results; not a blocking timing test, to avoid failures on a slow check machine. |

No throughput, latency or memory target is needed. The size limits in `security-requirements.md` (NFR1.6) bound the work.
