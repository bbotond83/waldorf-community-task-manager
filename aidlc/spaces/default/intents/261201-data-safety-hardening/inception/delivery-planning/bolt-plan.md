# Bolt Plan

A Bolt is one build pass over a piece of the work, ending in something that runs. Here each Bolt is one unit, delivered as one short-lived branch and one squash-merged pull request. Sources: `requirements.md`, `unit-of-work.md`, `unit-of-work-dependency.md`, `unit-of-work-story-map.md`. No stories, mockups, component catalogue, contract summary or team-practices document was produced for this work.

Order (Q1): U1, U2, U3, U4, U5, one after another. No walking skeleton: the work hardens an app that already runs end to end.

## Definition of Done for every Bolt

- Its requirements and NFR1 to NFR6 are met; every new or changed database rule has the six fixed test cases or a recorded reason.
- `npm run verify:local` and the shuffled database run pass.
- New test files are listed in their `test:database:*` script and the shuffled run.
- The owner approves before any commit, push or pull request.

| Bolt | Unit | Done when, in addition | What it will prove | Demo |
|---|---|---|---|---|
| 1 | u1-removal-races | FR1 and FR2 two-at-once tests pass with forced overlap; existing lock timing tests pass | The lock approach closes the races without new deadlocks | Test results naming each race and deadlock case |
| 2 | u2-load-and-sign-in | A deleted family is not re-created by a second load; no address remains after the real removal sequence. FR3 is built first and may be its own pull request | The load block and erasure hold on the real sequence, sign-in service included | Load, delete, load again with the invented workbook; the pending-erasure list |
| 3 | u3-removal-results | Messages and the anonymise or delete label match what happens | The super admin can trust what the screens say | Screenshots of the changed messages and labels |
| 4 | u4-access-and-limits | Notes are readable only by those allowed; the helper limit holds on every write path | Access rules agree in database and screens | Screenshots as allowed and not allowed readers |
| 5 | u5-missing-tests | All FR12 and FR13 cases pass; any found defect is fixed with its test | Timing and clock-change behaviour is covered | Test results |

## Accepted open points

- No real data may be loaded before FR3 (in Bolt 2) is merged.
- Renamed-then-deleted families: raised with the owner at U2 design.
- Whichever of U1 and U4 merges second re-runs the other's checklist two-at-once tests; any U4 lock follows the FR2.4 order. U5's claim tests run after U4's limit exists.
- U2 also changes removal, restore and parent-entry screen texts; U3 keeps that wording and the erasure-failure notice.
