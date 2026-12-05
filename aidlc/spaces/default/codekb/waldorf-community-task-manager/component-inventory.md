# Component Inventory

## Coverage Note

"Deep" means every file named for the component was read and understood. All other components were skimmed. Dependencies marked as seen come from an import search or the files read.

## Application Components

### Web Delivery
app/. Screens, server actions, route handlers, Hungarian copy. Uses facades, data ports, identity and runtime. Skimmed.

### Application Facades
src/application/. Authorization, input checks, result translation and formatting. Imports Access Policy. Skimmed.

### Data Ports
src/data/. Calls to database functions and reads, error mapping, shared texts. Imports application types, access types and the runtime database client. Skimmed except `session.ts`.

### Access Policy
src/access/. Role policy and adapters. The import search found no import into another src module. Skimmed.

### Identity
src/identity/. Sign-in, invitations, accounts, password and e-mail change, session cookies, mail. Imports application and runtime. Skimmed.

### Runtime Composition
src/runtime/ outside the next component: configuration, database client, composition, shared UI. Skimmed.

### Production Access Resolution
src/data/session.ts and src/runtime/production/access.ts. Reads the caller's grants and parent link and decides which area opens. Used by app/admin/_lib/session.ts. Deep.

## Database Components

### Database Domain Functions
supabase/migrations/ apart from the two components below. Tables, row-level security, commands and reads for every business area. Skimmed; some sections were read for specific findings.

### Removal Database Transaction
M073. Family standing lock, per-domain removal steps, parent and family removal, restore, lifecycle list and run. Calls steps owned by other areas. Deep. Its screens (app/admin/) and facade were only partly read or not read.

### Spreadsheet Load Database Interface
M074, scripts/spreadsheet-load/loader.ts and source-keys.ts. Service-only load functions, source keys and the database call layer. Deep.

## Tooling Components

### Spreadsheet Load Script
scripts/spreadsheet-load/ apart from the files above: workbook reading, file gate, layout check, planners, runner, report. Skimmed.

### Database Tooling
scripts/db/: stack start and stop, migrate, seed, reset, worker schemas, shuffled and moved-clock runs. Skimmed.

### Verification Pipeline
scripts/verification/ and .github/workflows/ci.yml. The workflow was read; the scripts were skimmed.

### Data Safety Database Tests
Deep. These files in tests/database/: animal-slot-races, checklist-claims-races, checklist-removal, events-removal, events-signups-races, kernel-race, library-races, lifecycle, removal-commands, removal-duties, removal-lifecycle, removal-races, removal-reads, removal-same-moment, removal-texts, swaps-races, todo-races, todo-removal, weekend-picks-races and working-groups-races (each `.test.ts`), with the helpers relative-dates.ts and removal-support.ts. They cover removal, lifecycle, two-at-once cases and the clock-change helper. The other support files they import were not read in full.

### Test Suites
tests/ apart from the component above, and colocated tests. Skimmed; some cases were read in excerpt.
