# Functional Specification: U4 Access, privacy and helper limit

## Scope and sources

U4 pins the coordinator rule with tests, makes sign-up and checklist claim notes private to the people who need them, and makes the database itself hold a checklist task's helper limit. It adds no screen and no table.

- Unit: U4 `u4-access-and-limits` in `unit-of-work.md` (owns FR8, FR9, FR10; boundary: read functions and policies for notes, the checklist claims table, coordinator tests; note: the helper-limit guard must allow the empty claims that removal creates).
- Requirement rows: FR8.1, FR8.2, FR9.1 to FR9.4, FR10.1 and FR10.2 in `unit-of-work-story-map.md`; text in `requirements.md`, with NFR1 to NFR6 and the constraints; answers Q5, Q6, Q10 and Q13.
- Design answers: Q1 (a hidden note leaves no trace) and Q2 (hint text) in `functional-design-questions.md`.
- No stories (`stories.md`) and no component catalogue (`components.md`) exist for this work: Domain Design did not apply. The code knowledge base stands in for the component view.
- Entity shapes are in `entities.md`; decision rules in `rules.md` (source of truth for both). This file is the source of truth for the ordered behaviour below.

## What is true today

- **Coordinators (FR8).** The database and the pages already apply the same rule: a group-admin grant counts only while the account is linked to an active parent in an active family, and no parent grant is needed. Nothing tests the "no parent grant" case or the refusal when the link is not active.
- **Notes (FR9).** The two tables have row-level security on and no read policy, so direct reads already return nothing. But the two read functions, `event_get` and `checklist_get`, return every note to every signed-in reader, teachers included. These are the only functions that return either note column (checked across all migrations up to `20261079`). The form hint says so.
- **Helper limit (FR10).** `checklist_claim` and `checklist_claim_typed` lock the task, count its claims and refuse `TASK_TAKEN`; `checklist_task_save` refuses lowering the limit below the claims; switching a section to teachers is refused while any task has a claim. The spreadsheet load inserts one claim on a task it has just created with limit 1. Nothing in the database itself stops another write path from going over.

## Design decisions

### D1 One definition of "the event's organisers" (FR9.1)

**Decision.** Use the existing organising-team check (today named for the checklist) as the single test for "may read notes": the caller may edit the event (super admin, or the group's coordinators through the group scope), or is a parent on the event's organiser list (group coordinators, super admins' parent records for a community-wide event, and parents marked organiser on an event role). A super admin always passes through the edit-rights part.

**Why.** It already matches FR9.1 and Q10 exactly, already checks active parent and family, and the checklist screen already uses it to decide who sees the organisers' section. One definition cannot drift.

**Alternatives rejected.**
- A new note-reader helper with its own list. Rejected: a second copy of the organiser list that could disagree with the first.
- Edit rights only. Rejected by Q10 (organiser parents on an event role read notes).

### D2 Filter inside the read functions; keep the tables closed (FR9.1 to FR9.3)

**Decision.** `event_get` and `checklist_get` return the note only when BR2.1 or BR2.4 allows it, and return no note otherwise. The tables keep row-level security on with no read policy, and a test proves no application role reads a row directly.

**Why.** The screens already read only through these functions, and the rule needs the event's organising team, which a table policy would have to compute per row. Keeping the tables closed means the functions are the only door, so the rule lives in one place per note kind.

**Alternatives rejected.**
- A row-level read policy that hides the note column. Rejected: policies filter rows, not columns, so the note would need a separate table or a view, a larger change with no gain.
- Hiding the note in the TypeScript layer. Rejected: the database must hold the rule (team code style, FR9.2).

### D3 What a reader without the right sees (Q1 A)

**Decision.** The row comes back with no note, exactly like a row without one. The screens already show a note only when one is present, so they need no change beyond the hint.

**Alternative rejected.** A marker such as "csak a szervezőknek" (Q1 B): the owner chose not to reveal that a note exists.

### D4 A database guard for the helper limit (FR10)

**Decision.** Two guards in the database, both raising through the shared refusal path so a calling function answers with its normal envelope:
1. Before a claim is added, or moved to another task: lock the task row (task before claim rows, the team lock order), count the task's claims including empty ones, and refuse `TASK_TAKEN` if the new one would exceed the limit. A new claim with neither parent nor typed name is refused (`request_invalid`).
2. Before a task's limit is lowered: refuse below the current claim count (`field_invalid`, `helpers_needed`, `below_claims`).

An update that only empties a claim's parent, family and note (anonymisation) touches neither guard.

**Why.** FR10.1 asks for "any write path", so the check must sit on the data, not in two functions. Every existing path already holds the task row when it writes a claim (the claim functions lock it; the load creates it in the same transaction), so the guard's lock waits for nothing and the existing lock timing tests are unaffected. The guard takes no family standing lock, so the project rule against wrapper standing locks is not touched.

**Alternatives rejected.**
- A table check constraint. Rejected: a check cannot count other rows.
- A counter column on the task kept in step with the claims. Rejected: a new column, a backfill, and a second number that could disagree with the rows.
- Checking without locking the task. Rejected: two writes outside the functions could both pass the count.

## Workflows

### W1 Reading an event (event_get)

1. Existing checks unchanged: active session, community reader, event in the caller's community.
2. Work out once: the caller's family, and whether the caller is in the event's organising team (D1) or is the super admin.
3. Build the sign-up list as today. For each sign-up, include the note only if its family is the caller's family or step 2 found team or super admin; otherwise include no note (BR2.1, BR2.2).
4. Everything else in the answer is unchanged.

### W2 Reading a checklist (checklist_get)

1. Existing checks and team calculation unchanged.
2. For each claim, include the note only if its family is the caller's family or the caller is in the team (which includes the super admin); otherwise no note. A typed-name claim has no family, so only the team sees its note (BR2.4).
3. Counts (`helpers_taken`), names, `is_own`, `can_remove` and `can` flags are unchanged (BR2.2).

### W3 Adding a claim by any path (BR3.1, BR3.3)

1. A write adds a claim row, or changes a claim's task.
2. If it is a new row with neither parent nor typed name: refuse, write nothing.
3. Lock the target task row (already held by every current caller).
4. Count the task's claims, including empty ones. If the count with the new one is above the limit: refuse `TASK_TAKEN`, write nothing.
5. Otherwise the write goes ahead.

In `checklist_claim` and `checklist_claim_typed` steps 3 and 4 never refuse, because the function already refused first (BR3.4).

### W4 Changing a task's limit by any path (BR3.2)

1. A write lowers `helpers_needed`.
2. Count the task's claims, including empty ones. If the new limit is below: refuse `below_claims`, write nothing.
3. Raising the limit, or leaving it, is never checked.

### W5 Removal anonymisation (unchanged)

The removal step empties a claim's parent, family and note and keeps the row. W3 and W4 do not fire, so removal works even on a task over its limit. The anonymised claim still counts as a taken place, as today.

### Coordinator checks (FR8)

No behaviour changes. Tests fix BR1.1 and BR1.2 in both places:
- **Database:** an account with a group-admin grant and an active linked parent in an active family, and no parent grant, passes the group scope checks for its group and not for another group; it is refused when the parent is archived, when the family is archived, and when no parent is linked.
- **Pages:** the same account reaches the coordinator pages for its group; with the link not active, the session gives no coordinator reach and the pages refuse.

## Tests (NFR1)

Each changed database rule gets the fixed list. A case that cannot apply says why.

| Rule | Allowed | Refused | Out of reach | Outdated screen | Repeated click | Two at once |
|---|---|---|---|---|---|---|
| BR1 coordinator | linked, no parent grant | parent or family archived; no link | another group | grant revoked, then the next request | read-only checks: a repeat gives the same answer | a removal of the linked parent and a coordinator command: the command's standing lock makes them take turns (covered by existing removal tests; recorded, not repeated) |
| BR2.1 sign-up note | own family (both parents), coordinator, event-role organiser parent, super admin | other family, teacher, organiser parent of another event | event of another community: `EVENT_UNAVAILABLE` as today | organiser mark removed, then the next read hides the note | a read repeated gives the same answer | a note saved while another reader reads: each read sees a consistent row; reads take no lock (recorded) |
| BR2.3 direct read | none | each application role reads each table directly: no rows | as refused | not applicable: no state | not applicable: no state | not applicable: no state |
| BR2.4 claim note | own family, team, super admin; typed claim note to team | other family, teacher; typed claim note to a non-team parent | as BR2.1 | as BR2.1 | as BR2.1 | as BR2.1 |
| BR3.1 / BR3.3 claim guard | a direct insert under the limit | a direct insert at the limit: `TASK_TAKEN`; an insert with no one: refused | a claim on a task of another community is refused by the functions as today | the limit lowered after the screen loaded: the claim is refused | the same claim key repeated: the idempotent replay as today | two direct inserts for the last place, the first held after its count while the second starts: exactly one succeeds (forced order, NFR2) |
| BR3.2 limit guard | raise, keep, lower to exactly the claim count | a direct lower below the claim count | as above | a claim added after the screen loaded: the save is refused | the same save repeated: replay as today | a lower and a claim for the last place, each order forced: never claims above the limit |
| W5 anonymisation | removal of a claimant on a full task, and on an over-limit task made by a test | none | not applicable: removal is a super admin action | not applicable | not applicable | covered by U1's removal lock tests |

The existing claim, claim race and checklist timing tests must stay green unchanged.

## Interfaces and screens

- No function signature changes. `event_get` and `checklist_get` keep their answer shape; `note` is simply empty for rows the caller may not read.
- The sign-up form and the sign-up change form get the new hint (BR2.5). No other text, class name or measurement changes, so the browser specs need only the hint text updated.
- Screenshots for the owner: the event page and the checklist as an allowed reader (own family, organiser) and as a not-allowed reader (other family, teacher).

## Links to other units

- **U1:** both touch checklist rules. Whichever of U1 and U4 merges second re-runs the other's checklist two-at-once tests; the guard's task lock follows the same order U1 uses (FR2.4).
- **U5:** its claim tests run after this limit exists.

## Derived views

### Entity relationships (derived from `entities.md`)

```mermaid
erDiagram
  Event ||--o{ EventSignup : has
  Event ||--o{ ChecklistTask : has
  Event ||--o{ EventRole : has
  ChecklistTask ||--o{ ChecklistClaim : has
  Parent ||--o{ EventSignup : writes
  Parent ||--o{ ChecklistClaim : takes
  Parent ||--o| CoordinatorGrant : "linked account holds"
```

Text fallback: an event has sign-ups, checklist tasks and roles; a task has claims; a parent writes sign-ups and takes claims; a coordinator grant sits on a parent's linked account.

### Rules summary (derived from `rules.md`)

- BR1.1 and BR1.2: the coordinator rule, unchanged and tested in database and pages.
- BR2.1 to BR2.4: notes go only to the writer's family, the organising team and the super admin, through the read functions only; a hidden note leaves no trace.
- BR2.5: the new hint text.
- BR3.1 to BR3.4: the database holds the helper limit on every write; empty claims only from anonymisation; function refusals stay first.
