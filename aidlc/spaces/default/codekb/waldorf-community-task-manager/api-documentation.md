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
| `family_restore(key, family, version)` | Restore an archived family | M073:909-972 |
| `lifecycle_list(state)` | Archived families with delete or anonymise label | M073:1382-1416 |
| `lifecycle_run(key, family, version, confirmed)` | Delete or anonymise | M073:1345-1378, core 1187-1341 |
| `weekend_pick_assign(key, week, slot, version, expected_family)` | Admin weekend pick | M078:17-101 |
| `weekend_unpicked_list()` | Open and missed picks, with family id | M078:108-166 |
| `event_get(event)` | Event with sign-ups and notes | M056:1359-1438 |
| `checklist_get(event)` | Checklist with claims and notes | M067:2560-2655 |

## Service-only Load Functions

`migration_load_family`, `migration_load_todo`, `migration_load_book`, `migration_find_parent`, `migration_record_run` (M074). All are executable by the service role only (M074:430-446). scripts/spreadsheet-load/loader.ts:45-51 is the caller. A database or driver error becomes a fixed code and its message goes no further.

## Command-line Interfaces

npm scripts in package.json: `db:start`, `db:stop`, `db:migrate`, `db:seed`, `db:reset`, `db:worker`, `db:first-super-admin`, `timed:run`, `migration:load`, `verify:local` and the test and scan commands.
