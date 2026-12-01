# Build Instructions

Inputs: `code-generation-plan.md`, `unit-test-instructions.md`, `code-summary.md`.

## Setup

Node 24, dependencies from `package-lock.json`, and the local database stack running (`npm run db:start`; see README for the network check). On the owner's Mac, run in one shell:

```bash
pkill -f next-server
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
set -a; source .env.database.local; set +a
export APP_SESSION_SECRET="$(openssl rand -hex 32)" APP_PUBLIC_URL="http://127.0.0.1:3000" SMTP_FROM="no-reply@example.test"
```

## Build and verify

```bash
npm run verify:local
```

It migrates the database, builds, and runs all checks. It erases local `public` data, so it needs the owner's approval.

## Troubleshooting

A leftover server on port 3100 blocks the browser runs. A long `TMPDIR` can stop the temporary test database from starting.
