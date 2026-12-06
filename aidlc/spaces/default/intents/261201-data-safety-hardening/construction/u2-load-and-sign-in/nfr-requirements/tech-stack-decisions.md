# Tech Stack Decisions: U2 Spreadsheet load and sign-in after removal

## Context

Sources: the code knowledge base's `technology-stack.md` (Postgres 17 and the sign-in service in the Supabase CLI local stack, TypeScript, Next.js, `node --test` database tests with `pg`), the team code style, and the functional design (`functional-spec.md` D1 to D7; `rules.md` BR1 to BR5). Requirements: NFR1 to NFR6 in `requirements.md`.

## Decisions

| Area | Decision | Rationale |
|---|---|---|
| New technology | None | Node's built-in crypto module and the existing admin client cover everything |
| Fingerprint | One shared TypeScript function using HMAC-SHA256 from `node:crypto`, used by the load script and the app server | One definition of comparison form and fingerprint (BR1.1); keeps the key out of the database (D1) |
| Key setting | `FAMILY_FINGERPRINT_KEY` in the local settings file, at least 32 random bytes; a create command and an explicit replace command | Local setting, never committed (NFR5.1, BR1.2) |
| Key check value | Stored once in a one-row table in the database; compared in each load run and anonymise-or-delete run | Detects a different key before any write (BR1.3, BR1.4) |
| Blocked names, erasures, kept links | New tables with row-level security on and no read policy for application roles; written only by named functions | Team code style (NFR5.8) |
| Sign-in deletion | `deleteUser` on the existing `AdminAccess` port (`src/identity/admin-client.ts`), called after commit, one at a time, with a 10-second time limit per call | Owner's answer Q4 A; keeps the service key on the server (NFR5.9, NFR6.4) |
| Retry | A super-admin action on the data protection page; no background job | No job runner exists locally; Q4 A asked for a pending list and retry (NFR6.10) |
| Migration | Forward-only migration files after the latest one, each changed function copied from its latest definition; may be split along the delivery order (FR3, FR5, FR4) | Team deployment rule |
| Tests | New files in `tests/database/` with the existing support helpers; end-to-end tests against the local stack's sign-in service; unit tests colocated with the fingerprint function | Existing patterns |

## Alternatives rejected

- Key stored in the database (for example in a vault): the database could then make fingerprints itself, but a key that can be "missing" or "different" (FR3.3, FR3.4) fits only a key kept outside it (D1).
- Deleting sign-in users with direct SQL in the database: faster, but the owner chose the service's admin API (Q4 A), which also clears sessions the service manages.
- Automatic background retry: needs a job runner the local setup does not have.
