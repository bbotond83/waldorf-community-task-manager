# Logical Components: U3 Removal results and small leaks

## Context

No new service, table, queue or screen. This lists where each NFR pattern lives so Infrastructure Design (expected to be not applicable) and Code Generation can place it.

## Components

| Component | Layer | NFR patterns held | Failure domain |
|---|---|---|---|
| New migration after `20261083` | Database | Trial helper (volatile, sub-block rollback, budget, cap), recreated `lifecycle_list` (volatile), recreated `lifecycle_run` and `lifecycle_run_core` (expected outcome, changed-outcome refusal), assign wrapper guard, recurring-rows constraint and clearing | One transaction per call; a trial failure stays inside its sub-block |
| `app/admin/_lib/removal.ts`, `advanced-actions.ts` | Application | Stable key, unknown-outcome state, log line with code and request key | One request |
| Removal result and family pages | Screen | Three-way read (removed, not removed, could not check), each part on its own read | One page part |
| `src/data/admin-settings.ts` | Application | Name lookup without trials | One request |
| `src/data/copy.ts` | Copy | Fixed Hungarian texts, no personal data | None |
| Tests | Verification | Fixed six-case lists, forced overlaps, moved-clock, catalogue extensions, constraint test | CI only |

## Shared resources and blast radius

Shared: the family standing lock and the lock order. A trial cannot hold a lock across families, so its blast radius is one family for at most one lock wait of 3 seconds. Nothing else is shared.
