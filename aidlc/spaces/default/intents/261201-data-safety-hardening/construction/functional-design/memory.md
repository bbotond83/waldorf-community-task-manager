<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

- 2026-12-01T18:03:45Z — [unit u1-removal-races] Asked no design questions; FR1 and FR2 already state every outcome and the unit says design settles the lock approach, so the questions file records why none were asked.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->
- 2026-12-01T18:03:45Z — [unit u1-removal-races] Left the exact family-row lock mode and any swap-answer lock change to a forced reproduction in code generation (D4); the reviews recorded the deadlocks but not the waits, so fixing blind could miss the real crossing.
- 2026-12-01T18:15:10Z — [unit u1-removal-races] After review, replaced the "decide after reproduction" branches with defaults: removals take family and parent rows in the no-key-update mode, the swap answer stays unchanged, and the only owner trigger is a reproduction that needs the swap answer to take the standing lock.

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->
- 2026-12-01T18:03:45Z — [unit u1-removal-races] Chose a shared standing (advisory) lock on each named family over a family-row share lock; it is not a row lock, so existing lock timing tests are unaffected, and it also covers a parent removed alone.

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
