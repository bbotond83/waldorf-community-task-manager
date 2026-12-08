# Component Inventory

## Coverage Note

"Deep" means every file named for the component was read and understood. All other components were skimmed. "Deep" on a component from the data-safety-hardening run means deep at commit 1e04093 only; that coverage was not re-verified by the qa-defect-fixes run, which is why `reverse-engineering-timestamp.md` lists only this run's components as analyzed. The qa-defect-fixes revision read M073 in full again at commit 8fffe35, so Removal Database Transaction is analyzed again. Dependencies marked as seen come from an import search or the files read.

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

### Duty Sign-up and Detail
app/szulo/feladatok/ (list, detail, cancellation and swap pages), app/szulo/actions.ts and src/data/parent-port.ts, over `duty_list`, `duty_get`, `coordination_duty_view` and `duty_sign_up`. Shows a family its duties and offers sign-up, swap and cancellation. Deep for the screens, actions and port, and for M047 (view and core) and M053 (wrapper with rota and standing refusals); `duty_list` (M048) and `duty_get` (M056) were read in sections. Findings QA-36-01 and QA-36-02 in `code-quality-assessment.md`.

### Cancellation Requests and Approvals
app/admin/jovahagyasok/ (list and detail), with src/data/admin-tasks.ts `listApprovals` and `decideApproval` and the database functions `cancellation_request`, `cancellation_list` and `cancellation_decide`. The parent side is in Duty Sign-up and Detail. Deep for the screens and for M059, M062 and M075, which hold the latest definitions of the three functions; the adapter was read in sections. Findings QA-36-03 and QA-36-04.

### Notice Producers
supabase/migrations/20261038_notifications_hooks.sql (U4 hooks: `notification_notify_family`, `notification_after_place_added`, `notification_after_place_removed` and the wrappers that call them) and `notice_send`/`notice_send_core` (M050), which also queue e-mail rows. M038 and M050 deep; the callers in M053 and M059 deep; `assignment_assign` (M084) read in sections. `sign_up_confirmed` and `place_removed` are already registered notice kinds. Finding QA-36-05.

### Archive Restore and Data Lifecycle Screens
app/admin/archivum/ (archive list and detail with restore), app/admin/adatvedelem/ (data lifecycle run and pending erasures) and app/admin/_components/AdminMutationForm.tsx, over `family_restore`, `lifecycle_blockers`, `lifecycle_list` and `lifecycle_run`. The run action is in app/admin/advanced-actions.ts (read in part). Deep for the screens and form, M032 (`lifecycle_blockers`) and M073 (`family_restore`); the M084 lifecycle functions and the adapters read in sections. Findings QA-36-06 and QA-36-07. The database side of removal is the Removal Database Transaction component below.

## Database Components

### Database Domain Functions
supabase/migrations/ apart from the two components below. Tables, row-level security, commands and reads for every business area. Skimmed; some sections were read for specific findings.

### Removal Database Transaction
M073. Family standing lock, per-domain removal steps, parent and family removal, restore, lifecycle list and run. Calls steps owned by other areas. Deep (read in full again by the qa-defect-fixes revision). Later definitions in M079 and M084 replace `family_archive_core`, `platform_idempotency_check` and the lifecycle functions; those were read in sections. Its screens (app/admin/) and facade were only partly read or not read.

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
