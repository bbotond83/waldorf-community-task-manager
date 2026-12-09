# Requirements Analysis Questions

Intent: fix the two open findings of the 2026-12-09 independent QA retest. Depth: Minimal. The code knowledge base (full rescan, 2026-12-09) shows: one delivery pass sends at most 50 emails, oldest first (`notice_email_claim`, `order by next_attempt_at, id`), and the QA stack never cleans its queue; `schedule_get` has no limit for an open date range and `ScheduleCollection` renders every entry twice (table and cards).

## Question 1 — IQA-02-08 (mail test): where should the fix go?

Delivery itself works: the targeted run passed 3/3 once the two new rows were first in line. Oldest-first is the right order for real families, so the question is whether to change the product at all.

A. Test only: IQA-02-08 delivers until its own two emails are sent (bounded), without touching product code.
B. QA stack only: the QA stack start or reset retires old queued emails, so every run starts with an empty queue; the test itself stays as it is.
C. Both A and B: the test stops depending on queue order and the QA stack stops piling up emails.
D. Product change: the delivery pass claims new emails first (new migration, changes real delivery order).
X. Other (please specify)

[Answer]: C. Both A and B (test delivers until its own two emails are sent, bounded; QA stack retires old queued emails). No product change.

## Question 2 — Unfiltered `/teacher/schedule`: what is the right product behaviour?

Today the unfiltered page lists every task of the community with no limit, and the detail page reads the same full list. The accessibility scan of this page timed out (30 s per test) while the one-week view passes.

A. Measure first (read-only: count the schedule rows on the QA stack and time the scan), then decide with the numbers.
B. Cap the unfiltered default to a window (for example from today for 31 days), the same limit the date filter already has; older or later tasks need the date filter.
C. Paging (for example 50 entries per page) on the unfiltered list.
D. Keep the page as it is; only fix the test (a longer timeout for that scan, or scan a bounded view).
X. Other (please specify)

[Answer]: A. Measure first (read-only count of schedule rows on the QA stack and timing of the scan), then decide with the numbers.

## Question 3 — If the page changes: may the existing teacher tests change with it?

The teacher tests open `/teacher/schedule` unfiltered and expect `task:1:1`, "Közös pakolás" and "Sütés" to be visible. The styling tests expect both the table and the card list in the page (one hidden by CSS).

A. Yes: the matching tests change in the same pull request, provided every screen behaviour a teacher relies on stays covered.
B. No: the design must keep those tests green as they are (the seeded tasks stay visible by default, and both lists stay in the page).
X. Other (please specify)

[Answer]: A. Yes: the matching tests change in the same pull request, provided every teacher-facing behaviour stays covered.

## Question 4 — What counts as done?

The retest suite needs the QA stack, which you run on your computer.

A. Both fixed and proven here: the checks of the normal `verify:local` run pass, plus a regression test for each finding; you re-run the independent retest suite afterwards.
B. As A, and I also run the independent retest suite myself against a fresh QA stack before asking you to merge.
X. Other (please specify)

[Answer]: B. As A, and also run the independent retest suite against a fresh QA stack before asking for merge.

## Follow-up to Question 2 — who applies the decision after measuring?

The measurement happens at the start of the build, before any page change.

A. Stop and ask me: report the row count and scan time with a recommendation; the owner picks (window, paging or test-only); then build.
B. Decide by a fixed rule: if the scan of the unfiltered page is over 10 s on realistic data, cap the default to a 31-day window from today; otherwise only fix the test timeout.
X. Other (please specify)

[Answer]: A. Stop and ask me.
