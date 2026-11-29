# Monitoring Design: u15-spreadsheet-migration

Sources: `observability-design.md`, `reliability-design.md`, `performance-design.md` and `security-design.md` of this Unit. A command the owner watches while it runs needs no monitoring platform. Contains no names or contact details.

## Metrics & KPIs

| Metric | Source | Threshold | Why it matters |
|---|---|---|---|
| Counts per record kind (families, to-do tasks, books) | Printed report; the audit record | Any refusal gives a non-zero exit | Shows what still needs fixing |
| Run-level result (after a failed family, task or book load, with that record's tab and rows; after a failed book owner lookup, the books tab and the rows using that owner) | Printed report | Failure code, or run record not written, gives a non-zero exit | A stopped run is never mistaken for a finished one |
| Run time over generated data of the expected size | `tests/database/migration-load-timing.test.ts` (`cicd-pipeline.md` Timed Run); the owner's computer time goes in the Code Generation test results | 60 seconds, not a blocking check | NFR6.5 |

## Alerts

| Alert | Condition | Severity | Routes to |
|---|---|---|---|
| None | The owner reads the report and the exit code at once | Not applicable | Not applicable |

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|---|---|---|
| None | A one-off local command has no availability target | Not applicable |

## Logs & Tracing

The report on standard output is the only output; there is no log file, trace or dashboard (NFR1.1, NFR4.2). The one lasting record of a run is the `migration.run` audit entry, with counts only (NFR4.1). The health check before a run is the local-stack guard and the one-community check; the error measure is the refusal count and the failure code. There is no escalation path: the owner is the only operator.
