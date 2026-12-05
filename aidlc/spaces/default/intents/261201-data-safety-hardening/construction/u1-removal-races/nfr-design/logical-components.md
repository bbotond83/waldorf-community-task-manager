# Logical Components: U1 Removal races and lock order

## Sources

`functional-spec.md` ("Functions changed"), `tech-stack-decisions.md`, `performance-requirements.md`, `security-requirements.md`, `scalability-requirements.md`, `reliability-requirements.md`, `observability-requirements.md`.

## Components

Everything U1 changes lives in the one local Postgres database of the existing app. There is no new service or process.

| Component | Role in U1 | Failure domain and blast radius |
|---|---|---|
| Shared entry (`platform_idempotency_check`, new overload) | Takes the caller's and named families' standing locks in key order | Every command with a key passes here; the old three-input form is unchanged, so a fault in the new overload affects only the six FR1 commands |
| FR1 commands (`duty_reassign`, `library_book_add`, `library_book_change`, `event_role_save`, `todo_pull_to_event` via `checklist_add_task`, `grant_change`) | Name another family; re-check status after locks | One command call; rolls back on failure |
| Removals (`parent_remove`, `family_archive_core`, `lifecycle_run`, `lifecycle_run_core`) | One-pass duty and place lock; lighter family and parent row lock | One removal; rolls back on failure |
| Removal steps (`events_removal_apply`, `library_removal_apply`, `dutychanges_removal_apply`, `recurring_duties_removal_apply`) | Choose-lock-choose loop; lighter family row lock | Inside the removal's transaction |
| Swap expiry run (`dutychanges_swap_expiry_check`) | Choose-lock-choose loop | One scheduled run; the next run repeats it |
| Application result mapping (`isRetryable` in `src/runtime/database/client.ts`) | Adds `55P03` ("lock not available") to the codes that give the existing "try again" result | Every screen that calls the database; the change only adds one retryable code |

## Shared resources

- The per-family standing lock keys, shared by every command and removal of that family.
- The duty and place rows, shared by swaps, cancellations, removals and reassignments, always locked duties then places, ascending.

## Isolation

Each change stays inside one transaction; there is no cross-request state. A failure in one family's removal never touches another family's locks except the duties and places of their shared open requests.
