# API Documentation

## HTTP Surface

| Route | Behaviour |
|---|---|
| `app/api/readiness/route.ts` (GET) | 200 `ready` with a local marker, or 503 `not-ready` with a configuration code |
| `app/munkatars/beosztas/route.ts` (GET) | 307 redirect to the teacher area, keeping the query |
| `app/munkatars/beosztas/[id]/route.ts` | Not opened |

There is no public REST or GraphQL API of the application's own. Screens change data through Next.js server actions: 21 files under app/ start with a `use server` directive.

## Database Function API

This is the real write contract. Application roles read through row-level security and change data only through named functions (team rule). The full function list was not counted or catalogued.

Command contract (as seen in the functions read):

- First argument is an idempotency key; commands on versioned records take an expected version.
- Answer is an envelope with a state (for example success, denied, validation, conflict, invalidated), a reference id and a code.
- A repeated key with the same content replays; with other content it answers `idempotency_key_reused`.

## Functions Central to Data Safety

| Function | Purpose | Latest definition |
|---|---|---|
| `parent_remove(key, parent, version)` | Remove one parent | M073:684-774 |
| `family_archive` via `family_archive_core` | Remove a family | core M073:781-883 |
| `family_restore(key, family, version)` | Restore an archived family (M083 adds only a comment) | M073:909-972 |
| `lifecycle_list(state)` | Archived families with delete or anonymise label, after a trial run | M084:219-283 |
| `lifecycle_run(...)` | Delete or anonymise; takes the outcome the screen showed; a repeated key returns the stored outcome with code `replayed` | M084:526-561, core 320-524 |
| `lifecycle_blockers(family)` | Internal: `grace_period` (removed under 30 days ago) and `hold` | M032:8-19 |
| `weekend_pick_assign(key, week, slot, version, expected_family)` | Admin weekend pick | M078:17-101 |
| `weekend_unpicked_list()` | Open and missed picks, with family id | M078:108-166 |
| `event_get(event)` | Event with sign-ups and notes | M056:1359-1438 |
| `checklist_get(event)` | Checklist with claims and notes | M067:2560-2655 |

## Functions on the QA Defect Paths

Scanned for intent `qa-defect-fixes`. Defects and root causes are in `code-quality-assessment.md`.

| Function | Purpose | Latest definition |
|---|---|---|
| `duty_list()`, `duty_get(task)` | Parent's duty list and detail; both pass through the duty view | M048:1367-1388; M056:1704-1743 |
| `coordination_duty_view(task, family)` | Internal: duty fields, `signup_open`, `state` (available, full, assigned, swap-pending, cancellation-pending) | M047:1718-1743 |
| `duty_sign_up(key, task, version)` | Parent sign-up; refuses `DUTY_ROTA_MANAGED` and `DUTY_INELIGIBLE` in the wrapper, then `DUTY_CLOSED` when not open or started (core M047:1865) | M053:309-331 |
| `assignment_assign(key, task, family, version)` | Admin assignment; same notice hook as sign-up | M084:569-604 |
| `cancellation_request(key, place, version, reason)` | Parent cancellation request; reason optional, stored trimmed or null | M075:271-366 |
| `cancellation_list()` | Cancellation requests an admin may decide, with reason, request time and duty start | M059:1484-1517 |
| `cancellation_decide(key, request, approve, version)` | Admin decision; notice and e-mail through `notice_send` | M062:131 |
| `notice_send(parents, kind, target_type, target, once_key)` | Internal: in-app notice plus queued e-mail delivery | M050:383-391, core 306-381 |
| `notification_after_place_added(place)` | Internal: sign-up confirmation through the older in-app-only helper | M038:60-72 |

Server actions on these paths: app/szulo/actions.ts (`signUpAction`, `requestCancellationAction`), app/admin/actions.ts (`decideApprovalAction`, `restoreRecordAction`), app/admin/advanced-actions.ts (`runLifecycleAction`). The approval screens read `cancellation_list` through src/data/admin-tasks.ts `listApprovals`; the archive detail reads the `families` table directly (src/data/admin-records.ts).

## Service-only Load Functions

`migration_load_family`, `migration_load_todo`, `migration_load_book`, `migration_find_parent`, `migration_record_run` (M074). All are executable by the service role only (M074:430-446). scripts/spreadsheet-load/loader.ts:45-51 is the caller. A database or driver error becomes a fixed code and its message goes no further.

## Command-line Interfaces

npm scripts in package.json: `db:start`, `db:stop`, `db:migrate`, `db:seed`, `db:reset`, `db:worker`, `db:first-super-admin`, `timed:run`, `migration:load`, `verify:local` and the test and scan commands.
