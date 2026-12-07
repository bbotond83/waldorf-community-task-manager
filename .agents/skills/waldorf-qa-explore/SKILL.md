---
name: waldorf-qa-explore
description: Run authorized independent exploratory and adversarial tests of Waldorf workflows on the dedicated QA stack; reproduce defects involving authorization, privacy, state, time or concurrency.
---

# Independent Waldorf exploration

Read `verification/independent/CHARTER.md`. Run `qa:context` and `qa:status` before execution. If the dedicated environment is unavailable, report the blocker or prepare it when the request authorizes that. Never substitute the developer stack.

## Explore

- Start from an explicitly sourced oracle and a small charter. The initial proposed charters IQA-01/02/03 are in the shared charter; they are not yet executed.
- Work through the real UI/HTTP boundary with separate authenticated browser contexts. Credentials come from ignored QA actors; credentials are fixture input, never a source of expected behavior.
- Check the happy path, negative input, permissions, boundary values, outdated screens, repeat submissions and the impact on adjacent workflows. Verify persisted effects and notifications where the charter requires them, not only visible success text.
- Inspect forbidden response fields and state changes as well as hidden controls. A UI denial alone does not establish a server-side boundary.
- Design deterministic two-transaction coordination for concurrency cases. Record ordering, synchronization and timeouts. Do not use sleep-based races as proof that a race is safe.
- Existing moved-clock tooling names the developer database container. Do not run it. Time experiments need a separately reviewed QA-specific path that handles server, database, Auth and scheduled-worker clocks explicitly.

## Preserve findings

Record expected/actual behavior, raw evidence and a minimal repeatable case. Separate product defects from fixture, test and environment faults. A failed product test stays failed; no assertion softening, unreviewed skip, blanket retry or automatic product patch is allowed.

Place executable tests in `tests/independent/` using `playwright.independent.config.ts`. Use the installed Playwright planner/generator definitions with that same configuration, never the default development configuration. Store reports under the QA record. End the charter with tested/untested scope and the next highest-risk gap, without implying complete coverage.
