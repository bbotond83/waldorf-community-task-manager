# Cross-Unit Traceability

Verdict: **PASS**, no uncovered ID (`aidlc engine sensor-traceability --stage build-and-test`). Sources: `code-generation-plan.md`, `unit-test-instructions.md`, `code-summary.md`. One stage-level build (no units); owning stage: code-generation.

| ID | Covered by |
|---|---|
| FR1.1, FR1.2, FR1.3, NFR1 | `supabase/migrations/20261078_weekend_pick_assign_family.sql` |
| FR1.4, FR1.6, NFR4 | `tests/database/weekend-picks.test.ts` |
| FR1.5 | `app/admin/_components/UnpickedList.tsx` |
| FR2.1 | `app/_checklists/ChecklistScreens.tsx` |
| FR2.2, FR2.3 | `tests/integration/checklist-screens.test.tsx` |
| FR3.1 | `app/_events/EventForms.tsx` |
| FR3.2 | `tests/integration/event-screens.test.tsx` |
| FR4.1, FR4.3 | `package-lock.json` |
| FR4.2 | `tests/unit/dependency-pins.test.ts` |
| NFR2 | through NFR2.1 (the check also lists `tests/database/weekend-picks-races.test.ts` as NFR2's file in code-generation `traceability.json`) |
| NFR2.1 | code-generation `traceability.json` |
| NFR3 | `tests/integration/rota-weekend.test.tsx` |
