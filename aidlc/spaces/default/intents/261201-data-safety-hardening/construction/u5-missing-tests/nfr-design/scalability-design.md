# Scalability Design: U5 Missing two-at-once and clock-change tests

## Context

Implements NFR2.2 and NFR3.4 (`scalability-requirements.md`).

## Design

- Each race case uses exactly two sessions on the worker copy (NFR2.2).
- Each new file gets one line in its `test:database:*` script and one in `scripts/db/shuffled-tests.ts`; after editing, a check confirms every listed path exists (NFR3.4). Nothing grows with community size.
