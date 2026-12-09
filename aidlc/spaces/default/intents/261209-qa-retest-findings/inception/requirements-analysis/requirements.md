# Requirements: QA retest findings (2026-12-09)

Depth: Minimal. Scope: bugfix. Sources: [desc] Initial description (the two open findings of `aidlc/spaces/default/intents/261207-qa-defect-fixes/qa-setup/independent-retest-2026-12-09.md`); [Q1]–[Q4] and the follow-up to [Q2] in `requirements-analysis-questions.md`; the code knowledge base at `aidlc/spaces/default/codekb/waldorf-community-task-manager/` (full rescan, 2026-12-09).

## Intent analysis

The owner wants the independent QA retest to pass cleanly. 462 of 468 cases passed; the six failures are two findings, each seen in three browsers:

- **IQA-02-08 (mail).** One timed-run delivery pass sends at most 50 emails, oldest first (`scripts/timed-run.ts` `PASS_LIMIT`; `notice_email_claim` orders by `next_attempt_at, id`). The long-lived QA stack held about 6,600 older queued emails ahead of the two new ones, and nothing ever cleans that queue. Delivery itself works: a targeted run passed 3/3 once the two rows were first in line. The owner decided this is a test and QA-stack problem, not a delivery problem [Q1].
- **COMP-A11Y unfiltered `/teacher/schedule`.** The accessibility scan exceeded the 30 s test timeout. `schedule_get` has no limit for an open date range and the page renders every entry twice (table and cards), so the cause may be page size, but no row count was measured. The owner wants the numbers first and then decides [Q2].

## Functional requirements

**FR1 — The mail test no longer depends on the state of the queue.**
- FR1.1 IQA-02-08 runs delivery passes until its own two emails (sign-up confirmed, cancellation decided) are `sent`, bounded to at most 5 passes (250 emails) and to 20 s in total for the whole loop (not per pass) out of the test's 30 s budget, whichever comes first. The two figures are an analyst choice, not taken from the retest report: they are a safety limit, not the way the test is expected to pass. On a stack that FR2 has emptied, one pass is enough; the loop only absorbs a small backlog left by tests that ran earlier in the same run.
- FR1.2 The test keeps every existing content check (two messages, no reason text, the app address) and the exit-code check.
- FR1.3 When the bound is reached before both emails are sent, the test fails with a message that names how many older emails in `queued` or `retry_wait` are still ahead of its two.
- FR1.4 Regression: a test shows that a small backlog of older queued emails ahead of the two new ones no longer fails the case.

**FR2 — The QA stack starts every run with an empty email queue.**
- FR2.1 When the QA stack is started or reset, every row of `email_deliveries` with status `queued` or `retry_wait` in its own schemas (`public`, `worker_1`–`worker_4`) is retired before the browser suite runs. "Retired" means the row no longer has either status and is never claimed again; whether the row is marked `cancelled` or deleted is decided in Code Generation.
- FR2.2 The retiring touches the isolated QA database only; it never runs against the owner's development data (project rule: database tests run on separate worker copies).
- FR2.3 Retired emails are never sent: no address is looked up and nothing reaches the mail catcher.
- FR2.4 Regression, with an observable pass condition: after the QA reset, no `email_deliveries` row in the five QA schemas has status `queued` or `retry_wait`, and every row with another status and every row of every other table is unchanged. The test seeds rows in `queued`, `retry_wait`, `sent` and `failed` to show both halves.

**FR3 — Measure the unfiltered teacher schedule before changing it.**
- FR3.1 Read-only, on the QA stack: record the number of entries `schedule_get` returns for the unfiltered request, the number of DOM nodes of `/teacher/schedule`, and the time of the accessibility scan, in each of the three browsers.
- FR3.2 Report the numbers with a recommendation (window, paging, or test-only) and stop. No change to the page, to `schedule_get` or to the teacher tests happens before the owner picks [follow-up to Q2].
- FR3.3 The measurement writes nothing to the database and uses no real data.

**FR4 — The unfiltered teacher schedule scan passes (the fix the owner picks after FR3).**
- FR4.1 Whichever option the owner picks, a regression test proves it, in Chromium, Firefox and mobile Chrome, with no serious or critical findings. The pass criterion per option: for a window or paging, the accessibility scan of the unfiltered `/teacher/schedule` completes within the existing 30 s per-test budget; for the test-only option, the owner names the new budget or the bounded view at the FR3 decision point and that is the criterion. The regression seeds its own known number of schedule entries, at or above the figure FR3 measured, so it does not depend on what earlier runs left behind.
- FR4.2 If the page or `schedule_get` changes, the matching existing tests change in the same pull request (the unfiltered-page expectations of `task:1:1`, "Közös pakolás" and "Sütés", and the table-plus-cards assertions of `teacher-style.spec.ts`), and every teacher-facing behaviour they covered stays covered [Q3].
- FR4.3 If the page or `schedule_get` changes, a teacher can still reach every task, through the date filter or through paging.
- FR4.4 Any new teacher-facing text is Hungarian; test ids, class hooks and the colour-token format in `app/globals.css` stay unless the matching tests change in the same pull request.
- FR4.5 A change to `schedule_get` is a new forward-only migration after M085; an applied migration is never edited.

**FR5 — Proof before asking for merge.**
- FR5.1 The `verify:local` checks pass (with the local settings loaded as the project's rules describe).
- FR5.2 Each finding has its own regression test (FR1.4, FR2.4, FR4.1).
- FR5.3 The independent retest suite (`npm run qa:browser`, which uses `playwright.independent.config.ts`) runs against a fresh QA stack, and its result for IQA-02-08 and the unfiltered COMP-A11Y case is reported before the owner is asked to merge. The full result (passed, failed, skipped, per browser) is reported as it is, in the final report to the owner and in the Build and Test record of this intent [Q4].

## Non-functional requirements

- **NFR1 — No change to real delivery.** The claim order (`order by next_attempt_at, id`), `PASS_LIMIT` and the batch size of `scripts/timed-run.ts` do not change [Q1]; `scripts/timed-run.test.ts` and the notices database tests stay green.
- **NFR2 — Quality gates.** Strict type checking, ESLint, Prettier, Stylelint, the 80/80/80 coverage floor, the privacy scan (every phone number or e-mail address used in a test is in `scripts/verification/privacy-allowlist.json`) and the dependency pins all stay green.
- **NFR3 — Accessibility.** The unfiltered `/teacher/schedule` shows no serious or critical automated accessibility finding after the fix, and the single-week control view keeps passing.
- **NFR4 — Privacy.** No real person's name or contact details, and no real workbook, appear in the code, the tests or the workflow record.
- **NFR5 — Test isolation.** New or changed tests do not depend on today's date or on data left by earlier runs; new test files are listed by hand in their `test:*` scripts and the listed files exist.

## Constraints

- Hungarian user-facing copy and English technical identifiers; CSS classes kebab-case with the `teacher-` prefix.
- Business rules stay in the database as named functions; application roles read only.
- The whole piece of work lands as one short-lived branch and one squash-merged pull request through the required `Validate` check.
- Database tests run on separate worker copies; leftover app servers are stopped before a full `verify:local`.
- The independent retest suite needs the QA stack on the owner's computer.

## Assumptions

- The QA stack's own email queue is disposable, because it holds only fictitious test data and test mail (basis: the retest report and `scripts/qa/cli.ts`).
- "Retiring" an email in FR2 can be done without a new database function, through the QA tooling acting on the isolated QA database only. If it turns out to need one, that is raised at Code Generation, not decided silently.
- The 30 s per-test timeout stays as the budget of the independent suite; it changes only if the owner picks the test-only option after FR3, and then the new budget is the owner's (see FR4.1).
- The row counts behind both findings are not yet measured; the figures of about 6,600 queued emails come from the retest report, and the schedule size is an inference.

## Out of scope

- Any change to delivery order, `PASS_LIMIT`, batch size or retry timing (option D of Q1 was not chosen).
- Deployment, hosting and the later real-data load.
- Real Safari, hosted integrations and live e-mail delivery (outside the retest's own reach).
- New screens or visual redesign of the teacher schedule beyond what the owner's FR3 decision needs.

## Open questions

- Which fix for the unfiltered schedule (31-day window, paging, or test-only)? Decided by the owner after the FR3 numbers.
- How the QA reset retires old emails (mark them cancelled or delete them), and where in `scripts/qa/cli.ts` the step belongs? Decided in Code Generation, within FR2.
