<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->
- 2026-12-09T14:48:00Z — Marked analyzed.paths as ./ (kind full) as the brief required, though only src/identity, the auth config and the lockout migrations were read in depth; the Run Record states the real depth and shallow.paths lists the skimmed areas.
- 2026-12-09T14:48:00Z — Found the lockout already exists in the app (email-keyed) as well as in the hook (account-keyed); recorded both and their differences in architecture.md rather than only the hook.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
- 2026-12-09T14:48:00Z — Whether the owner accepts that direct calls to the sign-in service lose the per-account lockout once the hook is removed (only the service's rate limit of 30 per window remains), and how the app-side check-and-record is to be made atomic.
