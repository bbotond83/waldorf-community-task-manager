# Code Structure

## Top-level Layout

| Path | Content |
|---|---|
| app/ | Next.js routes, server actions, Hungarian screens, globals.css |
| src/application/ | Facades, authorization, result and format helpers |
| src/data/ | Data ports, gateway, session reading, shared texts |
| src/access/ | Role policy and access adapters |
| src/identity/ | Sign-in, invitations, accounts, cookies, mail |
| src/runtime/ | Composition, database client, production access, shared UI |
| supabase/ | Migrations, config.toml, roles.sql, mail templates |
| scripts/db/ | Local stack and database tooling, seed |
| scripts/spreadsheet-load/ | One-off workbook load |
| scripts/verification/ | Verification pipeline and scans |
| tests/ | unit, integration, coverage, database, browser, support, fixtures |
| verification/, qa-results/, source-materials/, public/ | Records and assets, not studied |

Module responsibilities and dependencies are in `component-inventory.md`.

## Screen Areas

- app/szulo/ is the parent area, app/admin/ the coordinator and super admin area, app/teacher/ the teacher area.
- Folders starting with `_` hold shared feature screens and actions (`_events`, `_checklists`, `_library`, `_todo`, `_recurring`, `_animal`, `_info`, `_identity`).
- Sign-in related pages: bejelentkezes, jelszo-visszaallitas, meghivas, email-megerosites.

## File Classification and Patterns

- Colocated `*.test.ts` files in src/ and scripts/; delivery and database tests under tests/.
- A database command typically: checks the session, validates the idempotency key, calls the shared idempotency entry, runs inside a block that turns `U3R00` into a refusal envelope, stores the result, and ends with `revoke all` then explicit `grant execute`.
- Internal helpers and removal steps are granted to nobody.
- CSS classes use area prefixes; colour tokens are read by a unit test (team rule).
- Database test files are listed by hand in the `test:database:*` scripts in package.json.
- Database tests sit beside `*-support.ts` helpers. `removal-support.ts` builds one shared invented world for the removal tests; `relative-dates.ts` gives dates counted from today and clock-change days. Test files loop over the worker schemas in `DIRECTORY_SCHEMAS`.

## Finding the Latest Definition

Functions are redefined across migration files. Search all files for the function name and read the last one. Examples found in this scan:

| Function | Latest definition |
|---|---|
| removal steps, `parent_remove`, `lifecycle_run_core` | M073 |
| `migration_load_family`, `migration_load_todo`, `migration_load_book` | M074 |
| `swap_request`, `weekend_pick_step` | M075 |
| `weekend_pick_assign` | M078 |
| `grant_change` | M051 |
| `todo_task_save` | M072 |

The newest migration is M078. A new fix starts after it.

## Large Files

app/globals.css (5,023 lines), M067 (3,486), M047 (2,755), M059 (1,790), M073 (1,474) and src/application/contracts.ts (1,473).
