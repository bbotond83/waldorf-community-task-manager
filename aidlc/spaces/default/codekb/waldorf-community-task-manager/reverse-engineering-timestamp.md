# Reverse Engineering Timestamp

## Run Record

- Date: 2026-12-07
- Commit: 8fffe356ee4e777909478ed6b1bc2e66b47fc421
- Repository: waldorf-community-task-manager
- Run type: a focused scan for intent `qa-defect-fixes` (the seven defects QA-36-01 to QA-36-07 of the independent QA report), merged into the store built by intent `data-safety-hardening`. The earlier store's prose is kept; its deep coverage could not be re-verified at this commit, so its analyzed paths are now listed as shallow.
- Method: reading and text search only. No tests, builds or programs were run, and the database was not touched.
- Revision: at the owner's request the eight key migrations behind sign-up, cancellation, `family_restore` and notices were read in full (20261032, 20261047, 20261050, 20261053, 20261059, 20261062, 20261073, 20261075) and are now analyzed paths. Every root cause was checked again against the full text; none changed, four were extended (see `code-quality-assessment.md`, QA-36 Defect Findings).
- Depth note: these database functions were read only in the sections the defects depend on, so their files are not listed as analyzed paths: M048 `duty_list`, `duty_rota_managed` and the `assignment_remove` notice call; M056 `duty_get`; M068 `duty_rota_managed` (located only); M079 `platform_idempotency_check` and `family_archive_core`; M083 (restore comment); M084 `lifecycle_list`, `lifecycle_candidate`, `lifecycle_run_core`, `lifecycle_run` and `assignment_assign`. src/data/admin-tasks.ts, src/data/admin-records.ts, app/admin/actions.ts and parts of src/application/ were also read in sections only.
- Snapshot note: app/admin/advanced-actions.ts holds the root cause of QA-36-06 but lies outside this run's snapshot set; it was read in part and is listed as shallow.
- Path note: folders with bracket characters (for example `app/szulo/feladatok/[id]/`) are covered through their analyzed parent folders.

### Previous run (intent data-safety-hardening)

- Date: 2026-12-01
- Commit: 1e04093b95636dac2ba8552f4b4f2d35f3e2a9ce
- Repository: waldorf-community-task-manager
- Run type: a full rescan with a deep focus on the data safety items, followed by a revision that merged a full reading of the data safety database tests into it. The result is a partial analysis because most of the repository was skimmed.
- Revision: 20 test files and 2 test helpers in `tests/database/` were read in full. Nothing else was scanned again.
- Method: reading and text search only. No tests, builds or programs were run, and the database was not touched.
- Depth note: the migrations numbered 20261073, 20261074, 20261075 and 20261078 were read in full. The migrations numbered 20261047, 20261049, 20261051, 20261056, 20261058, 20261059, 20261062, 20261065, 20261067 and 20261071 were read only in the sections the data safety items depend on, so they are not listed as analyzed paths. The other test support files that the analyzed tests import are not listed either.
- Path note: the family removal result page (`app/admin/nyilvantartasok/[id]/eltavolitas/eredmeny/page.tsx`) was also read. It is left out of the scope block because its path contains bracket characters, and its parent folders were not analyzed.

## Scope of Analysis

```yaml
scope_version: 1
kind: partial
intent: qa-defect-fixes
fingerprint: 37292e1653c51e34370ba35323754ba5cd1beef5
analyzed:
  paths:
    - app/szulo/feladatok/
    - app/szulo/actions.ts
    - app/admin/jovahagyasok/
    - app/admin/archivum/
    - app/admin/adatvedelem/
    - app/admin/_components/AdminMutationForm.tsx
    - src/data/parent-port.ts
    - supabase/migrations/20261038_notifications_hooks.sql
    - supabase/migrations/20261032_lifecycle.sql
    - supabase/migrations/20261047_community_foundation.sql
    - supabase/migrations/20261050_notices_and_timed_run.sql
    - supabase/migrations/20261053_full_rotas_and_weekend_picks.sql
    - supabase/migrations/20261059_swaps_and_duty_changes.sql
    - supabase/migrations/20261062_swap_review_fixes.sql
    - supabase/migrations/20261073_removal_and_anonymisation.sql
    - supabase/migrations/20261075_swap_pick_race_fixes.sql
  components:
    - Duty Sign-up and Detail
    - Cancellation Requests and Approvals
    - Notice Producers
    - Archive Restore and Data Lifecycle Screens
    - Removal Database Transaction
shallow:
  paths:
    - supabase/migrations/20261074_spreadsheet_load.sql
    - supabase/migrations/20261078_weekend_pick_assign_family.sql
    - src/data/session.ts
    - src/runtime/production/access.ts
    - scripts/spreadsheet-load/loader.ts
    - scripts/spreadsheet-load/source-keys.ts
    - app/admin/_lib/removal.ts
    - app/admin/_components/RemovalResult.tsx
    - .github/workflows/ci.yml
    - package.json
    - proxy.ts
    - next.config.ts
    - vitest.config.ts
    - eslint.config.mjs
    - .gitignore
    - SECURITY.md
    - tests/database/animal-slot-races.test.ts
    - tests/database/checklist-claims-races.test.ts
    - tests/database/checklist-removal.test.ts
    - tests/database/events-removal.test.ts
    - tests/database/events-signups-races.test.ts
    - tests/database/kernel-race.test.ts
    - tests/database/library-races.test.ts
    - tests/database/lifecycle.test.ts
    - tests/database/relative-dates.ts
    - tests/database/removal-commands.test.ts
    - tests/database/removal-duties.test.ts
    - tests/database/removal-lifecycle.test.ts
    - tests/database/removal-races.test.ts
    - tests/database/removal-reads.test.ts
    - tests/database/removal-same-moment.test.ts
    - tests/database/removal-support.ts
    - tests/database/removal-texts.test.ts
    - tests/database/swaps-races.test.ts
    - tests/database/todo-races.test.ts
    - tests/database/todo-removal.test.ts
    - tests/database/weekend-picks-races.test.ts
    - tests/database/working-groups-races.test.ts
    - app/
    - src/
    - scripts/
    - supabase/
    - tests/
    - verification/
    - public/
    - README.md
    - DESIGN.md
    - HASZNALATI_UTMUTATO_HU.md
    - LICENSE
    - playwright.config.ts
    - stylelint.config.mjs
    - tsconfig.json
    - .env.example
    - app/admin/advanced-actions.ts
    - app/admin/actions.ts
    - app/admin/_lib/
    - app/admin/nyilvantartasok/
    - src/data/admin-tasks.ts
    - src/data/admin-records.ts
```
