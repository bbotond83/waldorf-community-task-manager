# Performance Design: U5 Missing two-at-once and clock-change tests

## Context

Implements NFR3.2, NFR3.3 and NFR6.12 (`performance-requirements.md`).

## P1 Short, bounded waits (NFR3.2)

A held lock is released as soon as the second session is seen waiting (it shows as waiting on a lock in the database's activity view). The wait loop polls briefly and fails the test with a clear message at a fixed timeout; there are no fixed sleeps. Each case holds the lock for the shortest time that proves the overlap.

## P2 Small data per file (NFR3.3)

Each new file builds one small community (a few families, one event or one picking week) on its worker copy through the existing support helpers, and shares setup across cases of the same file where the cases do not change each other's data.

## P3 No product change (NFR6.12)

No migration and no edit of any existing timing test unless a test finds a defect (BR7.1).
