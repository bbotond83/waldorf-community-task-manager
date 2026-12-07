# Waldorf independent QA handoff for Claude

**7 December 2026 · Main after PR 36 · Release QA fails**

The application was tested from the frozen `64fc6859fa971f9377a4c871982b53f7c173dd6c` commit, tree `04784062f2a5ce57f1c0e9a90a5037da52aaf91d`. The current remote `main`, local `main` and QA pin agreed at the start. PR 36 changed only `tests/database/removal-lock-order.test.ts` from the preceding pin. Product code, migrations and developer resources were left untouched.

| Run                    | Passed | Failed | Timed out | Skipped |
| ---------------------- | -----: | -----: | --------: | ------: |
| chromium-full          |    111 |      9 |         1 |       0 |
| three-engine           |    111 |      0 |         0 |       0 |
| targeted-final         |     18 |      0 |         1 |       0 |
| filtered-accessibility |      1 |      0 |         0 |       0 |
| environment            |      6 |      0 |         0 |       0 |

Route patterns are counted once per browser regardless of reruns.

`qa-chromium` 113/113, `qa-firefox` 113/113, `qa-mobile-chrome` 113/113.

The server-side role matrix made 984 denied-route requests. 984 returned the expected denial or sign-in marker without the protected shell.

The [case ledger](case-results.md) lists each execution and links to the executable tests. The [business coverage matrix](coverage.md) follows all 49 capability groups and records the remaining variations. The [sanitized evidence index](verified-results.json) binds individual test outcomes, route observations and measurements to the source, harness digest and report hashes. Private Playwright reports and screenshots stay in the local ignored QA runtime.

The full Chromium run recorded eight product-failure executions across seven defects. It also recorded a false-negative locator on the typed book-owner check and a timeout from the automated accessibility scanner. The book check passed after correcting the selector to match the rendered ownership label. The scanner limitation is recorded below. The unfiltered schedule's browser navigation and timing checks passed.

## Defect queue

Severity reflects the observed effect and the acting role. The current build is the required reproduction target. For retest, pin the eventual fix build separately and keep the original failing evidence.

### QA-36-01 · Sign-up is offered after a duty started or closed · P1

**Setup and steps.** As an eligible parent, open a duty after its start. Repeat with a future duty after an administrator closes it. Attempt the offered sign-up. The same test includes a stale edit and two legitimate refusal controls.

**Expected.** The detail should no longer offer enrolment once the duty cannot accept it. **Observed.** Both details still offer the button. The server refuses the action and inserts zero places. The effect is a misleading action and avoidable failure for the parent. Browser case `IQA-02-03`. [Duty detail case](../../../../../../../tests/independent/browser/pilots-duty.spec.ts)

### QA-36-02 · Blank cancellation reason cannot be submitted · P1

**Setup and steps.** Give an eligible parent a future assignment. Open cancellation, leave the reason blank and submit.

**Expected.** The request is accepted with an empty reason and retains the held place pending a decision. **Observed.** The form makes the field required. It sends no POST, creates no request and leaves the parent without an accessible cancellation entry. Browser case `IQA-02-06 optional reason`. [Original rule and evidence](../pilot-campaign-2026-12-07/test-report.md#findings-for-the-claude-developer-agent)

### QA-36-03 · Authorised approver does not see the submitted reason · P1

**Setup and steps.** Provide a distinctive invented reason on an assigned parent's future cancellation. Open the corresponding approval detail as a super admin. Open it separately as a teacher and an unrelated family.

**Expected.** The deciding administrator sees the stored reason. The other roles receive no reason. **Observed.** The reason persists on the request, and the authorised admin can decide it, but the reason is missing from the detail. The other roles did not see it. Browser case `IQA-02-06 submitted reason`. [Original rule and evidence](../pilot-campaign-2026-12-07/test-report.md#findings-for-the-claude-developer-agent)

### QA-36-04 · Near-start cancellation lacks the approved urgent label · P1

**Setup and steps.** Submit otherwise identical eligible cancellation requests for duties starting in 47 hours and 49 hours. Compare their approval details as the authorised approver.

**Expected.** The 47-hour submission is marked urgent under the owner's confirmed 48-hour rule. The 49-hour control is ordinary. **Observed.** Neither detail shows the urgent cue. Browser case `IQA-02-07`. Exact equality with the running server's clock was outside the tested fixture. [Original rule and evidence](../pilot-campaign-2026-12-07/test-report.md#findings-for-the-claude-developer-agent)

### QA-36-05 · A successful sign-up has no confirmation delivery row · P1

**Setup and steps.** Sign up for a free duty as an eligible parent, then submit and reject a separate cancellation for that duty. Run the normal delivery pass against the mail catcher.

**Expected.** Sign-up confirmation creates one in-app notice and its email delivery for the eligible recipient. **Observed.** Sign-up creates its in-app notice without an outbox row. The same runner delivers the cancellation rejection for the same recipient. The targeted failure and recovery cases confirm the worker and the invitation form can later send real local mail. Browser case `IQA-02-08`. [Original rule and evidence](../pilot-campaign-2026-12-07/test-report.md#findings-for-the-claude-developer-agent)

### QA-36-06 · Finalisation succeeds without an explicit visible result · P1

**Setup and steps.** Archive two fictitious families and make them eligible. Use a past assignment to force anonymisation for one. Choose the visible action for each family and confirm.

**Expected.** The operator sees whether the record was deleted or anonymised. A repeat can be distinguished from a first success. **Observed.** Both results persist with the correct data effects and the candidates disappear. The result message identifying the action is absent from the returned view. Later loading controls show the same names are blocked. Browser cases `IQA-03-03` and `IQA-03-04`. [Original rule and evidence](../pilot-campaign-2026-12-07/test-report.md#findings-for-the-claude-developer-agent)

### QA-36-07 · Family restore still commits after the 30-day window · P1

**Setup and steps.** As a super admin, remove two separate invented families through the normal application workflow. Set only their own archival timestamps in the dedicated test database to 719 and 721 hours before the run. Open the archived records and submit the normal signed-in `family_restore` application command against the current versions.

**Expected.** The 719-hour family may be reopened and the 721-hour family stays archived. The latter is eligible for the subsequent lifecycle path instead. The owner selected option A in Q7, formalised as BR207.1.

**Observed.** Both commands reported success, cleared the archive status and returned the families to active. The archive detail offered the restore action even for the 721-hour record. The authenticated operation confirmed the issue independently of the visible control. The effect is a restoration past the retention policy. The test did not observe an account signing in or an erased identity reappearing.

**Developer retest.** Re-run the before and after cases along with normal restore, deletion and anonymisation. The archived status must remain unchanged after a post-window attempt, and the archive detail and application command must agree. Release acceptance also needs a verified equality check. [Owner decision Q7](../../../261108-ovis-tabla-workflow/construction/u14-removal-and-anonymisation/functional-design/functional-design-questions.md)

## Independent observations relevant to the fixes

- **Session and address rules.** A fifth wrong password triggers the application's lock. Correct credentials also fail during the window. Ageing only both fixture-specific counters beyond 15 minutes releases sign-in. The application stores one counter in `worker_1`, while the dedicated Supabase password hook stores its own count in that QA database's `public` schema. The suite also checked one-use and expired recovery links, deactivation/reactivation, a valid refresh, refusal to refresh a 31-day-idle session, cancellation of an email change, an address collision and the old-address notice.
- **Auth erasure.** Three normal browser actions exercised standalone parent removal, family anonymisation and family deletion. A temporary trigger refused deleting only the generated fictitious Auth user for each case. The product committed the application change, retained a pending Auth erasure and denied continued access. Removing the trigger allowed the administrator's normal retry button to delete the Auth user and clear the pending item. No traffic used a developer or hosted service.
- **Invitation SMTP.** The frozen parent-invite operation used the real signed-in QA admin and database session. A recipient-specific transport substitute denied a single send. The invitation persisted, the same key created no duplicate or extra send, and a fresh resend through the live admin UI produced one real local mail and one Auth identity on acceptance. A second test paused only the validated QA mail-catcher container, observed the live form's actionable retryable error and pending invitation, and restored the container in a finally block. The ordinary form then sent one message on a fresh retry.
- **State and races.** Both operations were observed waiting on the same fictitious row before release in the ordered browser cases. This covered both orders of the first weekend pick against swap acceptance, reassignment and cancellation for indoor cleaning and front garden, both orders for one book with two borrowers, both orders of two authorised checklist helpers attempting completion, and the earlier deterministic event and last-place cases. Book watchers got one logical notice after return. Waiting overrides are inside the dedicated QA database.
- **Deadline audit.** An early test expected event signup to be refused after the published deadline. The independently reviewed rule BR108.4 explicitly keeps that date informational while the event is open, and the later checklist rule retains that policy. The final test confirms a late sign-up is accepted while the event remains open. Actual event cancellation still blocks new sign-ups with the approved exception for withdrawing an existing one. [Event rules](../../../261108-ovis-tabla-workflow/construction/u10-events-and-signups/functional-design/rules.md)
- **Local delivery and migration.** The normal daily and Friday runners executed all 13 registered checks. The workbook loader was exercised with invented family, to-do, book and group-owner mapping data, prior interrupted and invalid cases, and replay checks. Reports use row positions and counts and exclude raw cell values.
- **Developer evidence review.** The developer's previous green build and test summary supports its own fixtures. Independent QA reproduced the six pilot discrepancies and checked the newer claims about Auth retry, deterministic concurrency, stale updates and controlled calendar boundaries. Green developer results do not resolve any issue in this handoff. [Developer summary](../../construction/build-and-test/build-and-test-summary.md)

## Pre-handoff notification checks

All three supplementary cases passed. The timed checks ran with explicit dates in rolled-back transactions on the same isolated database and source pin. No pending notification or email from simulated time was retained. The event and to-do links each opened the expected screen in a real parent session.

| Case           | Expected and observed                                                                                                                                                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HANDOFF-NOT-01 | The community-event lead reminder opened at midnight Budapest time on 28 March 2027, exactly `2027-03-27T23:00:00Z`. One second earlier produced zero. Both expected parents had a queued email, no recipient was duplicated, and an event with no lead time produced zero. |
| HANDOFF-NOT-02 | The checklist window opened at `2027-10-27T22:00:00Z` and closed at `2027-10-31T23:00:00Z`. The appointed organiser received the alert, the ordinary parent did not, the same deadline did not produce a repeat, and moving the deadline allowed one new alert.             |
| HANDOFF-NOT-03 | The to-do check respected the same October window. Only the claimant received the notice and email queue entry. The unclaimed and expired controls received none. Moving the deadline enabled one additional reminder and the parent deep link opened the expected to-do.   |

QA-36-05 remains open for duty sign-up confirmation. These checks cover separate notification producers. [Sanitized results and run binding](verified-results.json)

## Performance and accessibility

The instrumented narrow-browser run measured 33 lists. It recorded one first navigation and three warm navigations per list from browser request to its visible heading. Warm medians ranged from 37 to 888 ms against a two-second target. The QA database contained 278 active fictitious families at measurement time, including earlier fixtures. These timings describe the current local QA dataset.

| List                      | First navigation | Warm median | Horizontal overflow |
| ------------------------- | ---------------: | ----------: | ------------------: |
| `/admin/adatvedelem`      |            62 ms |       63 ms |                0 px |
| `/admin/archivum`         |           110 ms |      105 ms |                0 px |
| `/admin/beosztas`         |            59 ms |       56 ms |                0 px |
| `/admin/cserek`           |            38 ms |       41 ms |                0 px |
| `/admin/emlekeztetok`     |            35 ms |       37 ms |                0 px |
| `/admin/esemenyek`        |            44 ms |       42 ms |                0 px |
| `/admin/feladatok`        |           205 ms |      207 ms |                0 px |
| `/admin/jovahagyasok`     |            39 ms |       40 ms |                0 px |
| `/admin/konyvtar`         |            38 ms |       42 ms |                0 px |
| `/admin/munkacsoportok`   |            39 ms |       37 ms |                0 px |
| `/admin/nyilvantartasok`  |           729 ms |      726 ms |                0 px |
| `/admin/sablonok`         |            42 ms |       42 ms |                0 px |
| `/admin/tanev`            |           102 ms |      107 ms |                0 px |
| `/admin/teendok`          |            40 ms |       41 ms |                0 px |
| `/szulo/allatok`          |            98 ms |       93 ms |                0 px |
| `/szulo/beosztas`         |            51 ms |       53 ms |                0 px |
| `/szulo/cserek`           |            62 ms |       59 ms |                0 px |
| `/szulo/ertesitesek`      |            93 ms |       82 ms |                0 px |
| `/szulo/esemenyek`        |            65 ms |       66 ms |                0 px |
| `/szulo/feladataim`       |            91 ms |       80 ms |                0 px |
| `/szulo/feladatok`        |            70 ms |       70 ms |                0 px |
| `/szulo/konyvtar`         |            54 ms |       56 ms |                0 px |
| `/szulo/munkacsoportok`   |            47 ms |       46 ms |                0 px |
| `/szulo/szulok`           |            95 ms |       95 ms |                0 px |
| `/szulo/teendok`          |            60 ms |       64 ms |                0 px |
| `/teacher/allatok`        |            74 ms |       70 ms |                0 px |
| `/teacher/beosztas`       |            58 ms |       38 ms |                0 px |
| `/teacher/esemenyek`      |            39 ms |       40 ms |                0 px |
| `/teacher/konyvtar`       |            36 ms |       37 ms |                0 px |
| `/teacher/munkacsoportok` |            37 ms |       37 ms |                0 px |
| `/teacher/schedule`       |          1406 ms |      888 ms |                0 px |
| `/teacher/szulok`         |            59 ms |       53 ms |                0 px |
| `/teacher/teendok`        |            40 ms |       39 ms |                0 px |

Automated serious and critical accessibility checks produced observations for 16 pages. Each rule and occurrence count is in the evidence index.

## Remaining acceptance evidence

- The owner-approved anonymised real-layout workbook was not supplied for this run. The workbook fixtures exercised the supported structure with fictional data.
- Real Safari and hosted Auth, mail, persistence and scheduler remain outside the approved local environment.
- Remaining local coverage includes literal equality at the live invitation, cancellation, session and retention clock boundaries, every production notification time window, and end-to-end cold startup and sustained workload. The business matrix records the open subcases and their observed controls.
- The unfiltered teacher schedule exceeded the automated accessibility scanner's 30-second budget twice on the accumulated QA data. The result remains open for that view. The separately filtered check provides its own evidence. The owner confirmed the urgency label. Whether a pending cancellation must generate a separate proactive reminder remains a business question, with zero observed notifications in that case. No defect verdict was assigned to that channel.

Run the failing cases on the fix build before acceptance. The independent result for this frozen build remains **FAIL**.
