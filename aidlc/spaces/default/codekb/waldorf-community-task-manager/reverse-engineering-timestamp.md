# Reverse Engineering Timestamp

## Run Record

- Date: 2026-11-30
- Commit: 64187013ab3a1f7e7e8fe60badbe0ff5b1415ebe
- Breadth: focused scan at Minimal depth of the date dependencies in the tests, read-only, followed the same day by two revisions: the first read more of the database and browser tests, the second read every test file line by line. No tests, builds or database commands were run.
- Coverage note: merged into the store of the earlier scan of 2026-11-30, which was current; that line of stores had kept the prose of the 2026-11-08 scan, not re-verified outside the changed sections, and listed its former deep coverage under `shallow.paths`. The test folders under `analyzed.paths` and the listed test setup, helper and text fixture files were read in full; the binary fixture `tests/fixtures/fictitious/workbook.xlsx` was not. The other files under `analyzed.paths` were examined for their date and clock dependencies (read in full or in their date-using parts), not reviewed in full. The test files under `src/` and `scripts/` were also all read in full but are not listed one by one, so Test Suites is not listed as an analyzed component. Migrations were read only at the functions that compare dates.

## Scope of Analysis

```yaml
scope_version: 1
kind: partial
intent: date-independent-tests
fingerprint: 35cbc3d2c98691de8a0c759a9fb458e0f3828125
analyzed:
  paths:
    - .github/workflows/ci.yml
    - package.json
    - playwright.config.ts
    - scripts/db/shuffled-tests.ts
    - scripts/db/runner.ts
    - scripts/db/seed/write.ts
    - scripts/verification/run-local-verification.ts
    - scripts/verification/parts.ts
    - tests/database/
    - tests/browser/
    - tests/coverage/
    - tests/integration/
    - tests/unit/
    - tests/support/
    - tests/setup.ts
    - tests/fixtures/fictitious/README.md
    - tests/fixtures/fictitious/mapping.json
    - tests/fixtures/fictitious/workbook-source.json
    - scripts/spreadsheet-load/test-workbook.ts
    - src/runtime/RotaOverview.tsx
    - app/admin/feladatok/[id]/page.tsx
    - app/szulo/cserek/page.tsx
    - app/admin/_components/RemovalResult.tsx
    - app/admin/emlekeztetok/page.tsx
    - src/application/delivery-labels.ts
  components:
    - CI Workflow
shallow:
  paths:
    - ./
    - tests/
    - scripts/
    - scripts/verification/
    - supabase/migrations/
    - src/
    - app/
    - verification/
    - qa-results/
    - source-materials/
    - HASZNALATI_UTMUTATO_HU.md
    - app/globals.css
```
