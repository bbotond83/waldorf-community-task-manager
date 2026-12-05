# Scalability Requirements: U4 Access, privacy and helper limit

## Context

Sources: NFR6 in `requirements.md`; the functional design (`functional-spec.md` D2, D4; `rules.md` BR2.1, BR3.1). One small community uses the app (a few hundred parents); it runs locally today.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.9 | The note rule does not grow with the number of rows | The team and family check is computed once per read, then compared per row; cost per row stays a value comparison | Review of the migration; existing timing tests (NFR6.1 in `performance-requirements.md`) |
| NFR6.10 | The claim guard's cost is bounded by one task | At most 20 claims per task (the existing limit range); the guard counts only the target task's claims through the existing task index | Review of the migration |

## Growth

Nothing in U4 grows with the size of the community beyond what the two read functions already do. No capacity planning is needed.
