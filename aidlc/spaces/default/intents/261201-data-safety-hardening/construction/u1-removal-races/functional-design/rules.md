# Business Rules: U1 Removal races and lock order

## Rules

Sources: FR1 and FR2 of `requirements.md`, the U1 boundary in `unit-of-work.md`, the U1 rows of `unit-of-work-story-map.md`, the team lock order and the project rule against a wrapper row lock (team and project memory). No `components.md` exists for this work.

```yaml
rules:
  # BR1 - Commands that name another family or parent wait for, or hold off, its removal
  - id: BR1.1
    statement: >
      A command that links a new record to, or gives a role to, a parent or family other than the
      caller's own takes that family's standing lock in shared mode. For a named parent it is the
      parent's family.
    category: policy
    applies_to: [duty_reassign, library_book_add, library_book_change, event_role_save, todo_pull_to_event, grant_change]
    trigger: the command passes its idempotency entry
    logic: >
      IF the command names one or more families or parents THEN take the caller's own standing lock
      (when the caller is a parent) and every named family's standing lock, all shared, in one pass in
      ascending key order, before the first row lock.
    violation: not applicable; a lock is waited for, never refused
    source: [FR1.1, FR1.2, FR1.3, FR1.4, FR1.5, FR1.7, FR2.4]

  - id: BR1.2
    statement: Once the standing locks are held, the named person's status is read again and that reading decides.
    category: constraint
    applies_to: [duty_reassign, library_book_add, library_book_change, event_role_save, todo_pull_to_event, grant_change]
    trigger: after BR1.1, before the record is written
    logic: >
      IF the named parent or family is not active, or the named parent has no account, in a read made
      after the locks are held THEN refuse with the command's existing refusal and write nothing.
      No earlier unlocked read may let the write through.
    violation: the command's existing refusal (see BR2), nothing changed
    source: [FR1.1, FR1.2, FR1.3, FR1.4, FR1.5, FR1.7]

  - id: BR1.3
    statement: A removal's exclusive standing lock is taken only after every command holding the subject's lock shared has ended.
    category: constraint
    applies_to: [parent_remove, family_archive, lifecycle_run]
    trigger: the removal takes its subject's standing lock
    logic: >
      IF a named command holds the subject family's standing lock THEN the removal waits until it
      commits or rolls back; its clean-up steps then see that command's committed record and clear or
      flag it as they do for older records. IF the removal holds the lock first THEN the command waits
      and is refused by BR1.2.
    violation: not applicable
    source: [FR1.1, FR1.2, FR1.3, FR1.4, FR1.5, FR1.6, FR1.7]

  - id: BR1.4
    statement: Commands that name no other family or parent, and every read, take no new lock.
    category: constraint
    applies_to: all other commands and reads, including removal preview and flagged-item reads
    trigger: always
    logic: IF a command names nobody outside the caller's family, or is a read, THEN its locks stay as today.
    violation: a test showing another family's click or a read waiting on a removal fails the change
    source: [FR2.4]

  - id: BR1.5
    statement: Named families are known before the idempotency entry.
    category: constraint
    applies_to: [duty_reassign, library_book_add, library_book_change, event_role_save, todo_pull_to_event, grant_change]
    trigger: start of the command
    logic: >
      The named family ids come from the command's own inputs: the target family, the owner parent's
      family, the named parent's family, the claimants' families of the to-dos being pulled, the subject
      account's parent's family and the family scope of a grant. The read is limited to the caller's
      own community: an id that matches nothing there, including a family or parent of another
      community, adds no lock and leaves the command's answer and timing exactly as for an unknown id.
      The locks are taken before authorization; a refused caller holds them only for the length of
      its own refusal and writes nothing. IF a to-do's claimant has changed after this reading THEN the to-do's existing version
      check refuses the whole pull.
    violation: the command's existing refusal for an unknown or outdated input
    source: [FR1.5, FR1.7]

  # BR2 - What each command answers
  - id: BR2.1
    statement: Reassigning a duty to a family that is not active is refused as ineligible.
    category: validation
    applies_to: [duty_reassign]
    trigger: BR1.2 reading
    logic: IF the target family is not active THEN refuse with DUTY_INELIGIBLE, reason family_inactive.
    violation: no place created, duty unchanged
    source: [FR1.1]

  - id: BR2.2
    statement: A book may be given to, or kept with, an owner only while that owner is an active parent with an account in an active family.
    category: validation
    applies_to: [library_book_add, library_book_change]
    trigger: BR1.2 reading
    logic: IF the owner is not an active parent with an account in an active family THEN refuse with the existing owner refusal.
    violation: no book written or changed
    source: [FR1.2, FR1.3]

  - id: BR2.3
    statement: An event role may name only an active parent with an account in an active family.
    category: validation
    applies_to: [event_role_save]
    trigger: BR1.2 reading
    logic: IF the named parent fails this THEN refuse with the existing person_invalid answer.
    violation: role unchanged
    source: [FR1.4]

  - id: BR2.4
    statement: Pulling to-dos into an event never creates a checklist claim for a removed claimant.
    category: validation
    applies_to: [todo_pull_to_event, checklist_add_task]
    trigger: BR1.2 reading
    logic: >
      IF a removal cleared a to-do's claim before the pull held its locks THEN the to-do's version no
      longer matches and the whole pull is refused as outdated. IF the pull holds the locks first THEN
      the claim is created and the removal's checklist step clears it.
    violation: nothing pulled
    source: [FR1.5]

  - id: BR2.5
    statement: No role is added to the account of a removed parent or of a removed family's member, nor a parent role in a removed family.
    category: authorization
    applies_to: [grant_change]
    trigger: BR1.2 reading, change = add
    logic: >
      IF the subject account is deactivated, or its parent record or that parent's family is not active,
      THEN refuse with account_not_found. IF the role is parent in a family that is not active THEN
      refuse with scope_not_found.
    violation: no grant written
    source: [FR1.7]

  - id: BR2.6
    statement: Refusals use each command's existing result codes and screen texts.
    category: policy
    applies_to: [duty_reassign, library_book_add, library_book_change, event_role_save, todo_pull_to_event, grant_change]
    trigger: any refusal from BR2.1 to BR2.5
    logic: IF a command refuses for a removed person THEN it answers as it already does for a person removed earlier.
    violation: not applicable
    source: [FR1.1, FR1.2, FR1.3, FR1.4, FR1.5, FR1.7]

  # BR3 - Removal clean-up works on the complete set
  - id: BR3.1
    statement: A removal step that chooses its rows by reading and then locks them repeats until the locked set is the current set.
    category: constraint
    applies_to: [events step, library step, duty-change step of parent_remove, family_archive and lifecycle_run]
    trigger: the step locks its chosen rows
    logic: >
      Choose the rows, lock them in ascending order, choose again. IF the two sets differ THEN lock the
      new set and repeat. After five tries without a stable set, refuse the whole removal with
      VERSION_CONFLICT and change nothing.
    violation: whole removal rolled back, VERSION_CONFLICT, the same key may be sent again
    source: [FR1.6, FR2.2]

  # BR4 - Lock order
  - id: BR4.1
    statement: Every changed path takes its locks in the team order.
    category: constraint
    applies_to: all functions changed by U1
    trigger: any lock
    logic: >
      Explicit locks are taken as: standing locks in ascending key order, then family rows, then task
      (duty) rows ascending, then assignment (place) rows ascending, then any other rows (requests,
      books, events, claims). The order governs locks a command asks for. A command that only writes
      a row pointing to a family or parent (a reference check) asks for no family or parent lock and
      is not bound by this order for them; BR4.3 makes sure such a check never waits on a removal.
    violation: a forced two-connection test ends in deadlock (40P01); the change is not done
    source: [FR2.4]

  - id: BR4.2
    statement: A removal takes, in one pass, every duty and place it will touch before its clean-up steps run.
    category: constraint
    applies_to: [parent_remove, family_archive, lifecycle_run]
    trigger: after the family row is locked
    logic: >
      The set is the family's own duties and places, plus the duties and places of every open request
      that involves the subject, including the places a weekend pick can reach. Lock all those duties
      ascending, then all those places ascending, repeating per BR3.1 until stable. The clean-up steps
      then lock only rows already held.
    violation: as BR4.1
    source: [FR2.1, FR2.3, FR2.4]

  - id: BR4.3
    statement: A removal locks its family and parent rows in the weakest mode that still stops status changes.
    category: constraint
    applies_to: [parent_remove, family_archive_core, lifecycle_run, lifecycle_run_core, recurring_duties_removal_apply, library_removal_apply]
    trigger: the family or parent row is locked
    logic: >
      The removal takes its family row, and for a parent removed alone the parent row, in the
      no-key-update mode instead of the full update mode. That mode still blocks other updates of the
      row and every shared read lock taken to check standing (such as the family share lock in the
      to-do and spreadsheet-load commands), but not the key-share lock a reference check takes. So a
      swap or cancellation command that writes a row pointing to the family, after holding duties,
      never waits on the removal's family row. The removal changes no key of these rows, so the
      weaker mode loses nothing.
    violation: as BR4.1
    source: [FR2.1, FR2.3]

  - id: BR4.4
    statement: The removed family's own swap answer keeps no standing lock and stays compatible with the removal's order.
    category: constraint
    applies_to: [swap_respond]
    trigger: always
    logic: >
      The answer locks duties ascending, then places ascending, then the request. With BR4.2 the
      removal holds all of these before its steps, and with BR4.3 the answer's reference checks do not
      wait on the removal's family row, so one waits for the other and neither holds what the other
      needs. No change to the swap answer is planned. IF the forced reproduction shows the answer
      still waiting on a row lock outside duties, places, the request and reference checks, and the
      only remedy would be to give the answer the standing lock, THEN code generation stops and the
      owner decides, because that reverses the recorded exemption.
    violation: as BR4.1
    source: [FR2.3]

  - id: BR4.5
    statement: A batch action whose row set is chosen before locking re-checks it after locking.
    category: constraint
    applies_to: [dutychanges_swap_expiry_check, duty-change step of removals]
    trigger: the batch locks its chosen rows
    logic: >
      Choose, lock, choose again; IF a matching row appeared THEN lock it too and repeat, up to five
      tries. IF still not stable THEN end with a normal conflict result, leave nothing half done, and
      let the next scheduled run (or the removal sent again with the same key) repeat it.
    violation: whole batch rolled back for that run
    source: [FR2.2]
```

## Summary

| Group | Rules | What it settles |
|---|---|---|
| BR1 Named standing lock | BR1.1 to BR1.5 | Commands naming another family or parent take its standing lock shared, read status again after it, and so cannot overlap its removal. Nothing else waits more. |
| BR2 Answers | BR2.1 to BR2.6 | Each FR1 command refuses with its existing answer when the named person was removed first. |
| BR3 Complete set | BR3.1 | Removal steps lock until the set they hold is the set that exists. |
| BR4 Lock order | BR4.1 to BR4.5 | One order for explicit locks; the removal takes all duties and places in one pass and its family and parent rows in the lighter mode, so reference checks never wait on it; the swap answer is unchanged. |
