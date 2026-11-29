# Scalability Design: u15-spreadsheet-migration

Sources: `scalability-requirements.md`, `security-requirements.md`, `tech-stack-decisions.md` and `functional-spec.md`.

No scaling design applies: one community, one person, one run at a time. The size and row limits bound memory and run time. Loading stays strictly one record after another, which keeps the report order stable. If two runs ever overlap, the database's stored source keys decide: each record is stored once and the other call answers "already loaded".
