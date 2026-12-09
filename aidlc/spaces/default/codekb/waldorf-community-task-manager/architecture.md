# Architecture

Migration shorthand used across this knowledge base: `Mnnn` is the file in `supabase/migrations/` whose name starts with `20261nnn` (`M073` is `20261073_removal_and_anonymisation.sql`).

## System Overview

One Next.js application over one Supabase stack (Postgres, sign-in service, data API, local mail catcher). Business rules live in Postgres as named `security definer` functions behind row-level security. TypeScript layers authorize, translate and present.

## Architectural Style

A layered monolith with the database as the domain layer. Evidence: one npm package, one runtime composition (src/runtime/composition.ts), and writes through database functions.

## Component Relationships

```mermaid
flowchart TD
  Browser --> Proxy[proxy.ts]
  Proxy --> Web[app routes and server actions]
  Web --> Facades[src/application]
  Web --> Prod[src/runtime/production]
  Web --> Identity[src/identity]
  Facades --> Policy[src/access]
  Web --> Ports[src/data]
  Ports --> DB[(Postgres functions and RLS)]
  Prod --> Ports
  Identity --> DB
  Identity --> Mail[Mail server]
  Load[scripts/spreadsheet-load] --> DB
  Tools[scripts/db] --> DB
```

Text fallback: the browser passes through proxy.ts to the Next.js routes and server actions. These use application facades (which use the access policy), data ports, production access resolution and identity. Data ports and identity reach Postgres. The spreadsheet load and database tools reach Postgres directly. This is a simplified view; the exact wiring of ports into facades was not traced.

## Data Flow

1. `proxy.ts` sets a nonce-based content security policy and renews or clears session cookies.
2. A page or server action resolves who the caller is, then calls an application facade.
3. A data port calls a named database function through the Supabase client (src/data/gateway.ts).
4. The function checks the session and caller, applies the rule, and returns a result envelope. Expected refusals travel through SQLSTATE `U3R00`.

## Access Model

- `readAccessContext` (src/data/session.ts:61-107) reads session state, grants and the linked parent. `parent` is set only for an active parent in an active family.
- The parent area also needs a `parent` grant on that family (`holdsParentRole`, src/runtime/production/access.ts:94-106, used at 144).
- The coordinator area needs a `group_admin` grant plus the linked parent, with no parent grant (`usableGroupGrants`, access.ts:109-114; `resolveAdminAccess`, 167-205).
- The database applies the same coordinator condition (`has_current_role_scope`, M047:164-172; `has_core_scope`, 175-179). Personal commands use `current_parent_id`, which does need the parent grant (M047:146-156).

## Concurrency and Idempotency

- Commands take an idempotency key. `platform_idempotency_check` returns replay or conflict for a repeated key.
- The same entry takes a shared "family standing" lock for the caller's own family (M073:78-101; `swap.respond` exempt). A removal takes it exclusively for the person or family being removed (M073:107-139). It does not protect a command that only names another person or family.
- Some commands instead share-lock the named family row and recheck status (`todo_task_save` M072:88; `migration_load_book` M074:391-398; `assignment_assign_core` M047:1926-1927).
- Team rule for bulk work: family row, then task rows ascending, then assignment rows ascending. Where code departs from it is in `code-quality-assessment.md`, as are the tests that limit new locks.
- A project rule says not to add row locks in wrapper functions only to check standing.

## Key Design Decisions

- Forward-only migrations: a function changes by being redefined in a new file, so only its latest definition counts.
- Removal is one transaction that runs per-domain clean-up steps in a fixed order (M073:631-649): rota planning, duty changes, duties, checklists, to-do, library, events, recurring duties, notifications, working groups, directory.
- Sign-in accounts are deactivated, not deleted, so their e-mail address stays reserved and stored. Tests record this as a documented exception for anonymisation (BR35.2; see `code-quality-assessment.md`).
- Notices are saved first and e-mail is sent later by `npm run timed:run`; nothing schedules it yet (README.md).
- Two notice producers coexist. The U4 helper `notification_notify_family` (M038:45-57) writes only the in-app notice; the U5 `notice_send` (M050:306-391) writes the notice and a queued e-mail row in `email_deliveries` in the same transaction. Sign-up confirmation, admin assignment and admin place removal still use the U4 helper (see `code-quality-assessment.md`, QA-36-05).
- Screens decide which actions to offer from read models (for example the duty `state`, the archive record), while the commands re-check the rule. When a read model lacks a field the command uses, the screen offers an action the command then refuses (QA-36-01, QA-36-07).

## Interaction Diagrams

### A parent command meeting a removal

```mermaid
sequenceDiagram
  participant P as Parent screen
  participant F as Command function
  participant L as Family standing lock
  participant R as Removal
  R->>L: take exclusive lock for removed family
  P->>F: command with idempotency key
  F->>L: ask for shared lock for own family
  Note over F,L: waits while the removal holds the lock
  R->>R: run clean-up steps and commit
  L-->>F: lock granted
  F->>F: read caller again
  F-->>P: refused, nothing written
```

Text fallback: a removed person's own command waits at the shared entry, then reads the caller after the removal committed and is refused. A command by another person that names the removed one does not wait here.

### Removing a family and later delete or anonymise

```mermaid
sequenceDiagram
  participant A as Super admin
  participant W as Admin screens
  participant D as Database
  participant S as Sign-in service
  A->>W: remove family
  W->>D: family_archive
  D->>D: lock rows, run 11 steps, deactivate accounts
  D-->>W: report with ended account ids
  W->>S: end sessions after commit
  A->>W: open data lifecycle page
  W->>D: lifecycle_list
  D-->>W: label delete or anonymise, computed before steps
  A->>W: confirm run
  W->>D: lifecycle_run
  D->>D: run steps again, then check references
  alt still referenced
    D->>D: anonymise rows and keep load record
  else nothing references the family
    D->>D: delete family rows and load record
  end
  D-->>W: outcome
```

Text fallback: removal archives the family and ends sign-ins. The list labels each archived family before the clean-up steps run; the run decides again after them, so a family labelled anonymise can be deleted.

### One-off spreadsheet load

```mermaid
sequenceDiagram
  participant O as Operator
  participant S as Load script
  participant D as Database
  O->>S: run load
  S->>D: migration_load_family with source key
  alt load record exists
    D-->>S: replayed or key conflict
  else no load record
    D->>D: check addresses, insert family and load record
    D-->>S: created
  end
  S->>D: load to-dos and books by source key
  S->>D: record run counts
```

Text fallback: a family row is skipped only while its load record exists. To-dos and books are recognised by a source key stored on the record itself.

### Duty sign-up and its confirmation

```mermaid
sequenceDiagram
  participant P as Parent duty detail
  participant A as signUpAction
  participant D as duty_sign_up
  participant C as duty_sign_up_core
  participant N as notification_after_place_added
  participant Q as notice_send
  P->>P: show form when state is available
  P->>A: submit
  A->>D: call with key and version
  D->>C: run checks
  C-->>D: refused DUTY_CLOSED when not open or started
  C-->>D: success with place id
  D->>N: confirm place
  N->>N: insert in-app notice only
  Note over N,Q: notice_send would also queue the e-mail row
```

Text fallback: the detail page offers the form from the view's `state`, which ignores `signup_open`. The command refuses a closed or started duty. A successful sign-up writes the confirmation through the in-app-only helper; the e-mail queue is written only by `notice_send`, which the cancellation decision uses.

### Cancellation request and approval

```mermaid
sequenceDiagram
  participant P as Parent cancellation page
  participant A as requestCancellationAction
  participant D as cancellation_request
  participant L as cancellation_list
  participant T as listApprovals adapter
  participant W as Approval detail
  P->>A: submit reason (form requires it)
  A->>A: reject blank reason
  A->>D: call with optional reason
  D->>D: store trimmed reason or null, place pending
  W->>T: list approvals
  T->>L: read
  L-->>T: reason, created_at, task_starts_at, status
  T-->>W: id, title, state, version only
  W->>W: fixed privacy text, no reason, no urgency
```

Text fallback: the database accepts a blank reason, but the form and the server action require one. The approval list function returns the reason and both times needed for an urgency label; the adapter keeps only id, title, state and version, and the detail page shows a fixed privacy text.

### Restore and data lifecycle

```mermaid
flowchart TD
  Archived[Archived family] --> Age{Removed 30 days ago or more}
  Age -->|no| Grace[lifecycle_blockers: grace_period]
  Age -->|yes| Eligible[lifecycle_list: eligible]
  Archived --> Restore[family_restore]
  Restore --> Check{archived and not anonymised}
  Check -->|yes| Active[Family active again, at any age]
  Eligible --> Run[lifecycle_run from the data lifecycle page]
  Run --> Gone[Family leaves the list; page revalidates]
  Gone --> Lost[Result message unmounts with the list item]
```

Text fallback: the 30-day window and the `hold` blocker are applied only by `lifecycle_blockers`. `family_restore` checks status and anonymisation, not age, so a family past the window can still be restored. After a lifecycle run the page re-renders without that family, and the result message inside its form goes with it. A repeated run returns the stored outcome with code `replayed`.

## Improvement Opportunities

See the item list in `code-quality-assessment.md`. Structurally: a single way to lock and recheck a named person or family, and one full sorted lock pass for removals.
