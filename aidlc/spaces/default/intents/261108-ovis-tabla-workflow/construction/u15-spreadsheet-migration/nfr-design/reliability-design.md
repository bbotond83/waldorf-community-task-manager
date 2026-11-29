# Reliability Design: u15-spreadsheet-migration

Sources: `reliability-requirements.md`, `tech-stack-decisions.md`, `functional-spec.md` and `contract-summary.md` (C17).

| ID | Design |
|---|---|
| NFR5.1 | Each function call is its own database transaction; the script opens no wider one. A refusal answer is reported and the next record carries on. A thrown database or connection error stops loading, with no retry. For a family, task or book load, the report then names that record's tab and rows; for a book owner lookup, the books tab and the rows of the books using that owner (BR180.13). The Runner then tries to record the run, prints the counts so far with a fixed code and exits non-zero. If the connection is gone, it says that the run record was not written. See "A lost connection" below. |
| NFR5.2 | Repeat safety is in the database: stored source keys and the existing locks. The script keeps no state of its own. Source keys come from one function in the Planner. |
| NFR5.3 | All whole-run checks finish in the Planner, and the community check in the Runner, before the Loader is created, so no write call exists yet when one fails. |
| NFR11.1 | Loaded records use the same tables and owner columns as app-made ones, so existing removal covers them. The one new case, a book owned by a parent without an account, is protected by the shared family-row lock and the recheck before insert, with database tests for parent and family removal at the same moment. |

## A lost connection (NFR5.1)

When the database connection drops, the `pg` library fails the waiting query and also raises an `error` event on the connection. An event that nothing listens for becomes an uncaught error, which the silent shell would end on before any summary. The existing connection helper adds no listener, so the script does not use it.

- The script gives `connectLocalStack` its own connect function. It creates the `pg` client, attaches the `error` listener before connecting, and returns the usual query and end interface. The guard and the shared database tooling do not change.
- The listener drops the original message and only marks the connection as lost. The failed query, or the next one, reaches the Loader, which turns it into the fixed connection code. The Runner then follows its normal stop path.
- A failure while connecting is turned into the same fixed code.
- The connection-break test uses a real local database connection and ends it from a second connection part-way through a load. It checks the printed counts, the connection code, the "run record not written" line, the non-zero exit and that only whole records remain. A fake client cannot show this.

No circuit breaker, health check or failover applies. Recovery is the manual sequence in `reliability-requirements.md`; a leftover sign-in account is removed with the command under "Starting over" in `README.md`.
