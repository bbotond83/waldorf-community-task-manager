# Business Rules: U5 Missing two-at-once and clock-change tests

## Context

Each rule states the expected result a U5 test asserts, taken from the current database functions as read on 2026-12-05 (latest definitions: checklists `20261067`, weekend picks `20261053`/`20261075`, duty changes `20261059`, animal care `20261068`/`20261076`). Where the code differed from FR12 or FR13 or the rule was unclear, the owner decided (`functional-design-questions.md`, Questions 1 to 3, with the correction to Question 3). No rule changes behaviour. Every two-at-once rule is tested by forcing the overlap (NFR2): one session holds the named lock while the other starts, and each order is run on purpose. Common to every two-at-once rule: no deadlock, no database error, no half-done change, and the second action answers from the first one's result.

```yaml
rules:
  - id: BR1.1
    statement: Two helpers marking the same checklist task done at once give one done mark.
    category: constraint
    applies_to: ChecklistTask
    trigger: two mark-done calls on one task, the second starting while the first holds the event row it takes before the task row
    logic: IF one call has marked the task done THEN the other is refused with conflict TASK_DONE; the task records the first caller as who did it
    violation: second call answers conflict TASK_DONE and changes nothing
    source: FR12.1
  - id: BR2.1
    statement: A task deleted before a claim cannot be claimed.
    category: constraint
    applies_to: ChecklistTask, ChecklistClaim
    trigger: delete holds the event lock while a claim of the same task starts
    logic: IF the delete commits first THEN the claim is refused with denied CHECKLIST_TASK_UNAVAILABLE and no claim row exists
    violation: claim refused, nothing written
    source: FR12.2
  - id: BR2.2
    statement: A task with a claim is not deleted (owner answer 1, current rule kept).
    category: constraint
    applies_to: ChecklistTask, ChecklistClaim
    trigger: claim holds the event lock while a delete of the same task starts
    logic: IF the claim commits first THEN the delete is refused with conflict TASK_HAS_CLAIMS; the task and the claim stay
    violation: delete refused, nothing changed
    source: FR12.2
  - id: BR3.1
    statement: A cancelled event takes no new checklist claims.
    category: constraint
    applies_to: Event, ChecklistClaim
    trigger: cancellation holds the event row while a claim on one of its tasks starts
    logic: IF the cancellation commits first THEN the claim is refused with conflict EVENT_CLOSED
    violation: claim refused, nothing written
    source: FR12.3
  - id: BR3.2
    statement: A claim made before the cancellation stays.
    category: policy
    applies_to: Event, ChecklistClaim
    trigger: claim holds the event row while the cancellation starts
    logic: IF the claim commits first THEN both succeed; the claim row stays as today's cancel rule leaves existing claims, and the claimant is among the parents told of the cancellation
    violation: none
    source: FR12.3
  - id: BR4.1
    statement: After a swap acceptance moves a picking week, the former family cannot make the first pick.
    category: authorization
    applies_to: PickingWeek, WeekendPick
    trigger: acceptance holds the weekend's slot places while the former family's first pick starts; for an indoor-cleaning week and for a front-garden week
    logic: IF the acceptance commits first THEN the pick is refused with denied authorization_denied and no pick exists; the new family can then pick
    violation: pick refused, nothing written
    source: FR12.4
  - id: BR4.2
    statement: A first pick made before a swap acceptance moves with the week.
    category: policy
    applies_to: PickingWeek, WeekendPick, WeekendSlot
    trigger: the pick holds the weekend's slot places while the acceptance starts; both picking jobs
    logic: IF the pick commits first THEN the acceptance succeeds and, when the new family is not the weekend's own family, the picked slot is held by the new family with source weekend_pick (when it is the weekend's own family, the pick is deleted and the slot stays with it, source rota_publish); the former family holds no pick and no slot of that weekend
    violation: none
    source: FR12.4
  - id: BR4.3
    statement: After a reassignment, the former family cannot make the first pick and the new family is asked to pick.
    category: authorization
    applies_to: PickingWeek, WeekendPick, Notice
    trigger: reassignment holds the slot places while the former family's first pick starts; both picking jobs
    logic: IF the reassignment commits first THEN the pick is refused with denied authorization_denied, no pick exists, and, unless the new family is the weekend's own family (which owes no pick), the new family's parents get one weekend_pick_reminder notice for that week
    violation: pick refused, nothing written
    source: FR12.4, FR12.5
  - id: BR4.4
    statement: A first pick made before a reassignment moves with the week, with no new pick request (owner answer 2).
    category: policy
    applies_to: PickingWeek, WeekendPick, Notice
    trigger: the pick holds the slot places while the reassignment starts; both picking jobs
    logic: IF the pick commits first THEN the reassignment succeeds and, when the new family is not the weekend's own family, the picked slot is held by the new family with source weekend_pick (when it is, the pick is deleted and the slot stays with it, source rota_publish), the former family holds nothing, and no weekend_pick_reminder is sent for that week
    violation: none
    source: FR12.4, FR12.5
  - id: BR4.5
    statement: After an approved cancellation of a picking week, nobody can pick for it.
    category: authorization
    applies_to: PickingWeek, WeekendPick
    trigger: the cancellation decision holds the slot places while the former family's first pick starts; both picking jobs
    logic: IF the approval commits first THEN the pick is refused with denied authorization_denied; the week has no family and no pick
    violation: pick refused, nothing written
    source: FR12.4
  - id: BR4.6
    statement: A first pick made before an approved cancellation is undone.
    category: policy
    applies_to: PickingWeek, WeekendPick, WeekendSlot
    trigger: the pick holds the slot places while the approval starts; both picking jobs
    logic: IF the pick commits first THEN the approval succeeds, the pick is deleted, and the slot goes back to the weekend family with source rota_publish; the former family keeps nothing
    violation: none
    source: FR12.4
  - id: BR4.7
    statement: A weekend slot is never held twice and a picking week never has two picks.
    category: constraint
    applies_to: WeekendSlot, WeekendPick
    trigger: after every BR4 case, in each order
    logic: IF any BR4 case ends THEN each slot place has exactly one family, each picking week has at most one pick, and the existing pick invariant check reports no problem
    violation: the test fails
    source: FR12.4
  - id: BR5.1
    statement: A checklist task's deadline day is compared with the event's end day in Hungarian time across both clock changes.
    category: validation
    applies_to: ChecklistTask
    trigger: saving a task whose event ends on, just before or just after a clock-change night
    logic: IF the deadline is on or before the event's Hungarian end day THEN it is accepted ELSE it is refused with field deadline after_end; checked for events ending near midnight on the March and October change days
    violation: validation error on field deadline
    source: FR13.1
  - id: BR5.2
    statement: A chosen time on a task whose time matters keeps its Hungarian clock time across both clock changes.
    category: validation
    applies_to: ChecklistClaim
    trigger: a claim with a chosen time on an event spanning a clock-change night
    logic: IF the chosen time is inside the event THEN it is stored as given and read back at the same Hungarian clock time ELSE refused with field chosen_at outside_event
    violation: validation error on field chosen_at
    source: FR13.1
  - id: BR5.3
    statement: The checklist's dated messages fire on the intended Hungarian day across both clock changes, once.
    category: policy
    applies_to: Event, Notice
    trigger: the daily lead-notice and unclaimed-task checks run on the days around a clock change
    logic: IF the Hungarian day is on or after the event's start day minus its lead days (a later run still sends it, once), or within the three days up to and including the sign-up deadline (four Hungarian days in all) THEN one notice per once-key and parent is created, never for a day before the window, and a second run creates none
    violation: the test fails
    source: FR13.1
  - id: BR6.1
    statement: An animal-care slot starts at the calendar's local start time on its Hungarian day across both clock changes.
    category: calculation
    applies_to: AnimalCareSlot
    trigger: slots created on and next to the March and October change days
    logic: IF a slot is created for day D and part P THEN it starts at P's configured clock time on D in Hungarian time and ends one hour later
    violation: the test fails
    source: FR13.2
  - id: BR6.2
    statement: A family can give up its slot until 24 hours before it starts; this is kept as is (owner answer 3, corrected).
    category: constraint
    applies_to: AnimalCareSlot
    trigger: give-up of an own slot, and the slot list's can-give-up flag, for a Monday slot just after a clock change and a Friday slot just before one
    logic: IF the slot starts more than 24 hours from now THEN the give-up is allowed and the list shows it can be given up ELSE refused with conflict SLOT_GIVE_UP_TOO_LATE; slots exist only Monday to Friday and the clocks change on a Sunday, so 24 real hours and the same clock time the previous day are the same moment for every slot that can exist
    violation: give-up refused with conflict SLOT_GIVE_UP_TOO_LATE, nothing changed
    source: FR13.2
  - id: BR6.3
    statement: The animal-care reminders cover the intended Hungarian days across both clock changes and are created once.
    category: policy
    applies_to: AnimalCareSlot, Notice
    trigger: the daily empty-slot check runs on the days around a clock change (the fair-share check runs only on the first weekday of a month, so it is tested on its own day, not near a clock change)
    logic: IF the check runs on Hungarian day D THEN the empty-slot message lists free slots of D+1 to D+3 (the alert D+1), each parent gets one message per once-key, and a second run creates none
    violation: the test fails
    source: FR13.2
  - id: BR7.1
    statement: A defect a U5 test finds is fixed in this unit with its regression test.
    category: policy
    applies_to: all U5 tests
    trigger: a U5 test fails against an expected result above
    logic: IF the expected result is the current rule and the code differs THEN the code is fixed in a new forward-only migration with the failing test as its regression test; IF the rule itself is unclear THEN the owner is asked first
    violation: the unit is not complete
    source: FR12, FR13
```

## Rules summary

| ID | Case | Expected result | Change |
|---|---|---|---|
| BR1.1 | Two done marks on one task | One succeeds; the other gets `TASK_DONE` | none |
| BR2.1 | Delete, then claim | Claim gets `CHECKLIST_TASK_UNAVAILABLE` | none |
| BR2.2 | Claim, then delete | Delete gets `TASK_HAS_CLAIMS`; both stay | none (owner 1) |
| BR3.1 | Cancel, then claim | Claim gets `EVENT_CLOSED` | none |
| BR3.2 | Claim, then cancel | Both succeed; claimant is told | none |
| BR4.1, BR4.2 | First pick and swap acceptance | Former family refused, or the pick moves to the new family | none |
| BR4.3, BR4.4 | First pick and reassignment | Former family refused and new family asked to pick, or the pick moves with no request | none (owner 2) |
| BR4.5, BR4.6 | First pick and approved cancellation | Pick refused, or pick undone and slot back to the weekend family | none |
| BR4.7 | Every BR4 case | One family per slot, at most one pick per week | none |
| BR5.1 to BR5.3 | Checklist dates across clock changes | Hungarian day and clock time kept; one notice per key | none |
| BR6.1, BR6.3 | Animal-care slot times and reminders across clock changes | Hungarian day and clock time kept; one notice per key | none |
| BR6.2 | Give-up limit around clock changes | 24 hours before the start, pinned on a Monday after and a Friday before each change | none (owner 3, corrected) |
| BR7.1 | A test finds a defect | Fixed here with its regression test | as found |
