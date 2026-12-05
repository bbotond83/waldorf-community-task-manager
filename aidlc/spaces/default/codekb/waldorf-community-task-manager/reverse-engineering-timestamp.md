# Reverse Engineering Timestamp

## Run Record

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
intent: data-safety-hardening
fingerprint: 60d30aaf4aa978f9c8a2c4405d0fb0a230480f80
analyzed:
  paths:
    - supabase/migrations/20261073_removal_and_anonymisation.sql
    - supabase/migrations/20261074_spreadsheet_load.sql
    - supabase/migrations/20261075_swap_pick_race_fixes.sql
    - supabase/migrations/20261078_weekend_pick_assign_family.sql
    - src/data/session.ts
    - src/runtime/production/access.ts
    - scripts/spreadsheet-load/loader.ts
    - scripts/spreadsheet-load/source-keys.ts
    - app/admin/_lib/removal.ts
    - app/admin/_components/AdminMutationForm.tsx
    - app/admin/_components/RemovalResult.tsx
    - app/admin/adatvedelem/page.tsx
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
  components:
    - Production Access Resolution
    - Removal Database Transaction
    - Spreadsheet Load Database Interface
    - Data Safety Database Tests
shallow:
  paths:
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
```
