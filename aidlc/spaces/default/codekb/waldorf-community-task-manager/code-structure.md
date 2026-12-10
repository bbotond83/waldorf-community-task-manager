# Code Structure

## Top-level Layout

| Path | Content |
|---|---|
| app/ | Next.js routes, server actions, Hungarian screens, globals.css (5,104 lines); 259 tracked files |
| src/application/ | 16 facades, authorization, result and format helpers, contracts (67 files) |
| src/data/ | Data ports (one per area), gateway, session reading, shared texts (51) |
| src/access/ | Role policy, access service, grants (17) |
| src/identity/ | Sign-in, reset, account changes, invitations, sessions, cookies, refresh, mail, admin client (36) |
| src/runtime/ | Composition, config, database client, production services, shared UI (30) |
| supabase/ | 79 migrations, config.toml, roles.sql, mail templates |
| scripts/db/ | Local stack tooling, migrate, seed (small and large), reset, worker schemas, shuffled and moved-clock runs |
| scripts/spreadsheet-load/ | One-off workbook load |
| scripts/verification/ | Verification pipeline, parts, scans, evidence |
| scripts/qa/ | Independent QA stack: prepare, start, browser run, evidence, seed plan and check, queue retire, delivery loop (all with colocated tests except cli.ts) |
| scripts/timed-run.ts | Scheduled notice job |
| scripts/fingerprint-key/ | Family fingerprint key create and replace |
| tests/ | unit (22), integration (53), coverage (24), database (189), browser (70), independent (18), support (5), fixtures |
| verification/, public/ | Manifests and run book, assets |
| .github/workflows/ | ci.yml, independent-qa.yml |

Root files: proxy.ts, next.config.ts, tsconfig.json, eslint.config.mjs, stylelint.config.mjs, vitest.config.ts, playwright.config.ts, playwright.independent.config.ts.

## src/identity File Map

| File | Role |
|---|---|
| service.ts | Sign-in service client (password sign-in, refresh, sign-out, recovery, verify, update password); `ServiceOutcome` |
| sign-in.ts | `signIn`, the lockout check and record, housekeeping trigger, `validateSignInForm` |
| reset.ts | Request a reset (same answer for every address), complete a reset, clear attempts, end other sessions |
| account-changes.ts | `verifyCurrentPassword` (lockout-checked), `changePassword`, e-mail change |
| admin-client.ts, admin-runtime.ts | Service-role access: user management and the `ADMIN_FUNCTIONS` allow-list; key reading |
| runtime.ts | Lazy composition of the identity runtime |
| session.ts, refresh.ts, cookies.ts | Session resolution, token refresh (proxy), cookie names and options |
| crypto.ts, password.ts, events.ts | Tokens and keyed hashes, the password rule, security event lines |
| invitations.ts, accounts.ts, erasures.ts, mail.ts, form-state.ts, copy.ts | Invitations, deactivation and bans, sign-in user deletion, SMTP mailers, form states, Hungarian copy |
| *.test.ts | One colocated test per module; fakes in tests/support/identity-fakes.ts |

## Screen Areas

- app/szulo/ parent area, app/admin/ coordinator and super admin area, app/teacher/ teacher area, plus app/bejelentkezes (sign-in), jelszo-visszaallitas (reset), meghivas (invitation), email-megerosites (e-mail confirmation).
- Folders starting with `_` hold shared feature screens and actions (`_events`, `_checklists`, `_library`, `_todo`, `_recurring`, `_animal`, `_info`, `_identity`, `_lib`). The sign-in action is app/bejelentkezes/actions.ts, which builds the `signIn` dependencies from `getIdentityRuntime()`.
- Teacher area: app/teacher/schedule/ (list with `SchedulePager`, `[id]` detail), `_lib/` (filters, paging, schedule, session, facade).

## File Classification and Patterns

- Colocated `*.test.ts` in src/ and scripts/; delivery tests in tests/integration and tests/coverage; database tests in tests/database with `*-support.ts` helpers (`identity-support.ts` for identity).
- A database command checks the session, validates the idempotency key, calls `platform_idempotency_check`, runs inside a block that turns `U3R00` into a refusal envelope, and ends with `revoke all` then explicit `grant execute`. Pre-session (admin) functions check `platform_caller_is_system()` instead.
- CSS classes use area prefixes (`parent-`, `teacher-`, `admin-`, `filter-`); colour tokens are read by tests/unit/design-tokens.test.ts.
- Database test files are listed by hand in the `test:database:*` scripts in package.json and the shuffled run (scripts/db/shuffled-tests.ts); moved-clock keeps its own exclusion list.
- Migrations: forward-only; the runner (scripts/db/runner.ts) applies files in name order to one schema, refuses a changed applied file, and refuses a file that hard-codes a schema name.

## Finding the Latest Definition

Search all migrations for the function name and read the last one. Known latest definitions:

| Function | Latest definition |
|---|---|
| `identity_sign_in_locked`, `sign_in_lockout_check`, `sign_in_attempt_record`, `sign_in_attempt_clear`, `account_recovery_check`, `sessions_remove` | M016 (only definition) |
| `password_verification_hook` | M020 (only definition) |
| `identity_housekeeping` | many; the newest in the M04x series (searched by name in earlier migrations, not the latest ones) |
| `notice_email_claim`, `notice_email_sweep`, `notice_email_record`, `email_delivery_record` | M050 |
| `schedule_get(text, uuid, text, text)` | M073 |
| `coordination_duty_view`, `family_restore`, `family_in_restore_window`, `family_restore_window`, notice hooks | M085 |
| `platform_idempotency_check`, `family_archive_core` | M079 |

The newest migration is M085 (`20261085_qa36_signup_notices_restore.sql`). A new fix starts after it. Rows other than the identity ones come from migration headers and earlier knowledge.

## Large Files

app/globals.css (5,104 lines), M067 (3,486), M047 (2,755), M053 (2,506), M049 (2,102), src/identity/invitations.test.ts (706).
