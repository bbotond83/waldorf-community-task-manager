# API Documentation

## External HTTP Surface

| Route | Method | Purpose |
|---|---|---|
| `/api/readiness` | GET | 200 `{"status":"ready","marker":"waldorf-local-ready"}`, or 503 with a configuration code |
| `/munkatars/beosztas` and `/munkatars/beosztas/[id]` | GET | Compatibility addresses for the teacher schedule (the first answers 307) |

All other interaction is through pages and Next.js server actions. There is no public REST or GraphQL API. The request proxy sets a nonce-based content security policy and renews session cookies; `next.config.ts` adds security headers.

## Database Function API

Called through the Supabase data API as the signed-in account, or with the service role from server-only code. The catalogue in `tests/database/identity-catalogue.test.ts` lists 184 elevated functions executable by `authenticated` and 30 by `service_role`; it is the full name list.

| Family | Examples |
|---|---|
| Rotas and picks | `rota_plan_publish`, `rota_duty_card`, `weekend_pick_set`, `weekend_pick_assign`, `weekend_unpicked_list` |
| Duty changes | `swap_request`, `swap_respond`, `cancellation_request`, `duty_reassign` |
| Events | `event_get`, `event_signup_add`, `event_signup_change`, `food_offer_add` |
| Checklists | `checklist_get`, `checklist_claim`, `checklist_task_mark_done`, `template_save` |
| Other features | `todo_*`, `recurring_*`, `library_*`, `animal_*`, `info_*`, `working_group_*`, `removal_preview` |
| System | `timed_checks_run_system`, `notice_email_claim`, `migration_load_*`, invitation and sign-in functions |

Every command answers `{state, reference, code, ...}`. The adapter maps permission errors, duplicates and rejected values to `denied`, `conflict` and `validation`, and throws typed errors for other failures.

## Contracts for the Current Intent

### weekend_pick_assign(p_idempotency_key text, p_rota_week_id uuid, p_slot text, p_expected_version integer)

- Caller: super admin. Executable by `authenticated`.
- `p_expected_version` is the version of the chosen slot's place. No family is passed.
- Success: `reference` is the pick id, plus `duty_id`. When the pick changes, active parents with accounts of the picking family get `weekend_pick_assigned` and an audit row `weekend_pick.assign` is written.
- Refusals include `authorization_denied`, `idempotency_key_reused`, `WEEKEND_PICK_NOT_NEEDED`, `WEEKEND_SLOT_NOT_PICKABLE`, `WEEKEND_PICK_CLOSED`, `DUTY_INELIGIBLE`, `WEEKEND_SLOT_TAKEN`.
- Callers: `src/data/rota.ts` (`assignSlot`), `assignSlotAction` in `app/admin/rota-actions.ts`, form in `app/admin/_components/UnpickedList.tsx`. The form's key is `assign:<week>:<job>:v<version of the first free slot>`.

### weekend_pick_step (internal)

Not executable by signed-in roles. Locks, validates, writes the pick and moves places. It does not send notices.

### event_get(p_event_id uuid)

Gated by active session and `can_read_community()`. Returns the event, notices, roles, all sign-ups (names, family, `note`, chosen time, `is_own`), food offers and a caller block. Notes are not filtered by viewer.

### event_signup_add / event_signup_change

The server action trims the note, omits an empty one and cuts it at 500 characters (`app/_events/actions.ts`).

### checklist_get

Returns `all_done` as true or false for the organising team and null for others; the adapter turns null into an absent `allDone`.

## Command-Line Interfaces

`npm run db:start|stop|migrate|worker|seed|reset|first-super-admin`; `npm run timed:run -- --mode daily|friday_noon|deliver`; `npm run migration:load -- --workbook <path> --mapping <path>` (local stack only); `npm run test:database:moved-clock -- <YYYY-MM-DD> [options] [files]` (see `code-quality-assessment.md`).
