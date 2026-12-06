# Performance Requirements: U5 Missing two-at-once and clock-change tests

## Context

Sources: NFR3 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` W1, W3). The unit adds tests, not product code, so performance means the test run stays usable. The app runs locally.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR3.2 | Forced-overlap tests wait on purpose, briefly | Each test holds a lock only until the other session is seen waiting, then releases; no fixed long sleeps. A wait that does not end within the helper's timeout fails the test instead of hanging | Review of the new tests; the shuffled run finishes |
| NFR3.3 | New tests keep the database run practical | Each new file creates only its own small data on a worker copy and reuses the existing support helpers | Review; the full database run |
| NFR6.12 | No product behaviour changes | No timing test of an existing function changes; none is edited to pass | Existing timing tests stay green |

## Resource constraints

No new table, column, index or job.
