# Architecture

Migration shorthand: `Mnnn` is the file in `supabase/migrations/` whose name starts with `20261nnn` (`M020` is `20261020_identity_password_hook.sql`).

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
  Identity --> Auth[Sign-in service GoTrue]
  Identity -->|admin key, named functions| DB
  Auth -->|password hook| DB
  Identity --> Mail[Mail server]
  Timed[scripts/timed-run.ts] --> DB
  Timed --> Mail
  Load[scripts/spreadsheet-load] --> DB
  Tools[scripts/db] --> DB
```

Text fallback: the browser passes through proxy.ts to the Next.js routes and server actions. These use application facades (which use the access policy), data ports built per request by the production services, and identity. Data ports reach Postgres. Identity calls the sign-in service over HTTP with the public key, and Postgres functions over HTTP with the service-role key (named admin functions only). The sign-in service itself calls the password-verification hook in Postgres. The timed run, the spreadsheet load and the database tools reach Postgres directly; the timed run and identity also reach the mail server.

## Data Flow

1. `proxy.ts` sets a nonce-based content security policy and renews or clears the session cookies (src/identity/refresh.ts).
2. A page or server action resolves the caller (src/data/session.ts reads the authorization version, grants and parent link as the person), then calls a facade.
3. `FacadePipeline.invoke` authorizes against the matrix row, validates, calls the data port, and projects the result.
4. The port calls a named function through `DataGateway.call`; the function checks the session and caller, applies the rule and returns an envelope. Expected refusals travel through SQLSTATE `U3R00`.

## Sign-in and Identity

Sign-in is outside the facade path: the sign-in service (GoTrue) owns passwords and sessions; the app stores its two tokens in httpOnly cookies (`wb_access`, `wb_refresh`, 30 days; src/identity/cookies.ts).

- `createSignInService` (src/identity/service.ts) is a small HTTP client with the public key and an 8-second timeout. Every call answers one of four outcomes: accepted, rejected (with the service's error code), rate limited (HTTP 429) or unavailable (network, timeout, 5xx).
- `createAdminAccess` (src/identity/admin-client.ts) uses the service-role key, read only by src/identity/admin-runtime.ts (marked server-only). It manages sign-in users and calls 22 allow-listed pre-session database functions (`ADMIN_FUNCTIONS`) through the data API in the configured schema. The privilege test and identity-catalogue test keep the list and the database in step.
- `getIdentityRuntime` (src/identity/runtime.ts) composes service, admin access, database client, mailers and event emitter lazily; the keyed-hash secret is the session secret.
- Security events are one JSON line each with a keyed hash of the account or address, never the address itself (src/identity/events.ts).

### Sign-in Lockout (two places today)

The same rule (five wrong passwords in 15 minutes, locked 15 minutes from the fifth attempt, BR2.3) is enforced in two places that write one table, `sign_in_attempts` (M014):

| Place | Key | Covers | Where |
|---|---|---|---|
| App | HMAC-SHA-256 of the normalised e-mail (`keyedHash(email, secret, "email")`) | The sign-in screen (`signIn`) and the two checks of the current password (password change, e-mail change: `verifyCurrentPassword`) | src/identity/sign-in.ts:53-117, account-changes.ts:86-115 |
| Database hook | SHA-256 of `hook:` plus the account id (unkeyed) | Every password attempt the sign-in service receives, including direct calls that skip the app | M020 `password_verification_hook`, wired in supabase/config.toml:60-66 to schema `public` only |

The app's steps are separate calls with the service call between them: `sign_in_lockout_check` (before the password), the service call, then `sign_in_attempt_record` on a rejection or an inactive account, or `sign_in_attempt_clear(p_email_hash, p_user_id)` on success (M016). Neither function takes a lock, so parallel attempts can all pass the check. The hook takes `pg_advisory_xact_lock` per account and so counts exactly five under parallel attempts (tested in identity-hook.test.ts). `sign_in_attempt_clear` also removes the account's hook rows when given the user id; reset.ts and account-changes.ts call it after a password change. A hook rejection reaches the app as a rejected service call, so the app records an attempt on its own key (unless that key is already locked) and shows the generic invalid answer, not the locked answer. The doc comment in sign-in.ts says the app's lockout "is advisory and covers this screen only".

## Access Model

- Roles: parent (family scope), group_admin (group scope), kindergarten_teacher and super_admin (organization scope) (src/access/role-policy.ts).
- The authorization version is read per call, so a role change takes effect on the next request (src/data/session.ts).
- The database applies the same reach rules (`has_current_role_scope`, `has_core_scope`, `has_super_scope`).
- A session is valid only if `current_session_is_active()` answers true for the request's token; sign-in checks it too and ends a session the service issued for a deactivated account.

## Concurrency and Idempotency

- Commands take an idempotency key checked by `platform_idempotency_check` (latest M079), which also takes a shared family standing lock for the caller's own family; a removal takes it exclusively.
- Team rule for bulk work: family row, then task rows ascending, then assignment rows ascending. Project rule: add no row lock in a wrapper only to check standing.
- Notice claiming uses `for update skip locked` so two passes never take the same row.

## Key Design Decisions

- Forward-only migrations: a function changes by being redefined in a new file; only the latest definition counts. The runner refuses a changed applied file. Dropping the hook therefore needs a new migration after M085.
- Pre-session functions are callable only by the service-role key and the schema owner (`platform_caller_is_system()`, revoke-all then explicit grant).
- Removal is one transaction of per-domain clean-up steps in a fixed order (M073); restore is limited to 30 days (M085).
- Notices are saved first and e-mail is sent later by the timed run; nothing schedules the run yet. The notice queue is drained oldest-first by a bounded pass (50 rows, 2 minutes).
- The teacher schedule is now paged in the app (50 per page, app/teacher/_lib/paging.ts); `schedule_get` is still one unpaged read (M073) and each page renders table and cards.
- Tests: the main Playwright suite starts one server and one seeded schema per browser project; the QA retest suite runs against one long-lived stack and schema `worker_1`, which `qa:prepare` now seeds with the large set.

## Interaction Diagrams

### Password sign-in with the lockout (today)

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as signInAction
  participant S as signIn (sign-in.ts)
  participant D as Database (admin functions)
  participant G as Sign-in service
  participant H as password_verification_hook
  B->>A: email and password
  A->>S: signIn(input, deps)
  S->>D: sign_in_lockout_check(HMAC of email)
  D-->>S: open or locked
  alt locked
    S-->>B: SIGN_IN_LOCKED
  else open
    S->>G: POST /token grant_type=password
    G->>H: event(user_id, valid)
    H-->>G: continue or reject (own count, advisory lock)
    G-->>S: session, rejection, 429 or unavailable
    alt rejected
      S->>D: sign_in_attempt_record(HMAC of email)
      S-->>B: SIGN_IN_INVALID
    else accepted
      S->>D: current_session_is_active (as the person)
      S->>D: sign_in_attempt_clear(hash, user id)
      S-->>B: tokens into cookies, redirect to /
    end
  end
```

Text fallback: the action calls signIn, which first asks the database whether the address hash is locked. If not, it calls the sign-in service; the service runs the hook, which counts or rejects per account. A rejection makes the app record one attempt on the address key (unless already locked) and answer generically; an accepted session is checked as active, the counts for both keys are cleared, and the tokens go into cookies. A rate-limited or unavailable service records nothing and is retryable.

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

Text fallback: the job sweeps stuck tries, then claims up to 10 due emails at a time, oldest first, sends and records each, and stops after 50 rows or 2 minutes.

## Improvement Opportunities

- Lockout: one enforcement place with one atomic check-and-record step, and one key; today two keys, two places and a non-atomic app path (see Sign-in Lockout).
- A way to claim only the caller's own notice rows or to reset the QA queue; a paged `schedule_get`. Either needs a new forward-only migration.
- One way to lock and recheck a named person or family (from earlier knowledge, not re-verified).
