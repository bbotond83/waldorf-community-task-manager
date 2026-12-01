## Developer Code Scan Results

Scan of 2026-12-01 at commit `7a55e5dd28bae579cb83196bb20e0f812e1ca4ad`, rewritten after the revision "Re-check test folders". Minimal depth. Read-only: the scan ran no tests, builds, app, database or npm commands.

### Scan Coverage
- **Analyzed deeply**:
  - package.json, tsconfig.json, vitest.config.ts, eslint.config.mjs, stylelint.config.mjs, next.config.ts, proxy.ts, README.md, .github/workflows/ci.yml (first pass)
  - scripts/db/runner.ts, scripts/db/shuffled-tests.ts, scripts/verification/run-local-verification.ts, parts.ts, scan-core.ts, scan-artifacts.ts (first pass)
  - src/access/role-policy.ts, src/application/facade-pipeline.ts, src/data/gateway.ts, src/runtime/production/composition.ts, services.ts (first pass)
  - app/_checklists/ChecklistScreens.tsx, app/admin/_components/UnpickedList.tsx, app/api/readiness/route.ts, app/munkatars/beosztas/route.ts, supabase/migrations/20261075_swap_pick_race_fixes.sql (first pass)
  - tests/database/weekend-picks-races.test.ts, weekend-picks-support.ts, tests/unit/eslint-glob-compatibility.test.ts (first pass)
  - Revision, read in full: playwright.config.ts, scripts/db/seed/write.ts, scripts/spreadsheet-load/test-workbook.ts, scripts/db/moved-clock.ts, moved-clock-preload.ts, tests/setup.ts, tests/fixtures/fictitious/README.md, mapping.json, workbook-source.json, src/runtime/RotaOverview.tsx, app/admin/feladatok/[id]/page.tsx, app/szulo/cserek/page.tsx, app/admin/_components/RemovalResult.tsx, app/admin/emlekeztetok/page.tsx, src/application/delivery-labels.ts
  - Revision, per file for purpose and date handling: tests/database/, tests/browser/, tests/coverage/, tests/integration/, tests/unit/, tests/support/
- **Method for those six folders**: for each file, its header comment or first test names (or exports), counts of literal dates and clock reads, and matching date lines. Database and other test date lines were de-duplicated by pattern and capped per file. Read in full: `relative-dates.ts`, `tests/browser/support/dates.ts`, `seed-year.ts`, `seeded-schema.ts`. `swaps-timing-year.ts` was read in part. Test bodies were mostly not read line by line (about 96,000 lines).
- **Skimmed only**: the rest of `app/`, `src/`, `scripts/`, `supabase/`, `verification/`, `package-lock.json`. `tests/fixtures/fictitious/workbook.xlsx` was not opened (generated file). `scripts/db/seed/data.ts` was not read.
- **Left out**: `node_modules/`, `.next/`, `coverage/`, `test-results/`, `.verification/`, `source-materials/`, `qa-results/`; AI-DLC's install and workspace. No real or anonymised workbook was opened.

### Packages Found
- waldorf-community-task-manager (0.2.0) - one private npm package - TypeScript

### Build System
- **Type**: npm scripts with `next build`; Node 24.x, npm 11.x
- **Config Files**: package.json, tsconfig.json, next.config.ts, vitest.config.ts, playwright.config.ts, eslint.config.mjs, stylelint.config.mjs, supabase/config.toml
- **Build Dependencies**: none between packages

### APIs Discovered
- Server actions and pages in `app/`; three GET routes
- Postgres functions (71 migration files); the catalogue test lists 184 for `authenticated`, 30 for `service_role`
- Command-line tools in `scripts/`

### Frameworks & Libraries
- next 16.4.6, react 19.2.8, @supabase/supabase-js 2.117.3, zod 4.6.7, nodemailer 10.2.1; typescript 5.9.3, vitest 4.1.12, @playwright/test 1.62.1, eslint 9.39.5, supabase CLI 2.120.0

### Test Coverage
- **Test Directories**: `src/**/*.test.ts`, `scripts/**/*.test.ts`, `tests/{unit,integration,coverage,database,browser}`
- **Test Frameworks**: node:test, Vitest (jsdom), Playwright with axe
- **Coverage Config**: present (Istanbul 80/80/80; SQL not counted)
- 143 database test files: 141 in the shuffled list; `current-role-migration` and `identity-bundle` run through their own scripts

### Code Quality Indicators
- **Linting**: ESLint, Prettier, Stylelint, strict TypeScript; lint and format path lists omit `src/access`
- **CI/CD**: `.github/workflows/ci.yml`; no deploy workflow
- **Documentation**: detailed README; explanatory headers in SQL and most test files

### Technical Debt Signals
- Very large stylesheet and migrations; SQL functions redefined across files.
- Fixed dates of 2027 or later remain in 44 files under `tests/`; verdicts below.
- A comment in `tests/browser/support/seeded-schema.ts` names a guard test that does not exist; the real guard is `tests/unit/browser-harness.test.ts`.

### Intent findings

**Fix 1 (confirmed by reading; not reproduced).** `weekend_pick_assign` has one definition (`20261053:1738-1801`). It reads the week (line 1776) before `rota_lock_families` and `weekend_pick_step`, then picks notice recipients from the old family (1783-1789). `20261075` does not redefine it: its parent fix re-checks inside `weekend_pick_step` after the locks (lines 75-80, `p_source = 'family'` only) and refuses. A rota week lock taken in the wrapper before the step would reverse the order duties, places, rota week and risk the deadlock that file removed; a project rule also warns against wrapper row locks. The admin screen shows a family but sends only week, slot and place version; with no pick yet, a hand-over leaves that version unchanged (`20261059:243-342`). Race technique: `tests/database/swaps-races.test.ts:355-420`, `747-771`.

**Fix 2 (confirmed).** `ChecklistScreens.tsx:252-260` shows the old "all done" wording, also on finished or cancelled events. `tests/integration/checklist-screens.test.tsx:201` asserts only the test id.

**Fix 3 (confirmed).** The add form hint (`EventForms.tsx:235`) says nothing about who sees the note; the change form (274-281) has no hint. `event_get` (`20261056:1359-1437`) returns all notes to every account with app access.

**Fix 4 (confirmed by the audit; fix not applied or tested).** The coordinator ran `npm audit` and `npm audit fix --dry-run` read-only; the scan itself ran no npm commands. 7 moderate, 0 high or critical, from GHSA-g3hv-75wg-m249 in the minimatch 10.2.6 nested under typescript-estree; ESLint's own 3.1.5 is not listed. The dry run (1 added, 15 changed) moves typescript-eslint to 8.74.0 and that minimatch to 11.0.10, with no exact-pinned package. `eslint-glob-compatibility.test.ts` is not directly affected. Full record: `dependencies.md`, "Audit Result".

### Leftover fixed dates (revision "Check the leftover dates", reading only)
Full per-group table: `code-quality-assessment.md`, "Fixed Dates of 2027 or Later".
- **Will fail**: `tests/database/todo-claims.test.ts:93` from 2099-01-01 (`TODO_NOT_YET` refusal at `20261072:248` ends); `tests/database/checklist-edit.test.ts:331` from December 2099 (the 2099-12-31 deadline stops being after the event end; exact day not traced).
- **Safe**: all other listed dates, including `community-roles` / `community-structure` 2027-03-01 and the `directory-coordination` 2027-03-10 task (saves and admin assignment have no past-time refusal: `task_save_core` and `event_save_core` in `20261067`, `assignment_assign_core` in `20261047`, `listTasks` in `src/data/admin-tasks.ts`), the 2027-06-30 school years, `rota.spec`, `todo.spec` 2031-05-20, and the Vitest dates.
- **Strength**: database results lean on the commit record of 3749/3749 passes as if on 2027-07-06 and 2027-10-05 (not re-run; two days do not prove the days between or after) plus tracing of date-sensitive paths. Vitest and browser verdicts are reading only.
- **Undetermined**: browser tests that rely on the unmoved seed year ending 2027-06-30 without writing a date (such as `rota.spec` lines 68-222; others not examined).
- **Safeguards**: the moved-clock command covers database tests only (142 listed files; `current-role-migration` runs on a temporary database whose clock is not moved). No browser, Vitest, `src/` or `scripts/` tests. CI never runs it.
- Not searched: `src/` and `scripts/` tests; dates before 2027.

## Handoff Summary
- **Intent-relevant finding**: Fix 1's "lock before reading, mirroring 20261075" does not match what `20261075` does (re-check after locks, then refuse). The revision found nothing new that contradicts the four fixes.
- **Risks / follow-up**: decide assign-and-notify-current-holder versus refuse; any new refusal needs Hungarian copy and a seen-family parameter changes the signature; the next migration follows `20261077`; decide on the change form hint; after the audit fix, run `npm audit` again, review the lockfile diff and run lint, format check, type check and unit tests; database tests can wipe `public`, so use worker copies.
