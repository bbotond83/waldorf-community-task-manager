# Cross-unit traceability — QA defect fixes

## Verdict

**PASS.** `aidlc engine sensor-traceability --stage build-and-test` reports every requirement built, none uncovered. This work has no Units; everything was built in the stage-level Code Generation (`../code-generation/code-generation-plan.md`, `../code-generation/traceability.json`).

## Coverage

| ID | Built in | Target file |
|---|---|---|
| FR1.1 | code-generation | app/szulo/feladatok/[id]/page.tsx |
| FR1.2 | code-generation | supabase/migrations/20261085_qa36_signup_notices_restore.sql |
| FR1.3 | code-generation | tests/database/qa36-signup-state.test.ts |
| FR1.4 | code-generation | tests/database/qa36-signup-state.test.ts |
| FR2.1 | code-generation | app/szulo/actions.ts |
| FR2.2 | code-generation | tests/coverage/qa36-actions.test.ts |
| FR2.3 | code-generation | app/szulo/feladatok/[id]/csere/page.tsx |
| FR2.4 | code-generation | tests/browser/qa36-screen-fixes.spec.ts |
| FR3.1 | code-generation | src/data/admin-tasks.ts |
| FR3.2 | code-generation | app/admin/jovahagyasok/[id]/page.tsx |
| FR3.3 | code-generation | src/data/admin-port.test.ts |
| FR3.4 | code-generation | app/admin/jovahagyasok/page.tsx |
| FR4.1 | code-generation | src/application/approval-urgency.ts |
| FR4.2 | code-generation | app/admin/_components/UrgentBadge.tsx |
| FR4.3 | code-generation | src/application/approval-urgency.test.ts |
| FR4.4 | code-generation | src/application/approval-urgency.test.ts |
| FR5.1 | code-generation | tests/database/qa36-duty-notices.test.ts |
| FR5.2 | code-generation | supabase/migrations/20261085_qa36_signup_notices_restore.sql |
| FR5.3 | code-generation | tests/database/qa36-duty-notices.test.ts |
| FR5.4 | code-generation | tests/database/qa36-duty-notices.test.ts |
| FR5.5 | code-generation | tests/database/qa36-duty-notices.test.ts |
| FR6.1 | code-generation | app/admin/_components/MutationResultRegion.tsx |
| FR6.2 | code-generation | src/data/admin-settings.ts |
| FR6.3 | code-generation | tests/coverage/qa36-screens.test.tsx |
| FR6.4 | code-generation | app/admin/advanced-actions.ts |
| FR7.1 | code-generation | supabase/migrations/20261085_qa36_signup_notices_restore.sql |
| FR7.2 | code-generation | tests/database/qa36-restore-window.test.ts |
| FR7.3 | code-generation | app/admin/archivum/[id]/page.tsx |
| FR7.4 | code-generation | src/data/admin-records.ts |
| FR7.5 | code-generation | src/data/results.ts |
| NFR1 | code-generation | scripts/db/shuffled-tests.ts |
| NFR2 | code-generation | tests/database/qa36-signup-state.test.ts (and the other regression files; verified in test-results.md) |
| NFR3 | code-generation | verification/reports/local-acceptance.json |
| NFR4 | code-generation | src/data/admin-port.test.ts |
| NFR5 | code-generation | src/application/approval-urgency.test.ts |

Uncovered elements: none. NFR2 was marked "Deferred" in the Code Generation table until its run against `64fc685` on 2026-12-08; it is now `OK`.
