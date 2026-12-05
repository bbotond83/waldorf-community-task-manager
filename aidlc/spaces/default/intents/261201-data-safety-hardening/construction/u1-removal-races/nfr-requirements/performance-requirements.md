# Performance Requirements: U1 Removal races and lock order

## Context

Sources: NFR6 in `requirements.md` (existing behaviour unchanged), the functional design in `functional-spec.md` (D1, D3, D4 and the test design) and `rules.md` (BR1.4, BR4.2, BR4.3). The app runs locally on the owner's computer; there is no hosted load. Targets are measured on the local database stack by the database tests.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.1 | Existing removal timings stay as they are | Every existing removal timing test still passes (removal under 2 seconds) | Existing timing tests in `tests/database/` |
| NFR6.2 | The wider one-pass lock set of a removal stays fast | A family removal with 20 open swap and cancellation requests and both picking weeks reached completes in under 2 seconds. The 2 seconds is a hard ceiling, the same as the existing removal timing tests. Code generation first runs the same fixture against the current code and records that time in its notes as the baseline | New timing test from the functional design's test table, with dates set in its own test data |
| NFR6.3 | A command naming a family being removed waits no longer than the removal itself, and never longer than the lock wait limit | The wait ends when the removal commits or rolls back, or at the 5-second limit of NFR6.10, whichever comes first; the command then answers within the timing it has today | Forced-overlap tests for FR1 measure that the command finishes after the removal ends and gets its normal answer |
| NFR6.10 | Every wait on a standing lock or a removal's row locks has a ceiling | 5 seconds, for both a named command and a removal. Each changed function sets a transaction-local lock wait limit of 5 seconds (the database's own lock timeout setting, the same value the verification script already uses). When it runs out, the whole action rolls back, nothing has changed, and the caller gets the existing "try again" result the app already gives when a removal gives up on a lock; the same key may be sent again | Two forced tests: a session holding a family's shared standing lock open longer than 5 seconds against a removal of that family (the removal gives up after 5 seconds, nothing changed); and a removal held open against a named command (the command gives up after 5 seconds, nothing changed) |
| NFR6.4 | Nobody else waits more | Another family's click, a co-parent's click, the removal preview and the flagged-item reads take no new lock and do not wait on a removal | Existing tests (`removal-races.test.ts` 261-288, `removal-same-moment.test.ts` 495-531, `removal-reads.test.ts` 145-160) stay green |
| NFR6.5 | Lock waits in the stable-set loop are bounded | At most five choose-lock-choose rounds per step, then `VERSION_CONFLICT`; each wait inside a round is also bounded by NFR6.10 | Rule BR3.1 test: a set that never settles ends the removal with nothing changed |

## Resource constraints

No new table, index or background job. Extra cost per named command: one read of the named family ids and one shared standing lock per named family. Extra cost per removal step that uses the loop: one extra read.
