## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-06T07:30:00Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | tests/database/animal-care-clock-change.test.ts > "BR6.3 the empty-slot reminders and the day-before alert ..." (check run at "12:00" on days -3 to +1) | The BR6.3 test runs the empty-slot check only at noon. At noon the Hungarian day and the UTC day are the same, so a check that took its day from UTC instead of Hungarian time would still pass. The test also never asserts which days the reminder lists (D+1 to D+3) or that the alert covers D+1, which is the core of BR6.3; it checks only the recipient list, the once-key and the created count. The summary confirms the message text is deliberately not asserted. The checklist file (BR5.3) does probe 23:50 and 00:10, so the two clock-change files are not equally strict. | Add runs just before and just after Hungarian midnight (for example 23:50 and 00:10) for the change-day neighbours. Assert the reminded window from stored data that does not depend on the notice's creation date (for example which slot dates the check selected), or record explicitly why this cannot be asserted. | New |
| R-02 | Minor | tests/database/animal-care-clock-change.test.ts > BR6.2 part (a), `local_cut_off` | Part (a) computes `starts_at - interval '24 hours'` in the test's own SQL and compares it with the previous local day. That checks Postgres interval arithmetic and the slot start, not the give-up function. The real edge (`starts_at - now() <= interval '24 hours'`, migration 20261068 line 550) is exercised only on slots moved to now + 24h 1min and now + 23h 59min (part b), so no real Monday-after-change slot goes through `slot_give_up`. The two parts together still pin the limit sensibly and the design admits the clock cannot be placed. | Say plainly in the test comment and unit-test-instructions that part (a) is a premise check and part (b) is the behavioural proof. No code change needed. | New |
| R-03 | Minor | tests/database/two-at-once-support.ts > `forcedOverlap` / `waitsOnHolder` | The overlap is forced and the order is chosen by the test. The first call's named rows are proved held via `for update nowait`. The second call is proved blocked by the holder's pid, but not that it waits on the named lock. It could be waiting on another lock the holder also holds, such as the family standing lock taken by `platform_idempotency_check`. The ordering guarantee and the outcome assertions are unaffected. | Optionally check `pg_locks` for the waiter's wait target, or note this limit in the helper's header comment. | New |
| R-04 | Minor | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u5-missing-tests/functional-design/rules.md > BR4.3 vs tests/database/weekend-pick-first-races.test.ts (move-ahead branch) | BR4.3 says the new family's parents get one `weekend_pick_reminder` after a reassignment, without a condition. The test asserts the reminder only when the new family is not the weekend's own, and none otherwise. This follows the code: `weekend_pick_owed` gates the reminder in migration 20261059 around lines 346-362. It differs from the rule text. | Reword BR4.3 to say the reminder is sent only when the new family still owes a pick, so the rule and the test agree. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| (none declared) | n/a | n/a |

Checks done by reading the files and `git status` / `git diff`. I did not run any database test, per the brief.

- **Forced overlap.** `forcedOverlap` takes the first call in an open transaction. It asserts the named rows are held (`for update nowait` must fail with 55P03) and that the second call is blocked by the holder's pid. It fails rather than hangs, and rolls back on error. Every case runs in both orders, as separate tests in the checklist file and by the `pick` / `action` loop in the weekend file. The locks named match the design: the event row and task row for the checklist cases, and the weekend's slot duties then slot places, in id order, for the weekend cases.
- **Assertions against BR1.1 to BR4.7.** Exact states and codes match the rules: `conflict/TASK_DONE`, `denied/CHECKLIST_TASK_UNAVAILABLE`, `conflict/TASK_HAS_CLAIMS`, `conflict/EVENT_CLOSED`, `denied/authorization_denied`. BR4.7 is asserted after every weekend case through `pickInvariantProblems` and the at-most-one-pick check.
- **Clock-change dates.** All dates come from `nextClockChange` and `assertClockChange`, with no fixed dates. Moments are built through the database's own Budapest zone rules.
- **BR5.1.** Events end at 00:30 and 23:30 local, so the Hungarian-day versus UTC-day difference is actually probed.
- **BR6.2.** Matches the migration's `interval '24 hours'` and `<=` refusal, and both edges are tested (see the Minor finding).
- **Existing tests.** `git status` and `git diff` show no modified existing test. Only `package.json` and `scripts/db/shuffled-tests.ts` changed among tracked files, and each gains exactly the four new test paths (plus the support file import path being non-test).
- **Fixed test list.** Each new case is "two at once". The other five slots are covered by existing files, which is stated in the test headers and the summary.

### Summary

The two-at-once tests genuinely force the lock overlap and run both orders. The assertions match the rules' exact codes and states, the clock-change dates are built from today, and no existing test was weakened. The one gap worth weighing before approval is BR6.3: its checks run only at noon and never assert the reminded days, so a Hungarian-day versus UTC-day fault would go undetected there.
