# Build and Test Summary

All five units (U1 removal races, U2 load and sign-in, U3 removal results, U4 access and limits, U5 missing tests) are built; U1, U2, U4, U5 are merged to main, U3 is in pull request 31. This run executed on the U3 branch, which contains all five.

## Readiness
- Build-ready: yes (`npm run verify:local` builds production).
- Test-ready: yes. Test-type inventory: unit and integration (Vitest), database (node --test on worker_3), browser and accessibility (Playwright inside verify:local).
- Deployment-ready: not applicable; no hosted site exists (team rule).

## Known limitations
- `npm run test:database:shuffled` was not run: it includes the public schema and the project rule forbids it without the owner's approval to wipe main data. New files are registered in it.
- Six provisioned-integration targets remain outstanding evidence (listed in verification/reports/outstanding-targets.md); they need real targets.
- Reviewer minor notes for U3: worst-case list read is up to about 8 s (3 s budget plus one trial waiting 5 s); the constraint step in migration 20261084 is not re-runnable (fine for a one-time migration); two outcome reads agree today but could drift.

## Target Verification Matrix
Per-unit NFR rows map each requirement to the file that builds or tests it (from each unit's code-generation traceability, all OK); the global rows carry the executed commands.

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| G-COV | vitest.config.ts thresholds | Lines, branches, functions each >= 80% | 94.72% / 88.5% / 94.34% | npx vitest run --coverage (92 files, 1452 tests pass) | build-and-test | Met |
| G-TSC | team testing posture | Strict type check clean | clean | npx tsc --noEmit | build-and-test | Met |
| G-DB | team testing posture | All database tests on worker_3 pass | 3523 pass, 0 fail | npm run test:database:directory -- --test-name-pattern="in worker_3" | build-and-test | Met |
| G-VERIFY | team testing posture | verify:local passes (build, start smoke, browser flow, accessibility, scan) | LOCAL_VERIFICATION_PASS, 31 pass, 0 fail | unit checkpoint verification, exit 0, 2026-12-06 | build-and-test | Met |
| G-CLK | NFR4 in each unit | New database tests pass under the moved clock | pass | test:database:moved-clock 2027-02-15 (U3 files); 2027-03-06 (U1 files); U5 on two dates | build-and-test | Met |
| U1:NFR6.10 | u1-removal-races/nfr-requirements | Covered by a passing test or built rule | covered | src/runtime/database/client.test.ts | code-generation (u1) | Met |
| U2:NFR1.1 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/sign-in-erasure.test.ts | code-generation (u2) | Met |
| U2:NFR2.1 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/family-fingerprint-block.test.ts | code-generation (u2) | Met |
| U2:NFR3.1 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | scripts/db/shuffled-tests.ts | code-generation (u2) | Met |
| U2:NFR4.1 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/load-and-sign-in-flows.test.ts | code-generation (u2) | Met |
| U2:NFR5.1 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/data/family-fingerprint.ts | code-generation (u2) | Met |
| U2:NFR5.2 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/data/family-fingerprint.ts | code-generation (u2) | Met |
| U2:NFR5.3 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | scripts/spreadsheet-load/runner.ts | code-generation (u2) | Met |
| U2:NFR5.4 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/load-and-sign-in-flows.test.ts | code-generation (u2) | Met |
| U2:NFR5.5 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/data/copy.ts | code-generation (u2) | Met |
| U2:NFR5.6 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/load-and-sign-in-flows.test.ts | code-generation (u2) | Met |
| U2:NFR5.7 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/identity/invitations.ts | code-generation (u2) | Met |
| U2:NFR5.8 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/identity-catalogue.test.ts | code-generation (u2) | Met |
| U2:NFR5.9 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/identity/admin-client.ts | code-generation (u2) | Met |
| U2:NFR5.10 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/sign-in-erasure.test.ts | code-generation (u2) | Met |
| U2:NFR6.1 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261081_family_fingerprint_block.sql | code-generation (u2) | Met |
| U2:NFR6.2 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | scripts/spreadsheet-load/runner.ts | code-generation (u2) | Met |
| U2:NFR6.3 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/data/family-fingerprint.ts | code-generation (u2) | Met |
| U2:NFR6.4 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | app/admin/_lib/erasures.ts | code-generation (u2) | Met |
| U2:NFR6.5 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261082_sign_in_erasure.sql | code-generation (u2) | Met |
| U2:NFR6.6 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261081_family_fingerprint_block.sql | code-generation (u2) | Met |
| U2:NFR6.7 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261082_sign_in_erasure.sql | code-generation (u2) | Met |
| U2:NFR6.8 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261082_sign_in_erasure.sql | code-generation (u2) | Met |
| U2:NFR6.9 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | src/identity/erasures.ts | code-generation (u2) | Met |
| U2:NFR6.10 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/sign-in-erasure.test.ts | code-generation (u2) | Met |
| U2:NFR6.11 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/family-fingerprint-block.test.ts | code-generation (u2) | Met |
| U2:NFR6.12 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/restore-reinvite.test.ts | code-generation (u2) | Met |
| U2:NFR6.13 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/removal-commands.test.ts | code-generation (u2) | Met |
| U2:NFR6.14 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | scripts/spreadsheet-load/reporter.ts | code-generation (u2) | Met |
| U2:NFR6.15 | u2-load-and-sign-in/nfr-requirements | Covered by a passing test or built rule | covered | app/admin/adatvedelem/page.tsx | code-generation (u2) | Met |
| U3:NFR1.1 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/lifecycle-small-leaks.test.ts | code-generation (u3) | Met |
| U3:NFR2.1 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/lifecycle-outcome.test.ts | code-generation (u3) | Met |
| U3:NFR3.1 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | package.json | code-generation (u3) | Met |
| U3:NFR4.1 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/lifecycle-outcome.test.ts | code-generation (u3) | Met |
| U3:NFR5.1 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.2 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.3 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.4 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.5 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.6 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.7 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.8 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR5.9 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.1 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.2 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.3 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.4 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.5 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/lifecycle-outcome.test.ts | code-generation (u3) | Met |
| U3:NFR6.6 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/lifecycle-outcome.test.ts | code-generation (u3) | Met |
| U3:NFR6.7 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.8 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/lifecycle-outcome.test.ts | code-generation (u3) | Met |
| U3:NFR6.9 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.10 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.11 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.12 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | tests/unit/removal-results.test.ts | code-generation (u3) | Met |
| U3:NFR6.13 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.14 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U3:NFR6.15 | u3-removal-results/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261084_removal_outcome_and_leaks.sql | code-generation (u3) | Met |
| U4:NFR1.1 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-limit-guard.test.ts | code-generation (u4) | Met |
| U4:NFR2.1 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-limit-guard.test.ts | code-generation (u4) | Met |
| U4:NFR3.1 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | scripts/db/shuffled-tests.ts | code-generation (u4) | Met |
| U4:NFR4.1 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/notes-privacy.test.ts | code-generation (u4) | Met |
| U4:NFR5.1 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/notes-privacy.test.ts | code-generation (u4) | Met |
| U4:NFR5.2 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261080_access_and_limits.sql | code-generation (u4) | Met |
| U4:NFR5.3 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/notes-privacy.test.ts | code-generation (u4) | Met |
| U4:NFR5.4 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/notes-privacy.test.ts | code-generation (u4) | Met |
| U4:NFR5.5 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/coordinator-rule.test.ts | code-generation (u4) | Met |
| U4:NFR5.6 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/identity-catalogue.test.ts | code-generation (u4) | Met |
| U4:NFR5.7 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-limit-guard.test.ts | code-generation (u4) | Met |
| U4:NFR5.8 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261080_access_and_limits.sql | code-generation (u4) | Met |
| U4:NFR6.1 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/events-timing.test.ts | code-generation (u4) | Met |
| U4:NFR6.2 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-claims-races.test.ts | code-generation (u4) | Met |
| U4:NFR6.3 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-timing.test.ts | code-generation (u4) | Met |
| U4:NFR6.4 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/notes-privacy.test.ts | code-generation (u4) | Met |
| U4:NFR6.5 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-limit-guard.test.ts | code-generation (u4) | Met |
| U4:NFR6.6 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-limit-guard.test.ts | code-generation (u4) | Met |
| U4:NFR6.7 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | scripts/db/seed/write.ts | code-generation (u4) | Met |
| U4:NFR6.8 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-for-later-units.test.ts | code-generation (u4) | Met |
| U4:NFR6.9 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261080_access_and_limits.sql | code-generation (u4) | Met |
| U4:NFR6.10 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | supabase/migrations/20261080_access_and_limits.sql | code-generation (u4) | Met |
| U4:NFR6.11 | u4-access-and-limits/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-limit-guard.test.ts | code-generation (u4) | Met |
| U5:NFR1.2 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | u5-missing-tests/code-generation/code-summary.md | code-generation (u5) | Met |
| U5:NFR1.3 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/two-at-once-support.ts | code-generation (u5) | Met |
| U5:NFR2.2 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/two-at-once-support.ts | code-generation (u5) | Met |
| U5:NFR2.3 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/two-at-once-support.ts | code-generation (u5) | Met |
| U5:NFR2.4 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/weekend-pick-first-races.test.ts | code-generation (u5) | Met |
| U5:NFR3.1 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | package.json | code-generation (u5) | Met |
| U5:NFR3.2 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/two-at-once-support.ts | code-generation (u5) | Met |
| U5:NFR3.3 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-event-races.test.ts | code-generation (u5) | Met |
| U5:NFR3.4 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | scripts/db/shuffled-tests.ts | code-generation (u5) | Met |
| U5:NFR4.2 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-clock-change.test.ts | code-generation (u5) | Met |
| U5:NFR4.3 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/animal-care-clock-change.test.ts | code-generation (u5) | Met |
| U5:NFR5.9 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | u5-missing-tests/code-generation/code-summary.md | code-generation (u5) | Met |
| U5:NFR5.10 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-event-races.test.ts | code-generation (u5) | Met |
| U5:NFR5.11 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | scripts/verification/privacy-allowlist.json | code-generation (u5) | Met |
| U5:NFR5.12 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | u5-missing-tests/code-generation/unit-test-instructions.md | code-generation (u5) | Met |
| U5:NFR6.12 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | u5-missing-tests/code-generation/code-summary.md | code-generation (u5) | Met |
| U5:NFR6.13 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/animal-care-clock-change.test.ts | code-generation (u5) | Met |
| U5:NFR6.14 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | u5-missing-tests/code-generation/code-summary.md | code-generation (u5) | Met |
| U5:NFR6.15 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | tests/database/checklist-clock-change.test.ts | code-generation (u5) | Met |
| U5:NFR6.16 | u5-missing-tests/nfr-requirements | Covered by a passing test or built rule | covered | u5-missing-tests/code-generation/code-summary.md | code-generation (u5) | Met |
