# Unit Test Instructions — QA defect fixes

## Framework and configuration

- `src/**` tests: Node's built-in runner, `node --experimental-strip-types --test <file>` (already configured; no change).
- `app/**` tests: Vitest with the Istanbul provider, `vitest.config.ts`, thresholds 80/80/80 lines, branches, functions (unchanged; never lowered).
- Database tests: Node's runner against the real local database stack, run one file at a time (`--test-concurrency=1`), on separate worker copies only.
- Browser tests: Playwright, `playwright.config.ts` (Chromium, Firefox, mobile Chrome).

## Prerequisites before any run

```bash
export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"
pkill -f next-server || true
set -a; source .env.database.local; set +a
```

Also export `APP_SESSION_SECRET`, `APP_PUBLIC_URL` and `SMTP_FROM` before builds and browser runs.

## How to run this work's tests (scoped commands only)

Pull request 1 (screen and app fixes):

```bash
node --experimental-strip-types --test src/data/admin-tasks.test.ts
npx vitest run --config vitest.config.ts app/szulo/actions.test.ts app/admin/advanced-actions.test.ts app/admin/jovahagyasok app/admin/adatvedelem
npx playwright test --config playwright.config.ts tests/browser/qa36-screen-fixes.spec.ts
```

Pull request 2 (database fixes):

```bash
node --experimental-strip-types --test --test-concurrency=1 tests/database/qa36-signup-state.test.ts tests/database/qa36-duty-notices.test.ts tests/database/qa36-restore-window.test.ts
node --experimental-strip-types --test --test-concurrency=1 tests/database/kernel-signup.test.ts tests/database/notifications-handoff.test.ts tests/database/notices-send.test.ts tests/database/restore-reinvite.test.ts tests/database/lifecycle.test.ts tests/database/removal-commands.test.ts tests/database/identity-catalogue.test.ts
node --experimental-strip-types --test src/data/parent-port.test.ts src/data/results.test.ts src/data/notification-use-cases.test.ts
npx vitest run --config vitest.config.ts app/szulo/feladatok app/admin/archivum app/admin/actions.test.ts
npx playwright test --config playwright.config.ts tests/browser/qa36-database-fixes.spec.ts
```

Exact file names may be adjusted to match where the existing colocated tests live; the final names are recorded in `code-summary.md`. The full `npm run verify:local` runs once per pull request (plan Steps 9 and 16), not per test step.

## Expected coverage

- Application code: at least 80% lines, branches and functions overall (existing gate).
- Every FR sub-requirement has at least one test; each defect QA-36-01 to QA-36-07 has a regression test that fails on `64fc685` and passes on the fix.
- Every changed database rule (FR1.3, FR5, FR7.1–FR7.2) has the six fixed-list tests: allowed, refused, out of reach, outdated screen, repeated click, two at once.

## Mocking and stubbing

- Adapter tests stub the database gateway the way the existing `*.test.ts` files beside them do; no real network.
- Server-action tests stub the facade/port injected at the boundary, as the existing action tests do.
- Database tests use the real local stack and real roles; nothing is mocked.
- E-mail is checked through the `email_deliveries` outbox rows and, in the browser test, the local mail catcher; no external mail service.

## Test data

- Invented family, parent and child names only; no real person's name or contact details.
- Every test e-mail address is added to `scripts/verification/privacy-allowlist.json`.
- Time-based cases set their own `starts_at`, `created_at` and `archived_at` relative to a controlled `now` (47 h, 48 h, 49 h, 10 h left, started 1 minute ago; 719 h, 721 h, exactly 30 days). Nothing depends on today's date.
- New database test files are added to their `test:database:*` script and to `scripts/db/shuffled-tests.ts`; afterwards check that every listed path exists.

## Security and privacy checks

- The approval reason is visible only to super admins and in-reach group admins for non-rota duties; tests assert that a teacher and an unrelated family see no reason.
- The family name in the finalisation message comes from the submitted form and is not stored anywhere new.
