# Unit Test Instructions: U4 Access, privacy and helper limit

## Framework and setup

- Database tests: Node's built-in test runner (`node --experimental-strip-types --test --test-concurrency=1`) against the real local database stack, acting as the real database roles and signed-in accounts. Files live in `tests/database/`.
- Session and page-access tests: the same Node runner on `tests/unit/*.test.ts` and `src/**/*.test.ts`.
- Screen text: Vitest integration test `tests/integration/event-screens.test.tsx`.
- Prerequisites before any run: the local database stack is up; `export TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`; `set -a; source .env.database.local; set +a`; no leftover app server (`pkill -f next-server`).
- Database tests run only on the `worker_3` copy: add `--test-name-pattern="worker_3"` to every database command below. Never run them on the main (`public`) data unless the owner approves wiping it (project rule).
- Every new test builds its dates from today through the shared date helpers; none depends on today's date (NFR4.1).

## Commands (all scoped to this unit)

Runner readiness and baseline (Step 1, before any change):

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="worker_3" tests/database/checklist-claims.test.ts tests/database/checklist-claims-races.test.ts tests/database/checklist-timing.test.ts tests/database/checklist-edit.test.ts tests/database/checklist-for-later-units.test.ts tests/database/checklist-removal.test.ts tests/database/events-signups.test.ts tests/database/events-core.test.ts tests/database/events-timing.test.ts tests/database/removal-lifecycle.test.ts tests/database/seed.test.ts tests/database/identity-catalogue.test.ts
```

New unit files:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="worker_3" tests/database/notes-privacy.test.ts tests/database/checklist-limit-guard.test.ts tests/database/coordinator-rule.test.ts
```

Session reach and unchanged notification list:

```bash
node --experimental-strip-types --test tests/unit/current-role-session.test.ts src/data/notification-use-cases.test.ts
```

Hint text:

```bash
npx vitest run tests/integration/event-screens.test.tsx
```

Moved clock for the new files: `npm run test:database:moved-clock` after the new files are registered (it reads the registered lists).

Each new file is added by hand to its `test:database:*` script and to `scripts/db/shuffled-tests.ts`; after editing, check that every listed path exists.

## What the tests cover (standard strategy)

| File | Covers | Approx. tests |
|---|---|---|
| `notes-privacy.test.ts` | FR9.1 to FR9.3: fixed list for sign-up and claim notes in both read functions; typed-name claims; field-by-field comparison; direct table reads per role; reader/writer catalogue check with whole-row JSON check | about 18 |
| `checklist-limit-guard.test.ts` | FR10.1, FR10.2: fixed list for the claim guard and the limit guard; exact refusals; `task_id` change refused; anonymisation on full and over-limit tasks; to-do pull with a claimant; forced two-at-once in both orders | about 16 |
| `coordinator-rule.test.ts` | FR8.1, FR8.2 in the database: linked active parent without parent grant; archived parent or family; no link; other group; revoked grant | about 7 |
| `seed.test.ts` (extended) | NFR6.7: second seed run succeeds, claim count unchanged | 1 |
| `current-role-session.test.ts` (extended) | FR8.1, FR8.2 at page level | about 4 |
| `event-screens.test.tsx` (updated) | FR9.4 hint text | 1 changed |

## Forced overlap (NFR2.1)

A test counts only when overlap is forced: one session is held after its count (or holds the task row) while the other starts, and each order is run on purpose. Sending two writes at once and leaving the order to chance does not count.

## Security and performance instructions

- Security (NFR5): assert the exact refusal state, code and extra fields; assert a not-allowed reader's answer equals the allowed one except `note`; check both guard functions are out of reach of every application role (identity catalogue).
- Performance (NFR6.1 to NFR6.4): the existing `checklist-timing`, `events-timing` and `checklist-claims-races` tests run unchanged as the budget; no target is lowered.

## Coverage and quality targets

- 80% line, branch and function coverage on TypeScript under `app/`, `src/`, `scripts/` (the seed change and the hint are covered by `seed.test.ts` and the integration test); SQL is covered by the database tests.
- Existing suites stay green; only the over-filled setups listed in `code-summary.md` change.

## Mocking and test data

- No mocks for the database: real stack, `worker_3` copy.
- Invented people only. Any phone number or e-mail address used in a test goes into `scripts/verification/privacy-allowlist.json`.
- Notes in tests are invented text with no health or child details.

## Baseline record (Code Generation Step 1, 2026-12-05)

The baseline command above ran green before any change: 112 tests, 112 passed, 0 failed (25 suites). `seed.test.ts` has no test named after `worker_3` (it seeds `worker_1`, `worker_2` and, in one test, the main `public` data), so the filter runs none of its tests; the new seed-twice test (Step 13) sits in its own `worker_3` block so it runs under the filter without touching the main data.
