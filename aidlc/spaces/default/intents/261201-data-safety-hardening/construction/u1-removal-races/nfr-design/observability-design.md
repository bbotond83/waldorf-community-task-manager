# Observability Design: U1 Removal races and lock order

## Sources

`observability-requirements.md` (NFR3.3, NFR2.5, NFR6.9), `scalability-requirements.md` (NFR2.5), `functional-spec.md` (D4, test design). Also read for context: `performance-requirements.md`, `security-requirements.md`, `reliability-requirements.md`, `tech-stack-decisions.md`.

## Design

### Test evidence (NFR3.3)

Test names follow "<command> first, then <removal>" and "<removal> first, then <command>", and the FR2 tests name the review finding they cover (U7 R-24, U7 R-12, U14 R-08). The U1 checkpoint quotes these names with their results.

### Deadlock reproduction record (NFR2.5)

During the forced hold the test reads the database's lock view and prints which rows each session holds and waits for. The code generation notes keep that output for the failing run against the current code.

### Audit and logs (NFR6.9)

No new audit event, log line or metric. Removal audit details keep their format. A lock wait past 5 seconds surfaces to the person as the existing "try again" result.

Accepted limit: a person, or anyone reading the app's output, cannot tell a lock timeout from other brief "try again" failures. To keep it distinguishable where it matters, the two lock wait limit tests assert the exact database error code (`55P03`), not just a failed call.
