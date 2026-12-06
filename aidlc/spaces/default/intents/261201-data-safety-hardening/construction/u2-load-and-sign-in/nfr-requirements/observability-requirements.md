# Observability Requirements: U2 Spreadsheet load and sign-in after removal

## Context

Sources: NFR5 and NFR6 in `requirements.md`; the functional design (`functional-spec.md` W2, W5, W6; `rules.md` BR2.4, BR5.3, BR5.7). The app runs locally; there is no hosted monitoring. Observability here means the owner can see what was blocked and what still waits, without any personal data in logs.

## Requirements

| ID | Requirement | Target | How it is checked |
|---|---|---|---|
| NFR6.14 | The load report shows blocked rows | A blocked row appears with its row number and the reason `family_blocked`; a key problem stops the run with `fingerprint_key_invalid`. The report names no family and no address | Load report tests with the invented workbook |
| NFR6.15 | Pending erasures are visible | The data protection page lists pending erasures (reason, attempts, last try, failure kind) to the super admin; the original action's message says how many addresses are not erased yet | Page test and FR5.6 end-to-end test |
| NFR5.10 | Logs and audit hold no address and no key | Audit rows and stored command results of the new and changed commands hold ids only; server error logs for sign-in deletion name the erasure id, not the address | Test that reads the audit and stored-result rows after a run; review of the logging calls |

## Dashboards and alerts

None: no hosted site exists (team deployment rule).
