# Performance Requirements: U4 Access, privacy and helper limit

## Context

Sources: NFR6 in `requirements.md` (existing behaviour unchanged), the functional design in `functional-spec.md` (D2, D4, W1 to W4) and `rules.md` (BR2.1, BR2.4, BR3.1, BR3.2). The app runs locally on the owner's computer; there is no hosted load. Targets are measured on the local database stack by the database tests.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.1 | The two read functions stay as fast as today | The note rule is worked out once per call (team membership and the caller's family), not once per row; every existing event and checklist timing test still passes unchanged | Existing `events-timing.test.ts` and `checklist-timing.test.ts` |
| NFR6.2 | The claim guard waits for nothing on existing paths | Every current claim writer already holds the task row when it writes, so the guard's task lock is a re-lock that never waits; the existing claim race and timing tests pass unchanged | Existing `checklist-claims-races.test.ts` and `checklist-timing.test.ts` |
| NFR6.3 | The guard's own work is small | One task-row lock and one count of that task's claims per added claim; one count per lowered limit. No new index is needed: claims are already indexed by task | Review of the migration; the timing tests above |
| NFR6.4 | Reads take no new lock | `event_get` and `checklist_get` take no lock, as today | Existing tests that pin non-blocking reads stay green |

## Resource constraints

No new table, column, index or background job.
