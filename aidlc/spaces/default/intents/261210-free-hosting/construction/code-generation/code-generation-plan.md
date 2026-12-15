# Code Generation Plan: free hosting, Piece 1 (walking skeleton)

## Summary

- Builds: hosted readiness check with a database probe, SMTP login, hosted migration tool, release/first-admin/timed-run/uptime workflows (release switched off by a repository variable), smoke check, client-key scan, workflow rules
- Touches: `supabase/migrations/`, `app/api/readiness/`, `src/runtime/database/`, `src/identity/mail.ts`, `scripts/db/`, new `scripts/hosted/`, `scripts/verification/`, `.github/workflows/`, `vercel.json`, `next.config.ts`, `package.json`, `docs/hosting-runbook.md`
- Tests: about 75 new unit tests in 10 colocated files plus 1 database test file (the fixed must-have list), all inside `npm run verify:local`

## Sources

- Owner answers: `construction/code-generation/code-generation-questions.md` (Q1 two pieces, this is Piece 1; Q2 release merged switched off)
- Requirements: `inception/requirements-analysis/requirements.md` (FR1 to FR4, FR6, FR8.3, FR9, FR10; NFR1 to NFR8)
- NFR design: `construction/nfr-design/` (security, reliability, performance designs)
- Infrastructure design: `construction/infrastructure-design/` (infrastructure-specification, cicd-pipeline, monitoring-design)
- Code read: `app/api/readiness/route.ts`, `src/identity/mail.ts`, `src/identity/refresh.ts`, `src/identity/cookies.ts`, `scripts/db/common.ts` (tooling refuses non-local addresses), `scripts/db/runner.ts`, `scripts/db/migrate.ts`, `scripts/db/first-super-admin.ts`, `scripts/timed-run.ts`, `scripts/verification/scan-core.ts` (`scanNoDeploy`), `.github/workflows/ci.yml`

## Out of scope (Piece 2, after Stitch designs)

FR5 (30-day sign-out in the app), FR7 (privacy notice page and acceptance), FR8.5 (unavailable page), Sentry error reporting with scrubbing and the error-report route (NFR3.4, NFR3.5, NFR4.14, NFR5.4, NFR5.5). Testers are not invited until Piece 2 ships.

## Deviations from the approved designs (found while reading the code)

1. **Validated-commit check (cicd-pipeline stage 2).** On a push to `main`, `ci.yml` runs only the build-evidence job; `Validate` runs on the pull request, whose head commit differs from the squash commit. Stage 2 therefore accepts a commit when both hold:
   - the `CI` workflow's `push` run for that exact commit concluded `success`;
   - the pull request merged as that commit (GitHub's commit-to-pull-request lookup) has a successful `Validate` check on its head commit.

   Otherwise the release is refused. The automatic trigger listens for `workflow_run` of the `CI` workflow.
2. **Hosted migration tool.** `db:migrate` refuses non-local addresses by design. A separate `db:migrate:hosted` entry reuses the same runner, requires a non-local address with TLS, and adds a `--check` mode, which the smoke check uses for "latest migration applied" (FR9.1). Readiness itself returns status only (NFR4.9).
3. **First-admin secrets.** `db:first-super-admin` also needs `SUPABASE_URL` and the service key, so `hosted-first-admin` reads the service key from `hosted-release` too. That environment therefore holds a copy of it: the placement table gains one row, and the runbook's rotation section lists both copies.
4. **Uptime check without curl.** The no-deploy scan refuses `curl` to non-local addresses. The uptime check therefore runs a small Node script (`hosted:uptime`) instead.

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "Implement each testable layer, then write and run its tests before moving to the next layer.",
  "scope": "infra",
  "test_strategy": "standard",
  "project_type": "brownfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra`, `classic` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "- **Methodology**: test-after\n- **Ordering**: Implement each testable layer, then write and run its tests before moving to the next layer.\n- **Methodology evidence**: Unchanged. Tests sit next to the code or in `tests/` in the same pull request, and each fix commit carries its regression test. Recent merges show this for screens (#2, #3, #6, #38, #43) and for the database (#39 and #45 added migrations and test files together). No history shows tests written ahead of the code as a rule.\n- **Hosted checks (new for this work)**: provisioned integrations do not count as verified until exercised against their real targets, so the hosted database, sign-in, mail service and scheduled runs each need a check run against the hosted site itself, not only the local stack. A release counts as done only when that smoke check passes on the hosted site.\n\nWe write tests in the same change as the code and add a regression test for every defect. We enforce at least 80% line, branch, and function coverage across all production source (Vitest with the Istanbul provider, thresholds 80/80/80 in `vitest.config.ts`). That figure counts application code, meaning TypeScript and JavaScript under `app/`, `src/` and `scripts/`; it does not see SQL.\n\nBefore merge, we require strict type checking, tests, a production build, deterministic start smoke, the critical browser flow, and dependency scanning that blocks high and critical findings. All of these run through `npm run verify:local`, which the `Validate` job runs on every pull request in Chromium, Firefox and mobile Chrome. The critical browser flow must have no serious or critical automated accessibility violations.\n\nOur database rules are tested on the real local database stack in `tests/database/`, with the tests acting as the real database roles and signed-in accounts. Each new test file must be added by hand to its `test:database:*` script and to the shuffled run; a file listed in neither never runs.\n\nBecause the coverage figure cannot see the database, every database rule gets a fixed list of must-have tests: allowed; refused; out of reach; outdated screen; repeated click; and two people acting at once.\n\nThe one-off spreadsheet migration script lives in the repository. Its automatic checks use only an invented workbook in `tests/fixtures/fictitious/`. The owner additionally does trial runs against the anonymised workbook, on the owner's computer only, to prove the script reads the real layout. The anonymised workbook stays outside the repository and is not used for anything until the anonymiser has been fixed and re-run and the owner has checked the result.\n\nThe existing gates react to styling: browser specs assert computed styles, element sizes, layout at several widths and class hooks, and `tests/unit/design-tokens.test.ts` reads colour tokens only in the form `--name: #rrggbb` inside `:root` of `app/globals.css`. Changed screens keep those class names, measurements and token format, or the matching tests change in the same pull request. New screens follow `DESIGN.md`.\n\nWe design new screens in Stitch before building them. We check how new or restyled screens look by owner review: the owner compares each built screen with its Stitch design using screenshots provided by the assistant. We do not add automatic picture-comparison tests.\n\nStylelint checks `app/globals.css` as a blocking step of `npm run verify:local`. `react`, `react-dom`, `zod`, `@axe-core/playwright`, `@playwright/test`, `stylelint` and `stylelint-config-standard` stay on exact versions, guarded by `tests/unit/dependency-pins.test.ts`. CI installs from `package-lock.json`, so the development tools still marked `latest` change only when the lockfile is refreshed."
    },
    {
      "layer": "project",
      "text": "- ALWAYS treat current executable test and coverage results as authoritative when historical summaries contain stale counts (learned 2026-08-06) \n- ALWAYS include security and performance instructions when explicit NFR or privacy risks require them, even under Standard strategy (learned 2026-08-06) \n- ALWAYS report provisioned environment checks as outstanding evidence until they are executed against real integrations (learned 2026-08-06) \n- ALWAYS block CI on high and critical dependency vulnerabilities (learned 2026-08-06) \n- ALWAYS stop leftover app servers (pkill -f next-server) before a full npm run verify:local, because a leftover server on port 3100 can block the browser runs. (learned 2026-11-14) \n\n- ALWAYS add every phone number or e-mail address used in a test to scripts/verification/privacy-allowlist.json, or the privacy scan fails the verification run. (learned 2026-11-14) \n\n- ALWAYS check owner-review screenshots for error pages before sending them, because a wrong address in the screenshot script silently shows an error screen instead of the intended screen. (learned 2026-11-14) \n\n- ALWAYS extend tests/database/identity-catalogue.test.ts (elevated-function list, policy-test list, scope-probe decisions) and src/data/notification-use-cases.test.ts when a new database function or table is added, or they fail on the new objects. (learned 2026-11-17) \n\n- ALWAYS check that every file listed in the test:* scripts exists after editing those lists, because node --test skips a mistyped path without failing. (learned 2026-11-26) \n\n- ALWAYS set TMPDIR=\"$(getconf DARWIN_USER_TEMP_DIR)\" before the full check on the owner's Mac, because a long session TMPDIR likely stops the temporary test database from starting. (learned 2026-11-27) \n\n- ALWAYS run a unit's database tests only on separate worker copies unless the owner approves wiping the main (public) data, because an unfiltered test file can empty it. (learned 2026-11-27) \n\n- Speed checks must not depend on today's date: set up the dates they need in their own test data (learned 2026-11-28)"
    }
  ],
  "obligations": {
    "strategy": "standard",
    "strategy_volume": [
      "Five to eight tests per component.",
      "Unit tests plus integration tests for key boundaries.",
      "Add E2E, performance, or security tests when requirements demand them."
    ],
    "scope_floor": [
      "Meet an 80% line-coverage floor.",
      "Run the selected tests in CI before merge."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "test-after",
    "runner_step": "Verify the existing test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Verify the existing test runner/configuration and record the exact unit-scoped command.",
      "Data model / database behavior - implement.",
      "Data model / database behavior - write and run its tests after implementation.",
      "Repository / data access - implement.",
      "Repository / data access - write and run its tests after implementation.",
      "Business logic - implement.",
      "Business logic - write and run its tests after implementation.",
      "API / endpoint - implement.",
      "API / endpoint - write and run its tests after implementation.",
      "Frontend behavior - implement.",
      "Frontend behavior - write and run its tests after implementation.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:227c212347494c53887f9eec9552730165853def2648fae578d782a6a855c7ca",
  "contract_sha256": "sha256:209854b23bd0749dc7eb4cea4d564e472ecf7cee20cf8dde923d5c0ec96ea033"
}
```

## Steps

### Step 1: Project structure and production configuration skeleton
- [x] Add `vercel.json`:
  - `regions: ["fra1"]`;
  - `git.deploymentEnabled: false`, so Vercel makes no automatic or preview deploys (FR2.8);
  - an `X-Robots-Tag: noindex, nofollow` header on every path (NFR2.15).
- [x] Add the same `X-Robots-Tag` header to `next.config.ts` headers, so local and hosted match.
- [x] Add `package.json` scripts: `db:migrate:hosted`, `hosted:release-guard`, `hosted:smoke`, `hosted:uptime`, `hosted:time-gate`, `verify:client-keys`.
- [x] Create the `scripts/hosted/` folder.
- Traces: FR1.2, FR2.8, NFR2.15, NFR6.2.

### Step 2: Verify the test runner and record the scoped commands
- [x] Confirm the existing runners: Vitest for `app/`, `src/` and `scripts/`, and `node --test` for `tests/database/`.
- [x] Record each step's exact file-scoped command in `unit-test-instructions.md`.
- [x] Run one existing scoped command to prove the runner works.

### Step 3: Data model / database behavior: implement
- [x] New migration `supabase/migrations/20261088_platform_readiness.sql`, which creates the `platform_readiness()` function:
  - `security definer` with a fixed `search_path`;
  - starts with `revoke all`, then `grant execute` to `anon` and `authenticated` only;
  - returns `true` when the latest `migration_runner.applied_migrations` row exists for the current schema, and nothing else;
  - is schema-neutral, following the team's function template.
- Traces: NFR4.9, NFR4.6, NFR2.3.

### Step 4: Data model / database behavior: write and run tests
- [x] New `tests/database/platform-readiness.test.ts`, run on a worker schema only. The fixed must-have list:
  - **Allowed:** `anon` and `authenticated` get `true` after migrations.
  - **Refused:** `anon` cannot select `migration_runner.applied_migrations` directly.
  - **Out of reach:** the function returns no row content and no file names.
  - **Outdated screen:** not applicable (no input or version); the test file says why.
  - **Repeated click:** two calls in a row both return `true` and change nothing.
  - **Two people at once:** 10 parallel calls all succeed, and no row is locked.
- [x] Extend `tests/database/identity-catalogue.test.ts`: add the function to the elevated-function list, the policy-test list and the scope-probe decisions. Also extend `src/data/notification-use-cases.test.ts` where it lists the catalogue.
- [x] Add the file to its `test:database:*` script and to the shuffled run, then check every listed path exists.

### Step 5: Repository / data access: implement
- [x] New `src/runtime/database/readiness-probe.ts`:
  - calls `platform_readiness` through the existing gateway, with a 5-second timeout;
  - reuses each instance's last answer for 30 seconds, with at most one probe in flight;
  - returns `ok`, `unavailable` or `timeout` only, never server text.
- Traces: NFR4.9, NFR6.3, reliability-design health check.

### Step 6: Repository / data access: write and run tests
- [x] New `src/runtime/database/readiness-probe.test.ts`, about 7 tests:
  - happy path;
  - database error, which returns no server text;
  - timeout at 5 seconds, using fake timers;
  - cache hit within 30 seconds;
  - cache expiry after 30 seconds;
  - concurrent calls share one probe;
  - a failed answer is cached too.

### Step 7: Business logic: implement
- [x] **SMTP login** (`src/identity/mail.ts`): `createSmtpTransport` accepts optional `user` and `password`.
  - Local hosts keep plain SMTP. Any other host requires TLS and refuses to start without a login.
  - Non-local timeouts become 30 seconds for connection, greeting and socket (NFR6.4).
  - Wire `SMTP_USER` and `SMTP_PASSWORD` into the app mailer settings and into `scripts/timed-run.ts`, and update its help text.
  - Neither value is ever logged (FR6.1, FR6.2).
- [x] **Hosted migration tool**:
  - `scripts/db/hosted-settings.ts` reads `DATABASE_URL`, refuses loopback addresses and any `sslmode` other than `require` or `verify-full`, and adds `sslmode=require` when it is missing.
  - `scripts/db/migrate-hosted.ts` reuses `applyMigrations` on schema `public`. It prints only applied and up-to-date file names. A failing or changed file prints its name and exits 1 (FR2.3, FR2.4, FR2.6).
  - `--check` applies nothing, prints `pending=<n>`, and exits 1 when `n > 0`.
  - `npm run db:migrate` and the local guard are left unchanged (FR8.3).
- [x] **Release guards** (`scripts/hosted/release-guard.ts`): pure decision functions, plus a small command around them that uses `fetch` and `git`, both injected. The command checks, in order:
  1. `HOSTED_RELEASE_ENABLED` is `true` (owner answer Q2).
  2. The trigger fields: event `workflow_run` from the `CI` workflow, conclusion `success`, triggering event `push`, source repository is this one, branch `main`. A hand start must be on `refs/heads/main`. Both fix the release commit.
  3. The validated commit (deviation 1).
  4. The release commit is reachable from `origin/main`.
  5. Older than deployed: no production deployment passes, a deployment without `githubCommitSha` is refused, and otherwise the release commit must equal or descend from the deployed one.

  Each refusal prints one plain line and nothing secret (FR2.1, FR2.9, NFR2.9, NFR4.12).
- [x] **Time gate** (`scripts/hosted/time-gate.ts`): given a mode, a cron line label (`winter` or `summer`) and the time now, it decides `run` or `skip` from the `Europe/Budapest` offset, plus the weekday for `friday_noon`. It prints the actual Budapest start time (FR3.1, FR3.5, NFR4.2).
- [x] **Smoke check** (`scripts/hosted/smoke.ts`): `fetch` is injected, with a 5-minute total budget. Steps:
  1. Readiness answers `database: ok`.
  2. The home page answers. The privacy page is skipped until Piece 2, and the skip is printed.
  3. Migrations: done by the workflow's `db:migrate:hosted --check` step.
  4. The smoke account signs in through the app's sign-in form action. One warm-up page load is discarded, five loads are timed, and the median must be under 3 seconds.
  5. A direct password attempt to the sign-in service without the key is refused.
  6. Lockout, last, with its own account: passes when the final attempt shows the lockout message.

  Output is step names, pass or fail, and timings only (FR9.1, NFR6.1, NFR2.10).
- [x] **Uptime** (`scripts/hosted/uptime.ts`): one readiness request with a 10-second timeout. Exits 0 only on a ready answer with `database: ok`, and prints the response time (NFR4.8, NFR6.3).
- Traces: FR2, FR3, FR6, FR9, NFR2.9, NFR2.10, NFR4.2, NFR4.4, NFR4.8, NFR4.12, NFR6.1, NFR6.3 to NFR6.6.

### Step 8: Business logic: write and run tests
- [x] `src/identity/mail.test.ts` (extend, +5):
  - a login is passed to nodemailer;
  - a non-local host without a login is refused;
  - non-local timeouts are 30 seconds;
  - the local host still sends with no login;
  - the password never appears in an error.
- [x] `scripts/timed-run.test.ts` (extend, +2): reads `SMTP_USER` and `SMTP_PASSWORD`, and its log never contains them.
- [x] `scripts/db/migrate-hosted.test.ts` (new, 8):
  - refuses loopback;
  - refuses `sslmode=disable`;
  - adds `sslmode=require` when missing;
  - applies pending files;
  - a failing file prints its name only;
  - a changed applied file is refused;
  - `--check` with pending files exits 1;
  - `--check` up to date exits 0.
- [x] `scripts/hosted/release-guard.test.ts` (new, 12):
  - disabled flag;
  - each trigger field wrong, in 4 cases;
  - hand start off `main`;
  - validated-commit missing, in progress or failed;
  - not reachable from `main`;
  - no deployment passes;
  - deployment without metadata is refused;
  - older commit is refused;
  - equal or newer passes.
- [x] `scripts/hosted/time-gate.test.ts` (new, 8):
  - winter and summer lines at 07:00 and 12:00;
  - the wrong line skips;
  - the change weekends in March and October, with fixed dates and no "today";
  - `friday_noon` on a non-Friday skips;
  - `deliver` has no gate.
- [x] `scripts/hosted/smoke.test.ts` (new, 8):
  - every step passes;
  - readiness not ready;
  - median of 3 seconds or more fails, and the warm-up is not counted;
  - a direct sign-in accepted fails;
  - lockout already in place passes;
  - lockout not shown fails;
  - output holds no address;
  - the total budget is enforced.
- [x] `scripts/hosted/uptime.test.ts` (new, 5): ready, not ready, `database` unavailable, timeout, and a non-JSON answer.
- [x] Add every invented test address to `scripts/verification/privacy-allowlist.json`.

### Step 9: API / endpoint: implement
- [x] `app/api/readiness/route.ts` keeps the configuration check and adds the probe:
  - ready answer: `{status:"ready", marker:"waldorf-local-ready", database:"ok"}`;
  - probe failure: `503 {status:"not-ready", database:"unavailable"}`;
  - no server text in either.

  The marker stays, so the existing start smoke is unchanged.

### Step 10: API / endpoint: write and run tests
- [x] New `app/api/readiness/route.test.ts`, 5 tests:
  - ready with database ok;
  - configuration invalid returns the existing 503 code;
  - probe unavailable returns 503;
  - probe timeout returns 503;
  - the response body has only the allowed fields.
- [x] Keep `tests/coverage/smoke-entrypoint.test.ts` green.

### Step 11: Frontend behavior
- [x] Not applicable in Piece 1. No new or changed screens; the three new screens come in Piece 2 after Stitch designs.
- [x] Extend the existing header test so the `noindex` header is asserted on a page response.

### Step 12: Environment and build configuration: workflows and checks
- [x] Six new workflows in `.github/workflows/`. All of them:
  - pin every action to a full commit SHA (the same SHAs as `ci.yml`);
  - set `permissions: contents: read`;
  - use no `pull_request` or `pull_request_target` trigger.

  The workflows:
  - **`hosted-release.yml`:**
    - triggers on `workflow_run` of `CI` (`completed`, `main`) and `workflow_dispatch`;
    - one guard job outside the environment, running `hosted:release-guard`, that skips cleanly when disabled or not applicable;
    - then the release job in environment `hosted-release`, with concurrency group `hosted-release` and no cancelling;
    - the release job's steps: checkout of the fixed commit, `db:migrate:hosted` (10 minutes), the Vercel CLI pinned exact running `vercel deploy --prod --meta githubCommitSha=<sha>` (15 minutes), `db:migrate:hosted --check`, and `hosted:smoke` (5 minutes).
  - **`hosted-first-admin.yml`:** `workflow_dispatch` only, with inputs for the organisation and the address. The address is masked first. Environment `hosted-release`. It runs `db:first-super-admin` against the hosted values; that command already refuses when a super admin exists.
  - **`timed-daily.yml`, `timed-friday-noon.yml`, `timed-deliver.yml`:**
    - schedules as in `cicd-pipeline.md`;
    - environment `hosted-scheduled`;
    - a time-gate step, then `timed:run --mode <mode>`, with a 15-minute timeout;
    - one concurrency group per mode, with no cancelling.
  - **`hosted-uptime.yml`:** runs every 6 hours (`17 */6 * * *`) and by hand. No environment and no secrets; reads only `APP_PUBLIC_URL`. Runs `hosted:uptime` with a 2-minute timeout.
- [x] Change the no-deploy check (`scanNoDeploy` in `scripts/verification/scan-core.ts`) and its rule together (FR10.1). `vercel deploy` is allowed only in `.github/workflows/hosted-release.yml`, and only with `--prod --meta githubCommitSha`. Every other deploy pattern still fails, including `vercel promote` and `vercel rollback` anywhere and `supabase db push` or `supabase link`.
- [x] New `scripts/verification/client-keys.ts`, run in `verify:local` after the build. It scans `.next/static` for:
  - the marker values that CI sets as the Supabase key placeholders;
  - anything shaped like a JWT (`eyJ` followed by two dot-separated segments);
  - the `sb_publishable_` and `sb_secret_` prefixes.

  Any match fails the run (NFR2.2).
- [x] New `scripts/verification/workflow-rules.ts`: reads every workflow file and fails when:
  - an action is not pinned to a 40-character SHA;
  - a workflow uses `pull_request_target`;
  - a workflow lacks `permissions: contents: read`;
  - the release guard step is missing;
  - the release job is not in `hosted-release`;
  - a timed workflow is not in `hosted-scheduled` or lacks its time gate.

  It runs in `verify:local` (NFR2.9, NFR2.13, FR10.2).
- [x] Set the CI placeholder key values in `ci.yml` to unique markers, so the client-key scan has something to find.

### Step 13: Environment and build configuration: tests
- [x] `scripts/verification/ci-config.test.ts` (extend, +6):
  - `vercel deploy` in the release workflow is allowed;
  - `vercel deploy` anywhere else fails;
  - `vercel promote` fails everywhere;
  - `supabase db push` still fails;
  - non-local `curl` still fails;
  - the repository passes as a whole.
- [x] `scripts/verification/client-keys.test.ts` (new, 6): marker found, JWT shape found, each prefix found, a clean build passes, and an empty folder fails clearly.
- [x] `scripts/verification/workflow-rules.test.ts` (new, 8): one failing fixture per rule, plus the repository's real workflows passing.

### Step 14: Documentation and traceability
- [x] New `docs/hosting-runbook.md`, with no secrets and no real names. Sections:
  - provider setup checklist for Vercel, Supabase, Gmail and the two GitHub environments, with every value from the security-design placement table;
  - setting `HOSTED_RELEASE_ENABLED`;
  - first release and the walking-skeleton check (FR9.2);
  - creating the first admin and inviting the smoke and lockout accounts;
  - approving a release, and rolling back by promoting the previous deployment;
  - recovering a deployment without metadata;
  - re-enabling schedules after 60 quiet days;
  - running a timed run by hand;
  - rotating each secret;
  - restoring a paused database, and rebuilding a lost one;
  - counting the uptime SLO;
  - deleting all hosted data at the end.

  Piece 2 adds the privacy and error-reporting sections.
- [x] Add a short "Hosting" section to `README.md` linking the runbook, and keep `tests/unit/readme-commands.test.ts` green for the new scripts.
- [x] Update `traceability.json` and `code-summary.md`.

### Step 15: Full verification
- [x] Run `npm run verify:local` with the project's preparation:
  - `pkill -f next-server`;
  - `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`;
  - local settings sourced.

  It must finish green, with coverage at or above 80/80/80.

## Story-to-step traceability

No user stories in the infra scope; mapped by requirement.

| Requirement | Steps |
|---|---|
| FR1.2, FR2.8, NFR2.15, NFR6.2 | 1 |
| FR2.1 to FR2.6, FR2.9, NFR2.9, NFR4.4, NFR4.12 | 7, 8, 12 |
| FR3.1 to FR3.5, NFR4.2 | 7, 8, 12 |
| FR6.1, FR6.2, NFR6.4 | 7, 8 |
| FR8.2 (first admin), FR8.3 | 7, 12 |
| FR9.1, FR9.2, NFR2.10, NFR6.1 | 7, 8, 12, 14 |
| FR10.1, FR10.2, NFR2.13 | 12, 13 |
| NFR2.2 | 12, 13 |
| NFR2.3, NFR4.6, NFR4.8, NFR4.9, NFR6.3 | 3 to 10, 12 |
| NFR8.1, NFR8.2 | 14 |
