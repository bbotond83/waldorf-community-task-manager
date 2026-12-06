# Functional Design Questions: U5 Missing two-at-once and clock-change tests

The requirements ask design to state each expected result from the current rule and to ask the owner where the code differs from FR12 or FR13, or the rule is unclear. A read of the current database functions on 2026-12-05 found three such points.

## Question 1: Claim and delete of the same checklist task (FR12.2)

Today, when the claim goes first, the delete is refused with `TASK_HAS_CLAIMS` ("this task already has a helper"); the requirement allowed refusing the delete or removing the task with its claim. Which should the test expect?

A. Keep today's refusal: the delete is refused while the task has a claim; no code change.
B. The delete removes the task together with the claim (database change and a notice to the helper).
X. Other (please specify)

[Answer]: A

## Question 2: First weekend pick, then the week moves to another family (FR12.4, FR12.5)

Today, when a family has picked and the picking week is then reassigned or swapped to another family, the pick moves with the week: the new family keeps the chosen slot and gets no new pick request. A new pick request is sent only when no pick was made yet. FR12.5 expected a new pick request. Which is right?

A. Keep: the pick moves with the week; the new-request assertion applies when no pick was made yet.
B. Clear the pick, return the slot to the weekend family and ask the new family to pick (database change).
X. Other (please specify)

[Answer]: A

## Question 3: The 24-hour give-up limit of an animal-care slot across the clock change (FR13.2)

Today the limit counts 24 real hours, so on the two clock-change weekends the cut-off falls an hour away from the slot's own clock time on the previous day. Which should the test expect?

A. The same clock time on the previous day, as people read it (database change with its regression test).
B. Keep 24 real hours; the test pins the hour's shift.
X. Other (please specify)

[Answer]: A

### Correction after the design review

The review found that animal-care slots exist only Monday to Friday and the clock changes on a Sunday, so the two readings of the limit never differ for any slot that can exist. Question 3 was asked on a wrong premise. The owner was asked again and chose to keep today's rule and test it only: a Monday slot right after each clock change and a Friday slot right before it. No migration; the answer to Question 3 above is superseded.
