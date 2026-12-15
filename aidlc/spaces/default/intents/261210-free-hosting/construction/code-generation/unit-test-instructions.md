# Unit Test Instructions: free hosting, Piece 1

## Framework

- Vitest with the Istanbul provider (`vitest.config.ts`), thresholds 80/80/80 for lines, branches and functions, unchanged.
- Database rules: `node --test` against the local stack in `tests/database/`, on a worker schema only.

## Preparation (owner's Mac)

Run these in your terminal, one at a time:

```bash
pkill -f next-server
```

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
```

```bash
set -a; source .env.database.local; set +a
```

`APP_SESSION_SECRET`, `APP_PUBLIC_URL` and `SMTP_FROM` must be exported (see project rules). The database tests need `npm run db:start` first.

## Commands for this piece's tests only

Application, script and source tests (Vitest cannot select `src/` or `scripts/` files without `--coverage`, which runs them
all, so these run with `node --test`; the `app/` and `tests/` files run with Vitest):

```bash
node --experimental-strip-types --test src/runtime/database/readiness-probe.test.ts src/identity/mail.test.ts src/runtime/database/config.test.ts scripts/timed-run.test.ts scripts/db/migrate-hosted.test.ts scripts/db/first-super-admin.test.ts scripts/hosted/release-guard.test.ts scripts/hosted/time-gate.test.ts scripts/hosted/smoke.test.ts scripts/hosted/uptime.test.ts scripts/verification/ci-config.test.ts scripts/verification/client-keys.test.ts scripts/verification/workflow-rules.test.ts scripts/db/tooling.test.ts src/data/notification-use-cases.test.ts
```

```bash
npx vitest run app/api/readiness/route.test.ts tests/coverage/app-entrypoints.test.tsx tests/coverage/framework-entrypoints.test.ts tests/coverage/smoke-entrypoint.test.ts tests/unit/dependency-pins.test.ts tests/unit/readme-commands.test.ts
```

Database rule test, on a worker schema (`worker_2`, fixed in the file):

```bash
node --experimental-strip-types --test tests/database/platform-readiness.test.ts
node --experimental-strip-types --test tests/database/first-organization.test.ts
node --experimental-strip-types --test --test-name-pattern="in worker_3" tests/database/identity-catalogue.test.ts
```

The full gate before merge is `npm run verify:local`; Build and Test runs it.

## Expected coverage

The new and changed files in `app/`, `src/` and `scripts/` keep the project-wide 80/80/80. Each new script module is covered by its own test file; SQL is covered by the fixed database test list instead.

## Mocking and stubbing

- `fetch`, `git`, the clock and the SMTP transport are injected; tests pass fakes, so nothing reaches the internet or a hosted service.
- The readiness probe takes its clock and timers as arguments; its test drives a fake clock by hand for the 5-second timeout and the 30-second reuse.
- The time-gate tests use fixed dates around the March and October clock changes, never today's date.
- The migration tests use the existing `SqlClient` fake from `scripts/db` tests; the hosted-settings refusals run before any connection.

## Test data

- Invented values only: `smoke@example.test`, `lockout@example.test`, `Teszt Szervezet`. Each test address is added to `scripts/verification/privacy-allowlist.json`.
- Workflow-rules fixtures are small YAML strings inside the test file.
- Client-key fixtures are temporary folders created and removed by each test.

## Security and performance tests (required by NFRs)

- No secret in output: the mail, timed-run, migration, release-guard and smoke tests each assert that passwords, keys and addresses do not appear in printed lines.
- Server-only keys: the client-key scan tests (NFR2.2).
- Workflow safety: the workflow-rules tests (NFR2.9, NFR2.13).
- Timing: the smoke median test and the probe timeout tests (NFR6.1, NFR6.3).

## Hosted checks still outstanding

These are proven only on the hosted site after you create the projects and enable releases. Until then they stay outstanding:
- the smoke check;
- one notice e-mail delivered through Gmail;
- one scheduled timed run completing.
