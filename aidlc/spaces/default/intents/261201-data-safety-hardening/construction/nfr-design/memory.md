<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

- 2026-12-01T18:33:00Z — [unit u1-removal-races] Settled the open minor review points from the code instead of asking: the to-do pull already caps a request at 50 items (so the 50-family cap changes nothing), and no function ever changes a parent's family (so the unlocked family read before the locks is safe).

- 2026-12-01T18:38:00Z — [unit u1-removal-races] Corrected an earlier wrong reading: the to-do pull's own 50-item check runs after the shared entry, so the new 50-family cap is what binds first; it now refuses without taking any lock and never truncates.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
