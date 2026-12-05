# Units of Work: Data Safety Hardening

Source: `requirements.md`. There are no `components` or `decisions` documents: Domain Design did not apply, because only existing parts of the app change. No `stories` were written. Deployment model for every unit: part of the one existing app (shared).

| Unit ID | Directory | Name | Size | Kind |
|---|---|---|---|---|
| U1 | u1-removal-races | Removal races and lock order | L | service |
| U2 | u2-load-and-sign-in | No re-load, restore and e-mail erasure | L | service |
| U3 | u3-removal-results | Removal results and small leaks | M | service |
| U4 | u4-access-and-limits | Access, privacy and helper limit | M | service |
| U5 | u5-missing-tests | Missing two-at-once and clock-change tests | M | service |

## U1 Removal races and lock order

- **Owns:** FR1, FR2 (issues #4, #13, and the role-grant gap).
- **Delivers:** database changes so no command links new records to a removed person and no covered path deadlocks, with forced two-at-once tests.
- **Boundary:** commands and removal clean-up steps that meet a removal; no change to what removal means.
- **Notes:** follow the team lock order; no wrapper row lock just to check standing; existing lock timing tests must stay green. Design settles the lock approach.

## U2 No re-load, restore and e-mail erasure

- **Owns:** FR3, FR4, FR5 (issues #5, #6, and the e-mail finding).
- **Delivers:** the fingerprint block for deleted families, restore with a new invitation, erasing sign-in addresses, and the pending list with retry.
- **Boundary:** database, sign-in service calls, spreadsheet load, and the data protection admin page.
- **Notes:** the "never load again" block (FR3) must be merged before any real data is loaded. If the unit is too large for one pull request, FR3 goes first. The open review point on renamed families (R-09 of the requirements review) was accepted as open at requirements approval; design raises it with the owner. Design settles where the secret key lives and how erasure is safe to repeat.

## U3 Removal results and small leaks

- **Owns:** FR6, FR7, FR11 (issues #7, #8, #18).
- **Delivers:** truthful removal messages with a reused request key, an anonymise or delete label that matches the run, and the two small leak fixes.
- **Boundary:** removal and lifecycle screens, their actions, and the functions behind them.
- **Notes:** design settles how the list predicts the outcome. FR11.3 is a "keep as is".

## U4 Access, privacy and helper limit

- **Owns:** FR8, FR9, FR10 (issues #9, #10, #16).
- **Delivers:** tests fixing the coordinator rule, the note reading rule in database and screens with a matching hint, and the helper limit enforced by the database.
- **Boundary:** read functions and policies for notes, checklist claims table, coordinator tests.
- **Notes:** the helper-limit guard must allow the empty claims that removal creates.

## U5 Missing two-at-once and clock-change tests

- **Owns:** FR12, FR13 (issues #11, #12).
- **Delivers:** the listed tests, plus a fix with its regression test for any defect they find.
- **Boundary:** database tests; code only to fix a found defect.
- **Notes:** state each expected result before writing the test; ask the owner where the current rule differs or is unclear.

## Applies to every unit

NFR1 to NFR6 and the constraints in `requirements.md`.
