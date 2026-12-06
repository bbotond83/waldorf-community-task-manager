# Observability Design: U3 Removal results and small leaks

## Context

Sources: `observability-requirements.md` (NFR6.14, NFR6.15, NFR5.9). The app runs locally with no hosted monitoring, so observability means existing answers, the server log and test output.

## Design

| NFR | Design |
|---|---|
| NFR6.14 | `LIFECYCLE_OUTCOME_CHANGED` goes through `platform_abort` (code `U3R00`) like every other refusal. No new log kind or audit kind, and no audit row for a refused run. |
| NFR6.15 | The existing "removal failed" log call in the admin action keeps the operation, the code and the request key; a unit test checks the call and that it holds no name or text. |
| NFR5.9 | The trial's fallback (lock wait, budget, error) writes no log. Tests show the plain outcome is returned. Because a silently failing trial would look like a working list, a test also checks a trial that succeeds changes the shown outcome where the plain check differs, so a trial that never works fails a test. |

## Correlation and dashboards

The request key is the only correlation id. No dashboard, metric or alert is added (no hosted site).
