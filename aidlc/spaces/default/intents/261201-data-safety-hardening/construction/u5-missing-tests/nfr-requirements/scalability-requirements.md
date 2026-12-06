# Scalability Requirements: U5 Missing two-at-once and clock-change tests

## Context

Sources: NFR2 and NFR3 in `requirements.md`. One small community uses the app locally; U5 adds tests only.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR2.2 | Overlap tests stay at two sessions | Each case forces two sessions (one holds the lock, one waits); both orders are run | Review of the new tests |
| NFR3.4 | New files fit the run structure | Each new file is listed in its `test:database:*` script and in `scripts/db/shuffled-tests.ts`, and every listed path exists | Path check after editing the lists |

## Growth

Nothing grows with community size. No capacity planning is needed.
