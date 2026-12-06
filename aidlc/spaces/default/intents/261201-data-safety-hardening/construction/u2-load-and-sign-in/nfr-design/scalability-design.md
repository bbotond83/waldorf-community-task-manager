# Scalability Design: U2 Spreadsheet load and sign-in after removal

## Context

Implements NFR6.6 to NFR6.8 (`scalability-requirements.md`). One small community (a few hundred parents) runs the app locally. Nothing here grows with daily activity; growth follows removals only.

## Tables and their bounds

| Table | Bound | Design |
|---|---|---|
| `blocked_family_names` (NFR6.6) | at most two rows per deleted or anonymised family | unique (community, fingerprint); the run inserts with `on conflict do nothing`, so the same name twice, or loaded name equal to current name, adds one row |
| `sign_in_erasures` (NFR6.7) | one row per account being erased, deleted when done | unique on account; a run over a two-parent family writes two rows and the server calls the service one at a time |
| `removed_member_accounts` (NFR6.8) | one row per removed member with an account | primary key on parent, unique on account; deleted at acceptance or erasure |

## Scaling approach

No scaling work: the app runs as one server on the owner's computer. All lookups are keyed (`performance-design.md`, P1 and P5), so the tables can grow by orders of magnitude before any lookup slows. No partitioning, cache or queue.

## Checks

The run test blocks the same name twice and asserts one row; the two-parent run test asserts two erasures; the retry test empties the list; removal, acceptance and run tests assert the kept-link rows.
