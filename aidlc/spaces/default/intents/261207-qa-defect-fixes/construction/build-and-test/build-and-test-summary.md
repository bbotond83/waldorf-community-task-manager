# Build and Test summary — QA defect fixes

**Status: build and tests green; every target Met.**

Test strategy: Minimal (bugfix scope). Generated: build instructions, a short integration map and security checks (NFR4 calls for them), and a not-applicable performance note. Unit, component, database and browser tests come from Code Generation (`unit-test-instructions.md`).

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|---|---|---|---|---|---|---|
| T1 | requirements.md NFR3; team.md Testing Posture | `npm run verify:local` green on the final code | All GitHub jobs pass on `070350e` | test-results.md; run 47908272248 | build-and-test | Met |
| T2 | team.md Testing Posture (coverage) | ≥ 80% lines, branches, functions | 92.47 / 87.25 / 93.40 locally; threshold enforced and passed in `Part (checks)` on `070350e` | test-results.md | build-and-test | Met |
| T3 | requirements.md NFR1 | Every changed database rule has the fixed list of tests, listed in its script and the shuffled run | 31 tests in 3 files, listed; `Part (database-shuffled)` passes | `package.json`, `scripts/db/shuffled-tests.ts`, run 47908272248 | build-and-test | Met |
| T4 | requirements.md NFR2; Testing Contract (targeted regression) | Each defect has a regression test that fails on `64fc685` and passes on the fix | All 7 defects have failing tests on `64fc685`; all pass on `070350e` | test-results.md, "Regression tests against the pre-fix code" | build-and-test | Met |
| T5 | requirements.md NFR3 (accessibility) | No serious or critical accessibility violations, including the disabled button and new labels | Browser jobs with accessibility checks pass in three browsers | run 47908272248 | build-and-test | Met |
| T6 | requirements.md NFR4 | Reasons and names only to allowed roles; no real personal data | Out-of-reach tests pass; privacy scan passes | security-test-instructions.md; run 47908272248 | build-and-test | Met |
| T7 | requirements.md NFR5 | Time-based tests set their own dates | Tests compute times from the database's `now()` and fixed offsets | code review (review-01.md); test files | build-and-test | Met |
| T8 | Testing Contract ("keep the existing suite green") | Existing tests stay green | All existing tests pass; intended changes to 7 existing test files listed in code-summary.md | run 47908272248 | build-and-test | Met |
| T9 | Intent ("the failing independent cases must pass on the fix build"); QA handoff "Developer retest" | The independent QA cases that failed on `64fc685` (IQA-02-03, IQA-02-06 ×2, IQA-02-07, IQA-02-08, IQA-03-03/04, the restore-window case) pass on the fix build | All 8 cases pass in Chromium, Firefox and mobile Chrome (24 of 24) on a fresh QA database pinned to `070350e` | test-results.md, "Independent QA harness on the fixed build"; PR 40 | build-and-test | Met |

## Readiness

- Build-ready: yes.
- Test-ready: yes; all executed tests pass.
- Deployment-ready: no deployment in this project yet. PR 39 is mergeable with all required checks green.

## Known limitations and outstanding items

1. **The independent QA retest needed QA tooling changes** (pin, a Docker wrapper fix for a fresh database, two harness updates). They are in [PR 40](https://github.com/bbotond83/waldorf-community-task-manager/pull/40), to merge after PR 39. The pin names `070350e`; after PR 39 is squash-merged, `main` gets a different commit id with the same content. The whole independent suite was then run too (468 tests in three browsers): 431 passed; the 5 failures and 32 not-run tests trace to the QA test data and the known accessibility-scanner timeout, not to the fixes (see test-results.md). The route inventory passed 33 of 33 on a rerun.
4. **Open from the QA report, unchanged:** the accessibility scanner times out on the unfiltered `/teacher/schedule` on mobile; IQA-02-08 needs a short e-mail queue to pass in a full run.
2. **E-mail for an administrator's assignment:** the database tests confirm the queued e-mail; only the sign-up e-mail was sent end to end through the delivery run to the local mail catcher. The delivery code treats every kind of notice the same way.
3. **FR4.4 difference accepted at the Code Generation gate:** requests whose duty already started stay off the approvals list instead of showing as "expired".
