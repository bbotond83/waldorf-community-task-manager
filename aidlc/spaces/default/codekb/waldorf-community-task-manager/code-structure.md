# Code Structure

## Top-Level Layout

| Path | Content |
|---|---|
| `app/` | Routes by area (`szulo/` parent, `teacher/`, `admin/`, identity pages, `informacio/`, `api/readiness/`), shared feature modules in `_name/` folders, one stylesheet `globals.css`, fonts |
| `src/access/` | Roles, grant rules, legacy role conversion |
| `src/application/` | Facades, pipeline, authorization, contracts, formatting and Hungarian labels |
| `src/data/` | One adapter per feature over `DataGateway` |
| `src/identity/` | Sign-in, sessions, invitations, reset, mail |
| `src/runtime/` | Composition, configuration, database client, navigation, shared UI |
| `supabase/` | `migrations/` (71 SQL files), `config.toml`, `roles.sql`, email templates |
| `scripts/` | `db/`, `spreadsheet-load/`, `verification/`, `timed-run.ts`, smoke and toolchain checks |
| `tests/` | See below |
| `verification/` | Authorization matrix, scenarios, sensitive fields, runbook, reports |
| `proxy.ts` | Session renewal and content security policy |

## Test Folders

| Path | Content |
|---|---|
| `tests/database/` | 143 `*.test.ts` files by feature prefix, `*-support.ts` world builders, `relative-dates.ts`, `swaps-timing-year.ts`, `dataset.ts`, one SQL baseline in `fixtures/` |
| `tests/browser/` | Playwright specs: feature flows, role walks, styling, `*-timing` and `*-screenshots` specs; `support/` has seeding, sign-in, project-to-schema map, date helpers |
| `tests/integration/` | Vitest tests of screens, forms, server actions and wiring on doubles |
| `tests/coverage/` | Vitest tests of pages, entry points and the coverage inventory; reporter in `support/` |
| `tests/unit/` | Guards (pins, tokens, CSS lint, fonts, README, navigation access, fixtures, runtime boundaries) and small units |
| `tests/support/` | Data, identity and port doubles, request world, role profiles |
| `tests/fixtures/fictitious/` | Invented workbook source, generated `workbook.xlsx`, mapping, note |
| `tests/setup.ts` | Vitest DOM matchers and cleanup |

## File Classification

| Kind | Where |
|---|---|
| Controllers/handlers | `app/**/actions.ts`, `app/**/*-actions.ts`, `route.ts` |
| Views | `app/**/page.tsx`, `*Screens.tsx`, `*Forms.tsx`, `_components/` |
| Services | `src/application/*-facade.ts`, `src/identity/` |
| Data access | `src/data/` |
| Migrations | `supabase/migrations/` |
| Tests | `*.test.ts` next to code in `src/` and `scripts/`; the rest under `tests/` |

## Code Patterns

- Feature module in `app/_feature/`: `actions.ts`, `facade.ts`, result-to-text file, `Screens.tsx`, `Forms.tsx`; each role area's route pages reuse it with an actor.
- Expected failures are result states; unexpected ones are mapped at the boundary.
- Ports are injected into facades; adapters get the database client by constructor or factory.
- Database command shape: active-session check, idempotency key check, fingerprint, shared idempotency check, `begin` block with caller check, locks, work, audit, stored success; refusal through `U3R00`.
- Strict TypeScript with `.ts` import extensions; scripts and domain tests run with Node type stripping.
- Migration names are `YYYYMMDD_description.sql`, applied in name order; the latest is `20261077_group_template_list_fields.sql`.
- Admin mutation pages put the expected version and an idempotency key in hidden fields. The task detail page makes a new random key per render; the delivery retry key is a hash of the shown deliveries.
- The seed writer (`scripts/db/seed/write.ts`) inserts fixed-id rows in one transaction with "on conflict do nothing", mostly dated from the database's own day.

## Locations for the Current Intent

| Area | Files |
|---|---|
| Admin weekend pick | `supabase/migrations/20261053_full_rotas_and_weekend_picks.sql` (`weekend_pick_assign`, line 1738), `20261075_swap_pick_race_fixes.sql` (`weekend_pick_step`), `tests/database/weekend-picks-races.test.ts`, `weekend-picks-support.ts`, race helpers in `swaps-races.test.ts` |
| All done message | `app/_checklists/ChecklistScreens.tsx` (line 258), `tests/integration/checklist-screens.test.tsx` |
| Sign-up note hint | `app/_events/EventForms.tsx` (`SignupAddForm` line 235; `SignupChangeForm` line 274) |
| Dependency findings | `package.json`, `package-lock.json` |
