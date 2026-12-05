# Reliability Requirements: U4 Access, privacy and helper limit

## Context

Sources: NFR1 to NFR4 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` D4, W3 to W5 and its test table; `rules.md` BR3.1 to BR3.4); the design review's points on the seed and test setups. The app runs locally; reliability here means the data stays correct and the checks stay green.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR1.1 | Every changed rule has the fixed test list | BR1, BR2.1, BR2.3, BR2.4, BR3.1/BR3.3 and BR3.2 each have allowed, refused, out of reach, outdated screen, repeated click and two at once, or a recorded reason a case cannot apply (as in the functional design's test table) | Review of the new test files against the table |
| NFR2.1 | Two-at-once helper-limit tests force the overlap | Two writes for the last place: the first is held after its count while the second starts, and each order is run on purpose; a lower-the-limit and a claim are run in both forced orders. Sending both at once and leaving the order to chance does not count | The forced tests named in the functional design |
| NFR3.1 | The full checks pass | `npm run verify:local` and the shuffled database run pass; coverage stays at least 80% for lines, branches and functions; every new test file is in its `test:database:*` script and the shuffled run, and every listed file exists | The verification command recorded for this work |
| NFR4.1 | Tests do not depend on today's date | New tests set up their own event dates relative to today or use the shared date helpers, and pass with the clock moved | `test:database:moved-clock` on the new files |
| NFR6.5 | Removal keeps working | Anonymising a claimant on a full task, and on a task over its limit made by a test, succeeds and leaves the place taken | W5 tests |
| NFR6.6 | Existing writers keep working under the guard | `checklist_claim`, `checklist_claim_typed` and `checklist_add_task` (used by the to-do pull with a claimant) all still succeed and refuse exactly as today | Existing tests plus one new test: a to-do pull with a claimant succeeds |
| NFR6.7 | The invented-data seed can run twice | A second seed run on the same database skips existing claims as it does today and fails nothing. The guard ignores a row that would be skipped as a duplicate, or the seed skips existing claims before inserting; code generation picks one and records why | Test or check that runs the seed twice |
| NFR6.8 | Test setups that over-fill tasks are fixed in the same change | Every direct claim insert in `tests/database` that puts more claims on a task than its limit raises that task's limit in its setup. Only setup lines change; no assertion about behaviour changes | Code generation lists each changed setup in its summary; the full database run passes |

## Recovery

A refused write rolls back and changes nothing; the caller gets its normal answer and may try again. No data repair is needed: no real data exists, and local data is reset by the existing commands.
