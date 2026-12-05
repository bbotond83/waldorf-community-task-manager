# Functional Specification: U1 Removal races and lock order

## Scope and sources

U1 makes sure that no command links a new record, or a role, to a parent or family while that person is being removed, and that no covered path deadlocks against a removal. It does not change what removal means.

- Unit: U1 `u1-removal-races` in `unit-of-work.md` (owns FR1 and FR2; notes: team lock order, no wrapper row lock just to check standing, existing lock timing tests stay green, design settles the lock approach).
- Requirement rows: FR1.1 to FR1.7 and FR2.1 to FR2.4 in `unit-of-work-story-map.md`; text in `requirements.md`, with NFR1 to NFR6 and the constraints.
- No stories (`stories.md`) and no component catalogue (`components.md`) exist for this work: Domain Design did not apply. The code knowledge base and the brownfield scan stand in for the component view.
- Entity shapes are in `entities.md`; decision rules in `rules.md` (source of truth for both). This file is the source of truth for the ordered behaviour below.

## Why the races exist today

- The standing lock (one per family) keeps a person's own command and the removal of their family apart, but only for the caller's own family. A command that names someone else reads that person's status without any lock, then writes. A removal that commits in between leaves a new record pointing to a removed person, or a role on a removed person's account.
- Removal steps choose the events, books or requests they will clean up by reading, then lock them. A record written between the two is missed.
- A family removal locks its own duties and places first and only later, in its duty-change step, the other family's duties and places from open swap requests. A swap or cancellation command locks all its duties ascending, then its places. The two orders can cross: each holds a row the other needs (review findings U7 R-24 and U14 R-08).

## Design decisions

### D1 Lock approach for commands that name another person (FR1)

**Decision.** Extend the standing lock: a command that names a family or parent other than the caller's own takes that family's standing lock in shared mode, together with the caller's own, in one pass in ascending key order, before any row lock (BR1.1). After the locks are held it reads the named person's status again (BR1.2).

**Why.** The standing lock already exists for exactly this question ("may this command overlap a removal of that family?"), already sits before every row lock, and is not a row lock, so it does not change the row lock timings the existing tests measure. Shared locks never wait for each other: two families naming the same third family do not block each other. Only a removal (exclusive) waits, or is waited for.

**Alternatives rejected.**

- Lock the named family row `for share` and check its status (the pattern of `todo_task_save` and `migration_load_book`). Rejected: it adds a row lock to several commands, which is what the project rule warns broke lock timing tests once; and for a parent removed alone the parent row, not the family row, is what changes.
- Let the commands write freely and have the removal clean up afterwards with a second pass. Rejected: a parent removed alone gets no later clean-up (FR1 says the rule must hold at the moment of removal), and FR1.7 forbids the role from ever being added.

**Consequence.** A super admin's or coordinator's click that names a family being removed at that moment waits for the removal (under 2 seconds today) and is then refused with its usual answer. Other families' clicks and all reads are unaffected (BR1.4).

### D2 Complete clean-up set (FR1.6, FR2.2)

**Decision.** Every removal step and batch that chooses rows and then locks them repeats choose-lock-choose until the sets match, at most five times, then refuses the whole action with nothing changed (BR3.1, BR4.5). This is the loop `family_archive_core`, `coordination_lock_assignments` and `reminder_lock_family_tasks` already use.

**Why.** With D1 no named command can add a record for the subject while the removal holds its lock, so the loop is a second guard that does not depend on every future command following D1. It costs one extra read per step.

**Alternative rejected.** Locking with one statement that both chooses and locks. Rejected: the steps choose through unions across several tables, which one locking statement cannot cover without changing the step order.

### D3 One pass over duties and places in a removal (FR2.1, FR2.3)

**Decision.** Before its clean-up steps, a family or parent removal locks every duty it will touch (own duties, duties of its places, duties of every open request involving the subject, and the duties of places a weekend pick can reach) ascending, then every such place ascending, using the D2 loop (BR4.2). The duty-change step then re-locks only rows already held.

**Why.** Swap, cancellation and the swap answer all lock duties ascending, then places ascending. When the removal takes the same rows in the same order in one pass, whichever starts first wins and the other waits; neither can hold something the other needs.

**Alternative rejected.** Making the swap answer take the standing lock. Rejected: the current code records why it is left out (it locks rows a removal holds, and taking the lock would reverse the existing order of exchanges against archives), and the swap answer stores nothing about a person.

### D4 Lighter family and parent row lock in removals (FR2.1, FR2.3)

**Decision.** Removals take their family row, and for a parent removed alone the parent row, in the no-key-update mode instead of the full update mode (BR4.3). The swap answer is not changed (BR4.4).

**Why.** Today a removal locks the family row in full update mode before any duty, while swap and cancellation commands lock duties first and touch the family only through the reference check on a row they write. A reference check takes a key-share lock, which the full update mode blocks and the no-key-update mode does not. With the lighter mode the removal still stops every other change to the row and every standing check that reads it with a share lock, but no longer blocks those reference checks, so the two orders cannot cross. Together with D3 this closes FR2.1 and FR2.3 without touching the swap answer.

**Alternative rejected.** Make swap and cancellation commands lock the family row explicitly before their duties. Rejected: it adds row locks to commands that run often (the project rule warns this broke lock timing tests once) and changes the order of many functions instead of one lock mode in a few.

**How it is checked.** Code generation writes the forced two-connection tests for FR2.1 and FR2.3 first, against the current code, and confirms they deadlock (`40P01`) and on which rows. It then applies D3 and D4 and confirms the same tests pass. The one case that goes back to the owner: the reproduction shows the swap answer still waiting on a lock outside duties, places, the request and reference checks, and the only remedy is to give the swap answer the standing lock (reversing its recorded exemption).

### D5 How the shared entry takes named families (FR1)

**Decision.** A new overload of the shared idempotency entry takes, beside operation, key and fingerprint, a list of named family ids. The existing three-input form stays and behaves exactly as today (it is the new form with an empty list), so commands that name nobody else are untouched. Named ids are resolved within the caller's own community only.

### Functions changed (for code generation)

| Function (latest definition) | Change | Rules |
|---|---|---|
| `platform_idempotency_check` (M073) | new overload with named families, all standing locks in one key-ordered pass | BR1.1, BR1.5 |
| `duty_reassign` (M059) | pass the target family; status read after locks | BR1.1, BR1.2, BR2.1 |
| `library_book_add`, `library_book_change` (M058) | pass the owner's family; owner check after locks | BR1.1, BR1.2, BR2.2 |
| `event_role_save` (M056) | pass the named parent's family; check after locks | BR1.1, BR1.2, BR2.3 |
| `todo_pull_to_event` (M071), via `checklist_add_task` (M067) | pass the claimants' families | BR1.1, BR1.5, BR2.4 |
| `grant_change` (M051) | pass the subject's and the scope's family; new status checks | BR1.1, BR2.5 |
| `parent_remove`, `family_archive_core`, `lifecycle_run`, `lifecycle_run_core` (M073) | one pass over duties then places; lighter family and parent row lock | BR4.2, BR4.3 |
| `events_removal_apply`, `library_removal_apply` (M073, M058), `dutychanges_removal_apply` (M073) | choose-lock-choose loop; lighter family row lock in the library step | BR3.1, BR4.3 |
| `recurring_duties_removal_apply` (M073) | lighter family row lock | BR4.3 |
| `dutychanges_swap_expiry_check` (M062) | choose-lock-choose loop | BR4.5 |

## Workflows

### W1 A command that names another family or parent

1. Check the session and the idempotency key, as today.
2. Work out the named family ids from the inputs (BR1.5), reading only within the caller's own community: the target family (`duty_reassign`), the owner parent's family (`library_book_add`, `library_book_change`), the named parent's family (`event_role_save`), the claimants' families of the to-dos being pulled (`todo_pull_to_event`), the subject account's parent's family and the family scope (`grant_change`). An id that matches nothing there, including one of another community, adds no lock.
3. Pass the shared idempotency entry (the D5 overload) with those ids. It takes the caller's own standing lock (if the caller is a parent) and each named family's standing lock, all shared, in ascending key order, then the idempotency key lock. A replay or key conflict answers as today.
4. Authorization checks, as today.
5. Row locks in the team order (BR4.1).
6. Read the named person's status again (BR1.2). Refuse with the existing answer if not active (BR2.1 to BR2.5).
7. Write, store the result, commit. The locks end with the transaction.

```mermaid
sequenceDiagram
    participant A as Admin command naming family F
    participant L as Standing lock of F
    participant R as Removal of F
    alt the command starts first
        A->>L: take shared
        R->>L: ask exclusive (waits)
        A->>A: read F active, write record, commit
        L-->>R: granted
        R->>R: clean-up steps see and clear the new record
    else the removal starts first
        R->>L: take exclusive
        A->>L: ask shared (waits)
        R->>R: remove F, commit
        L-->>A: granted
        A->>A: read F not active, refuse, write nothing
    end
```

<!-- Text fallback: Two cases. If the command takes F's standing lock first, the removal waits, then its clean-up clears the command's new record. If the removal takes it first, the command waits, then reads that F is not active and refuses. -->

### W2 A removal (parent alone, family, or the later lifecycle run)

1. Take the subject's standing lock exclusive and the caller's own shared, in key order (unchanged).
2. Idempotency entry and the refusals that come before any row lock (unchanged).
3. Lock the family row; for a parent removed alone also the parent and account rows. Family and parent rows use the no-key-update mode (D4, BR4.3).
4. One pass over duties then places (D3, BR4.2), with the D2 loop.
5. Clean-up steps in the fixed order, unchanged in content. Steps that choose rows by reading (events, library, duty changes) use the D2 loop (BR3.1); rows already held are re-taken harmlessly.
6. Audit, store the result, commit.

### W3 Swap answer, swap or cancellation command against a removal

1. The command locks duties ascending, then places ascending, then the request row.
2. A removal of either family has, by W2 step 4, either already locked all those duties and places (the command waits, then finds the request cancelled by the removal and answers as it does for a request that is no longer open), or not yet locked the first of them (the removal waits at its first duty until the command commits, then cancels or keeps the request as today).

### W4 Batch with a computed set (swap expiry run)

1. Choose the open requests to expire and their duties and places.
2. Lock duties ascending, then places ascending; choose again; repeat until stable (D2, BR4.5).
3. Expire each request as today. A request ended by another command in the meantime is skipped, as today.

## State and lock order

There is no new lifecycle state. The lock order every changed path follows (BR4.1):

```mermaid
flowchart LR
    S["Standing locks, ascending key"] --> F["Family rows"] --> T["Duty rows, ascending"] --> P["Place rows, ascending"] --> O["Requests, books, events, claims"]
```

<!-- Text fallback: Standing locks in ascending key order, then family rows, then duty rows ascending, then place rows ascending, then other rows such as requests, books, events and claims. -->

## Entity relationships (derived from `entities.md`)

```mermaid
erDiagram
    Family ||--o{ Parent : has
    Parent |o--o| Account : "signs in with"
    Account ||--o{ RoleGrant : holds
    Family ||--o{ Place : takes
    Duty ||--o{ Place : has
    ChangeRequest }o--|| Place : moves
    ChangeRequest }o--|| Family : "between families"
    Family ||--|| FamilyStandingLock : "guarded by"
    Parent ||--o{ PersonLinkedRecord : "named in"
```

<!-- Text fallback: A family has parents; a parent may have an account; an account holds role grants. Families take places on duties. Change requests move places between families. Each family has one standing lock. Parents are named in person-linked records such as book owners, event roles and checklist claims. -->

## Rules summary (derived from `rules.md`)

| Rule | In one line |
|---|---|
| BR1.1 to BR1.5 | Naming another family or parent takes its standing lock shared, with the caller's, in key order; status is read again after; nothing else waits more. |
| BR2.1 to BR2.6 | Each FR1 command refuses with its existing answer when the named person was removed first. |
| BR3.1 | Removal steps lock until the held set is the current set, at most five tries. |
| BR4.1 to BR4.5 | One order for explicit locks; removal takes all duties and places in one pass and its family and parent rows in the lighter mode; swap answer unchanged; batches re-check. |

## Error handling and edge cases

- **Waiting.** A named command waits as long as a removal holds the lock. The session's lock timeout and the existing `40001` handling apply unchanged; a command that gives up changes nothing and the same key may be sent again.
- **Removal sent again.** Unchanged: the same key replays the stored result.
- **Unstable set after five tries.** The removal or batch is refused with `VERSION_CONFLICT`, nothing changed (BR3.1, BR4.5).
- **Caller who is a parent naming their own family.** One lock, shared, as today; no second lock.
- **Named family that does not exist or belongs to another community.** No lock; the command answers as today (NFR5: no hint that it exists).
- **Restore.** Unchanged. A family restored after a refusal can be named again; the refused command is not retried by itself.
- **Grants already present before removal.** Unchanged; removal's existing steps handle them. FR1.7 only blocks new ones.

## Test design

Every test runs on a worker copy, uses the shared date helpers (NFR4), and is listed in its `test:database:*` script and in the shuffled run (NFR3). Overlap is forced (NFR2): either one session holds the action at the real overlapping point (a third connection holds one row so the command stops between two of its own locks, the style of `swaps-races.test.ts` 355-420), or each order is run on purpose. Sending both at once and leaving the order to chance does not count.

### Expected results stated before writing the tests

| Case | Order | Expected result |
|---|---|---|
| FR1.1 `duty_reassign` to family F vs removal of F | reassign first | reassign succeeds; removal then clears the new place; F holds no place afterwards |
| | removal first | reassign refused `DUTY_INELIGIBLE` (family_inactive); duty unchanged |
| | afterwards | same refusal |
| FR1.2 `library_book_add` with owner P vs removal of P (alone) and of P's family | add first | book created; removal's library step handles it as an older book |
| | removal first / afterwards | refused with the existing owner refusal; no book |
| FR1.3 `library_book_change` to owner P, same removals | as FR1.2 | as FR1.2, book unchanged on refusal |
| FR1.4 `event_role_save` naming P vs removal of P | save first | role saved; removal's events step clears the name |
| | removal first / afterwards | refused `person_invalid`; role unchanged |
| FR1.5 `todo_pull_to_event` with claimant P vs removal of P | pull first | checklist claim created; removal's checklist step clears it |
| | removal first / afterwards | whole pull refused as outdated (to-do version changed by the removal); nothing pulled |
| FR1.6 removal steps | a matching record is written by a session held between the step's choosing and locking (test-only hold) | the record is cleaned up, or the removal is refused `VERSION_CONFLICT` with nothing changed |
| FR1.7 `grant_change` add for P's account vs removal of P or P's family | grant first | grant added; removal handles it as an existing grant |
| | removal first / afterwards | refused `account_not_found` (or `scope_not_found` for a parent role in the removed family); no grant |
| FR2.1 family removal vs swap request, swap answer, cancellation request and decision touching the family's places | each command held between its duty and place locks; and the removal held between its family row and its first duty | no `40P01`; each side succeeds or answers normally; no request left open for a removed family |
| FR2.2 removal duty-change step and swap expiry run | a matching request added between choosing and locking | handled in the same run, or refused with nothing half done |
| FR2.3 removed family's own swap answer vs the family removal | answer held between its duty and place locks; and removal held after its family row | no `40P01`; if the answer commits first the swap is applied and then the removal treats the places as its own; otherwise the answer is refused as the request is no longer open |
| FR2.4 | all of the above | every changed path takes standing, family, duties ascending, places ascending, others |
| NFR5 named id of another community | each FR1 command with a family or parent id of another community | same answer as an unknown id; no standing lock taken (checked with a removal of that family held open: the command does not wait) |
| Removal timing with the wider set | removal of a family with 20 open swap and cancellation requests and both picking weeks reached | completes in under 2 seconds on the local stack, like the existing removal timings |

### Fixed list for each changed database rule (NFR1)

| Rule | Allowed | Refused | Out of reach | Outdated screen | Repeated click | Two at once |
|---|---|---|---|---|---|---|
| BR1 named standing lock (each FR1 command) | active named person: succeeds | removed named person: existing refusal | named person of another community: existing not-found answer, no lock | old version with removed person: existing version refusal | same key twice: one write, replay | the FR1 rows above, both orders |
| BR3 complete set | stable set: removal completes | set never stable: `VERSION_CONFLICT` | not applicable: the steps are internal and run only for a subject the caller may remove | covered by the removal's existing version check | removal replay (existing test) | FR1.6 row above |
| BR4 lock order | each command alone: succeeds as today | not applicable: lock order adds no refusal | not applicable: lock order adds no reach check | existing version checks unchanged | existing replays unchanged | FR2.1 to FR2.3 rows above |

### Tests that must stay green

- Another family's clicks and a co-parent's click must not wait on a removal (`removal-races.test.ts` 261-288, `removal-same-moment.test.ts` 495-531).
- Refused removal callers take no lock (`removal-commands.test.ts` 373-403); preview and flagged-item reads take no lock (`removal-reads.test.ts` 145-160).
- Removal step list and order, preview equal to apply, removal timings under 2 seconds, and the existing lock timing tests.
- After a `40001` failure nothing has changed and the same key then succeeds (`removal-races.test.ts` 290-323).

When a database function or table changes, `tests/database/identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts` are extended in the same change (project rule).

## Constraints carried into code generation

- New forward-only migration after `20261078`, starting from each function's latest definition (for example `grant_change` in M051, `swap_respond` and the expiry check in M062, `duty_reassign` in M059, the removal functions in M073), with `revoke all` then explicit `grant execute`.
- No row lock added in a wrapper only to check standing; D1 uses the standing lock, not a row lock.
- Functions that record something about the calling parent call the shared idempotency entry first (unchanged; the entry now also takes the named families).
- English identifiers; no new screen text.

## Assumptions and open points

- The swap answer's exemption from the standing lock is kept (D3, D4). The single case that goes back to the owner is the one named under D4.
- Removals stay under 2 seconds with the wider lock set of D3; a new timing test with many open requests checks it (test design).
- Shared standing locks are taken before authorization, so a caller who is then refused can delay a removal by the length of its own refusal. This is accepted: it reveals nothing (NFR5) and writes nothing.
- U4 may later add a lock for the checklist helper limit; it must follow the BR4.1 order (bolt plan note). Whichever of U1 and U4 merges second re-runs the other's checklist two-at-once tests.
