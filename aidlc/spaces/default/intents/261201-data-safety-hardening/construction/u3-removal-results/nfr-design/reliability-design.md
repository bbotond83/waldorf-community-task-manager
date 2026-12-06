# Reliability Design: U3 Removal results and small leaks

## Context

Sources: `reliability-requirements.md` (NFR1.1, 2.1, 3.1, 4.1, 6.7 to 6.13). Reliability here means refused work leaves nothing behind and the trial agrees with the run.

## Design

| NFR | Design |
|---|---|
| NFR1.1 | Each changed rule (BR5, BR6, BR7) gets the fixed six-case test list; BR8 gets one pinning test. Cases that cannot apply carry a written reason in the test file header. |
| NFR2.1 | Overlap tests hold one action at a named lock (the U5 helper) and start the other, both orders. Added from the design review: two list reads at once, and a list read against a run of the same family. |
| NFR3.1 | Every new test file is added to its `test:database:*` script and `scripts/db/shuffled-tests.ts`; after editing, every listed file is checked to exist. `npm run verify:local` with TMPDIR and env set, leftover servers stopped. |
| NFR4.1 | New tests build their own dates; they run under `test:database:moved-clock`. |
| NFR6.7 | The run compares the expected outcome after its steps. On a difference it raises `LIFECYCLE_OUTCOME_CHANGED` through the refusal path, so the whole transaction, including the stored answer and audit row, rolls back. The same key can be used again. |
| NFR6.8 | The trial is one sub-block with its own exception handler. An error or lock timeout caught by the handler rolls the sub-block back and returns the plain outcome. A cancelled query such as a statement timeout is not caught by `when others`; it aborts the read with an error, which the screen shows as a failed read, and a test covers it. A test forces a failing trial and checks rows, audit, notices and locks are as before. |
| NFR6.9 | The clearing of the family's parents' skipped rows moves inside the recurring-duties step, so the trial and the run execute the same code. One test uses a family whose only reference is such a row. |
| NFR6.10 | Locks are taken inside the sub-block per family in team order (family, tasks ascending, assignments ascending) and released at its end; none is held across families. |
| NFR6.11 | One set of outcome words is written once in the migration and once in the TypeScript type, with a test that compares them. `lifecycle_run` and `lifecycle_run_core` are dropped and recreated as in `20261081` because their signatures change. |
| NFR6.12 | Tests that pin the old message or confirmation text change in the same pull request. |
| NFR6.13 | The migration finds the old constraint by catalogue lookup, replaces it with a named one, and clears account ids on rows already flagged removed in the same file. `recurring-core.test.ts` changes with it. A test covers rows in each state. |

## Recovery

A refused or failed write rolls back; the caller retries with the same key. A lost answer is reported as unknown and is safe to repeat.
