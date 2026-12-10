# Dependencies

## External Dependencies

Names and versions are in `technology-stack.md`. Points that matter for change:

- Runtime packages are pinned exactly; tests/unit/dependency-pins.test.ts guards react, react-dom, zod, @axe-core/playwright, @playwright/test, stylelint and stylelint-config-standard.
- `xlsx` is installed from the SheetJS CDN URL.
- package.json has one override (`fast-glob` replaced by `tinyglobby` under `@next/eslint-plugin-next`).
- Several development tools are `latest`; CI installs from package-lock.json.
- No vulnerability audit was run in this scan (`verify:security` runs `npm audit --audit-level=high`).

## External Services

- Supabase local stack: Postgres 17, sign-in service (GoTrue), data API (PostgREST), mail catcher; the independent QA stack is a second copy on other ports.
- An SMTP server (`SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`).
- No hosted environment is configured.

## Internal Module Dependencies

From the layering seen in proxy.ts, composition and imports read: app/ composes everything; src/runtime/production wires data ports into facades; src/data imports application types, access types and the runtime database client; src/application imports src/access; src/identity imports application results and the runtime database client; src/access imports no other src module (earlier import searches).

## Sign-in Lockout Dependencies (change surface)

- App code: `signIn` (sign-in.ts) and `verifyCurrentPassword` (account-changes.ts) call `sign_in_lockout_check` and `sign_in_attempt_record`; `signIn`, `completePasswordReset` (reset.ts:103) and `changePassword` (account-changes.ts:144) call `sign_in_attempt_clear`. All go through `ADMIN_FUNCTIONS` (admin-client.ts) and the service-role key.
- Database: `sign_in_attempts` is shared by the app key and the hook key; the hook calls `identity_sign_in_locked` (M016); `sign_in_attempt_clear(p_user_id)` deletes the hook's rows by the same `hook:` digest formula; `identity_housekeeping` purges the table.
- Configuration: supabase/config.toml hook block; the hook is wired to schema `public` only, so tests in worker schemas still write hook rows to `public.sign_in_attempts` (README.md line 418; scripts/db/moved-clock.ts:46).
- Tests that name the hook or its table: tests/database/identity-hook.test.ts, identity-config.test.ts (lines 142-152), identity-catalogue.test.ts (lines 94-95), identity-server.test.ts (hook helpers and counts), identity-lockout.test.ts, identity-housekeeping.test.ts, identity-schema.test.ts, reset.test.ts; tests/browser/identity.spec.ts; tests/independent/browser/complete-identity.spec.ts (lines 50-60, expects 5 hook rows); the lists in package.json `test:database:identity`, scripts/db/shuffled-tests.ts (line 27) and scripts/db/moved-clock.ts (lines 39, 177).
- A new or dropped database function extends identity-catalogue.test.ts and src/data/notification-use-cases.test.ts (project rule); applied migrations are never edited.

## Cross-component Data Dependencies

- Notice e-mail: only `notice_send` writes `email_deliveries`; kinds include `sign_up_confirmed`, `assigned_by_admin` and `place_removed` (M085).
- `scripts/timed-run.ts` depends on the service-role RPCs `notice_email_sweep`, `timed_checks_run_system`, `notice_email_claim`, `notice_email_record`, on src/identity mail and admin client, and on `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_PUBLIC_URL`, `SMTP_*`, `DATABASE_SCHEMA`. The QA retest tests import it directly.
- The delivery queue is global within a schema; `qa:reset` and `retire-queued-mail.ts` cancel queued rows.
- The teacher schedule list and detail both depend on `getSchedule`; `getScheduleEntry` reads the whole list; the pager works on the facade's list.
- Every person-linked domain supplies a removal step that M073 calls in a fixed order.
- A new database test file depends on a manual entry in a `test:database:*` script in package.json.
