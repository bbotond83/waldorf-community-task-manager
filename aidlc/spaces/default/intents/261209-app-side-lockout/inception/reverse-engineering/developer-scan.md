## Developer Code Scan Results

Full rescan of the repository root at head commit 7646f3263ac64a6dec21ff3ac0059b6db4c5d913 (intent 261209-app-side-lockout, scope security-patch, Minimal depth). Reading and text search only; no test, build or program was run. Migration shorthand: `Mnnn` is the file in `supabase/migrations/` whose name starts with `20261nnn` (`M020` is `20261020_identity_password_hook.sql`).

### Scan Coverage
- **Analyzed deeply**:
  - src/identity/ (service.ts, sign-in.ts, reset.ts, account-changes.ts lines 1-30 and 70-260, admin-client.ts, admin-runtime.ts, runtime.ts, crypto.ts, password.ts, cookies.ts, events.ts, session.ts, refresh.ts head, accounts.ts head, copy.ts head, sign-in.test.ts head)
  - supabase/config.toml (whole file, `[auth]` section in detail)
  - supabase/migrations/20261016_identity_signin.sql, 20261020_identity_password_hook.sql, 20261019_identity_privileges.sql (lines 40-70), the `sign_in_attempts` table in 20261014_identity_schema.sql
  - tests/database/identity-hook.test.ts, identity-lockout.test.ts (head), identity-config.test.ts, identity-catalogue.test.ts and identity-server.test.ts (the hook lines), by search and reading around the hits
  - app/bejelentkezes/actions.ts, proxy.ts (head)
  - tests/independent/browser/complete-identity.spec.ts (lines 35-70), tests/browser/identity.spec.ts (lockout part), tests/integration/identity-actions.test.ts (lockout hits)
  - scripts/qa/seed-plan.ts, seed-check.ts, retire-queued-mail.ts, deliver-until.ts (heads), app/teacher/_lib/paging.ts and app/teacher/schedule/page.tsx (head), package.json, vitest.config.ts, .github/workflows/ci.yml (head), src/data/session.ts (head)
- **Skimmed only** (file lists, counts, names, targeted search): app/ (259 tracked files), src/application/ (67), src/data/ (51), src/access/ (17), src/runtime/ (30), the other src/identity files (invitations, mail, erasures, accounts body, form-state), scripts/db/ (25), scripts/spreadsheet-load/ (32), scripts/verification/ (15), scripts/fingerprint-key/, scripts/timed-run.ts, supabase/migrations/ other than the three identity files above (79 files, 44,410 lines; headers, counts and function names only), tests/database/ (189 files), tests/browser/ (70), tests/integration/ (53), tests/unit/ (22), tests/coverage/ (24), tests/independent/ other specs, verification/, .github/workflows/independent-qa.yml
- **Left out**: .claude/, .codex/, .agents/, .aidlc/, .aidlc-archive/, aidlc/ and the other AI-DLC install files; node_modules/, .next/, coverage/, test-results/, qa-results/, .verification/, .qa/, _bmad/, _bmad-output/, source-materials/, tsconfig.tsbuildinfo and the other gitignored paths; .env files and log files (not opened)

### Packages Found
- waldorf-community-task-manager (repo root) — one npm package, private, MIT — TypeScript — Next.js 16 App Router web app over a Supabase stack; the domain rules are Postgres functions
- app/ — route tree: parent (`szulo`), teacher, admin, sign-in (`bejelentkezes`), password reset (`jelszo-visszaallitas`), invitation (`meghivas`), e-mail confirmation, plus shared `_events`, `_checklists`, `_library`, `_todo`, `_recurring`, `_animal`, `_info`, `_identity` folders; 21 server-action files
- src/application/ — facades and the `FacadePipeline` (authorize, validate, invoke, project)
- src/data/ — data ports over `DataGateway`
- src/access/ — role and scope policy
- src/identity/ — sign-in, reset, account changes, invitations, sessions, cookies, mail, admin client (36 files)
- src/runtime/ — configuration, database client, composition, shared screens
- scripts/ — database tooling, QA tooling, spreadsheet load, timed run, verification
- supabase/ — config.toml, roles.sql, templates, 79 forward-only migrations
- tests/ — database (real local stack), browser (Playwright), integration and unit (Vitest), coverage, independent (QA retest), support, fixtures

### Build System
- **Type**: npm 11 on Node 24, Next.js build; scripts run with `node --experimental-strip-types`
- **Config Files**: package.json, tsconfig.json, next.config.ts, eslint.config.mjs, .prettierrc.json, stylelint.config.mjs, vitest.config.ts, playwright.config.ts, playwright.independent.config.ts, supabase/config.toml, .nvmrc, .npmrc
- **Build Dependencies**: `npm run verify:local` runs the full gate list through scripts/verification/; the database tests need the local Supabase stack from `npm run db:start`

### APIs Discovered
- Next.js server actions — app/ — 21 files with `use server` (sign-in at app/bejelentkezes/actions.ts)
- HTTP routes — app/api/readiness (GET), app/munkatars/beosztas (redirects)
- Database functions (PostgREST RPC, named, security definer) — supabase/migrations — 539 distinct names, 787 definitions, 90 tables in 79 files
- Sign-in service (GoTrue) REST, used by src/identity/service.ts: `POST /auth/v1/token?grant_type=password`, `grant_type=refresh_token`, `/logout?scope=local`, `/recover`, `/verify`, `PUT /user`; admin routes in src/identity/admin-client.ts (`/auth/v1/admin/users`, `/rest/v1/rpc/<function>` for 22 allow-listed admin functions)
- Database hook — `pg-functions://postgres/public/password_verification_hook`, registered in supabase/config.toml `[auth.hook.password_verification_attempt]`

### Frameworks & Libraries
- next, @next/env — 16.4.6 — web framework
- react, react-dom — 19.2.8 — UI
- @supabase/supabase-js — 2.117.3 — data API and sign-in client
- zod — 4.6.7 — validation
- nodemailer — 10.2.1 — e-mail
- vitest 4.1.12 (istanbul and v8 coverage), @playwright/test 1.62.1, @axe-core/playwright 4.13.0, stylelint 18.0.0 and stylelint-config-standard 41.0.0, supabase CLI 2.120.0, pg 8.23.1, typescript ^5.9.0, xlsx 0.20.3 (CDN tarball); eslint, prettier, jsdom, @testing-library/* and two @types packages are `latest`, fixed by the lockfile

### Test Coverage
- **Test Directories**: colocated `*.test.ts` under src/ and scripts/; tests/database (189), tests/browser (70), tests/integration (53), tests/unit (22), tests/coverage (24), tests/independent (18, QA retest), tests/support (5), tests/fixtures/fictitious
- **Test Frameworks**: node:test (domain, scripts, database), Vitest with jsdom (delivery), Playwright with axe
- **Coverage Config**: present: vitest.config.ts Istanbul, thresholds 80/80/80 over app/, src/, scripts/, proxy.ts, next.config.ts; `test:coverage:domain` enforces 80 through node flags; SQL is not measured

### Code Quality Indicators
- **Linting**: ESLint zero warnings (`npm run lint`), Prettier check, Stylelint on app/globals.css; all in `verify:local`
- **CI/CD**: .github/workflows/ci.yml (Validate job in parts: checks, database-shuffled, browser in three projects; actions pinned to commit SHAs; no deployment job), independent-qa.yml (on request)
- **Documentation**: README.md, SECURITY.md, DESIGN.md, a Hungarian user guide, verification/RUNBOOK.md and AUTHORIZATION.md; long header comments with rule IDs in source and migrations

### Technical Debt Signals
- 0 `eslint-disable` hits and 4 hits for `eslint-disable`, `@ts-ignore` and `@ts-expect-error` together in ts/tsx/mjs under app, src, scripts, proxy.ts, tests (not itemised); 0 FIXME/HACK; 179 case-sensitive `TODO` hits are mostly the to-do domain's own name (not itemised)
- Many functions have several historical definitions in forward-only migrations; only the latest counts
- Very large files: app/globals.css (5,104 lines), M067 (3,486), M047 (2,755), M053 (2,506), M049 (2,102)
- Hand-kept database test lists in the `test:database:*` scripts and in scripts/db/shuffled-tests.ts and moved-clock.ts (`identity-hook` is in both exclusion lists, lines 27 and 177)
- Lockout is checked and recorded in separate calls (see Handoff Summary), and the lockout key differs by place (email hash vs account id)

## Handoff Summary
- **Intent-relevant finding**: The 5-wrong-passwords-in-15-minutes lockout exists in TWO places today, both writing the one table `sign_in_attempts` (M014:66-73).
  - (1) In the app, `signIn` in src/identity/sign-in.ts:53-117 calls `sign_in_lockout_check` (before the password) and `sign_in_attempt_record` (after a service rejection or an inactive account) with `keyedHash(email, secret, "email")` (HMAC-SHA-256 of the normalised address); success calls `sign_in_attempt_clear(p_email_hash, p_user_id)`. The same check/record pair is used by `verifyCurrentPassword` (src/identity/account-changes.ts:86-115) for password change (line 135) and e-mail change (line 249). The doc comment at sign-in.ts:11-14 says the lockout "is advisory and covers this screen only".
  - (2) In Postgres, `password_verification_hook` (M020, whole file) is called by the sign-in service for every password attempt and keys on `sha256('hook:' || user_id)`, takes `pg_advisory_xact_lock` per account, rejects while `identity_sign_in_locked`, deletes the account's rows on a valid password, inserts a row on an invalid one and keeps at most 20 rows. Only `supabase_auth_admin` and `postgres` may call it (session_user check, M020:20). It is wired in supabase/config.toml:60-66 to the `public` schema only (worker schemas hold the function but are not wired). The service reaches it for direct calls to `/auth/v1/token` as well, so the hook is the only lockout that covers calls that bypass the app.
  - The lockout rules live in `identity_sign_in_locked` (M016:8-21), `sign_in_lockout_check` (M016:23-34), `sign_in_attempt_record` (M016:36-54, no advisory lock, a plain insert after a non-locking check), `sign_in_attempt_clear` (M016:56-73; clears the hook's per-account rows through `p_user_id`, used by sign-in.ts:106, reset.ts:103 and account-changes.ts:144) and `identity_housekeeping` (M016:112-139, redefined later; purges attempts older than 15, later 30, minutes). The hook and the four lockout functions (`identity_sign_in_locked`, `sign_in_lockout_check`, `sign_in_attempt_record`, `sign_in_attempt_clear`) are defined once each (no redefinition in M021 to M085 by search); `identity_housekeeping` has many later definitions.
  - Result of a hook rejection in the app: the service answers 4xx, `passwordSignIn` returns `rejected`, `recordFailure` runs and `sign_in_attempt_record` inserts on the app's own key unless that key is already locked (so the app shows the generic invalid answer, not the locked message; the locked message needs the app's own check).
- **Risks / follow-up**:
  - Moving the lockout fully into the app removes protection against direct calls to the sign-in service (public API key is in the browser-visible configuration; the service's own rate limits in config.toml `[auth.rate_limit]` of 30 per window remain).
  - The app's check-then-act is not atomic: `sign_in_lockout_check` and `sign_in_attempt_record` are separate RPC calls with the service call between them and no per-key lock, so parallel attempts can all pass the check; the hook serialises with an advisory lock and `identity-hook.test.ts` ("counts parallel wrong attempts atomically", about line 100) proves exactly five rows. A new app-side design needs its own atomic step.
  - The two keys differ (HMAC of address vs unkeyed SHA-256 of account id): an address change gives the app a new key; the account key survives it. `sign_in_attempt_clear` clears both only when `p_user_id` is passed.
  - Everything that pins the hook must change together: config.toml hook block; M020; tests/database/identity-hook.test.ts (whole file; also named in package.json `test:database:identity`, scripts/db/shuffled-tests.ts:27 and scripts/db/moved-clock.ts:39,177); identity-config.test.ts:142-152 (config and container environment); identity-catalogue.test.ts:94-95 (`password_verification_hook: "auth_admin"`); identity-server.test.ts hook helpers (lines 106-115, 393-397, 998, 1009-1013); tests/independent/browser/complete-identity.spec.ts:50-60 (expects 5 hook rows); README.md lines 411 and 418 and scripts/db/moved-clock.ts:46 (notes on hook rows left in public). Applied migrations are never edited, so removing the hook needs a new migration after M085 (project rule: update identity-catalogue and notification-use-cases tests when a function is added or dropped).
  - Project rules that bind this change: new functions start with `revoke all` then an explicit grant; the admin client allow-list `ADMIN_FUNCTIONS` (src/identity/admin-client.ts:42-65) and the privilege test must stay in step; every phone or e-mail address in a test goes into scripts/verification/privacy-allowlist.json; keep the 80/80/80 coverage.
  - The doc comment in sign-in.ts:13-14 and the migration header comments (M016:1-4, M020:1-9) state the current split and would need updating.
  - Items in the older store that changed since commit fee83a1: the teacher schedule is now paged in the app (app/teacher/_lib/paging.ts, page size 50, SchedulePager; PR 43, `schedule_get` itself unchanged and still unpaged); `qa:prepare` now seeds the large set (scripts/qa/seed-plan.ts `QA_SEED_SIZE = "large"`, seed-check.ts, retire-queued-mail.ts, deliver-until.ts); the QA harness has colocated tests (seed-plan, seed-check, retire-queued-mail, deliver-until, environment, evidence, docker-shim).
