# Observability Requirements: U4 Access, privacy and helper limit

## Context

Sources: NFR5 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` D2, D4; `rules.md` BR2.2, BR3.1 to BR3.3). The app runs locally; there is no hosted monitoring. Observability here means refusals are explained by existing answers and test output.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.11 | Guard refusals use the existing refusal path | A guard refusal surfaces through the shared refusal code, so the calling function's envelope and the existing denied-action audit behaviour apply; no new log or audit kind | Refused-case tests assert the envelope and code |
| NFR5.8 | Hiding a note is not logged | Reading an event or checklist writes nothing, as today; a hidden note is not recorded anywhere, so no log reveals that a note exists | Review of the migration; existing read tests |

## Dashboards and alerts

None: no hosted site exists (team deployment rule).
