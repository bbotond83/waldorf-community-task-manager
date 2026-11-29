# Build Instructions

Built from each Unit's `code-generation-plan`, `code-summary` and `unit-test-instructions`.

## Dependencies and environment

- Node 24 and npm 11 (checked by `npm run check:toolchain`). Install with `npm ci`. `xlsx` is a development dependency from its maker's download address.
- Docker must be running. Start the local stack with `npm run db:start`, then `npm run db:migrate`.
- If other machines can reach the stack's ports, the start stops. `DB_ALLOW_ALL_INTERFACES=1` accepts that risk and needs the owner's agreement each time.
- Load the settings and set the application values:

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
set -a; source .env.database.local; set +a
export APP_SESSION_SECRET="$(openssl rand -hex 32)" APP_PUBLIC_URL="http://127.0.0.1:3000" SMTP_FROM="no-reply@example.test"
```

## Build and verification

**Warning: the full check empties the local `public` database copy. Run it only when the owner agrees.**

```bash
pkill -f next-server
```

```bash
npm run verify:local
```

It runs format, lint, CSS lint, type check, tests, every database group, a shuffled database run, coverage, security scans, the production build, bundle check, start smoke and the browser tests in Chromium, Firefox and mobile Chrome. Success ends with `LOCAL_VERIFICATION_PASS`. Logs are in `.verification/logs/`. Stop the stack afterwards with `npm run db:stop` (data is kept).

## Troubleshooting

- Port 3100 busy: stop leftover app servers (`pkill -f next-server`).
- `invalid APP_SESSION_SECRET`: the settings above were not loaded.
- Temporary database does not start: set `TMPDIR` as above.
