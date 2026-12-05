# Business Rules: U4 Access, privacy and helper limit

## Rules

Sources: FR8, FR9 and FR10 of `requirements.md` with answers Q5, Q6, Q10 and Q13; the U4 boundary in `unit-of-work.md`; the U4 rows of `unit-of-work-story-map.md`; answers Q1 and Q2 in `functional-design-questions.md`; the team lock order and code style (team memory). No `components.md` exists for this work.

```yaml
rules:
  # BR1 - Coordinator reach (FR8): unchanged rule, now pinned by tests
  - id: BR1.1
    statement: >
      A coordinator has coordinator reach over their group while their account is linked to an active parent in an
      active family. A separate parent role is not required.
    category: authorization
    applies_to: [database scope checks, session and page access]
    trigger: any request that checks group management rights
    logic: >
      IF the account holds an unrevoked group-admin grant for the group AND its linked parent is active AND that
      parent's family is active THEN it has coordinator reach over that group, with or without a parent grant.
    violation: not applicable (allowing rule)
    source: [FR8.1, FR8.2]

  - id: BR1.2
    statement: Coordinator reach ends as soon as the linked parent or family is not active, or no parent is linked.
    category: authorization
    applies_to: [database scope checks, session and page access]
    trigger: any request that checks group management rights
    logic: >
      IF the linked parent is archived or removed, OR the family is archived, OR the account has no linked parent
      THEN the group-admin grant gives no reach, in the database and in the pages alike, from the next request.
    violation: the existing refusal for missing rights (authorization_denied in the database, the no-access page on screen)
    source: [FR8.1, FR8.2]

  # BR2 - Who reads notes (FR9)
  - id: BR2.1
    statement: >
      An event sign-up note is returned only to a member of the writer's family, to the event's organising team,
      and to the super admin.
    category: authorization
    applies_to: [event_get, every function that returns event_signups.note]
    trigger: a read of an event's sign-ups
    logic: >
      IF the caller's family is the sign-up's family, OR the caller is in the event's organising team (may edit
      the event, or is a parent on the event's organiser list, including an organiser on an event role), OR the
      caller is the super admin THEN return the note ELSE return no note for that row.
    violation: the note is left out; the row is still returned
    source: [FR9.1]

  - id: BR2.2
    statement: Leaving a note out changes nothing else a reader sees.
    category: policy
    applies_to: [event_get, checklist_get]
    trigger: BR2.1 or BR2.4 leaves a note out
    logic: >
      IF a note is left out THEN the row keeps its names, time, own-row mark and counts, and the screen shows it
      exactly like a row without a note: nothing marks that a hidden note exists (Q1 A).
    violation: not applicable
    source: [FR9.1, FR9.3]

  - id: BR2.3
    statement: No application role can read a note other than through the functions that apply BR2.1 and BR2.4.
    category: authorization
    applies_to: [event_signups table, checklist_claims table]
    trigger: a direct table read by an application role
    logic: >
      The two tables keep row-level security on with no read policy for any application role. IF an application
      role reads either table directly THEN it gets no rows (or no right at all). No new policy, view or function
      may return the note column without BR2.1 or BR2.4.
    violation: no rows returned
    source: [FR9.2]

  - id: BR2.4
    statement: >
      A checklist claim note follows the same rule: a member of the claimant's family, the event's organising team,
      and the super admin. A typed-name claim has no family, so only the team and the super admin read its note.
    category: authorization
    applies_to: [checklist_get, every function that returns checklist_claims.note]
    trigger: a read of an event's checklist
    logic: >
      IF the claim's family is the caller's family, OR the caller is in the event's organising team, OR the caller
      is the super admin THEN return the note ELSE return no note for that claim.
    violation: the note is left out; the claim is still returned
    source: [FR9.3]

  - id: BR2.5
    statement: The two sign-up forms say who reads the note.
    category: policy
    applies_to: [event sign-up form, sign-up change form]
    trigger: the form is shown
    logic: >
      The hint reads "Például mikor érkezel, vagy miben segítenél. A megjegyzést csak a családod, az esemény
      szervezői és az adminisztrátor látja; a neved mindenki látja." (Q2 A)
    violation: not applicable
    source: [FR9.4]

  # BR3 - Helper limit held by the database (FR10)
  - id: BR3.1
    statement: The database refuses a new claim that would put a task above its helper limit, by any write path.
    category: constraint
    applies_to: [checklist_claims insert, a change of a claim's task]
    trigger: before a claim row is added or moved to another task
    logic: >
      Lock the task row first (task before claim rows, the team lock order; a caller that already holds it waits
      for nothing). IF the task's claims, counting empty claims and the new one, would exceed helpers_needed THEN
      refuse as a conflict with the existing code TASK_TAKEN and write nothing.
    violation: conflict TASK_TAKEN through the shared refusal path, so a calling function answers with its envelope
    source: [FR10.1]

  - id: BR3.2
    statement: The database refuses lowering a task's helper limit below its current claims, by any write path.
    category: constraint
    applies_to: [event_checklist_tasks update of helpers_needed]
    trigger: before a task's helpers_needed is lowered
    logic: >
      IF the new helpers_needed is below the number of the task's claims, counting empty claims, THEN refuse as
      the existing validation answer on helpers_needed (below_claims) and write nothing.
    violation: field_invalid on helpers_needed with reason below_claims
    source: [FR10.1]

  - id: BR3.3
    statement: A new claim names a parent or a typed name; an empty claim arises only from removal anonymisation.
    category: validation
    applies_to: [checklist_claims insert and update]
    trigger: before a claim row is added or changed
    logic: >
      IF a new claim has neither a parent nor a typed name THEN refuse it. An update that empties the parent,
      family and note of an existing claim (anonymisation) is allowed and is not checked against the helper limit,
      so removal keeps working even on a task that is somehow over its limit.
    violation: request_invalid through the shared refusal path
    source: [FR10.2]

  - id: BR3.4
    statement: The existing checks in the claim functions still answer first; the database guard is the backstop.
    category: policy
    applies_to: [checklist_claim, checklist_claim_typed, checklist_task_save, checklist_section_save]
    trigger: a claim or task save through a function
    logic: >
      The functions keep their current refusals and their order (ALREADY_CLAIMED, TASK_TAKEN, below_claims,
      SECTION_HAS_CLAIMS). The guard of BR3.1 to BR3.3 only fires for a write that skipped them.
    violation: unchanged answers
    source: [FR10.1, FR10.2]
```

## Rules summary

| Rule | In short | Source |
|---|---|---|
| BR1.1 | A coordinator linked to an active parent in an active family has group reach, no parent role needed | FR8.1, FR8.2 |
| BR1.2 | That reach ends when the parent or family is not active, or no parent is linked | FR8.1, FR8.2 |
| BR2.1 | Sign-up notes: writer's family, the event's organising team, super admin only | FR9.1 |
| BR2.2 | A hidden note leaves no trace; names and counts unchanged | FR9.1, FR9.3 |
| BR2.3 | No direct table read returns a note | FR9.2 |
| BR2.4 | Checklist claim notes: same rule | FR9.3 |
| BR2.5 | New hint text on both sign-up forms | FR9.4 |
| BR3.1 | The database refuses a claim above the helper limit | FR10.1 |
| BR3.2 | The database refuses lowering the limit below the claims | FR10.1 |
| BR3.3 | New claims name someone; empty claims only from anonymisation | FR10.2 |
| BR3.4 | Function refusals stay first and unchanged | FR10.1, FR10.2 |
