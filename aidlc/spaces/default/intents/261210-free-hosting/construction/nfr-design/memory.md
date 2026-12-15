<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->
- 2026-12-10T09:14:26Z — Settled review finding R-02 (lockout bypass) by keeping the sign-in public key server-only and treating it as a secret, rather than adding a new rate-limit layer; the code already calls the password grant only from the server, so this costs no new code beyond a bundle scan and a hosted check.
- 2026-12-10T09:14:26Z — Kept the 30-day last-use time in the signed session cookie instead of a database table, avoiding a new table, rules and the fixed must-have tests; a leftover sign-in refresh token is harmless because direct calls need the server-only key.

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
- 2026-12-10T09:14:26Z — The infra scope skips Code Generation and Build and Test, yet this work needs new code (SMTP login, 30-day sign-out, notice acceptance, readiness database check, error-report route); confirm before Construction ends which remaining stage builds and tests it.
