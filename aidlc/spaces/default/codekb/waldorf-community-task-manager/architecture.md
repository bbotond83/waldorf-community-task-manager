# Architecture

Migration shorthand: `Mnnn` is the file in `supabase/migrations/` whose name starts with `20261nnn` (`M050` is `20261050_notices_and_timed_run.sql`).

## System Overview

One Next.js application over one Supabase stack (Postgres, sign-in service, data API, local mail catcher). Business rules live in Postgres as named `security definer` functions behind row-level security. TypeScript layers authorize, translate and present. A separate command-line job (`npm run timed:run`) sends notice e-mail. A second, isolated copy of the stack and app (ports 3200, 55321 to 55325) serves the independent QA retest.

## Architectural Style

A layered monolith with the database as the domain layer. Evidence: one npm package, one runtime composition (src/runtime/composition.ts), and writes through named database functions.

## Component Relationships

```mermaid
flowchart TD
  Browser --> Proxy[proxy.ts]
  Proxy --> Web[app routes and server actions]
  Web --> Facades[src/application]
  Web --> Prod[src/runtime/production]
  Web --> Identity[src/identity]
  Facades --> Policy[src/access]
  Prod --> Facades
  Prod --> Ports[src/data]
  Ports --> DB[(Postgres functions and RLS)]
  Identity --> DB
  Identity --> Mail[Mail server]
  Timed[scripts/timed-run.ts] --> DB
  Timed --> Mail
  Load[scripts/spreadsheet-load] --> DB
  Tools[scripts/db] --> DB
```

Text fallback: the browser passes through proxy.ts to the Next.js routes and server actions. These use application facades (which use the access policy), data ports built per request by the production services, and identity. Data ports and identity reach Postgres. The timed run, the spreadsheet load and the database tools reach Postgres directly; the timed run and identity also reach the mail server.

## Data Flow

1. `proxy.ts` sets a nonce-based content security policy and renews or clears the session cookies.
2. A page or server action resolves the caller (src/data/session.ts reads the authorization version, grants and parent link as the person), then calls a facade.
3. `FacadePipeline.invoke` authorizes against the matrix row, validates, calls the data port, and projects the result.
4. The port calls a named function through `DataGateway.call`; the function checks the session and caller, applies the rule and returns an envelope. Expected refusals travel through SQLSTATE `U3R00`.

## Access Model

- Roles: parent (family scope), group_admin (group scope), kindergarten_teacher and super_admin (organization scope) (src/access/role-policy.ts).
- The authorization version is read per call, so a role change takes effect on the next request (src/data/session.ts).
- The database applies the same reach rules (`has_current_role_scope`, `has_core_scope`, `has_super_scope`); `schedule_get` lets a teacher or super admin read everything and a coordinator only a group they reach.

## Concurrency and Idempotency

- Commands take an idempotency key checked by `platform_idempotency_check` (latest M079), which also takes a shared family standing lock for the caller's own family; a removal takes it exclusively.
- Team rule for bulk work: family row, then task rows ascending, then assignment rows ascending. Project rule: add no row lock in a wrapper only to check standing.
- Notice claiming uses `for update skip locked` so two passes never take the same row.

## Key Design Decisions

- Forward-only migrations: a function changes by being redefined in a new file; only the latest definition counts. The runner refuses a changed applied file.
- Removal is one transaction of per-domain clean-up steps in a fixed order (M073); restore is limited to 30 days (M085).
- Notices are saved first and e-mail is sent later by the timed run; nothing schedules the run yet.
- The notice queue is one shared table drained oldest-first by a bounded pass (`notice_email_claim`: 50 per pass, 2-minute window). In the QA environment it is never reset, so a test that needs its own rows sent depends on the whole backlog (IQA-02-08).
- The teacher schedule is one unpaged read of the whole community (`schedule_get`), validated and projected row by row in the facade and rendered twice (table and cards) with CSS choosing which shows (COMP-A11Y).
- Tests: the main Playwright suite starts one server and one seeded schema per browser project; the QA retest suite runs against one long-lived stack and schema `worker_1`.

## Interaction Diagrams

### Timed run delivering queued e-mail

```mermaid
sequenceDiagram
  participant J as timed-run deliver
  participant D as Database (service role)
  participant M as Mail server
  J->>D: notice_email_sweep
  loop until 50 taken or 2 minutes pass
    J->>D: notice_email_claim(min(10, 50 - taken))
    D-->>J: oldest due rows first, or none
    J->>M: send each notice
    J->>D: notice_email_record sent or failed
  end
  J-->>J: log counts, exit 0 if no failure
```

Text fallback: the job sweeps stuck tries, then claims up to 10 due emails at a time, oldest `next_attempt_at` first, sends and records each, and stops after 50 rows or 2 minutes. New rows join the end of the order, so a backlog of older due rows is served before them.

### Teacher schedule read and render

```mermaid
sequenceDiagram
  participant B as Teacher browser
  participant P as schedule page
  participant F as TeacherApplicationFacade
  participant T as DatabaseTeacherPort
  participant S as schedule_get
  B->>P: GET /teacher/schedule (filters optional)
  P->>F: getSchedule(scope, view, from, to)
  F->>T: getSchedule
  T->>S: one call, no limit
  S-->>T: every task as one array
  T-->>F: entries
  F->>F: check each row, scope, duplicate ids, project
  F-->>P: all entries
  P-->>B: table row and card for every entry
```

Text fallback: the page asks for the whole schedule; an open date range has no limit, a closed one is capped at 31 days. Every entry becomes a table row and a card in the same HTML, so the DOM grows with the number of tasks and the accessibility scan reads both.

### A signed-in request through the layers

```mermaid
sequenceDiagram
  participant B as Browser
  participant X as proxy.ts
  participant A as Page or action
  participant F as Facade pipeline
  participant G as DataGateway
  participant D as Database function
  B->>X: request with session cookies
  X->>X: renew or clear tokens, set CSP nonce
  X->>A: forward
  A->>F: invoke(session, matrix row, scope)
  F->>F: authorize, validate
  F->>G: call named function with key
  G->>D: rpc
  D-->>G: envelope
  G-->>F: outcome
  F-->>A: result state
  A-->>B: page or form result
```

Text fallback: the proxy renews the session, the page or action calls a facade, the facade authorizes and calls a data port, the port calls one named function and the envelope travels back as a result state.

### QA stack preparation and seed-dependent checks

```mermaid
sequenceDiagram
  participant Op as Operator
  participant C as scripts/qa/cli.ts prepare
  participant S as scripts/db/seed.ts
  participant DB as QA database worker_1
  participant T as tests/independent specs
  Op->>C: npm run qa:prepare
  C->>DB: migrate public and worker_1..worker_4
  C->>S: seed --schema worker_1 (no --large)
  S->>DB: small set, 6 families, draft rota plan
  C->>DB: seedAccount(tag, "small") x5, write actors.json
  Op->>T: run independent specs
  T->>DB: COMP-NFR needs 20 active families
  T->>DB: COMP-ROUTE needs published future rota week
```

Text fallback: `prepare` migrates, seeds worker_1 at the small size and writes actor accounts; the later COMP-NFR and COMP-ROUTE checks read counts and a published rota week that the small seed does not hold (see `code-quality-assessment.md`, Fresh QA Seed Findings).

## Improvement Opportunities

For the retest findings (options in `code-quality-assessment.md`, Retest Findings): a way to claim only the caller's own rows or to reset the QA queue, and a bounded or paged schedule read with a lighter DOM. Either production change needs a new forward-only migration and a decision on product behaviour. Structurally: one way to lock and recheck a named person or family (from earlier knowledge, not re-verified).
