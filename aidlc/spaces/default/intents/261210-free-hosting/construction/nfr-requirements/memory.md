<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs. Add observations at the review step, not by editing here directly.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->
- 2026-12-10T08:53:00Z — Functional Design is skipped in the infra scope and there is no Unit DAG, so the NFR context comes from requirements.md and the CodeKB only, and the documents sit directly under construction/nfr-requirements/; requirements.md already fixes most NFR targets, so only four genuine gaps (uptime check, recovery time, error visibility, log retention) were asked.

## Deviations
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->
- 2026-12-10T09:05:00Z — Picked Sentry's free plan (EU region, browser reports through a same-site tunnel route) for the error reporting the owner chose; it keeps the existing strict content security policy, while a self-made error table would add database rules and admin screens to build and test. It becomes a fifth account and a new processor in the privacy notice (FR7.4 text grows).
- 2026-12-10T09:05:00Z — Kept the inception sub-IDs (NFR2.1 to NFR4.5) as the detailed IDs and numbered new detailed requirements after them, so one ID never means two things across requirements.md and these documents; observability IDs are cross-referenced from reliability-requirements.md so later design stages trace them too.

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
