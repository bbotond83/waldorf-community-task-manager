# Code summary — QA defect fixes (QA-36-01 to QA-36-07)

The seven defects are fixed in two pull requests, following the approved plan in `code-generation-plan.md`.

| Pull request | Defects | Branch | State |
|---|---|---|---|
| [PR 38](https://github.com/bbotond83/waldorf-community-task-manager/pull/38) — screen fixes | QA-36-02, 03, 04, 06 | `fix/qa36-screen-fixes` | Merged to `main` as `acb5b0f`, all checks green |
| [PR 39](https://github.com/bbotond83/waldorf-community-task-manager/pull/39) — database fixes | QA-36-01, 05, 07 | `fix/qa36-database-fixes` | Open; commits `81245d3` (code) and `070350e` (verification reports), rebased onto `acb5b0f` |

## PR 38 — screen fixes

- **QA-36-02 (FR2):** the cancellation and swap forms no longer mark the reason `required`; `app/szulo/actions.ts` passes a blank or spaces-only reason as no reason (`normalizeOptionalText` in `src/application/validation.ts`). The 500-character limit stays. The swap database function already accepted an empty reason (Step 2), so no database change was needed.
- **QA-36-03 (FR3):** `src/data/admin-tasks.ts` maps the stored reason onto a new optional `approval` field of `AdminItemModel`; the approval detail shows "Indoklás:" with the reason, or "Nem adott meg indoklást."; the list shows only the new header text.
- **QA-36-04 (FR4):** `src/application/approval-urgency.ts` decides urgency from the duty start and the time the page is shown (48 hours or less, not yet started); `UrgentBadge.tsx` shows the label on the list and detail; urgent requests sort first, keeping the existing order inside each group.
- **QA-36-06 (FR6):** `app/admin/advanced-actions.ts` and `src/data/admin-settings.ts` return the lifecycle result; `MutationResultRegion.tsx` shows "<family name>: törölve / anonimizálva", or "A művelet már megtörtént." for a replay, and keeps it visible after the family leaves the list.

## PR 39 — database fixes

New forward-only migration `supabase/migrations/20261085_qa36_signup_notices_restore.sql`; no applied migration was edited. Every redefined function starts with `revoke all`; only `family_restore` and `family_restore_window` are granted to `authenticated`.

- **QA-36-01 (FR1):** `coordination_duty_view` returns `signup_block` (event cancelled, started, closed, rota managed, ineligible — in that order). A new duty state `closed` ("Jelentkezés lezárva") sits beside `ineligible`. The duty detail shows a disabled "Jelentkezem" button (`aria-disabled`, outside any form) with the reason linked through `aria-describedby`. The server keeps refusing these cases.
- **QA-36-05 (FR5):** `notification_after_place_added` sends `sign_up_confirmed` for a parent sign-up and the new kind `assigned_by_admin` for an admin assignment; `notification_after_place_removed` sends `place_removed`. All go through `notice_send` to every active parent, so each gets an in-app notice and a queued e-mail. Reminder planning and clearing are unchanged.
- **QA-36-07 (FR7):** a new `family_in_restore_window` is used by both `lifecycle_blockers` (grace period) and `family_restore`, so they share one boundary. `family_restore` still locks the family row first, then refuses with `RESTORE_WINDOW_PASSED` (through `U3R00`). The new `family_restore_window` (super admin only) tells the archive detail whether to show the Restore button; otherwise it shows "A 30 napos visszaállítási idő lejárt." A stale page gets "A 30 napos visszaállítási idő lejárt, a család nem állítható vissza."

## Decisions and deviations from the plan

1. **Lifecycle replay (PR 38):** `runLifecycle` calls `lifecycle_run` with a null fingerprint so a replay is recognised; anything that is not a replay is refused before any write.
2. **Expired requests (PR 38):** they stay off the approvals list, as before, rather than appearing with an "expired" mark. FR4.4 holds: they get no urgent label.
3. **Reason hint (PR 38):** "Az indoklás nem kötelező. Csak a kérelmet elbíráló adminisztrátor látja."
4. **Notice once-key (PR 39):** kind + assignment id + assignment version, instead of the command's idempotency key, because idempotency records expire while the assignment id stays unique. A repeated command is already stopped earlier by the idempotency check (FR5.5 holds).
5. **Separate `closed` state (PR 39):** keeps "closed" and "not eligible" distinct on screen.
6. **Outdated-screen refusals (PR 39):** closing or starting a duty changes its version, so a sign-up from an old page is refused as `DUTY_VERSION_STALE`; with the current version the refusal is `DUTY_CLOSED`. The parent sees the existing refusal message either way.
7. **Rota-managed reason (PR 39):** not reachable through `duty_get` (rota duties answer `duty_not_found`), so it is tested by calling the view directly.
8. **Verification reports:** each PR carries a separate commit refreshing `verification/reports/`.

## Tests run

| Check | PR 38 | PR 39 |
|---|---|---|
| `npm run verify:local` (type check, lint, Stylelint, Prettier, unit, database, build, start smoke, browser in Chromium/Firefox/mobile Chrome, accessibility, privacy, dependency scan) | Pass | Pass (before the rebase onto `acb5b0f`) |
| Coverage lines / branches / functions | 92.46 / 87.22 / 93.39 | 92.47 / 87.25 / 93.40 |
| Browser tests | 855 passed | 867 passed, 114 skipped |
| GitHub `Validate` | Pass | Running at the time of writing |

New tests:
- PR 38: `src/application/approval-urgency.test.ts`, `tests/coverage/qa36-actions.test.ts`, `tests/coverage/qa36-screens.test.tsx`, `tests/browser/qa36-screen-fixes.spec.ts`, new cases in `src/data/admin-port.test.ts` and `src/application/contracts.test.ts`.
- PR 39: `tests/database/qa36-signup-state.test.ts` (13), `qa36-duty-notices.test.ts` (10), `qa36-restore-window.test.ts` (8), each covering allowed, refused, out of reach, outdated screen, repeated click and two people at once, and listed in their `test:database:*` script and `scripts/db/shuffled-tests.ts`; `tests/coverage/qa36-database-screens.test.tsx` (12); `tests/browser/qa36-database-fixes.spec.ts` (4); new cases in `src/data/copy.test.ts`, `parent-port.test.ts`, `admin-port.test.ts`, `results.test.ts`, `notification-use-cases.test.ts`, `tests/integration/copy.test.ts`, `tests/database/data-adapters.test.ts`.
- Screenshot specs (`qa36-screenshots.spec.ts`, `qa36-database-screenshots.spec.ts`) run only on request; their 12 images are in `screenshots/` and none shows an error page.

## Not run, and why

- **NFR2 — failing on `64fc685`:** the new regression tests were not run against `64fc685`. They assert the new behaviour (a disabled button, a reason on the detail, an e-mail row, a refusal after 30 days), which `64fc685` does not have, but this was not executed. To be confirmed in Build and Test.
- **The independent QA harness (`tests/independent/`, merged in PR 37):** not run against the fix build yet. One known mismatch: `tests/independent/browser/pilots-lifecycle.spec.ts` looks for `admin-lifecycle-run-<id>-state-success`, while the result now shows under `admin-lifecycle-result-message`. The harness was not edited. To be handled in Build and Test.
- **Applying migration 20261085 to a fresh stack:** the main local database already had it, so `npm run db:migrate` applied nothing; the worker copies were updated with `npm run db:worker`. The GitHub `Validate` run on PR 39 applies all migrations from scratch.
