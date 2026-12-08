# Test results — QA defect fixes

Final code: branch `fix/qa36-database-fixes` at `070350e` ([PR 39](https://github.com/bbotond83/waldorf-community-task-manager/pull/39)), which contains PR 38 (merged as `acb5b0f`) and PR 37 (the independent QA harness).

## Build

Success. The production build ran inside the GitHub `Part (checks)` job on `070350e` (run [47908272248](https://github.com/bbotond83/waldorf-community-task-manager/actions/runs/47908272248)) on a fresh runner whose database stack applied every migration from scratch, including 20261085.

## Full check on the final code (GitHub, `070350e`)

| Job | Result | Time |
|---|---|---|
| Part (checks): type check, ESLint, Stylelint, Prettier, unit, component and database tests, coverage 80/80/80, build, start smoke, privacy, dependency scan | Pass | 25m54s |
| Part (database-shuffled) | Pass | 15m58s |
| Part (browser-chromium) | Pass | 18m52s |
| Part (browser-firefox) | Pass | 22m21s |
| Part (browser-mobile-chrome) | Pass | 17m42s |
| Validate (required) | Pass | 12s |
| CodeQL (actions, javascript-typescript, python) | Pass | — |
| SBOM and build evidence | Skipped (runs only on `main`) | — |

Local `npm run verify:local` before the rebase onto `acb5b0f` (same code changes): `LOCAL_VERIFICATION_PASS`; 867 browser tests passed, 114 skipped; coverage lines 92.47%, branches 87.25%, functions 93.40%. PR 38's own run: 2800 unit tests, 855 browser tests, coverage 92.46 / 87.22 / 93.39.

## Regression tests against the pre-fix code (NFR2)

Run on 2026-12-08: a temporary checkout of `64fc685` (the QA build) with the new test files copied in. Database tests ran only on the `worker_3` copy, rebuilt from the `64fc685` migrations with `npm run db:worker -- worker_3 --reset` before each file and rebuilt from the fix migrations afterwards. The `public` data was not touched.

| Defect | Test file | On `64fc685` |
|---|---|---|
| QA-36-01 | `tests/database/qa36-signup-state.test.ts` | 9 of 13 fail |
| QA-36-01, 07 (screens) | `tests/coverage/qa36-database-screens.test.tsx` | 7 of 12 fail |
| QA-36-02, 06 | `tests/coverage/qa36-actions.test.ts` | 7 of 10 fail |
| QA-36-03, 04, 06 (screens) | `tests/coverage/qa36-screens.test.tsx` | whole file fails (the new components do not exist) |
| QA-36-04 | `src/application/approval-urgency.test.ts` | fails (the urgency module does not exist) |
| QA-36-05 | `tests/database/qa36-duty-notices.test.ts` | 8 of 10 fail |
| QA-36-07 | `tests/database/qa36-restore-window.test.ts` | 5 of 8 fail |

The tests that pass on the old code are the cases whose behaviour was already correct (for example a refusal the server already made). Every defect has at least one test that fails before the fix, and all of them pass on the fix (GitHub run above).

## Independent QA harness on the fixed build (T9)

Run on 2026-12-08 in the dedicated QA environment (`verification/independent/RUNBOOK.md`), pinned to `070350e6e0be36a91f770b7ea2201429bb221a17`, on a freshly prepared QA database. The earlier QA runtime was archived under `.qa/archive/runtime-64fc685-before-qa36-fixes` (outside the repository).

Command: `npm run qa:browser -- --grep "IQA-02-03|IQA-02-06|IQA-02-07|IQA-02-08|IQA-03-03|IQA-03-04|COMP-LIFE-30"`

| Case | Defect | Chromium | Firefox | Mobile Chrome |
|---|---|---|---|---|
| IQA-02-03 stale, closed, started and signed-out sign-up paths | QA-36-01 | Pass | Pass | Pass |
| IQA-02-06 optional reason permits an empty input | QA-36-02 | Pass | Pass | Pass |
| IQA-02-06 submitted reason visible to an authorised reviewer | QA-36-03 | Pass | Pass | Pass |
| IQA-02-07 approval urgency inside 48 hours | QA-36-04 | Pass | Pass | Pass |
| IQA-02-08 sign-up and rejection mail in the catcher | QA-36-05 | Pass | Pass | Pass |
| IQA-03-03 deletion with workbook replay | QA-36-06 | Pass | Pass | Pass |
| IQA-03-04 anonymisation with workbook block | QA-36-06 | Pass | Pass | Pass |
| COMP-LIFE-30 restore within 30 days, refused after | QA-36-07 | Pass | Pass | Pass |

24 of 24 passed.

### What it took (all in [PR 40](https://github.com/bbotond83/waldorf-community-task-manager/pull/40), QA tooling only)

1. **First attempt** reused the old QA database with a new runtime folder. 4 of 8 passed; the other 4 failed on the environment, not the fixes: the new runtime generated a new data-protection key that did not match the old data (`fingerprint_key_invalid`, IQA-03-03 and IQA-03-04), and about 4,500 e-mails queued by earlier QA runs sat ahead of the new ones, so one delivery run (at most 50) never reached them (IQA-02-08). The empty-reason request was stored correctly, but IQA-02-06 counted it before the save finished.
2. **The QA database was then wiped**, but the QA Docker wrapper refused the Supabase CLI's unnamed one-off setup task (`gotrue migrate`), so a fresh database could not be set up. The wrapper now allows that task only on the QA network, labelled for the QA project, from a Supabase image and without any published port; `npm run qa:test` passes 19 of 19.
3. **Harness updates:** IQA-03-03/04 read the outcome from `admin-lifecycle-result-message` (where QA-36-06 now shows it); IQA-02-06 waits for the server's answer before counting.

### Whole independent suite (owner's request, 2026-12-08)

Command: `npm run qa:browser` (all specs, Chromium, Firefox and mobile Chrome), same fresh QA environment, harness from PR 40. Duration 13.9 minutes.

**468 tests: 431 passed, 5 failed, 32 did not run.** No failure is caused by the fixes:

| Failure | Cause | Follow-up |
|---|---|---|
| COMP-ROUTE administrator pages 1–11 (Chromium), plus the 32 that did not run (the rest of the Chromium route inventory, skipped after its shared setup failed) | The shared setup looks for a published rota duty of the first parent's family. On a fresh database none exists until a rota test has run; Firefox and mobile Chrome ran later and passed. | Rerun of `COMP-ROUTE` in Chromium: **33 of 33 passed**. |
| IQA-02-08 in all three browsers | The sign-up e-mail row is now created (the QA-36-05 fix), but it stays queued: earlier tests in the same run had queued 1,466 e-mails, and one delivery run sends only the oldest 50. | The same case passed 3 of 3 in the targeted run on a fresh database, where the queue was short. The harness depends on a short e-mail queue; not changed. |
| COMP-A11Y on `/teacher/schedule` (mobile Chrome) | The accessibility scanner exceeded its 30-second budget on the unfiltered teacher schedule (rerun: same). The original QA report lists this as an open scanner limitation from the 64fc685 run. The page is not changed by these fixes. It passed in Chromium and Firefox, and the filtered schedule check passed. | Remains the existing open item from the QA report. |

## Failures

None caused by the fixes. Environment and harness limitations are listed above. The first QA attempt's environment failures are described above.
