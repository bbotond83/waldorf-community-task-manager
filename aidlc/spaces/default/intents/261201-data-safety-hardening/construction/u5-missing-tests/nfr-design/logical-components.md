# Logical Components: U5 Missing two-at-once and clock-change tests

## Context

Where the NFR patterns of this unit sit. Sources: `functional-spec.md` (test placement) and the NFR design files here. No component catalogue exists; the code knowledge base stands in.

## Components

| Component | Kind | Change | NFR patterns |
|---|---|---|---|
| Checklist and cancellation race file (new, beside `checklist-claims-races.test.ts`) | database test | BR1.1 to BR3.2, both orders | R1, S2, P1 |
| Weekend-pick race file (new) | database test | BR4.1 to BR4.7, both picking jobs | R1, S2, P1 |
| Shared pick race helpers (moved from `swaps-races.test.ts` to a support file) | test support | moved, no assertion change | R3 |
| Clock-change date helper (new, in test support) | test support | next March and October change dates | R2 |
| Checklist clock-change file (new) | database test | BR5.1 to BR5.3 | R2, S3 |
| Animal-care clock-change and give-up file (new) | database test | BR6.1 to BR6.3 | R2, S3 |
| `package.json` `test:database:*` scripts, `scripts/db/shuffled-tests.ts`, `scripts/verification/privacy-allowlist.json` | lists | one entry per new file and address | NFR3.4, S3 |
| Database functions and tables | product | unchanged unless a defect is found (BR7.1) | S1, R5 |

## Failure domains

A failing U5 test stops that test only; it never changes product behaviour.

## Shared resources

The event row, task rows and weekend slot places are locked only inside the test's own worker copy; the lock order of the team rule (family, tasks ascending, assignments ascending) is not changed.
