<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->
- 2026-12-06T15:35:50Z — Did not run test:database:shuffled; it includes the public schema and the project rule forbids it without the owner's approval. Re-running the whole database directory on worker_3 (3523 pass) was used instead.

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->
- 2026-12-06T15:35:50Z — Test e-mail addresses must start with worker_3. under the moved clock, and the privacy allowlist must list every test address; a date-dependent rule must be checked for which days it can apply before asking the owner (from U2 and U5).
- 2026-12-06T15:35:50Z — A cancelled-query test must use pg_cancel_backend, not statement_timeout, because a statement timeout never fires under the moved clock and the run hung for over 20 minutes (from U3).

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
- 2026-12-06T15:35:50Z — NFR group headings NFR1 to NFR6 are not mapped by any unit's code-generation traceability, so the cross-unit check reports them uncovered although every sub-id is covered.
