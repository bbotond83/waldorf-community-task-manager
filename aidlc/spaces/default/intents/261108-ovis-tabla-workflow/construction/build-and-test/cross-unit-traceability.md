# Cross-Unit Traceability

## Verdict

**Fail.** `aidlc engine sensor-traceability --stage build-and-test` (rerun 2026-11-29) traced 298 requirement and acceptance-criterion IDs: 266 covered, 32 uncovered. It reads the traceability records linked to each Unit's `code-generation-plan` and `code-summary` (tests are named in `unit-test-instructions`). The investigation below changes no Unit's records, so the tool's result stays the same.

## Covered

The 266 IDs not listed below are covered. Rerun the command for per-ID chains.

## Investigation of the 32 uncovered IDs (2026-11-29)

Method: reading rules, code and tests. The named test files are part of the full check that passed on 2026-11-29. "Recording gap" means the behaviour was found built and tested, but the Unit's record does not say so.

| Uncovered IDs | Finding | Evidence |
|---|---|---|
| AC12.1.2 (BR165.2) | Recording gap. The task row is locked, then `ALREADY_CLAIMED` or `TASK_TAKEN` | `20261067_checklists_and_templates.sql` (`checklist_claim`); `checklist-claims.test.ts`, `checklist-claims-races.test.ts`; Hungarian text for `TASK_TAKEN` in `src/data/copy.ts` |
| AC12.2.2 (BR160.1) | Recording gap | `checklist-templates.test.ts`: out of reach and refused cases |
| AC12.2.3 (BR161.1, BR161.2, BR163.2) | Recording gap; the restore button is on screen | `checklist-templates.test.ts`, `checklist-copy-read.test.ts`; browser `checklists.spec.ts` |
| AC13.1.1 (BR165.1, BR167.1) | Recording gap | `checklist-copy-read.test.ts`, `checklist-claims.test.ts` |
| AC13.1.4 (BR167.2) | **Real gap on screen.** The "all done" calculation is built and tested, but the message reads "Minden feladat kész! Köszönjük a közösség munkáját." It does not say the closing round can start. The rule and mockup say "Minden kész: jöhet a záró kör." The Stitch design was not checked. | `app/_checklists/ChecklistScreens.tsx` (`checklist-all-done`); the screen test checks only that the box exists |
| AC16.2.2, AC16.2.3 (BR134.1, BR134.2) | Recording gap | `library_book_return`; `library-loans.test.ts`; browser `library.spec.ts` |
| FR12.1 to FR12.5, FR12.7, FR13.1 to FR13.6, FR16.3 | Uncovered only because of the criteria above. FR13.5 shares the AC13.1.4 screen gap | tool output |
| FR18.3 | Open: the owner's trial run on the anonymised workbook | manual step |
| NFR1 to NFR11 | See below | |

## Quality sub-requirements (NFR1 to NFR11)

390 Unit-level sub-requirements have **no row** in their Unit's traceability record. None has a row saying it was not built.

- **145** are named by ID in code or test files listed by their Unit. A mention is a pointer, not proof.
- **245** are not named. I read the start (first 150 characters) of each requirement row. Many are of kinds the full check exercises as a group (database access rules and tests, coverage, migrations, browser accessibility checks, scans). **They were not verified one by one.** U7's file list holds only its repair files, so its count of named ones is understated.
- Design-first process clauses (Stitch design, owner review) were not re-checked.
- I did not look for a dedicated measurement behind "does not slow existing work" clauses.

Only a few higher-risk items, mainly in U11, were checked:

| Requirement | Finding |
|---|---|
| U11 7.11 | **Partly built.** The tables stop two claims by one parent and a claim with both a parent and a typed name. They do not limit the number of helpers; only the `checklist_claim` and `checklist_claim_typed` functions do (the app's database roles cannot write the tables directly). A claim with neither a parent nor a name is allowed; this may be needed when a removed parent is anonymised (not verified). |
| U11 5.9, 5.11, 5.12 | **No two-at-once test found** for: two helpers marking one task done; deleting a task while it is being taken; cancelling an event while a task is being taken. Related to the earlier accepted review point R-03. |
| U11 7.13 | **No test found** for checklist dates at the boundaries in the clock-change weeks. |
| U8 7.3 | **No test found** for the animal-care time limits and reminder windows at the boundaries in the clock-change weeks. Tests do check local Budapest slot times, and one date rule on the autumn change day. |
| U7 7.5 | Tested in both clock-change weeks (`swaps-for-later-units.test.ts`). |

"No test found" rests on text searches of the test files; it does not show the behaviour is wrong.

## Effect

Findings to weigh at the approval gate: one screen wording gap (AC13.1.4), one partly built database safeguard (U11 7.11), missing tests (U11 and U8), and the owner's FR18.3 trial run.
