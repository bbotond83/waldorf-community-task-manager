# Reliability Requirements: U5 Missing two-at-once and clock-change tests

## Context

Sources: NFR1 to NFR4 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` D5, W1 to W4; `rules.md` BR1.1 to BR7.1).

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR1.2 | Every U5 rule has its test cases | BR1.1 to BR6.3 each have the cases the design lists; a case that cannot apply carries a recorded reason (for example, slots exist only Monday to Friday) | Review of the new files against `rules.md` |
| NFR2.3 | Two-at-once tests force the overlap | One session holds the named lock (event row, task row, or the weekend's slot places) while the other starts and is seen waiting; each order runs on purpose. Sending both at once and leaving the order to chance does not count | The W1 helpers used by every such test |
| NFR2.4 | Common invariants after every race case | No deadlock, no database error, nothing half done; BR4.7 for picks (one family per slot place, at most one pick per week) | Shared assertions in each case |
| NFR3.1 | The full checks pass | `npm run verify:local` and the shuffled database run pass; coverage at least 80% for lines, branches and functions; the swap race helpers moved to a shared file keep both old and new files green | The verification command recorded for this unit, run with the local settings loaded, `TMPDIR` set to the Mac's user temp folder, leftover app servers stopped, and the owner's approval for the main-data wipe |
| NFR4.2 | Tests do not depend on today's date | Clock-change tests build dates from the next March and October change after today in Europe/Budapest, pass the moment explicitly where the function takes `now`, and pass under `test:database:moved-clock`. No fixed calendar dates | `scripts/db/moved-clock.ts` run on the new files with a pretend date (needs its libfaketime package and worker-pattern settings); recorded in the code summary |
| NFR4.3 | Give-up cut-off is measured from the slot | Cut-off is the slot start minus 24 hours, never "now plus 24 hours" | W4 tests |
| NFR6.13 | Existing tests stay green | No existing test is weakened; the only edit allowed is the existing give-up too-late test if it pins 24 real hours | Full database run |
| NFR6.14 | A found defect is fixed with a regression test | A failing U5 test against a current rule is fixed in a new forward-only migration, its test kept as the regression test, and noted in the code summary; an unclear rule goes to the owner first | BR7.1 |

## Recovery

Tests run on worker copies and reset by existing commands; no data repair is needed. Main local data is untouched unless the owner approves the full check, which empties it (`npm run db:seed` refills it).
