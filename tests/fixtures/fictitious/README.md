# Invented spreadsheet fixtures

Every name, contact and text in this folder is invented. Never put a real name, a real contact or any part of a real
workbook here: no automatic check can recognise a real name, so a reviewer must read every change to the text files.

| File                   | What it is                                       |
| ---------------------- | ------------------------------------------------ |
| `workbook-source.json` | The readable source of the invented workbook     |
| `workbook.xlsx`        | Generated from the source; never edit it by hand |
| `mapping.json`         | The mapping file that goes with the workbook     |
| `README.md`            | This note                                        |

The folder holds exactly these four files. After changing the source, regenerate the workbook:

```bash
node --experimental-strip-types scripts/spreadsheet-load/build-fixture.ts
```

`tests/unit/spreadsheet-fixtures.test.ts` fails on any other file, on a workbook that differs from the one the source
generates, and on an e-mail address outside the reserved example domains or a phone number that is not on
`scripts/verification/privacy-allowlist.json`. Deliberately broken phone cells are built inside tests only, never here.

The workbook has the tab names, headers, rows above the header and merged cells of the owner-confirmed layout, and these
cases on purpose: two parents sharing a merged child cell and residence; one parent on two rows; two families with the
same child cell, kept apart by a row override; two rows of one parent that differ only in case; identical rows and rows
that share a key but differ; a to-do text far over 200 characters; formula-like and SQL-like text; owners with no match,
kept as typed text and from a refused family; and an extra tab a run ignores.
