# U15 Spreadsheet migration: functional design questions

Already settled, so not asked again: rotas are not migrated; books load as available (the loan state is not carried over); a second run adds nothing; the output shows counts and row positions only; the load goes through the three existing load functions.

## Q1. [Product owner] How the design learns the real spreadsheet layout

The invented test workbook must have the same layout as the real one. The tab review in the repository names each tab's columns, but not the exact header rows. The earlier layout report sits outside the repository and was made with the anonymiser that still has gaps.

A. Design from the tab review only; you then confirm a short list of sheet names and column headers, with no cell data
B. Let the assistant read the layout report outside the repository (it may contain names the anonymiser missed)
X. Other (please specify)

[Answer]: A

## Q2. [Product owner] Occupation, hobby and "how I support the community"

The parent contacts tab has these three columns, but the existing family load does not accept them.

A. Extend the load with a new database change so they are loaded; other parents see them only after the parent ticks sharing
B. Do not load them; each parent fills them in on their own profile
X. Other (please specify)

[Answer]: A

## Q3. [Product owner] Where each family's name comes from

The parent contacts tab has no family-name column; each row has a parent name and a child name. The app needs a family name.

A. A mapping file kept outside the repository gives the family name for each child name; a family with no entry is reported and not loaded
B. The script builds the family name from the parents' surnames, and the mapping file only corrects the wrong ones
X. Other (please specify)

[Answer]: A

## Q4. [Product owner] A family where one parent has a problem

The existing load takes a whole family at once, and every parent needs a valid email address.

A. The whole family is skipped and its row positions are reported; you fix the sheet and run again
B. The valid parents are loaded and the problem parent is reported, to be added by hand in the app
X. Other (please specify)

[Answer]: A

## Q5. [Product owner] Who owns each to-do task

Every to-do task in the app needs one owner (a working group or a family), and the to-do tab has no owner column. You confirmed owners by subject earlier, but some tab topics are split between two groups.

A. The mapping file names an owner for each topic, with exceptions for single rows; a row with no owner is reported
B. As A, but a row with no match goes to the maintenance group
X. Other (please specify)

[Answer]: A

## Q6. [Product owner] Free-text status and priority

The to-do tab uses free text for status (for example "le lett vágva" means done) and sometimes writes a priority that is not 1 to 3.

A. "kész" and the phrases listed as done in the mapping file load as done; any other text loads as open, with the original text kept in the task's note; an unreadable priority is left empty and kept in the note too
B. Any status or priority the script does not recognise is reported and that row is not loaded
X. Other (please specify)

[Answer]: A

## Q7. [Product owner] Who owns the loaded books

A book can be linked to a parent only if that parent has a sign-in account. Parents created by the load have none yet, so the design's matching would not work (review finding on book owners).

A. Books keep the owner's name as plain text; an administrator links the owner in the app after the parents join
B. Change the book load with a new database change so it links a loaded parent without an account; they get owner rights once they sign in
C. Invite the two owners first, and load the books only after they have accounts
X. Other (please specify)

[Answer]: B

## Q8. [Product owner] A book owner who matches no parent

The second design check found that an owner cell matching no parent was silently stored as plain text, and a second run could not correct it.

A. Every owner cell must match exactly one parent or have a mapping file entry naming a parent or saying "keep as typed text"; otherwise the book is refused
B. Keep the automatic fallback to plain text
X. Other (please specify)

[Answer]: A
