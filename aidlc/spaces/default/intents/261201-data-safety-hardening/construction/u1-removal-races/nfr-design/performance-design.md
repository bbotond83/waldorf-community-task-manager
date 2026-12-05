# Performance Design: U1 Removal races and lock order

## Sources

`performance-requirements.md` (NFR6.1 to NFR6.5, NFR6.10), `tech-stack-decisions.md`, `functional-spec.md` (D1, D3, D4, test design). Also read for context: `security-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`.

## Design

### Lock wait limit (NFR6.10, NFR6.3)

- Every function changed by U1 carries a function-level setting `lock_timeout = 5s`. The setting applies only while the function runs, so callers and untouched functions keep their behaviour.
- When a wait passes 5 seconds, Postgres raises "lock not available". Inside the use-case template this is not a coded refusal, so the transaction rolls back and nothing is changed.
- At the application boundary, "lock not available" (database error `55P03`) must map to the same "try again" result the app already gives for `40001` and `40P01`. Today `isRetryable` in `src/runtime/database/client.ts` does not include `55P03`, so this is a required change: add `55P03` beside `40001` and `40P01`, with a unit test in `src/runtime/database/client.test.ts` next to the existing retryable-code tests.

### What is promised in total (NFR6.5, NFR6.10)

Only the per-wait limit is promised: no single wait lasts more than 5 seconds. A removal can wait several times (the one-pass lock, then up to five rounds in each of the events, library and duty-change steps), so the theoretical worst case is a multiple of 5 seconds. Reaching even a second wait needs another session to take and hold a matching lock for 5 seconds at each round, which no command in the app does: every command commits in well under a second. No total ceiling is added, because Postgres cannot set a whole-call time limit from inside a function once the call has started.

### Removal speed with the wider lock set (NFR6.2, NFR6.1)

- The one-pass lock reads the family's own duties and places plus the open requests in two set-based reads, then locks in two ordered statements (duties, then places). No per-row loop is added.
- Code generation first runs the 20-request fixture against the current code and records the time as the baseline; the ceiling is the existing 2 seconds. If the baseline is already above 1 second (half the ceiling), code generation stops before the fix and the owner decides whether the ceiling or the fixture changes.

### Nobody else waits (NFR6.4)

Reads, the removal preview, the flagged-item reads and commands that name no other family call the existing three-input shared entry, which is unchanged.
