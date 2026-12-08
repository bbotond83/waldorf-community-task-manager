# Requirements Analysis Questions — QA defect fixes (QA-36-01 to QA-36-07)

Context: the independent QA report (`261201-data-safety-hardening/qa-setup/comprehensive-application-2026-12-07/claude-handoff.md`) and the code scan (`inception/reverse-engineering/developer-scan.md`). Already settled, not asked again: the cancellation reason is optional (FR-060), the deciding administrator sees the reason (S-07 Q12), urgency starts 48 hours before the duty and the 48-hour point counts as urgent (owner, 2026-12-07), and a family can be restored for 30 days only (BR207.1; Q7 option A of the earlier `261201-data-safety-hardening` workflow).

## Question 1
QA-36-03: who should see the cancellation reason on the approval detail? The database already returns it to super admins and to group admins of the duty's working group.

A. Everyone who may decide the request (super admins and the group admins in reach), matching what the database returns
B. Super admins only
C. Super admins, plus group admins only for their own groups' duties, and the reason is hidden in the approval list (detail page only)
X. Other (please specify)

[Answer]: A

## Question 2
QA-36-04: where should the urgent label appear?

A. On both the approval list and the approval detail
B. On the approval detail only
C. On the list, the detail, and also sort urgent requests to the top of the list
X. Other (please specify)

[Answer]: C

## Question 3
QA-36-01: when a parent cannot sign up for a duty (started, closed, event cancelled, rota-managed or family not eligible), what should the duty detail show?

A. No sign-up button, and a short Hungarian line saying why (for example "A jelentkezés lezárult")
B. No sign-up button and no explanation
C. A disabled sign-up button with the reason next to it
X. Other (please specify)

[Answer]: C

## Question 4
QA-36-05: the sign-up confirmation will get its e-mail. Admin assignment uses the same code path, so it gets an e-mail too. Admin place removal has the same "in-app only" gap but is not in the QA queue. What should we fix?

A. Sign-up and admin assignment (shared path) only; leave admin place removal for later
B. Sign-up, admin assignment and admin place removal, so all three send e-mail
C. Sign-up only; keep admin assignment in-app only (needs a separate path)
X. Other (please specify)

[Answer]: B

## Question 5
QA-36-06: what should the result message after finalising a family say?

A. Which action happened and for which family, e.g. "Kovács család: törölve" / "anonimizálva", and "már megtörtént" on a repeat
B. Which action happened, without the family name (privacy: the data is gone afterwards)
C. Action plus the family name only for anonymisation; deletion without name
X. Other (please specify)

[Answer]: A

## Question 6
QA-36-07: after 30 days, what should the archive detail show instead of the Restore button?

A. No Restore button, and a short line saying the 30-day restore window has passed (the family then follows the normal deletion/anonymisation path)
B. No Restore button and no explanation
C. Keep the button but show the refusal message when pressed
X. Other (please specify)

[Answer]: A

## Question 7
QA-36-02: the swap-request reason uses the same "required reason" check. Should it also become optional?

A. No, leave swap requests unchanged (not in the QA queue)
B. Yes, make the swap reason optional too
X. Other (please specify)

[Answer]: B

## Question 8
How should the fixes reach `main`?

A. One branch and one pull request for all seven fixes
B. Two pull requests: screen-only fixes (QA-36-02, 03, 04, 06) and database fixes (QA-36-01, 05, 07)
C. One pull request per defect (seven pull requests)
X. Other (please specify)

[Answer]: B
