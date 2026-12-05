# Code Summary: U4 Access, privacy and helper limit

## What changed

- **Notes are private (FR9.1 to FR9.3).** `event_get` and `checklist_get` now return a sign-up or claim note only to a member of the writer's family, to the event's organising team (`checklist_in_team`: edit rights, which the super admin always has, or the organiser list including event-role organisers), and so to the super admin. Everyone else gets the same row with `note` empty, exactly like a row without a note. The family and team values are worked out once per read; reads take no lock.
- **The database holds the helper limit (FR10.1, FR10.2).** Two new trigger functions:
  - `checklist_claims_check_limit` (before insert, or update of `task_id`, on `checklist_claims`): refuses moving a claim to another task and a new claim that names no one (`validation`, `request_invalid`); locks the task row, counts its claims (empty ones included) and refuses `conflict`, `TASK_TAKEN` above the limit. An update that keeps the task (the removal anonymisation) returns at once.
  - `checklist_tasks_check_limit` (before update of `helpers_needed` on `event_checklist_tasks`): refuses a lower limit below the claim count (`validation`, `field_invalid`, `field: helpers_needed`, `reason: below_claims`, `claims: <n>`), the same answer `checklist_task_save` gives.
  - Both are volatile, `security definer` with a fixed search path, raise through `platform_abort`, and are out of reach of every role.
- **Seed re-run (NFR6.7).** The seed now inserts each checklist claim only when its id is not there yet, because a before-insert trigger runs before `on conflict` is judged.
- **Hint text (FR9.4).** The sign-up forms now say: "Például mikor érkezel, vagy miben segítenél. A megjegyzést csak a családod, az esemény szervezői és az adminisztrátor látja; a neved mindenki látja."
- **Coordinator rule (FR8).** No production change; database and page-level tests now pin it.

## Files

Created:
- `supabase/migrations/20261080_access_and_limits.sql` (the two read functions from their latest bodies: `event_get` from `20261056`, `checklist_get` from `20261067`; the two guards and their triggers; the revoke)
- `tests/database/notes-privacy.test.ts` (16 tests)
- `tests/database/checklist-limit-guard.test.ts` (19 tests)
- `tests/database/coordinator-rule.test.ts` (7 tests)
- `tests/browser/notes-privacy-screenshots.spec.ts` (owner screenshots; does nothing unless `NOTES_SCREENSHOTS` is set; not run, see below)

Modified:
- `scripts/db/seed/write.ts` (claim insert skips existing ids)
- `scripts/db/seed/write.test.ts` (+1 test for the new claim statement)
- `app/_events/EventForms.tsx` (hint text only; no class or layout change)
- `tests/integration/event-screens.test.tsx` (hint text)
- `tests/database/seed.test.ts` (+1 test in its own `worker_3` block: seed the large set twice)
- `tests/database/identity-catalogue.test.ts` (the two guards as `INTERNAL`)
- `tests/database/checklist-for-later-units.test.ts` (one setup line, see below)
- `tests/unit/current-role-session.test.ts` (+4 coordinator tests; the fake world can now say a family is not active)
- `package.json` (`test:database:directory` lists the three new files) and `scripts/db/shuffled-tests.ts` (same three files). Every listed path was checked to exist.

## Changed test setups (Step 8, NFR6.8)

Only one setup needed a change; no assertion changed anywhere (stop condition S1 did not occur):

- `tests/database/checklist-for-later-units.test.ts`, "claimant ids": task B gets three claims (two parents and a typed name) on a limit of 1. One setup line now raises B's `helpers_needed` to 3 before the claims are added.

Checked and left unchanged, because they stay within their limits (the full checklist, events, removal, to-do and migration database files ran green on `worker_3` after the guards, 595 tests): `checklist-edit.test.ts` (two claims on "Székek bevitele", limit 2), `checklist-removal.test.ts`, `removal-support.ts` (two claims on `CHECK_TASK_OPEN`, limit 5), `removal-lifecycle.test.ts`, `checklist-support.ts` (`claimDirect` itself), `checklist-timing-support.ts`, `checklist-timing.test.ts`.

## Adapter finding (Step 16)

No TypeScript change was needed: `src/data/events.ts` (sign-up rows: `...(note ? { note } : {})`) and `src/data/checklists.ts` (claim rows: `...some("note", optionalText(row, "note"))`) already treat `note` as optional, and the screens show a note only when one is present. No signature changed.

## Catalogue check (S4)

`notes-privacy.test.ts` reads the final body of every function from the migrations. The functions that touch a note column of either table are pinned: readers `event_get`, `checklist_get` (each must use the guarded `'note', case when`); writers `event_signup_add`, `event_signup_change`, `events_removal_apply`, `checklist_claim`, `checklist_claim_typed`, `checklist_claim_change`, `checklists_removal_apply` (none builds a `'note',` answer). No function turns a whole row of either table into JSON. No writer returns a note to anyone today, so stop condition S3 did not occur.

## Key decisions

- The caller's family for the note rule is the family of the account's linked active parent (`identity_linked_parent`), as the design says, not `current_family_id`, which also needs a parent grant. So a coordinator without a parent grant still reads their own family's notes on any event.
- The team flag in `event_get` uses `checklist_in_team(event, current_parent_id())`, the same call `checklist_get` already makes, so the two screens cannot disagree (D1).
- The over-limit task for the anonymisation test is made by turning the limit trigger off for one statement inside the test, as the owner role, as the plan says.

## Tests run (all on `worker_3`, after `TMPDIR`, `.env.database.local` and `pkill -f next-server`)

| Command | Result |
|---|---|
| Baseline (Step 1), before any change | 112 passed, 0 failed |
| Broad check after the migration: every `checklist-*`, `events-*`, `removal-*`, `todo-*`, `migration-*` file plus `data-adapters`, `notices-run`, `notices-send`, `identity-catalogue` | 595 passed, 0 failed |
| New files plus the Step 1 files (Step 15) | 154 passed, 0 failed |
| `npm run test:database:moved-clock -- 2027-03-15 --name-pattern "in worker_3"` on the three new files | 42 passed, 0 failed |
| New files and `seed.test.ts` again after formatting | 43 passed, 0 failed |
| `node --test src/data/notification-use-cases.test.ts scripts/db/shuffled-tests.test.ts` (no change needed, S5) | 20 passed, 0 failed |
| `node --test scripts/db/seed/write.test.ts` | 17 passed, 0 failed |
| `npx vitest run tests/unit/current-role-session.test.ts tests/integration/event-screens.test.tsx` | 39 passed, 0 failed |
| `npx vitest run tests/unit/browser-harness.test.ts` | 122 passed, 0 failed |
| `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run scan:privacy` | all pass |

The timing budgets (`checklist-timing`, `events-timing`, `checklist-claims-races`) ran unchanged and green; no target was lowered.

## Not run in this stage

- **Owner screenshots (Step 21).** The spec `tests/browser/notes-privacy-screenshots.spec.ts` is written (event page and checklist as the own family, the coordinator, and another family; each shot checks for error pages first) but not run. Running it needs the Chromium worker copy (`worker_1`) migrated with `npm run db:worker -- worker_1`, which the session's permission check refused, then a production build. To run it: `npm run db:worker -- worker_1`, `npm run build`, then `VERIFY_BROWSER_PROJECTS=chromium NOTES_SCREENSHOTS=test-results/u4-notes npx playwright test tests/browser/notes-privacy-screenshots.spec.ts`.
- **Full `npm run verify:local`, the coverage figure and the shuffled database run** belong to Build and Test, as the brief says.
- **Database tests on the main (`public`) data** were not run, on purpose (project rule).

## Deviations from the plan

- The unit-test instructions name `node --test tests/unit/current-role-session.test.ts`, but that file is a Vitest file; it was run with `npx vitest run` instead.
- One extra regression test in `scripts/db/seed/write.test.ts` checks the new claim statement directly (the existing "skips rows" test only reads the small set, which has no claims).
- Step 21's screenshots are not taken (see above), so Step 21 is left unticked in the plan.
