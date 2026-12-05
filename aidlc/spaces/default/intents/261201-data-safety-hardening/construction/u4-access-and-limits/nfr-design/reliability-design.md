# Reliability Design: U4 Access, privacy and helper limit

## Context

Implements NFR1.1, NFR2.1, NFR3.1, NFR4.1 and NFR6.5 to NFR6.8 (`reliability-requirements.md`), with the functional design's test table (`functional-spec.md`) and W3 to W5.

## R1 Guard behaviour on each write path (NFR6.5, NFR6.6)

| Write | Claim guard | Limit guard |
|---|---|---|
| `checklist_claim`, `checklist_claim_typed` | fires after the function's own check; never refuses first | no |
| `checklist_add_task` with a claimant (to-do pull) | fires on a task created with room; passes | no |
| Claim update that only empties parent, family and note (removal) | does not fire (task unchanged) | no |
| Task save raising or keeping the limit | no | does not refuse |
| Task save lowering the limit | no | refuses below the count (after the function's own identical check) |

The claim trigger is `before insert or update of task_id`, with an early exit when `task_id` did not change, so anonymisation never reaches the count (NFR6.5).

## R2 Lock order (NFR2.1, link to U1)

The guard locks the task row before it counts, and the claim row is written after: family (held by the calling function), then task, then claims, as U1's lock order requires. The guard takes no family standing lock (project rule against wrapper standing locks).

## R3 Seed re-run (NFR6.7)

Decision: fix the seed, not the guard. `scripts/db/seed/write.ts` inserts claims through the generic `insertRows` with an untargeted `on conflict do nothing`; a before-insert trigger runs before the conflict check, so a second seed would hit `TASK_TAKEN`. The claim insert becomes its own statement that inserts only claims whose id is not yet present:

```sql
insert into checklist_claims (id, organization_id, event_id, task_id, parent_id, family_id)
select $1, $2, $3, $4, $5, $6
where not exists (select 1 from checklist_claims where id = $1)
```

Why not a skip branch in the guard: it would put seed knowledge into a data rule and could, if written wrong, admit a new row. A test runs the seed twice on a worker database and expects success.

## R4 Forced two-at-once tests (NFR2.1)

Using the existing lock-hold helpers in `tests/database/` (the pattern U1 used):

- Two direct claim inserts for the last place: session A inserts and keeps its transaction open after the guard's count; session B starts its insert and must wait on the task lock; A commits; B is refused `TASK_TAKEN`. Run again with B first.
- A limit lower and a claim for the last place, each order forced: the second is refused (`below_claims` or `TASK_TAKEN`); claims never exceed the limit.

## R5 Test setups (NFR6.8)

Five direct claim inserts exist in `tests/database`. Code generation checks each; any that puts more claims on a task than its limit raises that task's limit in the same setup. Only setup lines change, and the summary lists them.

## R6 Checks (NFR1.1, NFR3.1, NFR4.1)

- New test files go into their `test:database:*` script and the shuffled run; every listed path is checked to exist.
- New tests build their dates from today through the shared helpers and also run under `test:database:moved-clock`.
- Database tests run on worker copies only (project rule); the full `npm run verify:local` closes the unit.

## Recovery

A refused write rolls back and changes nothing. No data repair is needed.
