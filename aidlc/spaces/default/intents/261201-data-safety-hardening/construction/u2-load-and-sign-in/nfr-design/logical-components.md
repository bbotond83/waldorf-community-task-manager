# Logical Components: U2 Spreadsheet load and sign-in after removal

## Context

Where the NFR patterns of this unit sit. Sources: `functional-spec.md` D1 to D7 and W1 to W8, and the NFR design files here. No component catalogue exists for this work; the code knowledge base and a read of the code stand in. Names marked (new) are working names that code generation may adjust.

## Components

| Component | Kind | Change | NFR patterns |
|---|---|---|---|
| Fingerprint module under `src/` (new) | TypeScript, shared by script and server | key read and check, fingerprint, check value, comparison form | S1, P3 |
| `scripts/spreadsheet-load/source-keys.ts`, `tidy.ts` | load script | family key from the fingerprint; comparison form re-exported | S1, O1 |
| Load runner and report | load script | key check before the first row; `family_blocked` rows | P2, O1 |
| Key create and replace commands (new) | scripts | write a key once; replace the check value with confirmation | S1, S3 |
| `fingerprint_key_check` (new) and its internal check step | table, database helper | stored check value; first-use race | S2, P2 |
| `blocked_family_names` (new) | table | keyed blocks | P1, scalability |
| `migration_load_family` | database function | key check, per-key lock, block check | S2, P1, R5 |
| Anonymise-or-delete run | database function | key check, locks, blocks, erasures, load record deleted | S2, R1, R5 |
| `removed_member_accounts` (new) | table | kept link written at removal | S4, scalability |
| `sign_in_erasures` (new) with retry start, `erasure_done`, `erasure_failed` | table, database functions | pending list, safe repeat | S4, R3, R4 |
| Shared address check | database helper | two new steps, super-admin-only answers | S4, P5 |
| Invitation acceptance (`src/identity/invitations.ts`, `invitation_accept`) | server, database function | reuse and replacement paths | S5, R6 |
| Erasure runner (new) next to the identity code | server | post-commit deletes, answer mapping, budget, events | R1, R2, R3, P4, O3 |
| `AdminAccess` (`src/identity/admin-client.ts`) | server port | unchanged except two names added to `ADMIN_FUNCTIONS` | S4, S5, R2 |
| Security event emitter (`src/identity/events.ts`) | server | two new event codes | O3 |
| Data protection page (`app/admin/adatvedelem`) | screen | pending list and retry, existing styles | O2 |

## Failure domains

- **Sign-in service down or slow:** only the post-commit deletions fail; every database change is already committed, and the erasures wait on the page. Sign-in for other parents is affected only as much as the service itself is.
- **Key missing or different:** load and run refuse before any write; everything else in the app works, including removal, restore and invitations (they make no fingerprints).
- **A fault in the address check:** affects invitations, profile and e-mail change only, and refuses rather than allows, because each step can only add a refusal.

## Shared resources

- The per-key advisory lock is shared by the load and the run; the order in `reliability-design.md`, R5 keeps them compatible with the team's family, task, assignment order.
- The family's standing lock, taken by the shared idempotency entry, is shared with U1's removal steps; the kept-link write runs inside the existing removal, so it adds no new lock.
- The sign-in service is shared with every sign-in; deletions run one at a time and within the 20-second budget, so they never flood it.
