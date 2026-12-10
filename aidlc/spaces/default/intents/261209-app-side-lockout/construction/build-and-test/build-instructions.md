# Build Instructions: app-side sign-in lockout

## Sources

Built from the Code Generation outputs: `code-generation-plan.md` (Steps 1 to 11), `unit-test-instructions.md` and `code-summary.md` in `construction/code-generation/`.

## Prerequisites

- Node and npm as pinned by the project; Docker running for the local database stack.
- The local stack must be running with the current `supabase/config.toml` (the password hook is no longer configured). After a config change, `npm run db:stop` then `npm run db:start`; on this Mac the start refuses until the person acknowledges that the CLI publishes its ports on all interfaces (`DB_ALLOW_ALL_INTERFACES=1`, only with a firewall rule or a private network).
- Apply the database change to the main data: `npm run db:migrate` (adds `20261086_app_side_lockout.sql` and `20261087_lockout_followups.sql`; both are forward-only and non-destructive to data). Rebuild a test copy with `npm run db:worker -- worker_3 --reset`.

## Environment

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
set -a; source .env.database.local; set +a
export APP_SESSION_SECRET="$(printf 'k%.0s' {1..40})" APP_PUBLIC_URL=http://127.0.0.1:3000 SMTP_FROM=noreply@example.test
pkill -f next-server   # a leftover server can block the browser runs
```

`APP_PUBLIC_URL` must equal the `site_url` in `supabase/config.toml` (port 3000), or `identity-config.test.ts` fails.

## Build and full check

```bash
npm run verify:local
```

It runs format, lint, type check, unit and database tests with coverage, the production build, the start smoke, the browser flows, dependency and privacy scans. It writes logs to `.verification/logs/`.

## Build verification

- Pass line: `LOCAL_VERIFICATION_PASS sha=<sha>`.
- Coverage thresholds 80/80/80 hold (`vitest.config.ts`).

## Troubleshooting

- `START FAILED step=network`: acknowledge the all-interfaces notice (see prerequisites).
- Identity config test fails on `site_url`: `APP_PUBLIC_URL` is not `http://127.0.0.1:3000`.
- A test of the sign-in server locks an address although attempts were cleared: the running auth service still has the old hook; restart the stack after the config change.
- Database tests must run only on a worker copy (`--test-name-pattern="in worker_3"`) unless the person approves wiping the main data.
