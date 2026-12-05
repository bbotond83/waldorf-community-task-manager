# Observability Design: U4 Access, privacy and helper limit

## Context

Implements NFR6.11 and NFR5.8 (`observability-requirements.md`). No hosted monitoring exists; observability is the refusal envelope and test output.

## Design

- **Refusals (NFR6.11):** the guards raise through `platform_abort` with the codes in security-design.md, S6. The calling function's envelope and its existing denied-action record apply. No new log line, record kind or metric.
- **Hidden notes (NFR5.8):** reads write nothing, as today. Nothing records that a note was hidden.
- **Test evidence:** each refused-case test asserts state, code and extra fields, so a changed answer fails a named test.

## Dashboards and alerts

None: no hosted site exists (team deployment rule).
