# Logical Components: U4 Access, privacy and helper limit

## Context

Where the NFR patterns of this unit sit. Sources: `functional-spec.md` D1 to D4 and the NFR design files here. No component catalogue exists for this work; the code knowledge base stands in.

## Components

| Component | Kind | Change | NFR patterns |
|---|---|---|---|
| `event_get` | database read function | note rule | S1, P1 |
| `checklist_get` | database read function | note rule | S1, P1 |
| `checklist_in_team` | database helper | reused, unchanged | S1 |
| `checklist_claims_check_limit` | trigger function (new) | lock task, count, refuse | S5, S6, P2, R1, R2 |
| `checklist_tasks_check_limit` | trigger function (new) | count on lowered limit, refuse | S5, S6, P2, R1 |
| `event_signups`, `checklist_claims` | tables | unchanged (no read policy) | S2 |
| `scripts/db/seed/write.ts` | seed | claim insert skips existing ids | R3 |
| `app/_events/EventForms.tsx` | screen copy | hint text | BR2.5 |
| Page-level authorization tests | tests | coordinator cases | S7 |

## Failure domains

- A guard fault refuses claim writes for one task only; other tasks and all reads are unaffected.
- A note-rule fault in one read function affects that screen only; the tables stay closed either way, so a fault can hide a note but cannot open a new path to one.

## Shared resources

The task row lock is shared with U1's removal steps and the claim functions; the lock order in reliability-design.md, R2 keeps them compatible.
