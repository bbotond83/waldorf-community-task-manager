# Scalability Design: U1 Removal races and lock order

## Sources

`scalability-requirements.md` (NFR2.1 to NFR2.5), `functional-spec.md` (D1, D3, D4, test design), `tech-stack-decisions.md`. Also read for context: `performance-requirements.md`, `security-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`.

## Design

### Shared locks and the order they are taken in (NFR2.2, NFR2.3)

- Shared standing locks do not block each other while no removal is waiting. Once a removal is waiting for a family's lock, a new shared request on that family queues behind it; that is intended, because it keeps a removal from being held off indefinitely, and the queued command then sees the removal's result.
- The shared entry sorts the caller's own family and all named families by their lock key and takes them one by one in that ascending order, in one pass, before any row lock. Removals take their subject (exclusive) and their own family (shared) in the same key order (unchanged). So no two callers can take the same two standing locks in opposite orders.

### Forced overlap (NFR2.1, NFR2.5)

- Tests use the third-connection hold from `swaps-races.test.ts` (one session holds a single row so the command under test stops between two of its own locks) and the held-transaction helper from `removal-support.ts` for the "removal first" order.
- For FR2.1 and FR2.3 the test is written and run against the current code first; the deadlock and the rows each side waited on (read from the database's lock view during the hold) go into the code generation notes before the fix.

### Bounded fan-out (NFR2.4)

At most 50 named families per call (the to-do pull's existing 50-item limit); every other command names one or two.

### Capacity

No new data, index or job. The lock set of a removal grows with the subject's open requests only.
