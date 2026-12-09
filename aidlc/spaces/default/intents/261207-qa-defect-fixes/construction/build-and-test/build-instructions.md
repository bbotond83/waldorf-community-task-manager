# Build instructions — QA defect fixes

The fixes add no new dependency and no new build step. The build is the project's normal one.

## Prerequisites

- Node 24 and npm 11 (the versions in `package.json` `engines`), Docker running.
- Dependencies from the lockfile: `npm ci`.
- Local database stack: `npm run db:start` (writes `.env.database.local` and `.env.service.local`).
- Apply migrations, including the new `supabase/migrations/20261085_qa36_signup_notices_restore.sql`: `npm run db:migrate`.
- Worker copies used by tests: `npm run db:worker -- worker_1`, `worker_2`, `worker_3` (add `--reset` to rebuild one from scratch).

## Environment

Before the full check on the owner's Mac:

```bash
pkill -f next-server
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
set -a; . ./.env.database.local; set +a
export APP_SESSION_SECRET="<64 hex characters, local only>" APP_PUBLIC_URL="http://127.0.0.1:3000" SMTP_FROM="<local sender>"
```

`APP_PUBLIC_URL` must be `http://127.0.0.1:3000` to match the local stack's site URL; another port makes an identity database test fail.

## Build and verify

```bash
npm run build
npm run verify:local
```

`verify:local` runs type checking, ESLint, Stylelint, Prettier, unit, component and database tests, coverage (80/80/80), the production build, start smoke, browser tests in Chromium, Firefox and mobile Chrome with accessibility checks, the privacy scan and the dependency scan. It ends with `LOCAL_VERIFICATION_PASS`.

## Troubleshooting

- A browser spec fails with a missing function or column: the worker copies are behind the migrations; run `npm run db:worker -- worker_1` (and 2, 3).
- `LOCAL_VERIFICATION_FAILED step=format`: run `npx prettier --write <file>` on the named file.
- The temporary test database does not start: set `TMPDIR` as above.
