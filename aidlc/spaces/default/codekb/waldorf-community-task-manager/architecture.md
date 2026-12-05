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

## Improvement Opportunities

See the item list in `code-quality-assessment.md`. Structurally: a single way to lock and recheck a named person or family, and one full sorted lock pass for removals.
