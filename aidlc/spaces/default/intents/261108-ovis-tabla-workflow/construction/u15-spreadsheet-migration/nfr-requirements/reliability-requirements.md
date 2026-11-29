# Reliability Requirements: u15-spreadsheet-migration

Sources: `functional-spec.md` and `rules.md` of this Unit, `requirements.md` (NFR5, NFR11), `contract-summary.md` (C17) and `technology-stack.md`.

There is no availability target: the command runs only when the owner starts it.

| ID | Requirement | Pass criterion |
|---|---|---|
| NFR5.1 | Each family, task and book is stored in one all-or-nothing step, so a stopped run or lost connection leaves only whole records (BR180.13). The run then ends non-zero and does not retry by itself. | A test breaks the connection part-way, then runs again and finds every record once and complete. |
| NFR5.2 | A second run over the same or a re-sorted sheet adds and changes nothing, and two loads of the same record at the same moment store it once (BR180.12, BR180.18). | The second-run test and the "two people at once" test for each load function. |
| NFR5.3 | A failed whole-run check (layout, mapping, parent count, input limits, guard) writes nothing (BR180.2 to BR180.4). | Each such test compares record counts before and after. |
| NFR11.1 | Loaded records are covered by the existing removal and anonymisation of leaving families, including a book owned by a parent without an account (BR180.19). | Removal tests over loaded records, including the same-moment cases. |

## Recovery

A bad trial load is undone by starting the local data again. A reset alone is not enough, because it also removes the community and its working groups:

1. Run the existing reset command with its confirmation (`--yes`).
2. Run the sample-data seed, which is the only local way to create a community.
3. Add any working group that the mapping file names and the seed did not create.
4. Check that no sign-in account uses an address from the parent tab (W2 step 3). The reset removes only the sign-in accounts whose address starts with `public.`, so one made by accepting an invitation survives it. Delete each leftover account by its exact address with the command under "Starting over" in `README.md` (`docker exec` of `psql` in the local database container).
5. Run the load again.

The reset empties every table of the default schema, the audit log included, not only the loaded records; of the sign-in accounts it removes only those named above. No backup requirement applies, because the local stack holds no real data for go-live. The workbook is only read.
