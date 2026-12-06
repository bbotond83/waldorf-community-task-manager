# Business Rules: U3 Removal results and small leaks

## Rules

Sources: FR6, FR7 and FR11 of `requirements.md` with NFR1 to NFR6 and the constraints; the U3 boundary and notes in `unit-of-work.md`; answer Q4 (option A) in `requirements-analysis-questions.md`; team and project memory (use-case template, shared idempotency entry, lock order, fixed database test list). No `components.md` exists for this work. Entity shapes are in `entities.md`.

```yaml
rules:
  # BR1 - An unknown outcome is not "nothing changed"
  - id: BR1.1
    statement: >
      A removal that failed for an unexpected reason (an infrastructure error, a timeout, a lost answer) says the
      outcome is unknown, and how to check: look at the family or parent record, and if it is not removed yet, try again.
      It never says that nothing changed.
    category: policy
    applies_to: [parent removal action, family removal action]
    trigger: the removal answer is a retryable or terminal failure that carries no refusal of the database
    logic: >
      IF the database answered with a refusal it chose (denied, validation, conflict, invalidated) THEN the message
      is that refusal's own words and may say that nothing changed.
      IF the answer is an unexpected failure THEN the message is "the outcome is unknown", names where to check, and
      the log keeps the operation, the code and the request key (no name, no text).
    violation: not applicable
    source: [FR6.1]

  - id: BR1.2
    statement: The words "nothing changed" are used only for refusals the database made before it changed anything.
    category: constraint
    applies_to: [REMOVAL_TEXTS, removal messages]
    trigger: a removal message is written
    logic: >
      IF a message says nothing changed THEN it is only reachable from a refusal code that stops before any change.
    violation: not applicable
    source: [FR6.1]

  # BR2 - The same form reuses its request key
  - id: BR2.1
    statement: >
      The request key of a removal form is made from the subject and its version: 'remove:<kind>:<id>:v<version>'.
      Showing the form again, or sending it twice, reuses the key.
    category: calculation
    applies_to: [family removal page, parent removal page]
    trigger: the removal confirmation page is drawn
    logic: >
      IF the page is drawn again for the same subject at the same version THEN the key is the same.
      IF the version changed (removed, restored, edited) THEN the key is new.
    violation: not applicable
    source: [FR6.2]

  - id: BR2.2
    statement: A second send with the same key returns the stored answer and removes nothing twice.
    category: constraint
    applies_to: [family_archive, parent_remove]
    trigger: a removal command repeats with a key it has seen
    logic: >
      IF the key and its content match a stored answer THEN return that answer again (replayed).
      IF the key was used with other content THEN it is refused as a reused key, nothing changes.
      The commands already do this; U3 adds the tests that the removal form's own key produces it.
    violation: refused as a reused key
    source: [FR6.2, NFR1]

  # BR3 - A failed read is not "not removed"
  - id: BR3.1
    statement: >
      A removal result page says "not removed" only when it read the record and the record is not removed. When the
      read failed it says it could not check, and offers a way to try again.
    category: policy
    applies_to: [family removal result page, parent removal result page]
    trigger: the result page is drawn
    logic: >
      IF the record read succeeded and the subject is removed THEN the removed view.
      IF the record read succeeded and the subject is not removed THEN "not removed".
      IF the record read failed THEN "could not check", with no claim either way.
    violation: not applicable
    source: [FR6.3]

  # BR4 - A failed read of flagged items hides nothing else
  - id: BR4.1
    statement: >
      The success message, the sign-out warning, the erasure warning and the group list do not depend on the read of
      the flagged items. A failed read shows only its own section as unreadable, with a way to try again.
    category: policy
    applies_to: [family removal result page, parent removal result page]
    trigger: the flagged-items read fails
    logic: >
      IF the subject is removed and the address says it was just removed THEN the success message and the warnings
      show as they would otherwise. IF the flagged-items read failed THEN its section says it could not be read.
    violation: not applicable
    source: [FR6.4]

  # BR5 - The list shows what the run will do
  - id: BR5.1
    statement: >
      The lifecycle list shows, for each removed family, the outcome a run would produce at the moment of reading,
      taking the run's own clean-up steps into account: "delete" or "anonymise", or blocked.
    category: calculation
    applies_to: [lifecycle_list]
    trigger: the data protection page is read
    logic: >
      IF the blockers are not empty THEN blocked.
      IF the plain reference check finds nothing THEN delete (the steps only remove references, never add them).
      IF the plain reference check finds something THEN trial the run's steps and the same check in a step that is
      rolled back, and show delete when nothing points at the family afterwards, otherwise anonymise.
    violation: not applicable
    source: [FR7.1, Q4]

  - id: BR5.2
    statement: >
      The trial changes nothing that lasts, writes no audit row and sends no notice, takes the locks of the real
      steps in the fixed order and never waits longer than the run does.
    category: constraint
    applies_to: [lifecycle_list]
    trigger: BR5.1 needs a trial
    logic: >
      IF the trial cannot get its locks in time THEN the list shows the plain check's outcome (anonymise) and the run's
      own guard (BR5.3) covers a difference.
      IF the trial fails for any other reason THEN the same fallback, and nothing is lost.
      The trial runs for no more than a small, fixed number of families per read, newest first; the rest show the plain
      check's outcome.
    violation: fallback as above
    source: [FR7.1, NFR1, NFR6]

  - id: BR5.3
    statement: >
      A run knows the outcome the screen showed. If the outcome it would produce now differs, it changes nothing and
      answers LIFECYCLE_OUTCOME_CHANGED with both outcomes; the screen asks the super admin to look again.
    category: validation
    applies_to: [lifecycle_run, lifecycle_run_core]
    trigger: a run with an expected outcome reaches its outcome decision
    logic: >
      IF the expected outcome is given AND the actual outcome after the steps is another THEN abort the whole run
      (the steps roll back with it), store nothing, and return the refusal with both outcomes.
      The check sits after the steps, because only then is the actual outcome known; the abort leaves no half-done
      change.
    violation: refused with LIFECYCLE_OUTCOME_CHANGED
    source: [FR7.2, Q4]

  - id: BR5.4
    statement: >
      The expected outcome is part of the repeated-click content. A call without it runs as today with no comparison.
    category: constraint
    applies_to: [lifecycle_run, application facade]
    trigger: a run is called
    logic: >
      IF the same key arrives with another expected outcome THEN refused as a reused key.
      IF no expected outcome is given THEN no comparison. The app always gives one; a test proves the facade never
      sends a run without it.
    violation: refused as a reused key
    source: [FR7.2, NFR1]

  - id: BR5.5
    statement: >
      The confirmation names the action ("delete" or "anonymise") and the result message says whether the family was
      deleted or anonymised, also on a repeated click.
    category: policy
    applies_to: [data protection page, runLifecycleAction]
    trigger: the confirmation is drawn; the run answers
    logic: >
      IF the candidate's outcome is delete THEN the confirmation and button say delete; otherwise anonymise.
      IF the run succeeded THEN the message follows the result's outcome, not a fixed sentence.
      IF the run was refused for a changed outcome THEN the message asks the super admin to reload the list and look
      again, and says nothing was changed.
    violation: not applicable
    source: [FR7.3]

  # BR6 - A missing family is not told apart for a caller without super admin rights
  - id: BR6.1
    statement: >
      For a caller who is not a super admin, assigning a duty place to a family that does not exist answers the same as
      assigning it to a family the caller cannot reach.
    category: authorization
    applies_to: [assignment_assign wrapper]
    trigger: an assign call by a caller who is not a super admin
    logic: >
      IF the caller is not a super admin AND does not reach the task's group THEN the answer is the command's denial,
      for a missing family and for an existing one alike; the standing check of the wrapper is not run first.
      IF the caller reaches the task's group THEN the standing check runs as today.
      Super admins are unchanged.
    violation: denied (authorization_denied)
    source: [FR11.1, NFR5]

  # BR7 - A removed parent's account id leaves recurring-duty rows
  - id: BR7.1
    statement: Removing a parent alone clears that parent's account id from the recurring-duty rows they skipped.
    category: constraint
    applies_to: [recurring_duties_removal_apply, parent_remove]
    trigger: a parent is removed alone
    logic: >
      IF a row was skipped by the removed parent THEN set the removed flag, clear the parent id (as today) and clear
      the account id. Done rows have no account id and are unchanged.
    violation: not applicable
    source: [FR11.2]

  - id: BR7.2
    statement: >
      Anonymising or deleting a family does the same for the rows its parents skipped, in the same transaction.
    category: constraint
    applies_to: [lifecycle_run_core]
    trigger: a family is anonymised or deleted
    logic: >
      IF a row was skipped by a parent of the family THEN clear the account id and parent id and set the removed flag,
      before the accounts are erased. The family removal step itself is unchanged (the family can still be restored).
    violation: not applicable
    source: [FR11.2, NFR6]

  - id: BR7.3
    statement: >
      A skipped row needs its time, a reason, and either an account id or the removed flag. The test that guards
      against forgotten columns also covers columns ending in account id.
    category: constraint
    applies_to: [recurring_occurrences constraint, removal tests]
    trigger: the table constraint is replaced; a person-linked column is added
    logic: >
      IF a skipped row has no account id THEN the removed flag must be true. The removed flag still excludes a parent
      id.
    violation: the write is refused by the table
    source: [FR11.2, NFR1]

  # BR8 - The open-request answer stays
  - id: BR8.1
    statement: >
      The answer "there is already an open request" stays as it is and shows no names and no reasons.
    category: policy
    applies_to: [swap_request]
    trigger: a swap request meets an open request on the same place
    logic: >
      IF the answer is REQUEST_DUPLICATE THEN its body holds the code only. U3 changes no behaviour; a test pins that
      the body has no name, reason or family id.
    violation: not applicable
    source: [FR11.3, NFR5]
```

## Rules summary

| Group | What it settles | Source |
|---|---|---|
| BR1 | Unknown outcome says so and how to check; "nothing changed" only for early refusals | FR6.1 |
| BR2 | Removal form key from subject and version; a second send returns the stored answer | FR6.2 |
| BR3 | A failed record read is "could not check", never "not removed" | FR6.3 |
| BR4 | A failed flagged-items read hides only its own section | FR6.4 |
| BR5 | List predicts by a rolled-back trial; the run refuses a changed outcome; texts name the action and the result | FR7.1 to FR7.3 |
| BR6 | A missing family answers like an out-of-reach one for non-super callers | FR11.1 |
| BR7 | A removed parent's account id leaves recurring-duty rows | FR11.2 |
| BR8 | The open-request answer stays, pinned | FR11.3 |
