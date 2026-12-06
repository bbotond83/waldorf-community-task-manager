<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

- 2026-12-01T18:20:00Z — [unit u1-removal-races] Read "observability" as test evidence and the unchanged audit trail, since the app runs only locally with no monitoring service; and asked no questions because NFR1 to NFR6 already carry measurable targets.

- 2026-12-05T10:15:00Z — [unit u4-access-and-limits] Asked no questions; NFR1 to NFR6 carry the targets and the owner settled the visible choices in Functional Design. Turned the design review's points (seed re-run, over-filled test setups, empty family, guard rights) into NFR5.2, NFR5.6, NFR6.6 to NFR6.8.

- 2026-12-05T11:20:00Z — [unit u2-load-and-sign-in] Asked no questions; NFR1 to NFR6 carry the targets and the owner settled Q1 to Q4 in Functional Design. Set two defaults from Q4 A myself: a 10-second limit per sign-in deletion call and retry by the super admin only, since no job runner exists locally.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->
- 2026-12-05T10:15:00Z — [unit u4-access-and-limits] Left the seed re-run fix (guard skips duplicate ids, or seed skips existing claims) to code generation, which can see the seed code.

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
- 2026-12-05T10:30:00Z — [unit u4-access-and-limits] Review points for NFR Design: NFR5.4's catalogue check must tell readers from writers of the note columns; state exact refusal status/code/reason per guard refusal; a row's version still shows that it was edited (accept or explain); prefer the seed-side fix for re-runs; say whether notification-use-cases.test.ts changes.
