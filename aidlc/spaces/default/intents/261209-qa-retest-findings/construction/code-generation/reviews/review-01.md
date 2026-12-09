## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-09
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | scripts/qa/retire-queued-mail.test.ts > "cancels only queued and retry_wait rows" | FR2.4 asks for a test that seeds rows in queued, retry_wait, sent and failed and shows that the other rows and tables are unchanged. The test uses a fake client and only checks the SQL text with regexes, so it cannot show that sent or failed rows are untouched. The summary admits that the live QA stack run is the only real-database proof, but no run of `npm run qa:reset` against seeded rows is recorded. | Record a real run of `qa:reset` on the QA stack (row counts by status before and after, in each of the five schemas) in the Build and Test record. Or add a database-backed test on a worker copy. State plainly that FR2.4 is met only by the SQL-text check until then. | New |
| R-02 | Major | aidlc/spaces/default/intents/261209-qa-retest-findings/construction/code-generation/code-generation-plan.md > Steps 8-14, and schedule-measurement.md | Steps 8 to 14 are still unchecked, although the summary says they are done. No record shows the owner choosing paging at the FR3.2 stop (plan Step 9). The measurement table has no Firefox figures for entries, DOM size, HTML size or scan time, yet FR3.1 requires all three browsers. Traceability marks FR3.1, FR3.2 and FR5.3 as OK. | Tick the finished steps. Record the owner's choice of paging and where it was given. Either add the Firefox numbers or record that they could not be captured. Re-mark FR3.1 as partial if the gap stays. | New |
| R-03 | Minor | tests/independent/browser/pilots-duty.spec.ts > IQA-02-08 (commit f46ab04) | The test now cancels every other queued or retry_wait email in the `worker_1` schema before delivering. This goes beyond FR1.1, which only asks for a bounded loop. It also makes the `ahead` count in the failure message nearly always 0, so FR1.3's diagnostic is mostly moot. Cancelling other tests' mail inside a test also hides ordering problems between tests. The loop test in `deliver-until.test.ts` covers the loop alone, and FR1.4 is not shown against the real flow. | Keep the cancel step if wanted, but add a line to the summary saying FR1.1 is met by the loop plus a pre-cancel. Also check that no parallel worker shares `worker_1`. | New |
| R-04 | Minor | app/teacher/schedule/page.tsx > paginateSchedule and the "Design notes" in code-summary.md | Paging is applied after `schedule_get` returns all of the roughly 2,800 entries, so the server still reads and serialises the full list on each request. No test covers the page wiring: only `paging.ts` and `SchedulePager` are tested, not `page.tsx` reading `params.page`. The back link from an entry returns to page 1, which is a usability regression. FR4.1's 30 s criterion is shown only by the QA run (468 of 468), not by a regression test. | Say in the summary that the full list is still read per request. Add a test for `page.tsx`, or cite the browser spec that covers it. Consider carrying the page number on the back link. | New |
| R-05 | Minor | aidlc/spaces/default/intents/261209-qa-retest-findings/construction/code-generation/code-summary.md > Checks run | The summary says the QA stack moved to `ce966c7`, but the config now holds that SHA only because of commit f46ab04. It says 468 of 468 passed, and also that 4 Chromium tests fail on a freshly seeded stack. Both statements are true but are not tied to one run. The qa:browser result is not cited as a file. | State which commit the 468 run used and cite the evidence file. Note the 4 fresh-stack failures as a known follow-up. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Source read of `git show ce966c7 f46ab04` | Done | `deliver-until.ts` is sound: bounded by passes and by time, stops on a non-zero code, and does not change `timed-run.ts` (NFR1 holds). The `retire-queued-mail.ts` schema names come from a fixed list, and the status `cancelled` and column `finished_at` match migration 20261050. `cli.ts` `reset` calls `assertRunningStack` and `qaEnvironment`, which asserts the QA environment, so FR2.2 holds. The `paging.ts` input handling is safe. |
| `npm run verify:local`, tests, `qa:browser` | Not re-run by this review | I took the summary's figures (867 passed, 468 of 468) as claims. Please confirm them against the recorded evidence. |
| package.json check | Pass | `qa:reset` exists, and the `qa:test` glob picks up the two new `scripts/qa` tests. The vitest include for `tests/integration` was not confirmed. |

### Summary

The code is sound and fits the requirements: FR1, FR2 and FR4 are implemented without touching delivery behaviour, and the paging helpers are well tested. Two Major gaps remain, both in the evidence rather than the code. The queue-retirement regression never touches a real database. The plan and measurement record do not show the owner's FR3 decision and have no Firefox figures. The verdict is READY because there are no Critical findings and no more than two Major ones. Please address both before the owner is asked to merge.
