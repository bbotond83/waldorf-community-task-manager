# Functional Specification: U5 Missing two-at-once and clock-change tests

## Context

U5 owns FR12 and FR13 (issues #11, #12): the missing two-at-once tests for checklists, event cancellation and weekend picks, and the clock-change tests for checklist dates and animal care. Sources: `unit-of-work.md` (U5), `requirements.md` (FR12, FR13, NFR1 to NFR6, constraints), the owner's answers in `functional-design-questions.md`, and a read of the current database functions on 2026-12-05. No component catalogue exists for this work; the code stands in for it. No user stories exist; FR IDs are traced directly.

The unit is tests only unless a test finds a defect (BR7.1). No rule changes and no screen changes, so no Stitch design is needed. The owner's answer 3 was first given on a wrong premise and was corrected after the design review: animal-care slots exist only Monday to Friday, so keeping 24 real hours is the same as the same clock time the day before.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Claim-then-delete stays refused with `TASK_HAS_CLAIMS` (BR2.2). | Owner answer 1; FR12.2 allowed it; no claim can outlive its task either way. |
| D2 | A first pick moves with its picking week on a swap or reassignment; a new pick request is sent only when no pick was made (BR4.2, BR4.4). | Owner answer 2; matches the existing behaviour and its tests (`swaps-picks.test.ts`). FR12.5 is asserted on the no-pick order (BR4.3). |
| D3 | The animal-care give-up limit stays 24 hours before the start (BR6.2) and is pinned by tests. | Owner answer 3, corrected: slots exist only Monday to Friday and the clocks change on a Sunday, so a change would alter nothing. |
| D4 | The checklist two-at-once tests go into the existing checklist race file's pattern; the weekend-pick ones reuse the existing pick race helpers and invariant check. | Keeps one way of forcing overlap per area; the helpers already hold locks at the right point. |
| D5 | Clock-change tests build their dates from the next March and October change after today (Europe/Budapest), not from fixed calendar dates. | NFR4 and the project rule that tests must not depend on today's date; they also pass under `test:database:moved-clock`. |

Alternatives rejected: for D3, changing the limit to the same clock time the day before (no effect on any slot that can exist, a migration for nothing); for D5, fixed dates such as 2027-03-28 (they expire and break the moved-clock run).

## Workflows

### W1 Forced overlap for a two-at-once case (FR12, NFR2)

1. Set up the case's own data on the worker copy (event, checklist, task, families, picking week), with dates built from today.
2. Session A starts its command inside an open transaction and stops while it holds the lock named in the case: the event row (checklist and cancellation cases), the task row (BR1.1), or the weekend's slot places (weekend-pick cases).
3. Session B starts the other command; the test checks that B is waiting on A's lock.
4. Session A commits; session B finishes.
5. The test asserts B's answer and the final state from the rule, then the common invariants (no database error, nothing half done, BR4.7 for picks).
6. The test runs again with A and B swapped. Both orders are run in every case; none is left to timing.

### W2 Weekend-pick cases (FR12.4, FR12.5)

Run for an indoor-cleaning picking week and for a front-garden picking week, before the weekend's Saturday.

| Second action | Pick first | Other action first |
|---|---|---|
| Swap acceptance | BR4.2: pick moves to the new family | BR4.1: pick refused, new family may pick |
| Admin reassignment | BR4.4: pick moves, no new request | BR4.3: pick refused, one pick request to the new family |
| Approved cancellation | BR4.6: pick undone, slot back to the weekend family | BR4.5: pick refused, week empty |

### W3 Clock-change checks (FR13)

1. Find the next spring and autumn clock-change Sundays in Europe/Budapest after today.
2. For each, set up the case on the change day, the day before and the day after, with times near midnight and at the configured slot times.
3. Run the command or the daily check with the moment given explicitly (the checks take a `now` argument), or under the moved clock.
4. Assert the Hungarian calendar day and clock time from the rule, and for notices that a second run creates nothing.

### W4 Give-up limit (BR6.2)

1. The limit stays 24 hours before the slot's start, in both the give-up command and the slot list's can-give-up flag.
2. The tests take the cut-off from the slot's own start (start minus 24 hours), not from "now plus 24 hours", so they pass on any run date, including the moved-clock run: allowed one minute before the cut-off, refused one minute after, for a Monday slot just after each clock change and a Friday slot just before it, and the list flag agrees at both moments.
3. The test builds the slots in the school year that holds the next March and October change (they fall in different school years); where a year has no animal calendar the test creates one.
4. No migration. The existing give-up tests and the existing two-give-ups test in `animal-slot-races.test.ts` stay as they are.

### Defect handling (BR7.1)

When a test fails against a rule kept as current, code generation stops that test, writes the fix as a new migration with the test as its regression test, and records it in the code summary. A rule found unclear goes to the owner before any change.

## State transitions

```mermaid
stateDiagram-v2
  [*] --> Owed: picking week has a family, before Saturday
  Owed --> Picked: family picks (weekend_pick)
  Owed --> OwedByNewFamily: reassignment or swap moves the week
  OwedByNewFamily --> Picked: new family picks
  Picked --> PickedByNewFamily: reassignment or swap moves the week (pick moves along)
  Picked --> NotOwed: approved cancellation (pick undone, slot to weekend family)
  Owed --> NotOwed: approved cancellation
```

Text fallback: a picking week owes a pick while it has a family and the weekend has not begun. A pick moves with the week when the week moves; an approved cancellation ends the obligation and undoes any pick. A move before any pick sends the new family one pick request.

## Entity relationships (derived from entities.md)

```mermaid
erDiagram
  Event ||--o{ ChecklistTask : has
  ChecklistTask ||--o{ ChecklistClaim : has
  PickingWeek ||--o| WeekendPick : "has at most one"
  WeekendPick }o--|| WeekendSlot : chooses
  AnimalCareSlot ||--o{ Notice : "listed in"
```

Text fallback: an event has checklist tasks, each with claims; a picking week has at most one weekend pick, which chooses one weekend slot; animal-care slots are listed in reminder notices.

## Rules summary (derived from rules.md)

- BR1.1 to BR3.2: checklist and cancellation two-at-once results, all current behaviour.
- BR4.1 to BR4.7: weekend first pick against swap, reassignment and cancellation, both picking jobs, all current behaviour.
- BR5.1 to BR5.3: checklist dates and messages across clock changes, current behaviour.
- BR6.1, BR6.3: animal-care times and reminders across clock changes, current behaviour.
- BR6.2: give-up limit stays 24 hours, pinned around both clock changes.
- BR7.1: a found defect is fixed here with its regression test.

## Test placement

- Checklist and cancellation cases: a new database test file next to `tests/database/checklist-claims-races.test.ts`.
- Weekend-pick cases: a new database test file. The pick race helpers in `tests/database/swaps-races.test.ts` are not exported, so code generation moves the ones it reuses into a shared support file next to it and imports them from both.
- Clock-change cases: a new database test file per area (checklists, animal care), using the shared date helpers.
- Each new file is added to its `test:database:*` script and to `scripts/db/shuffled-tests.ts`, and every listed path is checked to exist (NFR3). Test addresses go into `scripts/verification/privacy-allowlist.json`. The existing `SLOT_GIVE_UP_TOO_LATE` test in `animal-sign-up-give-up.test.ts` is updated if it pins 24 real hours.
