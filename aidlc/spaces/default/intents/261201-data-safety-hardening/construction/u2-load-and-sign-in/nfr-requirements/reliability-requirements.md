# Reliability Requirements: U2 Spreadsheet load and sign-in after removal

## Context

Sources: NFR1 to NFR4 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` W1 to W8, its test table and end-to-end tests; `rules.md` BR2.5, BR4.4, BR5.3, BR5.4). The app runs locally; reliability here means the data stays correct, failures are recorded, and the checks stay green.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR1.1 | Every new or changed rule has the fixed test list | Each row of the functional design's test table has allowed, refused, out of reach, outdated screen, repeated click and two at once, or the recorded reason a case cannot apply | Review of the new test files against the table |
| NFR2.1 | Two-at-once tests force the overlap | Load against run on one fingerprint, each order forced by holding the per-key lock; two first key checks with different values; run against acceptance of a held address; two retries of one erasure; invitation to a held address against the run. Sending both at once and leaving the order to chance does not count | The forced tests named in the test table |
| NFR3.1 | The full checks pass | `npm run verify:local` and the shuffled database run pass; coverage stays at least 80% for lines, branches and functions; every new test file is in its `test:database:*` script and the shuffled run, and every listed file exists | The verification command recorded for this work |
| NFR4.1 | Tests do not depend on today's date | New tests set up their own dates relative to today or use the shared date helpers, and pass with the clock moved | `test:database:moved-clock` on the new files |
| NFR6.9 | A failed sign-in deletion never undoes the action | The run, the removal alone and the replaced-account acceptance stay committed when the sign-in service is unavailable, refuses, or exceeds its 10-second limit; the erasure stays pending with its attempt count, time and failure kind (`unavailable` or `rejected`) | FR5.6 and FR5.7 end-to-end test with the service stopped |
| NFR6.10 | Retry is safe to repeat | "Already gone" counts as done; done twice answers done; two retries at once delete the erasure once. Retry is started by the super admin from the data protection page; there is no automatic retry | Erasure tests (repeated click, two at once) |
| NFR6.11 | Load and run cannot get stuck on each other | Fixed lock order: the run takes fingerprint locks after the family row and before task or assignment rows, ascending; the load takes its one fingerprint lock before creating rows (BR2.5) | Forced two-at-once test in both orders; the existing lock timing tests pass unchanged |
| NFR6.12 | A failed acceptance can be repeated | A failure at any point of a reuse acceptance leaves the parent able to accept the same invitation again and finish | Acceptance test that fails after commit, then succeeds |
| NFR6.13 | Existing behaviour not named in FR3 to FR5 is unchanged | Removal, restore, swap and load behaviour stays as today; tests that pin the replaced behaviour (the address staying taken after removal; the old unkeyed source key) change in the same pull request, and only those | Full database run; the change summary lists every changed existing test |

## Recovery

A refused write rolls back and changes nothing. A pending erasure is visible to the super admin and is retried by hand. A lost key is replaced only through the explicit replace command, which warns that earlier blocks stop matching (BR1.2). No real data exists locally; local data is reset by the existing commands.
