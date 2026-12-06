# Security Design: U3 Removal results and small leaks

## Context

Sources: `security-requirements.md` (NFR5.1 to NFR5.8) and the functional design (BR1, BR5 to BR8). No new role, table or screen. Defence in depth stays as today: row-level security, then the named function's own caller check, then the application's authorization.

## Design

| NFR | Design |
|---|---|
| NFR5.1 | `lifecycle_list` and `lifecycle_run` keep their super-admin check as the first step; the trial helper is internal, has no grant to any role, and is called only from `lifecycle_list` after that check. |
| NFR5.2 | The trial runs inside a sub-block that always ends in a deliberate exception, so every write rolls back. It calls the run's steps; no audit or notice switch exists, so the rollback alone removes any audit row or notice they write. The code plan names exactly which steps the trial runs, because most of the run is inline in `lifecycle_run_core` and may need to be moved into a shared step. It returns only the outcome word. |
| NFR5.3 | The assign wrapper reads the task's group without a lock. For a caller who is not a super admin and does not reach that group, every missing, existing or other-community family gives the same refusal, built from one code path so the fields match. For a caller who reaches the group, the standing check is scoped to the caller's community. No row lock is added (team rule). |
| NFR5.4 | The open-request answer keeps the code-only body; a pinning test fixes it. |
| NFR5.5 | The run's recurring-duties step clears the account id of the removed parent (or all parents of an anonymised or deleted family) on skipped rows; the constraint requires an account id only while the removed flag is false. A guard test matches every column ending in account id. |
| NFR5.6 | The unknown-outcome and changed-outcome messages are fixed Hungarian texts in `src/data/copy.ts`; the log line keeps operation, code and request key only. |
| NFR5.7 | Each new or replaced function starts with `revoke all`, then an explicit `grant execute` to the same roles as before. The two catalogue tests are extended. |
| NFR5.8 | The idempotency record stays unique on account, operation and key; the stable key `remove:<kind>:<id>:v<version>` does not change who can replay. |

## Threat view

Probing by outcome comparison is closed because the expected outcome only narrows what a run may do (a mismatch aborts). A forged value cannot widen a run.
