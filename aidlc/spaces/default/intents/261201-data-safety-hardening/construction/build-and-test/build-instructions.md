# Build Instructions

Prerequisites: Node 24 (`export PATH=/opt/homebrew/opt/node@24/bin:$PATH`), local database stack running, `npm ci`.

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
set -a; . ./.env.database.local; set +a
export APP_SESSION_SECRET=$(openssl rand -hex 32) APP_PUBLIC_URL=http://127.0.0.1:3000 SMTP_FROM=no-reply@example.test
pkill -f 'next-serve[r]' || true
npm run verify:local
```

`verify:local` type-checks, lints, formats, builds, starts the app, runs the browser flow with accessibility checks and the privacy scan. Troubleshooting: a leftover server on port 3100 blocks browser runs (kill it first); a long TMPDIR stops the temporary test database (set TMPDIR as above); a wrong APP_PUBLIC_URL fails the start checks.
