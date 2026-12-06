# Reliability Design: U5 Missing two-at-once and clock-change tests

## Context

Implements NFR1.2, NFR2.3, NFR2.4, NFR3.1, NFR4.2, NFR4.3, NFR6.13 and NFR6.14 (`reliability-requirements.md`), with `functional-spec.md` W1 to W4 and `rules.md`.

## R1 Forced overlap, both orders (NFR2.3, NFR2.4)

Every two-at-once case follows W1: session A opens a transaction, runs its command and stops while holding the lock named in the rule (event row for checklist and cancellation cases; task row for the two done marks; the weekend's slot places for pick cases). Session B starts the other command and the test waits until B shows as waiting on A. A commits, B finishes. The test then asserts B's exact answer, the final state from the rule, and the common invariants: no database error, nothing half done, and for picks BR4.7 through the existing invariant check. The case runs again with A and B swapped. A case written as a function of the order, called twice, keeps the two runs identical in setup.

## R2 Clock-change dates (NFR4.2, NFR4.3)

A small helper in the new support code finds the next March and October clock-change Sundays after today in Europe/Budapest (asking the database for the zone rules, not hard-coding dates) and builds the day before, the change day and the day after. Checks that take a `now` argument get it explicitly; others run under the moved clock. Give-up tests derive both moments from the slot's own start (start minus 24 hours, plus and minus one minute), never from now. Animal-care tests create the slots in the school year holding each change, creating an animal calendar where a year has none. 

Moved-clock run (NFR4.2): `npm run test:database:moved-clock -- <pretend date> --name-pattern "in worker_N" <the new test files>` (N matches the worker copy the files run in; without a worker pattern the command needs `--wipe-app-data` and the owner's approval). It needs the libfaketime package in `~/.cache/waldorf-moved-clock/` or named by `MOVED_CLOCK_LIBFAKETIME_DEB`. Each new test group's name contains `in worker_N` so the pattern selects it. Because the helper finds the next change after the pretend date, the normal and moved runs test different change dates by design; both must pass. Run it once with a pretend date before the March change and once after it, so both the spring and autumn paths are seen.

## R3 Shared helpers (NFR3.1)

The pick race helpers needed by the new file move from `tests/database/swaps-races.test.ts` into a support file beside it and are imported by both; the move changes no assertion, and both files are run before and after to show identical results.

## R4 Existing tests stay green (NFR6.13)

No existing test is edited except the give-up too-late test, and only if it pins 24 real hours rather than the slot-relative cut-off.

## R5 Defects (NFR6.14)

A failing new test against a current rule stops that test; the fix is a new forward-only migration after `20261083`, the test stays as its regression test, and the code summary records it. A rule found unclear goes to the owner first.
