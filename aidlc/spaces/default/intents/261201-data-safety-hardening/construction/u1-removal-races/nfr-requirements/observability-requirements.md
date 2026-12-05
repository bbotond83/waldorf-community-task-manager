# Observability Requirements: U1 Removal races and lock order

## Context

Sources: NFR3 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` D4 "How it is checked"; `rules.md` BR2.6). The app runs only on the owner's computer; there is no monitoring service. What must be observable is test evidence and the existing audit trail.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR3.3 | Each race and deadlock case is visible by name in the test results | Test names state the command, the removal and the order (for example "duty reassign first, then family removal") | Test results quoted at the U1 checkpoint (bolt plan evidence: "test results naming each race and deadlock case") |
| NFR2.5 | The deadlock reproduction is recorded before the fix | Defined in `scalability-requirements.md`; listed here because its evidence is the code generation notes | Code generation summary |
| NFR6.9 | Audit records are unchanged | Removal audit details (steps and counts) and command audit rows keep their format; a refusal writes what it writes today | Existing audit tests stay green |

## Logging and alerting

No new log line, metric or alert. A lock wait is not logged; a deadlock would appear as an unexpected error in the tests, which fail on it.
