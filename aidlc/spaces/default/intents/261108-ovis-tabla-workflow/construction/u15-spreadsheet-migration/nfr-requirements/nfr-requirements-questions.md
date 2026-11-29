# U15 Spreadsheet migration: NFR questions

Already settled, so not asked again: privacy of cell values and input files (BR180.3, BR180.14), access to the load functions (BR180.16), repeat safety (BR180.12), audit (BR180.15) and test data (BR180.17). This is a hand-run, one-off command, so speed and size limits follow from the data (about 20 families, three tabs) and need no decision.

## Q1. [Architect] How the script reads the Excel file

The project has no Excel reader today. An earlier version of the app used `@e965/xlsx` 0.20.3, a republished copy of the SheetJS reader on the public package registry, and removed it with the import screen.

A. Add `@e965/xlsx` again, at an exact version, as a development-only tool that the app itself never ships; dependency scanning covers it
B. Install SheetJS from its maker's own download address instead, outside the public package registry
C. Write a small reader of our own, with no added library
X. Other (please specify)

[Answer]: A

## Q2. [Architect] The Excel reader, asked again

The reason given with Q1 option A was wrong. On 2026-11-26 the public registry's advisory service listed two high-severity flaws for version 0.18.5 under the name `xlsx` and none under `@e965/xlsx`, so dependency scanning does not watch the republished copy. It listed none for 0.20.3 under either name.

A. Install SheetJS from its maker's own download address, under the name `xlsx`
B. Keep `@e965/xlsx` and add an automatic check for flaws listed under `xlsx`
C. Write a small reader of our own, with no added library
X. Other (please specify)

[Answer]: A
