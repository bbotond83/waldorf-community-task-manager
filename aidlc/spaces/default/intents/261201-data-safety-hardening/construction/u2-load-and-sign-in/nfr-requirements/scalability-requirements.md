# Scalability Requirements: U2 Spreadsheet load and sign-in after removal

## Context

Sources: NFR6 in `requirements.md`; the functional design (`entities.md`, `functional-spec.md` W2, W5, W6). One small community uses the app (a few hundred parents); it runs locally today.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.6 | The blocked-name list grows only with deleted or anonymised families | At most two rows per deleted or anonymised family (loaded name and current name; duplicates add nothing); lookups stay keyed | Unique constraint on community and fingerprint; run test that blocks the same name twice |
| NFR6.7 | Erasures stay few and short-lived | One row per account being erased; deleted when the sign-in service confirms. A run with several members makes one row each and calls the service one at a time | Run test with a two-parent family; retry test empties the list |
| NFR6.8 | The kept-link table holds only removed members with an account | One row per removed member that had an account; deleted at acceptance or erasure | Removal, acceptance and run tests assert the rows |

## Growth

Nothing in U2 grows with community activity; growth follows removals only. No capacity planning is needed.
