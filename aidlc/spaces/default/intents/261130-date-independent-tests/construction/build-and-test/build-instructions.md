# Build Instructions

Inputs: `code-generation-plan`, `unit-test-instructions` and `code-summary` in `../code-generation/`. This change touches test code, one local tool and the README; no app code.

## Setup

- Node 24, dependencies installed with `npm ci`, Docker Desktop running.
- Start the local database: `npm run db:start`. If its network check fails, follow the README: block the ports, and set `DB_ALLOW_ALL_INTERFACES=1` only on a trusted network.
- Stop leftover app servers: `pkill -f next-server`.
- `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`
- Load `.env.database.local`, then export a throwaway `APP_SESSION_SECRET`, `APP_PUBLIC_URL=http://127.0.0.1:3000` (it must match `site_url` in `supabase/config.toml`, as in CI) and a placeholder `SMTP_FROM`.

## Build and Verify

`npm run verify:local` builds the app and runs the checks that the required `Validate` check runs. **It empties the local app data: ask the owner first.**

Success means exit code 0.

## Troubleshooting

- Browser runs blocked: a leftover server is using port 3100.
- Build fails on `APP_SESSION_SECRET`: the settings above were not exported.
- Stop the database afterwards with `npm run db:stop`.
