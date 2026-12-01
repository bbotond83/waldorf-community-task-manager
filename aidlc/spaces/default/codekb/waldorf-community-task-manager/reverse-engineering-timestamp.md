# Reverse Engineering Timestamp

## Run Record

- Date: 2026-12-01
- Commit: 7a55e5dd28bae579cb83196bb20e0f812e1ca4ad
- Breadth requested: full rescan at Minimal depth, then a revision that re-checked the test folders and a few screens, then one that traced the remaining fixed dates of 2027 or later (see `code-quality-assessment.md`), then one that recorded an npm audit result supplied by the coordinator (see `dependencies.md`). The scope is `partial` because other areas were only skimmed.
- Depth of the test folders: `tests/database/`, `tests/browser/`, `tests/coverage/`, `tests/integration/`, `tests/unit/` and `tests/support/` were verified per file for purpose and date handling (file headers or test names, date and clock signals, representative date lines, and the shared date helpers). Test bodies were mostly not read line by line, so this does not vouch for each assertion.

## Scope of Analysis

```yaml
scope_version: 1
kind: partial
intent: ovis-quick-fixes
fingerprint: ccaae904109018b2974d667190ebfdebd5afb784
analyzed:
  paths:
    - package.json
    - tsconfig.json
    - vitest.config.ts
    - eslint.config.mjs
    - stylelint.config.mjs
    - next.config.ts
    - proxy.ts
    - README.md
    - .github/workflows/ci.yml
    - scripts/db/runner.ts
    - scripts/db/shuffled-tests.ts
    - scripts/verification/run-local-verification.ts
    - scripts/verification/parts.ts
    - scripts/verification/scan-core.ts
    - scripts/verification/scan-artifacts.ts
    - src/access/role-policy.ts
    - src/application/facade-pipeline.ts
    - src/data/gateway.ts
    - src/runtime/production/composition.ts
    - src/runtime/production/services.ts
    - app/_checklists/ChecklistScreens.tsx
    - app/admin/_components/UnpickedList.tsx
    - app/api/readiness/route.ts
    - app/munkatars/beosztas/route.ts
    - supabase/migrations/20261075_swap_pick_race_fixes.sql
    - tests/database/weekend-picks-races.test.ts
    - tests/database/weekend-picks-support.ts
    - tests/unit/eslint-glob-compatibility.test.ts
    - playwright.config.ts
    - scripts/db/seed/write.ts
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
    - scripts/db/moved-clock.ts
    - scripts/db/moved-clock-preload.ts
  components:
    - Request Proxy
    - CI Workflow
shallow:
  paths:
    - app/
    - src/
    - scripts/
    - supabase/
    - verification/
    - package-lock.json
    - tests/fixtures/fictitious/workbook.xlsx
```
