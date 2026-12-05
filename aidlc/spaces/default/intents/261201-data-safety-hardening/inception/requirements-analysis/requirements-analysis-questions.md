# Requirements Analysis Questions

Context: the code was re-checked on 2026-12-01 (see the code knowledge base, `code-quality-assessment.md`). The question about a parent removed alone keeping their name (issue #18) is not asked: the code already replaces the name at once, and the earlier owner answer is on record.

## Q1. [Product owner] Restoring a removed family (issue #6)

Today, undoing a removal brings the family back but not its sign-ins, and the parent's old e-mail address cannot be entered again because the closed account still holds it. What should happen?

A. The super admin can enter the same address again and send a new invitation; the old sign-in does not come back by itself (Recommended)
B. Restore reopens the old sign-ins automatically
C. Keep today's behaviour (a different address is needed) and only make the screen text say so
X. Other (please specify)

[Answer]: A

## Q2. [Product owner] E-mail addresses after anonymisation or permanent deletion (new finding, affects #5 and #8)

The sign-in e-mail address stays stored after a family is anonymised, and the code suggests also after permanent deletion. Keeping it after anonymisation is currently a tested, intended exception. What should happen?

A. Erase the address in both cases (replace it with a meaningless placeholder where history still needs the account record) (Recommended)
B. Erase it only on permanent deletion; keep today's exception for anonymisation
C. Keep it in both cases
X. Other (please specify)

[Answer]: A

## Q3. [Product owner] "Never load again" marker after deletion (issue #5)

Re-running the spreadsheet load can recreate a permanently deleted family. To prevent that, the system must remember something about the deleted spreadsheet row. What may it keep?

A. Only a scrambled fingerprint of the row's family name, protected with a secret key, with no names, contact details or links to the deleted family (Recommended)
B. Keep nothing; the person running the load must remove the row from the spreadsheet by hand first
C. After any permanent deletion, block the whole spreadsheet load from running again
X. Other (please specify)

[Answer]: A

## Q4. [Product owner] The "Anonymise" label that can end in permanent deletion (issue #8)

The list decides "Anonymise" or "Delete" before the clean-up runs, and the run decides again afterwards. So a family labelled "Anonymise" can be permanently deleted. What should happen?

A. The list shows what the run will really do, the run stops without changing anything if the outcome would differ from what was shown, and the result message says which happened (Recommended)
B. Use one neutral label ("Delete or anonymise") and say afterwards which happened
C. A family shown as "Anonymise" is always only anonymised, never deleted
X. Other (please specify)

[Answer]: A

## Q5. [Product owner] Coordinators without a parent role (issue #9, restated)

The issue list said the database is looser than the pages. The code check shows both apply the same rule: a coordinator must be linked to an active parent in an active family, and neither requires the separate "parent" role. Which rule do you want?

A. Keep today's rule and add a test that fixes it in both places (Recommended)
B. Require the "parent" role too, in both the pages and the database
X. Other (please specify)

[Answer]: A

## Q6. [Product owner] Who may read event sign-up notes (issue #10)

Everyone who is signed in, teachers included, can read the notes and names. The form now says so. A parent could still write health or child details in a note. Who should read the notes? Names stay visible to everyone in all options.

A. Only the writer's own family, that event's organisers, and the super admin (Recommended)
B. All parents and the super admin, but not teachers
C. Keep today's rule: everyone signed in, as the form says
X. Other (please specify)

[Answer]: A

## Q7. [Product owner] What a refused swap request reveals (issue #18)

If a parent asks to swap with a duty that already has an open swap or cancellation request, the answer says there is already an open request. That tells them something about another family. On 2026-11-28 you decided the order of these checks. Is the message itself acceptable?

A. Yes, keep it: it explains why the request failed and shows no names or reasons (Recommended)
B. No, show a general "this duty cannot be swapped now" message
X. Other (please specify)

[Answer]: A

## Q8. [Product owner] A related gap not on the issue list (belongs with #4)

An admin can add a role to the closed account of a removed parent, at the same moment as the removal or later. Include the fix in this work?

A. Yes, fix it together with the other removal races (Recommended)
B. No, record it for later
X. Other (please specify)

[Answer]: A

## Q9. [Product owner] Follow-up to Q2: a parent removed alone

A parent removed on their own is anonymised at once and cannot be restored. When should their sign-in e-mail address be erased?

A. Immediately, when the parent is removed (Recommended)
B. Only when the whole family is later anonymised or deleted
X. Other (please specify)

[Answer]: A

## Q10. [Product owner] Organiser parents and sign-up notes (review follow-up to Q6)

The app can mark a parent as organiser on an event role, without edit rights. May those parents read the sign-up notes?

A. Yes, include them (Recommended)
B. Only those who can edit the event
X. Other (please specify)

[Answer]: A

## Q11. [Product owner] Retrying a failed e-mail erasure (review follow-up to Q2)

The removal itself stays done and the address cannot be reused until erased. How is a failed erasure retried?

A. A pending list with a retry button on the existing data protection admin page (Recommended)
B. By a command run on the owner's computer
X. Other (please specify)

[Answer]: A

## Q12. [Product owner] The address of a removed family that can still be restored (review follow-up to Q1)

What if the super admin enters that address for a new parent record instead of restoring?

A. Refuse it, and point to restore, anonymise or delete (Recommended)
B. Release the address to the new record
X. Other (please specify)

[Answer]: A

## Q13. [Product owner] Checklist claim notes (review follow-up to Q6)

These notes are shown on the checklist screen today. Do they follow the sign-up note reading rule?

A. Same rule (Recommended)
B. Keep them visible to everyone
X. Other (please specify)

[Answer]: A
