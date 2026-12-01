# Test Instructions: Date-Independent Tests

## Setup

- Frameworks: Node's built-in test runner for database and script tests, Playwright for browser tests. No new test framework or configuration.
- Prerequisites: Node 24, the local database stack running (`npm run db:start`) and the settings in `.env.database.local`.
- Test data: invented only. Any new e-mail address or phone number goes into `scripts/verification/privacy-allowlist.json`.
- No new mocks. Database tests use the real local database and roles. The only stand-in is the moved clock itself.

## Database Tests (worker copies only)

Runner check, to run before the first fix:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" tests/database/weekend-picks-races.test.ts
```

All in-scope files:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="in worker_3" --test-skip-pattern="in public" tests/database/weekend-picks-races.test.ts tests/database/swaps-propose-answer.test.ts tests/database/swaps-for-later-units.test.ts tests/database/notifications-functions.test.ts tests/database/animal-slot-races.test.ts tests/database/weekend-picks.test.ts tests/database/rota-contracts.test.ts tests/database/swaps-rota.test.ts tests/database/swaps-picks.test.ts tests/database/rota-checks.test.ts tests/database/data-adapters.test.ts tests/database/animal-checks.test.ts tests/database/animal-fair-share.test.ts tests/database/animal-calendar-slots.test.ts tests/database/animal-sign-up-give-up.test.ts tests/database/info-links-duty-card.test.ts tests/database/info-sections.test.ts tests/database/swaps-admin.test.ts tests/database/library-for-later-units.test.ts tests/database/removal-reads.test.ts tests/database/library-timing.test.ts
```

Some files name their test groups differently, so a filter can match nothing or still reach `public`. For each file, read how it picks its schema, adjust the filter, and check that the reported test count is above zero. `tests/database/seed.test.ts` uses `worker_1`, `worker_2` and `public`: run only the parts that stay on worker copies, and ask the owner before running the rest.

Confirmed in plan step 1 (2026-11-30). The 21 files above, without `seed.test`, run with `--test-name-pattern="in worker_3"` alone; the skip pattern is not needed. That pattern leaves out one suite in `removal-reads.test.ts`, which uses `worker_4` and runs separately:

```bash
node --experimental-strip-types --test --test-concurrency=1 --test-name-pattern="removal timings" tests/database/removal-reads.test.ts
```

No part of `seed.test.ts` can run on worker copies only: its one suite prepares `public` before the first test, which empties it. Ask the owner before any run of that file.

Moved-clock run of one file on a worker copy (settled in plan steps 2 and 4; the library package is described in `README.md`):

```bash
npm run test:database:moved-clock -- 2027-07-06 --name-pattern "in worker_3" tests/database/weekend-picks.test.ts
```

## Moved-Clock Tests

Unit test for the new command (available after plan step 4):

```bash
node --experimental-strip-types --test scripts/db/moved-clock.test.ts
```

Control run and later checks use the same files as above with a pretend date. Record the exact command in this section's results in `code-summary.md` once plan step 2 has settled the method.

The two full runs (2027-07-06 and 2027-10-05) cover all `test:database:*` list files. They wipe local app data: ask the owner before each.

## Browser Tests

These need a production build and the local settings. CI specs:

```bash
npx playwright test --config playwright.config.ts tests/browser/swaps.spec.ts tests/browser/rota.spec.ts tests/browser/animal-care.spec.ts tests/browser/recurring.spec.ts
```

Screenshot specs are opt-in. Take their switch and any extra settings from the top of each file, run each once, and open the pictures. Confirm every file path above exists before running; fix the command if a name differs, and record the command actually used. If a browser run would wipe local app data, ask the owner first.

Used on 2026-11-30 (these runs reset only the browser projects' worker copies). Before them: load `.env.database.local`, export a throwaway `APP_SESSION_SECRET`, `APP_PUBLIC_URL=http://127.0.0.1:3100` and `SMTP_FROM`, then `npm run build`. The CI specs ran with the command above on all three browsers. The screenshot specs ran once, with `<folder>` outside the repository:

```bash
SWAP_SCREENSHOTS=<folder>/swap RECURRING_SCREENSHOTS=<folder>/recurring ROTA_SCREENSHOTS=<folder>/rota VERIFY_BROWSER_PROJECTS=chromium npx playwright test --config playwright.config.ts tests/browser/swap-screenshots.spec.ts tests/browser/recurring-screenshots.spec.ts tests/browser/rota-screenshots.spec.ts
```

## Coverage Targets

- Existing floor: 80% lines, branches and functions (`vitest.config.ts`), checked by `npm run verify:local` in Build and Test. It does not count database or browser tests.
- Targeted regression: the control run shows an unfixed test failing on the pretend date; the same file passes after its fix, both on the pretend date and the real date.
- Each changed database file passes on the real date and both pretend dates. Browser specs pass on the real date.
