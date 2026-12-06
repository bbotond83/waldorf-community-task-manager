# Reliability Requirements: U3 Removal results and small leaks

## Context

Sources: NFR1 to NFR4 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` D1, D2, D4, D5, D7; `rules.md` BR1 to BR7) and its review. The app runs locally; reliability here means the data stays correct, a refused run leaves nothing behind, and the checks stay green.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR1.1 | Every changed rule has the fixed test list | BR5, BR6 and BR7 each have allowed, refused, out of reach, outdated screen, repeated click and two at once, or a recorded reason a case cannot apply (as in the functional design's test table); BR8 has its pinning test | Review of the new test files against the table |
| NFR2.1 | Two-at-once tests force the overlap | The run against a command that adds a reference between the list and the run, a skip against the removal of the same parent, and a trial against a removal command: one action is held at the named lock while the other starts, and each order is run on purpose. Sending both at once does not count | The forced tests named in the functional design; the support helper from U5 |
| NFR3.1 | The full checks pass | `npm run verify:local` and the shuffled database run pass; coverage stays at least 80% for lines, branches and functions; every new test file is in its `test:database:*` script and the shuffled run, and every listed file exists | The verification command recorded for this work |
| NFR4.1 | Tests do not depend on today's date | New tests set up their own dates relative to today or use the shared date helpers, and pass with the clock moved | `test:database:moved-clock` on the new files |
| NFR6.7 | A refused run leaves nothing behind | A run refused for a changed outcome (BR5.3) rolls back every step, writes no audit row and stores no answer; the same key can be used again | A test that compares the rows before and after the refusal and repeats the key |
| NFR6.8 | The trial leaves nothing behind | After a read with trials, the family's rows, the audit trail, the notices and the locks are as before; a failing or timed-out trial changes nothing and falls back to the plain outcome | A test that reads before and after, including a trial that is made to fail |
| NFR6.9 | The trial and the run do the same work | Everything the run does before it decides the outcome, including the clearing of the family's parents' skipped recurring rows (BR7.2), also runs in the trial. A family whose only reference is such a row shows the same outcome in the list and in the run | A test for exactly that family |
| NFR6.10 | The trial takes locks one family at a time | Locks of a trial are taken and released inside that family's rolled-back sub-block and follow the team order (family row, tasks ascending, assignments ascending); none is held across families, so a trial cannot deadlock with a removal or swap command | The two-at-once test of the trial against a removal command, both orders |
| NFR6.11 | The outcome comparison cannot mislead | Outcome words are one agreed set at every boundary (list, command input, command answer, screen), and the two function signatures that gain the new input are replaced the way 20261081 replaced the earlier ones | Review of the migration and a catalogue test |
| NFR6.12 | Existing removal, restore, swap and lifecycle behaviour keeps working | Tests that pin the old fixed message or confirmation text change in the same pull request; all others stay green unchanged | The full database and unit runs |
| NFR6.13 | The constraint change loses no row | The recurring-rows constraint is replaced by name (found from the catalogue); rows already flagged removed that still hold an account id are cleared by the same migration; `tests/database/recurring-core.test.ts` changes with it | A migration test over rows in each state |

## Recovery

A refused or failed write rolls back and changes nothing; the caller gets its normal answer and may try again. A removal whose answer was lost says the outcome is unknown and is safe to try again (the key is reused, BR2). No data repair is needed: no real data exists, and local data is reset by the existing commands.
