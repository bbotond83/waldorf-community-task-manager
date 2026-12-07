# Independent Waldorf application QA report

**7 December 2026 · Expanded local campaign · Acceptance withheld**

Executed independent business and environment checks on PR 36 main commit `64fc6859fa971f9377a4c871982b53f7c173dd6c`, tree `04784062f2a5ce57f1c0e9a90a5037da52aaf91d`. The [execution matrix](coverage-results.md) gives the result and open variants for every one of the 49 capability groups. The [sanitized run index](run-results.json) binds individual test outcomes to the frozen build and actual harness versions. The [approved plan](../trace/full-application-test-plan.md) and [authority inventory](../trace/traceability-matrix-system.md) remain the sources for expected behavior.

| Run                                                               | Total | Passed | Failed | Skipped |
| ----------------------------------------------------------------- | ----: | -----: | -----: | ------: |
| Initial full Chromium run, prior to supplemental integrity checks |    58 |     50 |      8 |       0 |
| Chromium concurrency and focus diagnostic                         |     4 |      3 |      1 |       0 |
| Five journeys on Chromium, Firefox and mobile Chrome              |    15 |     15 |      0 |       0 |
| Final Chromium suite, includes two environment checks             |    61 |     54 |      7 |       0 |
| Targeted checks after a test-only callback rename                 |     3 |      3 |      0 |       0 |
| Separate cross-browser environment smoke                          |     6 |      6 |      0 |       0 |

The rows include repeat executions. The QA command guard separately passed 16 tests.

The matrix contains actual business evidence for 46 groups. One group holds preparation evidence and two require separately approved inputs or targets. Each business row also lists unfinished variants. Comparing the previous pin `42a805a368bd` with PR 36 found one changed file, `tests/database/removal-lock-order.test.ts`.

## Product findings for the Claude developer agent

The six findings below reproduce on the frozen build. Each row points to the exact operator actions, expected rule and prior independent evidence in the [pilot finding register](../pilot-campaign-2026-12-07/test-report.md#findings-for-the-claude-developer-agent). The expanded Chromium run confirms them again.

| Finding  | Severity | Independent reproduction                                                                                                                                           |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| QA-36-01 | P1       | The task detail still offers sign-up for a started or closed duty. The server refuses and stores no place. `IQA-02-03`.                                            |
| QA-36-02 | P1       | The optional cancellation reason is required in the parent form. Submitting the blank form stores no request. `IQA-02-06`.                                         |
| QA-36-03 | P1       | The approver can decide a cancellation without seeing the reason already stored by the parent. `IQA-02-06`.                                                        |
| QA-36-04 | P1       | The 47-hour submission and 49-hour control have the same appearance. The approved urgent label is missing. `IQA-02-07`.                                            |
| QA-36-05 | P1       | Successful sign-up produces an app notice without an outbox row. A rejection email reaches the same fictitious recipient using the same timed runner. `IQA-02-08`. |
| QA-36-06 | P1       | Final deletion and anonymisation persist and the candidate disappears. The visible result identifying which action happened is absent. `IQA-03-03`, `IQA-03-04`.   |

The initial keyboard check assumed the same focus entry point on each role page. It was revised to follow the page heading and skip-link behavior in the foreground. The diagnostic remains archived. The expanded campaign added no confirmed product defect beyond the six reproduced findings.

The approval queue contained the pending request. It produced zero proactive in-app or outbox records. The owner has confirmed the urgent label, and proactive notification as a separate outcome remains a product decision. See C-06 in the [claim review](../oracle-gaps.md).

## Observed changes in coverage

- **Identity and permissions.** Password recovery sends one real local link and lets the user use it once. Account password and email changes persist. An open coordinator edit loses permission at the next request while an independent grant continues. Two active parents must consent before the child's name appears on the tested community projection.
- **Duties and calendars.** Covered invalid capacity, stale edits, the previous deterministic last-place collision, planning, publication, break-week policy, weekend pick, cancellation fallback, daily animal-care claim and release, recurrence completion and undo, and scoped information editing. For ordinary swaps, checked agreement, outsider denial, reversal, and a delayed answer after withdrawal or admin reassignment. The linked-pick race requires additional work.
- **Events, tasks and books.** Covered attendance-note visibility, organiser removal, cancellation with existing attendance and food, seasonal template copy, checklist capacity and completion, family-owned to-do lifecycle, a replayed pull into an event and one live loan after two separate borrowing requests. The book return produces a notice for its watcher. The additional lock tests report whether both application requests were observed waiting.
- **Delivery.** A synthetic failure confined to the frozen scheduled runner produced three failed attempts for the selected notice. The browser's admin retry action restarted delivery, and the real local mail catcher received one message. Daily and Friday runs completed, replaying the daily check left one reminder, and the rota time diagnostic matched both Budapest clock changes. The failure test seeded the outbox entry because QA-36-05 concerns the separate producer. It exercised the delivery system independently of the missing producer.
- **Lifecycle and migration.** Removing a fictitious family redacted stored event participation, private note and food text, removed the organiser mark and book owner, and released and flagged the open to-do. Domain removal audit rows were present. The workbook fixture covered all three supported tabs, two families, two to-dos including one done, and a valid book. It reported the missing author on book row 4, kept the valid links, and replayed the accepted rows without creating duplicates.

## Representative local timings

The QA runtime already had fictitious test data. This fixture added 20 families and a 44-week draft year. The sample measures browser navigation to DOM content loaded and a visible main region on Darwin arm64. Each list has a first observed sample and five subsequent samples. The 2-second warm-list threshold comes from the approved workload context.

| Page                     | First observed | Warm range | Warm median |
| ------------------------ | -------------: | ---------: | ----------: |
| `/admin/nyilvantartasok` |         431 ms | 416–425 ms |      420 ms |
| `/szulo/esemenyek`       |          80 ms |   54–66 ms |       63 ms |
| `/szulo/konyvtar`        |          48 ms |   45–48 ms |       47 ms |

The run did not measure cold infrastructure initialization, the full large-library workload, or sustained read or mutation load.

## Review of developer documentation

- The [developer build summary](../../construction/build-and-test/build-and-test-summary.md) records developer suites and checkpoint results. The expanded QA run independently agrees on the exercised stale-preview guard, family removal, scope revocation, capacity and idempotent writes. The green checkpoint did not establish the six user-facing behaviors above.
- The [removal results implementation summary](../../construction/u3-removal-results/code-generation/code-summary.md) describes the list preview and protection against acting on a stale proposed outcome. The stale-preview test passed independently. The normal success path after committing deletion or anonymisation still lacked its required visible result under the owner's separate rule.
- The [Auth and loader implementation summary](../../construction/u2-load-and-sign-in/code-generation/code-summary.md) reports developer coverage for an Auth service refusal, pending erasure and retry. Independent QA confirmed actual removal, restore and erasure success against local Auth. A fault at the running application's Auth boundary still has no exercised independent path.
- The [developer concurrency and clock summary](../../construction/u5-missing-tests/code-generation/code-summary.md) reports passing developer tests under a moved clock. This campaign used separately owned fixtures with the actual application clock and a diagnostic for weekly rota calculations. The developer runs remain attributed to their own suite.

Original browser reports for the initial test-oracle corrections remain archived. The final lint check found a fixture callback named `use` which it interpreted as a React hook. Renaming that test-only callback to `provide` left its implementation unchanged. The three targeted cases and environment smoke ran again afterward with the new harness digest.

## Open verification and release position

The tested release is **not ready for an independent acceptance recommendation**. The six confirmed defects and the unexecuted planned variants remain open. The matrix lists each outstanding check, including the 48-hour and 30-day equality boundaries, Auth pending erasure with retry, invitation-specific SMTP failure, coverage of every status and legacy route and the linked-pick overlap matrix. An owner-approved anonymised real-layout workbook, actual Safari devices and hosted services need their own targets and evidence.

The campaign ran on the dedicated loopback Supabase and app, application schema `worker_1`, local mail catcher and fictitious data. Raw Playwright reports, assertions, screenshots and bindings stay in the ignored local runtime. The harness binds each run before and after execution. Fixture-introduction and test-oracle corrections remain in the archived diagnostic runs. Product code, migrations and developer resources were untouched. Fixes are for the Claude developer agent.
