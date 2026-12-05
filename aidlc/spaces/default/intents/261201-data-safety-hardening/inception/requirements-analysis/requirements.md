# Requirements: Data Safety Hardening

## Intent Analysis

**Goal:** make removal, restore, deletion, spreadsheet loading and access rules safe before any real data is loaded or a hosted site exists.

**Type:** hardening of existing behaviour, across database rules, a few screens and tests. **Complexity:** complex (two people acting at once, privacy).

**Sources:** the initial request; `aidlc/spaces/default/knowledge/documents/ovis-tabla-open-issues-plan.md` (issues #4 to #13, #16, #18); the code knowledge base (`business-overview`, `architecture`, `code-structure`, and `code-quality-assessment` for file and line evidence), re-checked against commit `1e04093` by reading only, no tests run; answers Q1 to Q13 in `requirements-analysis-questions.md`.

## Functional Requirements

### FR1 Removal races (#4, Q8)

For each command below, run at the same moment as a removal, in both orders, and also afterwards: either the command is refused, or the removal cleans up what it wrote. In no case does a record newly link to a removed parent or family, and no removed parent's account gains a role. A parent removed alone gets no later clean-up, so this holds at the time of removal.

- **FR1.1** `duty_reassign` against removal of the target family.
- **FR1.2** `library_book_add` against removal of the named owner (parent or family).
- **FR1.3** `library_book_change` against removal of the named owner.
- **FR1.4** `event_role_save` against removal of the named parent.
- **FR1.5** `checklist_add_task`, reached through pulling a to-do into an event, against removal of the claimant.
- **FR1.6** Removal clean-up that first picks the affected events or books and then locks them must not miss a record created in between.
- **FR1.7** `grant_change` must not add a role to the account of a removed parent or a removed family's member.

### FR2 Lock order (#13)

Pass criterion for each: a two-connection test that reaches the overlapping point ends with no deadlock error, and each action either succeeds or is refused with a normal result.

- **FR2.1** Family removal or archive against swap and cancellation commands (review U7 R-24).
- **FR2.2** Batch actions whose set of rows to lock is computed before locking: the set must still be complete after locking (U7 R-12). A test adds a matching row between choosing and locking, and the action either handles that row too or is refused with a normal result, leaving nothing half done.
- **FR2.3** The removed family's own swap answer against the family removal (U14 R-08; recorded as reproduced by an earlier review).
- **FR2.4** All changed lock paths follow the team order: family row, then task rows ascending, then assignment rows ascending.

The recurring-duty lock gap (U9 R-01) is already fixed and needs no work.

### FR3 No re-load of a deleted family (#5, Q3)

- **FR3.1** After a family is permanently deleted, running the spreadsheet load again with the same row creates no family, parent, child or invitation, and the run result reports the row as refused or skipped.
- **FR3.2** The only thing kept about the row is a fingerprint of the family name protected by a secret key, plus technical fields that identify no one. No name, contact detail, family id or parent id.
- **FR3.3** If the secret key is missing, or does not match the key used for already saved fingerprints, the load stops before writing anything.
- **FR3.4** Every permanent deletion saves the fingerprint, however the family was created. Without a usable key (missing or not matching), the deletion is refused with a clear message and nothing changes.
- **FR3.5** The run result reports each blocked row by its spreadsheet row number and says it was blocked by an earlier deletion, so a wrongly blocked family can be added by hand.

Accepted limits of a fingerprint of the family name only (Q3): after one deletion, another family with the same name is also blocked from loading (it is added by hand); a changed spelling that survives today's name comparison form gets past the block.

This must be merged before any real data is loaded.

### FR4 Restore and sign-in (#6, Q1)

- **FR4.1** After a removed family is restored, the super admin can enter a parent's old e-mail address again and send a new invitation, and the parent can sign in with it.
- **FR4.2** The old sign-in does not come back without that invitation, and old sessions and invitations stay invalid.
- **FR4.3** An address that belongs to a different active person is still refused.
- **FR4.4** Screen texts about removal and restore describe this behaviour.
- **FR4.5** While a removed family can still be restored, using one of its addresses for any other parent record is refused (Q12). The message says to restore the family, or anonymise or delete it first.

### FR5 Erasing sign-in e-mail addresses (Q2, Q9)

- **FR5.1** When a family is anonymised or permanently deleted, its members' sign-in addresses are erased from the application's records and from the sign-in service. Where history still needs an account record, a placeholder that identifies no one replaces the address.
- **FR5.2** When a parent is removed alone, their address is erased the same way at that moment.
- **FR5.3** A family that is removed but not yet anonymised or deleted keeps, for every removed member: a way to find their account (even though removal cuts the sign-in link and clears the address on the parent record), and the sign-in address on that account. Together with what restore already brings back, this is what FR4 needs.
- **FR5.4** An erased address can be used for a new invitation.
- **FR5.5** Design lists every other place an address is stored (for example invitations, e-mail change requests, queued mail, load records) and states for each whether it is erased or why it stays.
- **FR5.6** If erasing in the sign-in service fails, the removal, anonymisation or deletion stays done, and the super admin is told.
- **FR5.7** Each unfinished erasure stays listed on the existing data protection admin page, with a retry button, until it succeeds (Q11). This covers family anonymisation, family deletion and a parent removed alone. The list stores no more than retrying needs. Retrying is safe to repeat.
- **FR5.8** While an erasure is pending, the address cannot be used for a new invitation; the message says why.
- **FR5.9** Pass criterion: running the real sequence (remove the family through the normal command, then anonymise or delete it; and separately, remove one parent) leaves no member's address in any place that FR5.5 marks as erased, including the sign-in service.

This replaces the tested exception that kept the address after anonymisation (BR35.2).

### FR6 Truthful removal messages (#7)

- **FR6.1** When the outcome of a removal is unknown, the message does not say that nothing changed; it says the outcome is unknown and how to check.
- **FR6.2** Submitting the same removal form again reuses the same request key, so a second submit returns the stored result and removes nothing twice.
- **FR6.3** The result pages do not say a family or parent was not removed only because reading the record failed.
- **FR6.4** A failed read of flagged items does not hide the success message, the sign-out warning or the group list.

### FR7 Anonymise or delete is what was shown (#8, Q4)

- **FR7.1** The lifecycle list shows the outcome the run will produce, taking the run's own clean-up steps into account.
- **FR7.2** If at run time the outcome would differ from the one shown, the run changes nothing and asks the super admin to look again.
- **FR7.3** The confirmation names the action, and the result message says whether the family was anonymised or deleted.

### FR8 Coordinator rule (#9, Q5)

- **FR8.1** The rule stays: a coordinator has coordinator reach when linked to an active parent in an active family; the separate parent role is not required.
- **FR8.2** Tests fix this rule in both the database and the pages, including refusal when the linked parent or family is not active.

### FR9 Who may read sign-up notes (#10, Q6)

- **FR9.1** An event sign-up note is returned only to the writer's own family, that event's organisers, and the super admin. Organisers are those who may edit the event, plus the parents on the app's organiser list for it, including a parent marked as organiser on an event role (Q10); that case has its own test. Others, including teachers, still see names.
- **FR9.2** The same holds for every way an application role can read the note, including direct table reads, not only the screen.
- **FR9.3** Checklist claim notes follow the same rule (Q13). The checklist screen shows them today, so some readers stop seeing them.
- **FR9.4** The Hungarian hint on the sign-up forms says who can read the note.

### FR10 Checklist helper limit (#16)

- **FR10.1** The database refuses a claim above a task's helper limit by any write path, not only the two claim functions.
- **FR10.2** A claim with neither parent nor typed name can arise only from removal anonymisation, which keeps working.

### FR11 Small leaks (#18)

- **FR11.1** For a caller without super admin rights, assigning to a family that does not exist answers the same as for a family out of reach (U1 R-04).
- **FR11.2** Removal clears the removed parent's account id from recurring-duty rows (U9 R-06).
- **FR11.3** The "there is already an open request" swap answer stays (Q7). It shows no names or reasons.

The removed-alone parent's name is already replaced at once and needs no work.

### FR12 Missing two-at-once tests (#11)

In every case below there is no deadlock, no unexpected error and no half-done change; the second action sees the first one's result.

- **FR12.1** Two helpers marking the same checklist task done: exactly one succeeds and is recorded as who did it; the other is told the task is already done.
- **FR12.2** Deleting one checklist task while it is being claimed: if the delete goes first, the claim is refused as unavailable; if the claim goes first, the delete either removes the task together with that claim or is refused as outdated, as the current delete rule says. No claim remains for a deleted task.
- **FR12.3** Cancelling an event while one of its tasks is being claimed: if the cancel goes first, the claim is refused because the event is closed; if the claim goes first, both succeed and the claim is left as today's cancel rule leaves existing claims.
- **FR12.4** A parent's first weekend pick against swap acceptance, reassignment and cancellation, including both weeks that take part in picking: only the family that holds the duty when the pick is applied can pick for it; a pick by a family that no longer holds it is refused; one weekend slot never ends up taken twice; a family that picked first and then lost the duty keeps no pick for it.
- **FR12.5** The reassignment case asserts that the new family gets a new pick request.

Before writing an FR12 or FR13 test, design states the exact expected result from the current rule. Where the code differs from the results above, or the rule is silent or unclear, the owner is asked before anything is changed.

The event removal pair case (U10 R-01) is already covered.

### FR13 Clock-change tests (#12)

- **FR13.1** Checklist task dates are tested across both the March and the October clock change: each date stays on the intended Hungarian calendar day, and a stated time of day stays at the same Hungarian clock time.
- **FR13.2** Animal-care time limits and reminder windows are tested across both clock changes: each limit and window opens and closes on the intended Hungarian calendar day and clock time, not an hour early or late, and each reminder is created once.

A defect found by FR12 or FR13 is fixed in this work, with its regression test.

## Non-Functional Requirements

- **NFR1** Every new or changed database rule has the fixed test list: allowed, refused, out of reach, outdated screen, repeated click, two at once. A case that cannot apply is recorded with its reason.
- **NFR2** Two-at-once tests for FR1, FR2 and FR12 force the situation they claim to test: either they hold one action at the real overlapping point while the other starts, or they run each order deliberately. Sending both at once and leaving the order to chance does not count. For FR2, a test in which one action finishes taking all its locks before the other starts does not count.
- **NFR3** `npm run verify:local` and the shuffled database run pass; coverage stays at least 80% for lines, branches and functions; every new test file is listed in its `test:database:*` script and the shuffled run.
- **NFR4** New tests set up their own dates relative to today or use the shared date helpers; the database tests also pass with the clock moved (`test:database:moved-clock`).
- **NFR5** Privacy and security: no change widens anyone's reach; refusals do not reveal whether a record exists, except FR11.3.
- **NFR6** Existing removal, restore, swap and load behaviour not named above is unchanged, and existing tests stay green. Tests that pin replaced behaviour (FR3, FR4, FR5) are updated in the same change.

## Constraints

- Database changes are new forward-only migration files after `20261078`, starting from each function's latest definition, with `revoke all` then explicit `grant execute`.
- No new row lock in a wrapper function only to check a family's standing (project rule). Functions that record something about the calling parent call the shared idempotency entry first.
- English identifiers, Hungarian screen texts. No new screens. The pending-erasure list and retry button (FR5.7) are an addition to the existing data protection admin page that reuses its current styles, so no Stitch design is planned; the owner checks it by screenshot. Changed screens keep existing class names and measurements.
- No real names, contact details or workbook in the repository; load tests use only the invented workbook.
- Database tests run only on worker copies unless the owner approves wiping the main data.
- Short-lived branches, one squash-merged pull request per unit-sized piece where practical.

## Assumptions

- No screen currently lets anyone write a checklist claim note, although the checklist screen shows them.
- Saving the fingerprint for hand-added families too (FR3.4) is the cautious reading of Q3: once addresses are erased, nothing else stops the load from creating a deleted family again.
- No real data exists yet, so records created by earlier behaviour (for example addresses kept for already deleted families) need no clean-up step beyond what resetting local data gives.
- The stored fingerprint of loaded personal data on an anonymised family's load record counts as personal data and is covered by FR5.5.

## Out of Scope

- #1 to #3 (done in the two earlier pieces of work), #14 and #15 (hosting work), #17 and #19 to #25 (the later polish work).
- A screen for typed-name claims or claim-note editing.
- Setting up hosting or loading real data.

## Open Questions

- For design: how the lifecycle list predicts the outcome reliably (FR7.1).
- For design: where the fingerprint secret key lives and how it is kept stable between load runs (FR3).
- For design: how the sign-in service address is erased and made safe to repeat (FR5.6).
- For design: the lock approach for FR1 and FR2 that does not break existing lock timing tests.
