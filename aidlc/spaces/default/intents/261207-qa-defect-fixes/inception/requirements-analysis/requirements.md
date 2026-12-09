# Requirements — QA defect fixes (QA-36-01 to QA-36-07)

## Intent analysis

The independent QA run of 7 December 2026 on `main` at `64fc685` failed release acceptance. It found seven P1 defects (`261201-data-safety-hardening/qa-setup/comprehensive-application-2026-12-07/claude-handoff.md`). The goal is that a parent, approver and operator see what the system will actually do: no offers the database will refuse, no hidden information the approver needs, no silent outcomes, and no restore past the retention window. Success means every defect's original failing QA case passes on a newly pinned fix build, each fix has a regression test, and the existing suite stays green.

Request type: bug fix, brownfield, multi-component (screens, app adapters, database functions). Depth: Minimal. Root causes are in `inception/reverse-engineering/developer-scan.md`.

Sources: `[desc]` the initial request; `[RE]` the code scan; `[QA]` the QA handoff and `oracle-gaps.md`; `[Q1]`–`[Q8]` the owner's answers in `requirements-analysis-questions.md`.

## Functional requirements

### FR1 — Sign-up is only offered when it can succeed (QA-36-01) `[desc]` `[RE]` `[Q3]`

- **FR1.1** The duty detail shall offer an active sign-up button only when the database would accept the sign-up for this parent: the duty has not started, is not closed, its event is not cancelled, it is not rota-managed, the family is eligible, and a place is free.
- **FR1.2** When any condition in FR1.1 fails, the page shall show the sign-up button disabled with a short Hungarian reason next to it. `[Q3]` The reason texts are:
  - event cancelled: "Az eseményt lemondták."
  - duty started: "A feladat már elkezdődött."
  - duty closed by an admin: "A jelentkezés lezárult."
  - rota-managed duty: "Ezt a feladatot beosztás alapján osztjuk ki."
  - family not eligible: "A családod most nem jelentkezhet erre a feladatra."
  When more than one applies, the first in this order is shown. "Event cancelled" is decided from the event's own status and comes first, because cancelling an event also closes its duties; otherwise the parent would only ever see "A jelentkezés lezárult."
- **FR1.3** The sign-up command shall keep refusing these cases on the server (`DUTY_CLOSED`, `DUTY_ROTA_MANAGED`, `DUTY_INELIGIBLE`). A stale page that submits anyway shall get the refusal message and no place shall be created.
- **FR1.4** A full duty keeps its current "full" display. Teachers and signed-out visitors still see no sign-up button.

Acceptance:
- Given an eligible parent and a free duty whose start time has passed, when the parent opens its detail, then the sign-up button is disabled with a reason and no POST can be sent from it.
- Given a future duty that an admin closed, when the parent opens it, then the same disabled state is shown.
- Given a duty of a cancelled event (which is also closed), when the parent opens it, then the reason shown is "Az eseményt lemondták.", not "A jelentkezés lezárult."
- Given a rota-managed duty and a family that is not eligible, when the parent opens each detail, then each shows the disabled button with its own reason text.
- Given a free, open, future duty, when the eligible parent opens it, then the button is active and sign-up succeeds.
- Given a parent with the page open before closure, when they submit after the admin closes the duty, then the server refuses and zero places are inserted.

### FR2 — The cancellation reason is optional (QA-36-02, plus swap requests) `[desc]` `[QA]` `[Q7]`

- **FR2.1** The parent's cancellation form shall accept an empty reason: the field is not `required`, and the server action shall accept blank input and store no reason (null). A reason made only of spaces or line breaks counts as empty.
- **FR2.2** A non-empty reason keeps the existing 500-character limit and validation.
- **FR2.3** The swap-request reason shall become optional in the same way (form and server action), keeping its length limit. `[Q7]`
- **FR2.4** A blank cancellation keeps the held place pending a decision, exactly like a cancellation with a reason.

Acceptance:
- Given an eligible parent with a future assignment, when they submit the cancellation form with an empty reason, then one pending request exists with no reason and the place stays held.
- Given a reason of 501 characters, when submitted, then it is refused with the existing message.
- Given a reason made only of spaces, when submitted, then it is accepted and stored as no reason.
- Given a swap request with an empty reason, when submitted, then it is accepted with no reason.

### FR3 — The deciding administrator sees the reason (QA-36-03) `[desc]` `[QA]` `[Q1]`

- **FR3.1** The approval detail shall show the stored cancellation reason to everyone who may decide the request: super admins for every duty, and group admins in reach of the duty's working group for duties that are not rota-managed (the ones they may decide). `[Q1]`
- **FR3.2** When no reason was given, the detail shall say "Nem adott meg indoklást."
- **FR3.3** Teachers, other families and admins out of reach shall still not see the reason.
- **FR3.4** The reason is shown on the approval detail only, not in the approval list. Any fixed text that says reasons are hidden shall be reworded to match FR3.1. The approvals list header text becomes: "A jogosult működési kör kérelmei. Az indoklást a kérelem részletei között látod." On the approval detail the reason appears under the label "Indoklás:", followed by the reason or by the FR3.2 text.

Acceptance:
- Given a request with an invented reason, when a super admin opens its approval detail, then the exact reason is shown.
- Given the same request, when a group admin in reach opens it, then the reason is shown; when a teacher or an unrelated family tries, then they see no reason.

### FR4 — Near-start cancellations are marked urgent (QA-36-04) `[desc]` `[QA]` `[Q2]`

- **FR4.1** An open cancellation request shall be urgent while 48 hours or less remain until the duty starts, measured at the moment the page is shown. Exactly 48 hours counts as urgent. `[QA]` (owner, 2026-12-07) Urgency depends on the time left now, not on when the request was submitted: a request submitted earlier becomes urgent once the duty is 48 hours or less away and the request is still undecided.
- **FR4.2** The urgent label shall appear on both the approval list and the approval detail. `[Q2]`
- **FR4.3** The approval list shall sort urgent requests to the top; within each group, the existing order stays. `[Q2]`
- **FR4.4** Requests whose duty has already started stay "expired" and get no urgent label.

Acceptance:
- Given two open requests whose duties start in 47 and 49 hours, when the approver opens the list, then only the 47-hour one is labelled urgent and it is listed first.
- Given an open request whose duty starts in exactly 48 hours, then it is urgent.
- Given a request submitted 5 days before the duty and still undecided when 10 hours remain, when the approver opens the list or the detail, then it is labelled urgent.
- Given an open request whose duty started 1 minute ago, when the approver opens the list or the detail, then it shows as "expired", has no urgent label, and is not sorted into the urgent group.

### FR5 — Duty notices send an e-mail (QA-36-05) `[desc]` `[RE]` `[Q4]`

- **FR5.1** A successful parent sign-up shall create, for each active parent of the family, one in-app notice and one e-mail delivery row, through the existing `notice_send` path and the existing `sign_up_confirmed` notice kind. This matches how rota and weekend-pick notices already reach families. Parents who are not active get neither, as with those notices.
- **FR5.2** An admin assignment of a family to a duty shall do the same, with wording that says an administrator assigned the duty (a new or existing notice kind; added in PR 2 if missing). `[Q4]`
- **FR5.3** An admin removal of a family from a duty place shall create, for each active parent, the in-app notice and an e-mail delivery row. `[Q4]`
- **FR5.4** The reminder handling that the old paths performed shall still happen: sign-up and admin assignment plan the reminders as today, and admin removal clears that family's planned reminders for the duty as today.
- **FR5.5** A repeated click or retried command (same command key) shall not create a second notice or e-mail (idempotent). Each new action is its own event and sends its own notice and e-mail, even on the same duty: for example sign up, cancel, then sign up again gives two sign-up e-mails.

Acceptance:
- Given a family with two active parents, when one signs up and the normal delivery run executes, then each active parent gets exactly one e-mail for the sign-up.
- Given a family with one active and one inactive parent, then only the active parent gets the notice and e-mail.
- Given an admin assigning or removing a family, when the delivery run executes, then each active parent of that family gets one e-mail.
- Given the same sign-up command replayed with the same key, then no extra notice or delivery row exists.
- Given a family that signs up, has the place cancelled, and signs up again for the same duty, then each active parent gets two sign-up e-mails.
- Given an admin removal, then the family has no planned reminders left for that duty.

### FR6 — Finalisation shows its result (QA-36-06) `[desc]` `[RE]` `[Q5]`

- **FR6.1** After an operator confirms deletion or anonymisation on the data-protection page, the page shall show a result message naming the family and the action taken, for example "Kovács család: törölve" or "Kovács család: anonimizálva". `[Q5]`
- **FR6.2** A repeat of the same command (database result `replayed`) shall show "A művelet már megtörtént." with the action, and without a family name when the family's data is no longer available (after deletion).
- **FR6.3** The message shall stay visible after the family leaves the candidate list, until the operator leaves or reloads the page.
- **FR6.4** The family name shown is the one on the screen before the action; it is shown once and not stored anywhere new.

Acceptance:
- Given an eligible archived family, when the operator confirms deletion, then the page shows the family name with "törölve" and the family is gone from the list.
- Given a family with a past assignment, when finalised, then the message says "anonimizálva".
- Given a double submit of the same command, then the second shows the "already done" message and no further change.

### FR7 — Restore only within 30 days (QA-36-07) `[desc]` `[QA]` `[Q6]`

- **FR7.1** `family_restore` shall succeed only strictly before `archived_at` plus 30 days, which is the same moment the existing 30-day grace check in `lifecycle_blockers` ends and deletion or anonymisation becomes possible. At or after that moment it shall refuse with a named refusal and leave the family archived. (BR207.1; owner decision Q7 option A in the earlier data-safety-hardening workflow `261201-data-safety-hardening`, not Q7 of this stage) The window is defined by the same expression as the grace check, so the two cannot disagree, including across a daylight-saving change.
- **FR7.2** The check shall happen inside the same database transaction under the family lock, following the fixed lock order, so a restore and a finalisation cannot both succeed.
- **FR7.3** The archive detail shall offer the Restore button only within the window; after it, it shall show no button and the line "A 30 napos visszaállítási idő lejárt." `[Q6]`
- **FR7.4** The screen and the database shall use the same 30-day boundary; the screen's decision comes from the database, not from a separate clock calculation.
- **FR7.5** A restore submitted from a page opened before the window ended, but sent after it, shall be refused with "A 30 napos visszaállítási idő lejárt, a család nem állítható vissza." and the family stays archived.

Acceptance:
- Given families archived 719 and 721 hours ago, when restore is submitted for each, then the first is restored and the second stays archived with the refusal.
- Given a family at exactly `archived_at` plus 30 days (controlled clock), when restore is submitted, then it is refused, and the same family is eligible for deletion or anonymisation at that moment.
- Given a page opened inside the window and submitted after it, then the refusal of FR7.5 is shown.
- Given the 721-hour family, when the operator opens its archive detail, then no Restore button is shown and the window-passed line is.
- Given a restore and a deletion of the same eligible family at the same moment, then exactly one succeeds.

## Non-functional requirements

- **NFR1 — Database rule tests.** Every changed database rule (FR1.3, FR5, FR7.1–FR7.2) gets the team's fixed list of tests in `tests/database/`: allowed, refused, out of reach, outdated screen, repeated click, two people at once. New test files are added to their `test:database:*` script and to the shuffled run.
- **NFR2 — Regression tests.** Each defect QA-36-01 to QA-36-07 gets at least one regression test that fails on `64fc685` and passes on the fix.
- **NFR3 — Existing checks.** `npm run verify:local` stays green, including 80/80/80 coverage, type check, lint, Stylelint, build, start smoke, the critical browser flow in Chromium, Firefox and mobile Chrome, and no serious or critical accessibility violations. The disabled button and new labels pass the accessibility checks.
- **NFR4 — Privacy.** Reasons and family names are shown only to the roles stated in FR3 and FR6. No real names or contact details enter tests or records; any test e-mail addresses go into `scripts/verification/privacy-allowlist.json`.
- **NFR5 — Time boundaries.** Time-based tests (FR1, FR4, FR7) set their own dates and do not depend on today's date.

## Constraints

- Database changes are new forward-only migration files; applied files are not edited.
- New or changed database functions follow the use-case template: `revoke all` then explicit `grant execute`, refusals through `U3R00`, idempotency, and `platform_idempotency_check` first for functions that record something about the calling parent.
- A new database function or table extends `tests/database/identity-catalogue.test.ts` and `src/data/notification-use-cases.test.ts`.
- Hungarian user-facing text, English identifiers. Existing CSS class names and measurements stay, or their tests change in the same pull request.
- Delivery as two pull requests `[Q8]`: (1) screen and app-layer fixes QA-36-02, 03, 04, 06, with no database change; (2) database fixes QA-36-01, 05, 07, plus any migration the others turn out to need.

## Assumptions

- The swap-request reason can be stored as null without a database change (the code scan points that way). If the swap function rejects null, the migration goes into PR 2 and the swap part of FR2.3 moves with it. *Owner: developer, checked in Code Generation.*
- Admin place removal has, or can get, a registered notice kind for `notice_send`; admin assignment gets its own wording per FR5.2. Any missing kind is added in PR 2. *Owner: developer.*
- The disabled button, reason lines and urgent label reuse existing styles and need no new Stitch design. They are checked by the owner from screenshots. *Owner: owner, at Build and Test.*
- Urgency is computed from `task_starts_at` (already returned by `cancellation_list`) and the current time, so it needs no database change.

## Out of scope

- A separate notification to approvers when a cancellation is submitted (open business question C-06 in the QA material).
- Restore ignoring the `hold` blocker, and data cleared at archiving not coming back on restore (existing behaviour, not part of QA-36-07).
- The teacher schedule's accessibility-scan timeout on large data, and other open QA evidence (Safari, hosted services, real-layout workbook).

## Open questions

None.
