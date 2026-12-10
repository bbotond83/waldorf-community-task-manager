# API Documentation

## HTTP Surface

| Route | Behaviour |
|---|---|
| `app/api/readiness/route.ts` (GET) | 200 `ready` or 503 `not-ready` with a configuration code; the web-server health URL for Playwright |
| `app/munkatars/beosztas/route.ts` (GET) | 307 redirect to the teacher area, keeping the query |
| `app/munkatars/beosztas/[id]/route.ts` | Redirect to a teacher schedule entry |

There is no public REST or GraphQL API of the application's own. Screens change data through Next.js server actions: 21 files with a `use server` directive (parent, admin, `_events`, `_checklists`, `_library`, `_todo`, `_recurring`, `_animal`, `_info`, `_identity`, sign-in, password reset, invitation, e-mail confirmation).

## Sign-in Service (GoTrue) Calls Made by the App

Client: src/identity/service.ts, public key, 8 s timeout. Outcomes: accepted, rejected (`error_code` or `rejected`, HTTP status), rate limited (429), unavailable (network, timeout, 5xx).

| Method in `SignInService` | Request | Used by |
|---|---|---|
| `passwordSignIn(email, password)` | `POST /auth/v1/token?grant_type=password` | `signIn`, `verifyCurrentPassword` (password and e-mail change) |
| `refresh(refreshToken)` | `POST /auth/v1/token?grant_type=refresh_token` | proxy refresh, session resolution |
| `signOut(accessToken)` | `POST /auth/v1/logout?scope=local` | sign-out, rejected sessions, throwaway sessions |
| `requestRecovery(email)` | `POST /auth/v1/recover` | `requestPasswordReset` |
| `verifyRecovery(tokenHash)` | `POST /auth/v1/verify` (type recovery) | `completePasswordReset` |
| `updatePassword(accessToken, password)` | `PUT /auth/v1/user` | reset, password change |

Admin access (src/identity/admin-client.ts, service-role key): create, set password, ban and delete users under `/auth/v1/admin/users`, and `POST /rest/v1/rpc/<name>` with `Content-Profile` and `Accept-Profile` set to the configured schema for the 22 names in `ADMIN_FUNCTIONS`; any other name throws `ADMIN_FUNCTION_NOT_ALLOWED`. HTTP 429 and 5xx from the admin path are reported as unavailable.

Hook: the sign-in service calls `pg-functions://postgres/public/password_verification_hook` for every password attempt (config.toml `[auth.hook.password_verification_attempt]`). Input `{user_id, valid, ...}`; answer `{decision: "continue"}` or `{decision: "reject", message}`.

## Sign-in Lockout Functions (pre-session, admin access only)

Each checks `platform_caller_is_system()` and answers the `platform_result` envelope. Granted to `service_role` (M019); `identity_sign_in_locked` is callable by no role.

| Function | Purpose | Definition |
|---|---|---|
| `identity_sign_in_locked(p_email_hash)` | True when the key has five attempts inside 15 minutes and the newest is less than 15 minutes old | M016:8-21 |
| `sign_in_lockout_check(p_email_hash)` | `success` with code `locked` or `open`; `validation` for a hash that is not 64 hex characters | M016:23-34 |
| `sign_in_attempt_record(p_email_hash)` | `locked` (nothing written) or inserts a row and keeps the newest 20; code `recorded` | M016:36-54 |
| `sign_in_attempt_clear(p_email_hash, p_user_id default null)` | Deletes the address key's rows and, given a user id, the account's hook rows; code `cleared` | M016:56-73 |
| `password_verification_hook(event jsonb)` | Per-account lockout inside the sign-in service; callable only when `session_user` is `supabase_auth_admin` or `postgres`; advisory lock per account; clears on a valid password | M020 |
| `identity_housekeeping()` | Removes attempts older than 30 minutes (latest known definition) and all but the newest 20 per key, orphan invitation users, old invitations | many; see `code-structure.md` |

Table `sign_in_attempts(id uuid, email_hash text of 64 hex, attempted_at timestamptz)` with index on (email_hash, attempted_at desc); row-level security on, all roles revoked (M014:66-73).

## Database Function API (general)

The real write contract: application roles read through row-level security and change data only through named functions (team rule). The migrations define 539 distinct function names (787 definitions) and 90 tables. Command contract:

- First argument is an idempotency key; commands on versioned records take an expected version.
- Answer is an envelope (`platform_result`): `state` (success, denied, validation, conflict, invalidated, empty), `reference`, `code`, plus extra fields. The data port parses it in src/data/gateway.ts.
- A repeated key with the same content replays; with other content it answers `idempotency_key_reused`.
- Expected refusals travel through SQLSTATE `U3R00`; every function ends with `revoke all` and an explicit `grant execute`.

Notice delivery functions (`notice_email_claim`, `notice_email_sweep`, `notice_email_record`, `email_delivery_record`, `notice_send`; M050) and `schedule_get` (M073, unpaged) are described in `component-inventory.md`. Other families (directory, coordination, rotas, events, library, recurring, checklists, animal care, to-do, removal and lifecycle, spreadsheet load) are not catalogued one by one.

## Command-line Interfaces

`npm run timed:run -- --mode <daily|friday_noon|deliver> [--schema <name>]`: one pass takes at most 50 emails in batches of 10 and starts no new batch after 2 minutes. `qa:prepare` migrates schemas public and worker_1..worker_4, seeds worker_1 with the large set (scripts/qa/seed-plan.ts) and writes `actors.json`; `qa:reset` clears the queued mail. Others in package.json: `db:*`, `migration:load`, `fingerprint-key:*`, `qa:*`, `verify:*`, `scan:*`, `smoke:start`, the test commands.
