# Observability Design: U2 Spreadsheet load and sign-in after removal

## Context

Implements NFR6.14, NFR6.15 and NFR5.10 (`observability-requirements.md`). No hosted site exists, so there are no dashboards, alerts or SLOs (team deployment rule). Observability means the owner sees what was blocked and what still waits, without personal data. Settles the NFR requirements review's point R-06.

## O1 Load report (NFR6.14)

- A blocked row is reported by its row number with the reason `family_blocked` and the Hungarian text that an earlier removal blocked it (BR2.4). The report names no family and no address.
- A missing or malformed key stops the run with `fingerprint_key_invalid` before any row; a different key stops it the same way after the database's `FINGERPRINT_KEY_MISMATCH`. The text names the setting, never its value.
- Tests with the invented workbook assert both cases and that the report contains neither the key nor any family name from a blocked row.

## O2 Pending erasures (NFR6.15)

- The data protection page lists each pending erasure to the super admin: reason, attempts, last try, failure kind and, for `rejected`, the status. It shows no address; the account is named by its parent's name only while the parent record still exists, otherwise as "removed member". The list reuses the page's existing styles.
- The original action's message says it succeeded and, when any erasure failed or was not called within the budget, how many addresses are not erased yet and that they are on the data protection page.
- Page test and the FR5.6 end-to-end test cover both.

## O3 Logs and audit (NFR5.10; review R-06)

- A failed deletion emits one line through the existing security event emitter (`src/identity/events.ts`): a new event code `sign_in_erasure_failed`, subject `{ account }` (written as the existing keyed hash, never the raw id), and code `unavailable` or `rejected:<status>`. A done erasure emits `sign_in_erasure_done` the same way. No address, user id, response body or error text from the sign-in service is logged.
- The admin client's own answers already carry only kind, status and code, never the address; the erasure code passes on no other field.
- Audit rows and stored command results of the new and changed commands hold ids only. A database test reads the audit and stored-result rows after a run, a removal alone and an acceptance at another address and asserts that no test address appears. A unit test captures the emitter's output for a failed deletion and asserts it holds only the event, time, hashed subject and code.

Read with NFR5.10: "server error logs name the erasure id" is met by the hashed account, which identifies the same erasure (one per account) without putting a raw id in the log, and matches every other security event line.

## Dashboards and alerts

None: no hosted site exists.
