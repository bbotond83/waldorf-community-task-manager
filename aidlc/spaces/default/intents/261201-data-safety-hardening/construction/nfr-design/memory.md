<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

- 2026-12-01T18:33:00Z — [unit u1-removal-races] Settled the open minor review points from the code instead of asking: the to-do pull already caps a request at 50 items (so the 50-family cap changes nothing), and no function ever changes a parent's family (so the unlocked family read before the locks is safe).

- 2026-12-01T18:38:00Z — [unit u1-removal-races] Corrected an earlier wrong reading: the to-do pull's own 50-item check runs after the shared entry, so the new 50-family cap is what binds first; it now refuses without taking any lock and never truncates.

- 2026-12-05T10:45:00Z — [unit u4-access-and-limits] Asked no questions; settled the NFR review's five points from the code: a reader/writer list for the note-column check, exact refusals copied from the existing calls, version number accepted as a residual risk, notification test unchanged.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->

## Tradeoffs
- 2026-12-05T10:45:00Z — [unit u4-access-and-limits] Fixed the seed re-run in the seed (insert only missing claim ids) instead of a skip branch in the guard; keeps seed knowledge out of a data rule that could otherwise admit a row.

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
- 2026-12-05T10:58:00Z — [unit u4-access-and-limits] For code generation, from the design review: scope the note check to functions naming event_signups or checklist_claims (todo_tasks also has a note) and fail on whole-row JSON of either table; have the claim guard refuse any task_id change (claims are never moved) to keep the lock order; keep both guard functions volatile; fix the claimDirect callers and the removal-support setup, not only the five insert statements.
