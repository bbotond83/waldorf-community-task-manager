# Cross-Unit Traceability

Verdict: **FAIL on 6 ids, all group headings** (see finding). 55 of 61 traced ids are covered.

## Finding for the approval gate
`NFR1` to `NFR6` are the six group headings of the non-functional requirements (reliability, concurrency, test infrastructure, time, security, correctness). No unit's code-generation traceability lists a group heading; each lists the sub-ids under it (for example `NFR5.1` to `NFR5.9`), and every one of those is covered by a built file or passing test (see the Target Verification Matrix in `build-and-test-summary.md`). No requirement text is uncovered. Nothing was changed to hide this; the choice is to accept it or to ask for the group ids to be mapped in each unit.

## Coverage per id
| ID | Status | Built in |
|---|---|---|
| FR1.1 | covered | u1-removal-races: supabase/migrations/20261079_removal_races_lock_order.sql |
| FR1.2 | covered | u1-removal-races: supabase/migrations/20261079_removal_races_lock_order.sql |
| FR1.3 | covered | u1-removal-races: supabase/migrations/20261079_removal_races_lock_order.sql |
| FR1.4 | covered | u1-removal-races: supabase/migrations/20261079_removal_races_lock_order.sql |
| FR1.5 | covered | u1-removal-races: supabase/migrations/20261079_removal_races_lock_order.sql |
| FR1.6 | covered | u1-removal-races: tests/database/removal-complete-sets.test.ts |
| FR1.7 | covered | u1-removal-races: supabase/migrations/20261079_removal_races_lock_order.sql |
| FR2.1 | covered | u1-removal-races: tests/database/removal-lock-order.test.ts |
| FR2.2 | covered | u1-removal-races: tests/database/removal-complete-sets.test.ts |
| FR2.3 | covered | u1-removal-races: tests/database/removal-lock-order.test.ts |
| FR2.4 | covered | u1-removal-races: tests/database/removal-lock-order.test.ts |
| FR3.1 | covered | u2-load-and-sign-in: supabase/migrations/20261081_family_fingerprint_block.sql |
| FR3.2 | covered | u2-load-and-sign-in: src/data/family-fingerprint.ts |
| FR3.3 | covered | u2-load-and-sign-in: scripts/spreadsheet-load/runner.ts |
| FR3.4 | covered | u2-load-and-sign-in: supabase/migrations/20261081_family_fingerprint_block.sql |
| FR3.5 | covered | u2-load-and-sign-in: scripts/spreadsheet-load/reporter.ts |
| FR4.1 | covered | u2-load-and-sign-in: supabase/migrations/20261083_restore_reinvite.sql |
| FR4.2 | covered | u2-load-and-sign-in: src/identity/invitations.ts |
| FR4.3 | covered | u2-load-and-sign-in: supabase/migrations/20261082_sign_in_erasure.sql |
| FR4.4 | covered | u2-load-and-sign-in: app/admin/_components/RemovalPreview.tsx |
| FR4.5 | covered | u2-load-and-sign-in: src/data/copy.ts |
| FR5.1 | covered | u2-load-and-sign-in: supabase/migrations/20261082_sign_in_erasure.sql |
| FR5.2 | covered | u2-load-and-sign-in: supabase/migrations/20261082_sign_in_erasure.sql |
| FR5.3 | covered | u2-load-and-sign-in: src/identity/erasures.ts |
| FR5.4 | covered | u2-load-and-sign-in: supabase/migrations/20261082_sign_in_erasure.sql |
| FR5.5 | covered | u2-load-and-sign-in: tests/database/sign-in-erasure.test.ts |
| FR5.6 | covered | u2-load-and-sign-in: app/admin/_lib/erasures.ts |
| FR5.7 | covered | u2-load-and-sign-in: app/admin/adatvedelem/page.tsx |
| FR5.8 | covered | u2-load-and-sign-in: supabase/migrations/20261082_sign_in_erasure.sql |
| FR5.9 | covered | u2-load-and-sign-in: tests/database/load-and-sign-in-flows.test.ts |
| FR6.1 | covered | u3-removal-results: src/data/copy.ts |
| FR6.2 | covered | u3-removal-results: app/admin/_lib/removal-state.ts |
| FR6.3 | covered | u3-removal-results: app/admin/_lib/removal-state.ts |
| FR6.4 | covered | u3-removal-results: app/admin/_components/RemovalResult.tsx |
| FR7.1 | covered | u3-removal-results: supabase/migrations/20261084_removal_outcome_and_leaks.sql |
| FR7.2 | covered | u3-removal-results: supabase/migrations/20261084_removal_outcome_and_leaks.sql |
| FR7.3 | covered | u3-removal-results: src/data/copy.ts |
| FR8.1 | covered | u4-access-and-limits: tests/database/coordinator-rule.test.ts |
| FR8.2 | covered | u4-access-and-limits: tests/unit/current-role-session.test.ts |
| FR9.1 | covered | u4-access-and-limits: supabase/migrations/20261080_access_and_limits.sql |
| FR9.2 | covered | u4-access-and-limits: tests/database/notes-privacy.test.ts |
| FR9.3 | covered | u4-access-and-limits: supabase/migrations/20261080_access_and_limits.sql |
| FR9.4 | covered | u4-access-and-limits: app/_events/EventForms.tsx |
| FR10.1 | covered | u4-access-and-limits: supabase/migrations/20261080_access_and_limits.sql |
| FR10.2 | covered | u4-access-and-limits: tests/database/checklist-limit-guard.test.ts |
| FR11.1 | covered | u3-removal-results: supabase/migrations/20261084_removal_outcome_and_leaks.sql |
| FR11.2 | covered | u3-removal-results: supabase/migrations/20261084_removal_outcome_and_leaks.sql |
| FR11.3 | covered | u3-removal-results: tests/database/lifecycle-small-leaks.test.ts |
| FR12.1 | covered | u5-missing-tests: tests/database/checklist-event-races.test.ts |
| FR12.2 | covered | u5-missing-tests: tests/database/checklist-event-races.test.ts |
| FR12.3 | covered | u5-missing-tests: tests/database/checklist-event-races.test.ts |
| FR12.4 | covered | u5-missing-tests: tests/database/weekend-pick-first-races.test.ts |
| FR12.5 | covered | u5-missing-tests: tests/database/weekend-pick-first-races.test.ts |
| FR13.1 | covered | u5-missing-tests: tests/database/checklist-clock-change.test.ts |
| FR13.2 | covered | u5-missing-tests: tests/database/animal-care-clock-change.test.ts |
| NFR1 | UNCOVERED |  |
| NFR2 | UNCOVERED |  |
| NFR3 | UNCOVERED |  |
| NFR4 | UNCOVERED |  |
| NFR5 | UNCOVERED |  |
| NFR6 | UNCOVERED |  |
