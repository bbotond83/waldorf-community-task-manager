# Code Structure

## Top-level Layout

| Path | Content |
|---|---|
| app/ | Next.js routes, server actions, Hungarian screens, globals.css (5,078 lines) |
| src/application/ | 16 facades, authorization, result and format helpers, contracts |
| src/data/ | Data ports (one per area), gateway, session reading, shared texts |
| src/access/ | Role policy, access service, grants |
| src/identity/ | Sign-in, invitations, accounts, cookies, refresh, mail |
| src/runtime/ | Composition, config, database client, production services, shared UI |
| supabase/ | 79 migrations, config.toml, roles.sql, mail templates |
| scripts/db/ | Local stack tooling, migrate, seed (small and large), reset, worker schemas, shuffled and moved-clock runs |
| scripts/spreadsheet-load/ | One-off workbook load |
| scripts/verification/ | Verification pipeline, parts, scans, evidence |
| scripts/qa/ | Independent QA stack: prepare, start, browser run, evidence |
| scripts/timed-run.ts | Scheduled notice job |
| scripts/fingerprint-key/ | Family fingerprint key create and replace |
| tests/ | unit (22), integration (52), coverage (24), database (189), browser (70), independent (18), support, fixtures |
| verification/, qa-results/, source-materials/, public/ | Manifests, records, assets |
| .github/workflows/ | ci.yml, independent-qa.yml |

Root files: proxy.ts, next.config.ts, tsconfig.json, eslint.config.mjs, stylelint.config.mjs, vitest.config.ts, playwright.config.ts, playwright.independent.config.ts.

## Screen Areas

- app/szulo/ parent area, app/admin/ coordinator and super admin area, app/teacher/ teacher area, plus sign-in, invitation, reset and e-mail confirmation pages.
- Folders starting with `_` hold shared feature screens and actions (`_events`, `_checklists`, `_library`, `_todo`, `_recurring`, `_animal`, `_info`, `_identity`, `_lib`).
- Teacher area: app/teacher/schedule/ (list and `[id]` detail, `_components/ScheduleCollection.tsx` and `ScheduleFilter.tsx`), `_lib/` (filters, schedule, session, facade), `_components/` (state panels), and read-only pages for munkacsoportok, konyvtar, allatok, beosztas, teendok, szulok, esemenyek.
- Admin forms use `AdminMutationForm`; parent forms `ParentMutationForm`.

## File Classification and Patterns

- Colocated `*.test.ts` in src/ and scripts/; delivery tests in tests/integration and tests/coverage; database tests in tests/database with `*-support.ts` helpers.
- A database command checks the session, validates the idempotency key, calls `platform_idempotency_check`, runs inside a block that turns `U3R00` into a refusal envelope, and ends with `revoke all` then explicit `grant execute`.
- CSS classes use area prefixes (`parent-`, `teacher-`, `admin-`, `filter-`); colour tokens are read by tests/unit/design-tokens.test.ts.
- Database test files are listed by hand in the `test:database:*` scripts in package.json.
- Migrations: `Mnnn` means `supabase/migrations/20261nnn_*.sql` (and `M806` is `20260806_access_rls.sql`). Forward-only; the runner (scripts/db/runner.ts) applies files in name order to one schema, refuses a changed applied file, and refuses a file that hard-codes a schema name.

## Finding the Latest Definition

Search all migrations for the function name and read the last one. Known latest definitions:

| Function | Latest definition |
|---|---|
| `notice_email_claim`, `notice_email_sweep`, `notice_email_record`, `email_delivery_record` | M050 |
| `schedule_get(text, uuid, text, text)` | M073 (earlier M031, M047, M069 for animal slots) |
| `coordination_duty_view`, `notice_facts_task`, `notification_after_place_added`, `notification_after_place_removed`, `lifecycle_blockers`, `family_restore`, `family_in_restore_window`, `family_restore_window` | M085 |
| `lifecycle_run`, `lifecycle_list`, `assignment_assign` and related | M084 |
| `platform_idempotency_check`, `family_archive_core` | M079 |
| `weekend_pick_assign` | M078 |
| `swap_request`, `weekend_pick_step`, `cancellation_request` | M075 |
| `cancellation_decide` | M062 |
| `cancellation_list` | M059 |
| removal steps, `parent_remove` | M073 |
| `migration_load_family` | M081 (earlier M074) |

The newest migration is M085 (`20261085_qa36_signup_notices_restore.sql`). A new fix starts after it. These rows come from migration headers and earlier knowledge; definitions after the ones named were searched by name only in M085.

## Large Files

app/globals.css (5,078 lines), M067 (3,486), M047 (2,755), M053 (2,506), M049 (2,102), M048 (1,841), M056 (1,797), M059 (1,790), src/application/contracts.ts.
