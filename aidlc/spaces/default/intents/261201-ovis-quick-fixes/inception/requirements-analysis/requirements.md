# Requirements: Ovis tábla quick fixes

Sources: the initial request; `aidlc/spaces/default/knowledge/documents/ovis-tabla-open-issues-plan.md` (issues #2, #3, #10 text only, #23, Intent 2); the answers in `requirements-analysis-questions.md`; the code notes `business-overview`, `architecture` and `code-structure` in `aidlc/spaces/default/codekb/waldorf-community-task-manager/`. There is no intent statement, scope document or team-practices artifact for this bugfix.

## Intent analysis

Fix four small, known problems from the finished Ovis tábla work, in one pull request to `main`: one rare data-correctness defect, two wording problems (one of them about privacy) and dependency audit findings in development tools.

## Functional requirements

### FR1: Admin weekend pick when the week changes hands (issue #2)

- **FR1.1** The admin screen shall send, with each pick, the picking family it showed for that week. `weekend_pick_assign` shall take it as a required new input and refuse the call when the week's family, read after the locks are held, differs from it. This covers a change made while the admin's screen was open and one made while the pick was being saved. (Source: Q1, U7 code review finding R-23, owner's change request at approval: "Also fix the open screen".)
- **FR1.2** The refusal shall be an out-of-date conflict, `VERSION_CONFLICT`. It shall change no pick, duty place or audit success record and shall send no `weekend_pick_assigned` notice. The admin shall see the existing sentence "Az adatok időközben megváltoztak. Töltse újra az oldalt."
- **FR1.3** The family-change refusal shall win over the other results the call could give for the same week, including "pick not needed", "family not eligible" and "nothing changed". Access and input checks still come first.
- **FR1.4** When the week's family is the one the screen showed, the admin pick shall behave as today, and the notice shall go to that family's active parents.
- **FR1.5** After reloading, an admin pick for the week's new family shall not be refused as a reused request because of the earlier refused attempt.
- **FR1.6** The parents' own pick (`weekend_pick_set`) shall behave as today, including its "denied" refusal when the week is no longer theirs. The admin gets an out-of-date refusal on purpose, unlike the parents (this refines Q1's "same rule" wording).
- **Method note:** the request asks to lock before reading, as in `20261075_swap_pick_race_fixes.sql`. That file in fact checks ownership again after its locks, and an earlier lock on the week would reverse the lock order. These requirements therefore check after the locks.
- **Acceptance (screen left open):** Given the admin's screen shows family A for a week with no pick, when the week has since moved to family B and the admin submits, then the pick is refused as out of date, B has no pick from it, neither family gets the notice, and the admin sees the sentence in FR1.2.
- **Acceptance (during the save):** Given an admin pick is waiting on the locks, when a swap or reassignment of the same week commits first, then the same result follows.
- **Acceptance (which refusal wins):** Given the week has moved to family B and B does not need a pick for it, when the admin submits with family A, then the result is `VERSION_CONFLICT`.

### FR2: "All done" checklist message (issue #3)

- **FR2.1** The `checklist-all-done` callout shall read "Minden kész: jöhet a záró kör." (Source: U11 functional-design rules.)
- **FR2.2** When and to whom the callout is shown shall not change.
- **FR2.3** The screen test shall assert this exact text.
- **Acceptance:** Given every claimable task of an event is done, when a member of the organising team opens the checklist, then the callout shows exactly that sentence.

### FR3: Sign-up note privacy hint (issue #10, text only)

- **FR3.1** The note field on both the new sign-up form and the change sign-up form shall show this hint, approved by the owner (Q2, Q3): "Például mikor érkezel, vagy miben segítenél. A megjegyzést a neveddel együtt minden bejelentkezett felhasználó látja, a pedagógusok is."
- **FR3.2** A screen test shall assert the hint on both forms.
- **Acceptance:** Given a parent opens either form, when the note field is shown, then the hint above is shown with it.

### FR4: Dependency audit findings (issue #23)

- **FR4.1** The 7 moderate findings shall be addressed with `npm audit fix`, without `--force`.
- **FR4.2** The exact versions guarded by `tests/unit/dependency-pins.test.ts` shall not change.
- **FR4.3** After the fix, `npm audit` shall be run again. The expected result is 0 findings; any that remain shall be reported to the owner, not forced.
- **Acceptance:** Given the updated lockfile, when `npm audit` runs, then it shows 0 findings, or each remaining finding is listed with its reason and the owner has accepted it; and `tests/unit/dependency-pins.test.ts` and `npm run verify:local` pass.

## Non-functional requirements

- **NFR1 (data integrity):** FR1 shall keep the existing lock order of `supabase/migrations/20261075_swap_pick_race_fixes.sql` and shall add no new row lock that reverses it.
- **NFR2 (database tests):** The changed function shall have the fixed test list: allowed, refused, out of reach, outdated screen, repeated click, and two people acting at once. The "outdated screen" case shall cover both an old place version and a family that changed after the screen was loaded. The two-at-once case shall force the order in FR1's "during the save" acceptance.
- **NFR2.1 (list-to-pick check):** A test on the real database shall prove that, for each week in the admin list, the list returns the picking family (not the weekend family), and that an admin pick sent with that returned value succeeds. The value shall come from the list, not be set by hand.
- **NFR3 (tests):** Each defect fix shall carry a regression test, including a screen-level check that the admin form sends the shown family and that the FR1.2 sentence reaches the admin. Tests shall not depend on today's date.
- **NFR4 (verification):** The database tests for the changed function and `npm run verify:local` shall pass.

## Constraints

- The database change is a new forward-only migration file; applied files are not edited. `weekend_pick_assign` keeps its name and gains one input for the shown family; the old form is removed, and the new one starts with `revoke all` and an explicit `grant execute`, as the old one had. The data the admin list reads, and the layers between screen and database, carry the family through. The screen looks the same.
- New database test files, if any, are added to their `test:database:*` script and to the shuffled run.
- Database tests run on worker copies. Wiping or migrating the main `public` data needs the owner's approval.
- User-facing text is Hungarian; identifiers are English.
- One pull request to `main` from branch `fix/ovis-quick-fixes`. The owner is asked before commit, push and pull request.

## Assumptions

- The wrong-family pick was found by reading the code; it has not been reproduced.
- A dry run of `npm audit fix` showed 15 packages changed and 1 added, including `minimatch` moving to a new major version. Whether the findings clear is known only after the real run.

## Out of scope

- Who may read sign-up notes (decided later, in Intent 3).
- A different or hidden "all done" message for finished or cancelled events (accepted risk below).
- Other findings of the same U7 review (R-24, R-25, R-26).
- The leftover fixed test dates and running future-date checks in CI.

## Accepted risks

- The "all done" box also shows on finished and cancelled events, so the new sentence can suggest a closing round where none is due. Accepted through the owner's change choice at approval, "Also fix the open screen", which was offered as the other suggestions (this accepted risk among them) plus that fix.

## Open questions

None.
