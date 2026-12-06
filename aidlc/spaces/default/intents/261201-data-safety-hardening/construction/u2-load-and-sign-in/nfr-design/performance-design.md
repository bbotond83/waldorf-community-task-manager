# Performance Design: U2 Spreadsheet load and sign-in after removal

## Context

Implements NFR6.1 to NFR6.5 (`performance-requirements.md`). The app runs locally; targets are checked by the database and end-to-end tests. Settles the NFR requirements review's point R-03 (total wait after commit).

## P1 One keyed lookup per loaded row (NFR6.1)

`blocked_family_names` has a unique index on (community, fingerprint). The load's block check is one equality lookup on that index after its one per-key lock (`reliability-design.md`, R5). No scan of the list.

## P2 Key checked once per run (NFR6.2)

- **Load:** the script calls the load key check once before its first row (W1). Each row still sends the check value, and `migration_load_family` compares it with the one stored row: a single-row primary-key read, no hashing in the database.
- **Run:** one comparison at the start, before any write.

## P3 Fingerprints made in the app (NFR6.3)

One HMAC-SHA256 over a short name per row (load) or per run (current name), in Node's built-in crypto. The key bytes are decoded once when the setting is read, not per call. No database round trip makes a fingerprint.

## P4 Deletions after commit, within a budget (NFR6.4; review R-03)

Deletions run one at a time after the commit, each with the admin client's 8-second limit (`reliability-design.md`, R2). One action waits at most 20 seconds in all for its deletions: before each call the server checks the time spent; once the budget is used, the remaining erasures are not called and stay pending with no attempt recorded. The action's message counts them with the failed ones.

Worst case for a family with several members: 20 seconds plus one call in progress, about 28 seconds. Families have at most a few parents, so the budget is rarely reached; it bounds the wait when the sign-in service hangs. The end-to-end test with the service stopped asserts that the action answers and the erasures are listed. A unit test with an injected clock and a fake admin client asserts that calls stop once the budget is used and the rest stay pending with no attempt.

## P5 Address check stays one path (NFR6.5)

The two new steps of the shared address check (held by a removed family, pending erasure) are equality lookups on indexed address columns joined from `removed_member_accounts` and `sign_in_erasures` to the account. Both tables hold only removed members, so the lookups touch few rows. The existing invitation, profile and e-mail change timing tests pass unchanged.

## Budgets

| Path | Budget | How it is checked |
|---|---|---|
| Load per row | one index lookup, one advisory lock, one single-row read added | review of the migration; existing load tests |
| Run | two fingerprint locks, at most two inserts, one row per kept account | run tests |
| Post-commit deletions | 8 s per call, 20 s per action | end-to-end test with the service stopped |
