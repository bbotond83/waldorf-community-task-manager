# Performance Design: U4 Access, privacy and helper limit

## Context

Implements NFR6.1 to NFR6.4 (`performance-requirements.md`) for the designs in `functional-spec.md` D2 and D4.

## P1 Note rule computed once per read (NFR6.1, NFR6.4)

The caller's family and the team flag are computed once at the top of each read function (security-design.md, S1); per row only a value comparison is added. No lock is taken: the reads stay plain selects. Existing `events-timing.test.ts` and `checklist-timing.test.ts` run unchanged as the budget.

## P2 Claim guard lock and count (NFR6.2, NFR6.3)

Before insert (and before an update that changes `task_id`) on `checklist_claims`:

1. Lock the task row `for update`. Every current writer already holds it (`checklist_claim` and `checklist_claim_typed` lock it; `checklist_add_task` and the spreadsheet load create it in the same transaction), so this is a re-lock that does not wait.
2. Count the task's claims through the existing task index; at most 20 rows.

Before update of `helpers_needed` on `event_checklist_tasks`, only when the new value is lower: one count, no extra lock (the update itself already holds the task row).

## P3 Budget

No new index, table, column or job. The existing claim race and timing tests are the budget and must pass unchanged.
