# Architecture

## Architecture Analysis

### System Overview

One Next.js application (App Router, server components and server actions) talks to one Supabase stack: Postgres, the sign-in service and the data API. Business rules live in Postgres as named functions behind row-level security. The TypeScript layers authorize, translate and present. On a developer machine and in CI the stack runs in Docker.

### Architectural Style

A modular monolith with a database-centred kernel: one deployable, one package, layers by convention and tests.

### Component Relationships

```mermaid
flowchart TD
  Browser[Browser] --> Proxy[Request proxy]
  Proxy --> Screens[Screens and server actions]
  Screens --> Composition[Per-request composition]
  Composition --> Facades[Application facades]
  Facades --> Access[Access policy]
  Facades --> Ports[Data adapters]
  Ports --> DataAPI[Supabase data API]
  DataAPI --> DB[(Postgres functions and RLS)]
  Screens --> Identity[Identity library]
  Proxy --> Identity
  Identity --> Auth[Sign-in service]
  Identity --> SMTP[SMTP]
  Tools[Command-line tools] --> DB
```

Text fallback: the browser reaches the screens through the request proxy (session renewal, content security policy). Screens get facades built for the signed-in person. Facades check access policy and call data adapters, which call Postgres functions through the data API. The identity library talks to the sign-in service and SMTP. Command-line tools (migrate, seed, timed run, spreadsheet load) reach the database separately.

### Layers and Contracts

| Layer | Location | Contract |
|---|---|---|
| Screens and actions | `app/` | Parse input, call one facade method, map the result to Hungarian text |
| Composition | `src/runtime/production/` | `forRequest(accessToken)` builds all facades on a client acting as that person |
| Pipeline | `src/application/facade-pipeline.ts` | Authorize, then validate, invoke, project, map unexpected failures |
| Adapters | `src/data/` | `DataGateway` is the one place touching the client; unexpected failures become typed errors |
| Database | `supabase/migrations/` | Functions return a `{state, reference, code, ...}` envelope |

### Data Flow

Reads: server component, facade, adapter, named function or policy-filtered table read, projected model. Writes: form with id, expected version and idempotency key, server action, facade, named function that checks the caller and state under locks, envelope, Hungarian message.

### Transactions and Concurrency

- One function call is one transaction. Notices are saved in it; email is queued and sent later by the timed run.
- A business refusal raises SQLSTATE `U3R00`, caught by the same function, which returns an envelope.
- Only successes are stored under an idempotency key. The shared check (`platform_idempotency_check`, latest in `20261073`) also takes a per-family advisory "standing" lock for parents, with `swap.respond` exempt.
- Rota commands first lock family rows `for share` (`rota_lock_families`).
- Duty-change and weekend-pick row order (`20261075`): duty rows ascending, place rows ascending, then rota week, pick or request rows.
- Optimistic concurrency: callers send the version their screen showed.

### Time

The database decides "today" and deadlines (`school_today()`, Budapest time). Shared view code such as the rota overview receives `today` as an input instead of reading the clock.

### Key Design Decisions

| Decision | Implication |
|---|---|
| Rules in Postgres | Behaviour changes are forward-only migrations tested on a real stack |
| Latest definition wins | Several functions are redefined across files; always find the last one |
| Schema-neutral migrations | The same files run in `public` and `worker_1` to `worker_4`; the runner checks checksums |
| Authorization checked in app and database | Role changes touch both |

### Improvement Opportunities

- Wrapper functions that read a row before calling a locking step can act on stale values (`weekend_pick_assign`).
- A consolidated view of current function bodies would make "latest definition" easier to find.
- Scheduled sending and deployment are not built.

## Interaction Diagrams

### Super admin assigns a weekend pick (current behaviour)

```mermaid
sequenceDiagram
  actor Admin
  participant Action as assignSlotAction
  participant Assign as weekend_pick_assign
  participant Swap as Week hand-over
  participant Step as weekend_pick_step
  participant Notice as notice_send

  Admin->>Action: week id, slot, slot place version
  Action->>Assign: through facade and adapter
  Assign->>Assign: check admin, read rota week (no lock)
  Assign->>Assign: lock family rows for share
  Swap->>Swap: week moves to another family and commits
  Assign->>Step: apply pick
  Step->>Step: lock duties, places, rota weeks, re-read week
  Step->>Step: give slot to the current holder
  Step-->>Assign: changed
  Assign->>Notice: parents of the family read before the locks
```

Text fallback: the function reads the rota week without a lock. If the week changes family before the step takes its locks, the step gives the pick to the new family, but the function still sends the notice to the parents of the family it read first.

### Parent signs up for an event with a note

```mermaid
sequenceDiagram
  actor Parent
  participant Form as SignupAddForm
  participant DB as event_signup_add
  participant Read as event_get
  actor Viewer as Any account with app access

  Parent->>Form: optional time and note
  Form->>DB: through action, facade and adapter
  DB-->>Parent: result
  Viewer->>Read: open the event page
  Read-->>Viewer: every sign-up with its note
```

Text fallback: the note is stored with the sign-up. The event read returns all sign-ups and notes to anyone who may read the community.

### Checklist read

```mermaid
flowchart LR
  Page[Event page] --> Block[ChecklistBlock] --> Facade[Checklist facade] --> Get[checklist_get]
  Get --> Done{caller in team and all tasks done}
  Done -->|yes| Message[All done message]
  Done -->|no| None[No message]
```

Text fallback: the database sets `all_done` only for the organising team. The screen shows the completion message when it is true.
