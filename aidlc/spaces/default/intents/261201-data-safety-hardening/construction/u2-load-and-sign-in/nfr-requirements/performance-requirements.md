# Performance Requirements: U2 Spreadsheet load and sign-in after removal

## Context

Sources: NFR6 in `requirements.md` (existing behaviour unchanged); the functional design (`functional-spec.md` W1, W2, W5, W6, W8; `rules.md` BR1.1, BR2.3, BR2.5, BR3.1, BR5.3). The app runs locally on the owner's computer; there is no hosted load. Targets are measured on the local stack by the database and end-to-end tests.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.1 | The block check adds one lookup per loaded row | Loading a family row adds one keyed lookup of the blocked-name list (unique on community and fingerprint) and one per-key lock; no scan of the list | Review of the migration; the existing load tests still pass |
| NFR6.2 | The key check runs once per load run and once per anonymise-or-delete run | The load checks the key before its first row (W1), not per row; the run checks it once | Load and run tests assert one check (a wrong key stops before any row) |
| NFR6.3 | Fingerprints are cheap to make | One HMAC-SHA256 over a short name per row or per run; no extra round trip to the database to make it | Unit tests of the shared fingerprint function |
| NFR6.4 | Sign-in service deletion happens after commit and does not hold database locks | The run, the removal alone and the replaced-account acceptance commit first; deletion calls run afterwards, one at a time, each with a 10-second time limit | End-to-end test with the sign-in service stopped: the action still answers and the erasure stays pending |
| NFR6.5 | The address check stays one query path | The two new steps of the shared address check (held by a removed family, pending erasure) are keyed lookups; the existing invitation, profile and e-mail change timing tests still pass | Existing timing tests; review of the migration |

## Resource constraints

Two new small tables (blocked names, erasures) and one link table (kept account per removed member), each bounded by the number of families or parents. No background job.
