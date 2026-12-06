# Observability Requirements: U3 Removal results and small leaks

## Context

Sources: NFR5 and NFR6 in `requirements.md`; the functional design (`rules.md` BR1, BR5.3). The app runs locally; there is no hosted monitoring. Observability here means failures are explained by existing answers, the server log and test output.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.14 | A changed outcome uses the existing refusal path | LIFECYCLE_OUTCOME_CHANGED surfaces through the shared refusal code, so the command's envelope and the denied-action behaviour apply; no new log or audit kind, and no audit row for the refused run | Refused-case tests assert the envelope and the absent audit row |
| NFR6.15 | An unknown removal outcome is findable in the log | The existing "removal failed" log line keeps the operation, the code and the request key, so the super admin can match a report to the line; it holds no name or text | Unit test on the action's log call |
| NFR5.9 | A trial that falls back is not silent in tests | The trial's fallback (lock wait, budget, error) is covered by tests that show the plain outcome returned; the database writes no extra log for it | The fallback tests |

## Dashboards and alerts

None: no hosted site exists (team deployment rule).
