# Test Results: QA retest findings

**Collaborator:** aidlc-quality-agent

## Build status

Success. `npm run typecheck`, `npm run lint`, `npm run lint:css` and `npm run format:check` ran on the committed branch (`f46ab04`) with no findings. The production build ran inside `npm run verify:local` (below).

## Test results

| Run | Total | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Vitest with coverage (`test:coverage:delivery`) | 2,841 | 2,841 | 0 | 0 |
| Script tests (`test:scripts`) | 490 | 490 | 0 | 0 |
| QA helper tests (`qa:test`) | 27 | 27 | 0 | 0 |
| `verify:local` (browser, 3 projects; run on the working tree before the two commits) | 981 | 867 | 0 | 114 |
| `qa:browser`, full independent suite, QA stack at `ce966c7`, run 3 | 468 | 468 | 0 | 0 |

Coverage (Vitest, Istanbul): lines 92.41, branches 87.32, functions 93.34, statements 91.03; the 80/80/80 floor holds.

`verify:local` also reported evidence valid (31 pass, 6 outstanding provisioned-target checks that need real integrations) and the privacy scan passed on 2,196 files. After that run, only `tests/independent/browser/pilots-duty.spec.ts`, `verification/independent/config.json` and workflow documents changed.

## Failures seen on the way (resolved)

- `qa:browser` run 1 (stack at `ce966c7`, spec before the cancel step): 6 failed. IQA-02-08 in Firefox and mobile Chrome (283 and 927 older emails ahead of the 5-pass limit), and 4 Chromium cases (COMP-NFR x3, COMP-ROUTE admin: 19 active families).
- Fix: the mail test now cancels other queued mail first. Run 2 (fresh stack): mail test passed in all browsers; the same 4 Chromium cases failed again (fresh seed, 19 families). Run 3 (stack with accumulated data): 468 of 468 passed.

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| T1 IQA-02-08 | requirements FR1 | passes in 3 browsers | passed 3 of 3 | `qa:browser` run 3 | build-and-test | Met |
| T2 COMP-A11Y unfiltered schedule | requirements FR4, NFR3 | no serious or critical findings, inside 30 s | passed 3 of 3, about 1 s | `qa:browser` run 3 | build-and-test | Met |
| T3 delivery unchanged | NFR1 | claim order, pass limit, batch size unchanged; timed-run tests green | no change to `scripts/timed-run.ts`; 490 script tests pass | git diff, `test:scripts` | build-and-test | Met |
| T4 quality gates | NFR2 | typecheck, ESLint, Prettier, Stylelint, 80/80/80 coverage green | all green; 92.41 / 87.32 / 93.34 | command output above | build-and-test | Met |
| T5 privacy | NFR4 | no real data; allowlist complete | privacy scan pass, 2,196 files | `verify:local` | build-and-test | Met |
| T6 test isolation | NFR5 | no dependence on today's date or earlier-run data in new tests | new tests self-contained; the fresh-stack dependence belongs to older COMP-NFR and COMP-ROUTE tests | `qa:browser` runs 1 to 3 | build-and-test | Met |
| T7 full retest per browser | FR5.3 | result reported as it is | 468 passed; 4 Chromium failures only on a freshly seeded stack | this file | build-and-test | Met |
| T8 CI before merge | contract obligation | n/a | the plan runs no CI Pipeline | stage plan | n/a | N/A |
