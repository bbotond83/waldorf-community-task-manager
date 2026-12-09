# Code Summary: QA retest findings (bugfix)

**Collaborator:** aidlc-developer-agent

## What changed

- **IQA-02-08 (mail test):** test-side and QA-stack-side only; no change to delivery order, pass limit or batch size.
  - `scripts/qa/deliver-until.ts`: runs delivery passes until the test's own emails are sent (max 5 passes / 20 s).
  - `scripts/qa/retire-queued-mail.ts`: marks waiting mail `cancelled` (kept as a record, not deleted). Used by `qa:prepare` and the new `npm run qa:reset`.
  - `tests/independent/browser/pilots-duty.spec.ts`: the test cancels leftover queued mail from earlier tests in the same run, then uses the helper.
- **COMP-A11Y (unfiltered `/teacher/schedule`):** a real product defect. About 120,000 DOM elements and a 15 MB page (table and card list both rendered, no limit). Now 50 entries per page (`app/teacher/_lib/paging.ts`, `SchedulePager.tsx`, `page.tsx`, `.teacher-pagination` CSS). No migration. Measurement in `schedule-measurement.md`.

## Design notes and limits

- The plan put the delivery helper in `tests/independent/support/`; it lives in `scripts/qa/` so the coverage floor and `qa:test` count it.
- The table and the card list still both render (hidden by CSS), now 50 each. The back link from a schedule entry returns to page 1.
- The queue-retirement test uses a fake client; the live QA stack run is the only real-database proof.
- `tests/coverage/production-inventory.test.ts` expected count 431 to 435 (new production files).

## Checks run

- `npm run verify:local`: green (867 browser tests passed, 114 skipped; privacy scan and evidence valid).
- QA stack moved to commit `ce966c7` (`verification/independent/config.json`), rebuilt; `npm run qa:browser`: 468 of 468 passed in Chromium, Firefox and mobile Chrome.
- On a freshly seeded QA stack, 4 Chromium tests (COMP-NFR x3, COMP-ROUTE admin) fail because they need at least 20 active families, which only accumulate over earlier runs. Not caused by this change; not fixed here.

## Reviewer follow-ups (recorded, no code change)

- **Owner decision (FR3.2):** after the measurement stop, the owner chose "Page the list" (answer recorded in the Code Generation questions and the AI-DLC audit log).
- **Measurement gap (FR3.1):** Firefox figures were not captured; the 5-minute limit closed the page (see `schedule-measurement.md`). Chromium and mobile Chrome numbers are there; the Firefox result is the passing scan after the fix.
- **Real-database proof of the queue retirement (FR2.4):** the unit test uses a fake client. The real proof is the live QA stack: on the backlogged stack the mail test failed, `qa:reset` retired the backlog, and the test then passed in all three browsers; later `qa:prepare` runs print the retired counts. Sent and failed rows are left alone by the `where status in ('queued','retry_wait')` clause.
- **Mail test scope:** the test also cancels other queued mail in `worker_1` before delivering (commit `f46ab04`), because earlier tests in the same run left 283 to 927 emails ahead and five passes were not enough. This goes beyond FR1.1; the "older emails ahead" count in the failure message is therefore normally 0.
- **Paging limits:** paging happens after `schedule_get` returns the full list, so the server still reads every entry per request (no migration, by the owner's choice); `page.tsx` has no test of its own, only the paging helpers and pager component.
- **468 of 468:** run on the QA stack rebuilt at commit `ce966c7` (spec at `f46ab04`), log at `.qa/full-retest3.log` (ignored, local).
