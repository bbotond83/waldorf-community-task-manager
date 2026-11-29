# Performance Design: u15-spreadsheet-migration

Sources: `performance-requirements.md`, `tech-stack-decisions.md`, `functional-spec.md` and `contract-summary.md` (C17).

No cache, pool or parallel loading is needed. The script reads each input once, plans in memory, and sends one database call per record over one connection, which is a few hundred short calls at the expected size. NFR6.5 (60 seconds) is checked by timing one run over generated data of that size, built in a temporary folder so the committed fixtures stay small. The time is recorded in the Unit's test results and does not fail a check.
