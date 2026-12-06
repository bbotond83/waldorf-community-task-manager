# Code Summary: U2 No re-load, restore and e-mail erasure

## Step 1: functions copied, and their latest definition

Each function the plan changes was checked for a later definition on `main` at 9ea9d26:

- `parent_remove`, `family_archive_core`, `lifecycle_run_core`, `lifecycle_run`: latest in `20261079`. Matches the plan.
- `migration_load_family`: latest in `20261074`. Matches.
- `family_restore`: latest in `20261073`. Matches.
- `directory_address_taken`, `directory_removal_apply`, `directory_remove_parent_core`, `identity_end_parent_sign_in`, `invitation_send`, `invitation_accept`, `invitation_accept_parent`, `directory_save`, `family_add`, `parent_add`, `parent_edit`: latest in `20261049`. Matches.
- `invitation_reserve`: latest in `20261021`. Matches.
- `identity_housekeeping`: latest in `20261049`, not `20261045` as the plan says. U2 does not change it, so the difference has no effect.

## Step 3: existing tests that pin the replaced behaviour

These are the only existing assertions U2 changes. Each changes in the step that changes the behaviour.

| Test | What it pins today | Changed in |
|---|---|---|
| `scripts/spreadsheet-load/tidy.test.ts`, "builds each key from the comparison forms of its cells" | the family key is the plain SHA-256 of the name (fixed expected value) | Part A (Step 15) |
| `scripts/spreadsheet-load/planner-families.test.ts`, the family's `sourceKey` | the family key built without a secret key | Part A (Step 15) |
| `tests/database/lifecycle.test.ts`, "deactivates the parents' sign-in accounts through U2's function..." | the run's deactivation loop over parent links, its `account.deactivate` audit rows, and the account keeping its e-mail (BR35.2) | Part B (Step 20) |
| `tests/database/lifecycle.test.ts`, the `ORIGINALS` search comment | accounts left out of the search because they keep the e-mail | Part B (Step 20) |
| `tests/database/removal-lifecycle.test.ts`, "the later delete or anonymise" search | accounts left out of the search: "a deactivated account keeps its e-mail" (BR35.2) | Part B (Step 20) |
| `tests/database/removal-commands.test.ts`, "restore: the directory has no address, the closed account keeps it, and it cannot be entered again" | the restored parent's own address stays taken for ever | Part C (Step 27) |

Calls of the changed functions also change where only their arguments change (no assertion changes): every test call of `lifecycle_run` gains the check value and the current-name fingerprint, and the shared family-load helper sends the check value. They are listed under "Changed existing tests" below.

## Step 4: where addresses are written

- **Sign-in service log (`auth.audit_log_entries`).** The local sign-in service writes the address into every row about a user: `actor_username` holds the address for `login`, `logout`, `token_refreshed`, `token_revoked`, `user_modified`, `user_recovery_requested` and `user_updated_password`; `traits.user_email` holds it for `user_signedup` and `user_deleted` (whose actor is `service_role`). Each row names the user by id in `actor_id` or `traits.user_id`. Read on the local stack on 2026-12-05 (847,459 rows, every one with an address). So `erasure_done` also deletes the rows whose `actor_id` or `traits.user_id` is the erased user (Step 18).
- **App audit rows and stored command results.** Read in the code of the removal (`parent_remove`, `family_archive_core`: `lifecycle_audit_details` counts only, `parent.removed` no details), the run (`lifecycle.anonymize` / `lifecycle.delete`: counts only; stored result: outcome, audit id, steps) and the acceptance (`role.grant` with `invitation:<id>`; stored result: account id). None holds an address; the stored results hold ids and counts. The new erasure list holds erasure and user ids only. Stop condition S4 does not apply. The database tests assert it after a run, a removal alone and an acceptance at another address.

## What was built

- **Part A (FR3, commit 5fef801).** `20261081_family_fingerprint_block.sql`: the key check table and function, the blocked-name list, the load refuses a blocked row (`family_blocked`), the anonymise-or-delete run takes the key check and the current-name fingerprint and blocks the loaded and the current name. `src/data/family-fingerprint.ts` makes the keyed fingerprints (HMAC-SHA256, key never serialised). `scripts/fingerprint-key/create.ts` and `replace.ts`; `scripts/db/stack.ts` keeps the key across `db:start`. The load runner checks the key before any write and reports blocked rows in Hungarian.
- **Part B (FR5, commits 8b3dc3e, 60867a9).** `20261082_sign_in_erasure.sql`: kept links of removed members (`removed_member_accounts`), pending erasures (`sign_in_erasures`), the run and a parent removed alone erase the account's address at once and list the sign-in users to delete; `erasure_done` also deletes the sign-in log rows of that user; `erasure_failed`, `erasure_list`, `erasure_retry_start`; the shared address check refuses an address held by a removed family or waiting for erasure (with its own code for the super admin only). Server: `src/identity/erasures.ts` (`runErasures`, 20-second budget, one user at a time, after the database commit), `app/admin/_lib/erasures.ts`, the removal and run actions, the data protection page's pending list and retry.
- **Part C (FR4, commit b0b179c).** `20261083_restore_reinvite.sql`: an invitation at the kept account's address reuses the kept sign-in user (reactivate, drop the link, grant if missing); an acceptance at another address makes a new account and erases the old one. `src/identity/invitations.ts`: reuse order is database commit, then new password, then lifting the ban; a failure after the commit answers retryable and keeps the ban. Screen texts (removal preview, restore summary, parents panel note).
- **Steps 31 to 33 (this commit).** `tests/database/load-and-sign-in-flows.test.ts`; the four new database files registered; an invented, per-run fingerprint key for the browser test servers (`playwright.config.ts`); setup notes on creating and keeping the key (`README.md`); the owner screenshot spec `tests/browser/data-safety-screenshots.spec.ts`.

## Step 31: end-to-end findings

- All four flows run against the real local sign-in service in `worker_3` (8 tests): R-09 through the load command three ways (rename then delete; anonymise; hand-added family), FR4 (only the new password works, the old password and the old refresh token fail, the account id is the same, one sign-in user), FR5.9 (delete, anonymise, parent removed alone: no table of the worker schema and none of `auth.users`, `auth.identities`, `auth.sessions`, `auth.audit_log_entries` holds the address afterwards; no event line names it), FR5.6/FR5.7 (admin access pointed at a closed port: the removal stays done, one erasure is listed, the sign-in user remains; a retry with the service back empties the list and erases the address).
- Every loaded family of the invented workbook owns to-dos or books, so the delete case clears them first; the anonymise cases add a past place on a task.
- The test addresses start with `worker_3.`: the moved-clock command moves the sessions the sign-in service writes only for addresses with a worker prefix. With another prefix, sign-ins under the moved clock were refused (found and fixed in this step).
- An earlier failed run left sign-in log rows with test addresses (its users were deleted without an erasure). The file now deletes the log rows of its own address prefix before and after it runs.
- S4 did not fire: no app audit row or stored result held an address in any flow.

## Changed existing tests (beyond the Step 3 list)

- `tests/coverage/production-inventory.test.ts`: production file count 418 to 421 (three new production files).
- `tests/database/removal-lifecycle.test.ts` and `tests/database/lifecycle.test.ts`: expected key sets and the U3 table list gain the new answer keys and tables.
- `tests/integration/removal-screens.test.tsx`: family consequence texts (required by Step 29).
- Calls only (no assertion change): `lifecycle_run` callers gain the check value and fingerprint; the shared family-load helper sends the check value (`community-roles`, `data-adapters`, `directory-records`, `migration-load-family`, `notifications-handoff`, `notifications-locks`, `removal-reads`, `removal-same-moment`, `working-groups`, `working-groups-races`, `scripts/db/stack.test.ts`, `scripts/spreadsheet-load/main.test.ts`, `tests/coverage/admin-actions.test.ts`).

## Test counts (2026-12-05)

- Database, `worker_3` only: the 4 new files plus the 13 Step 1 files and `directory-link`, `directory-records`, `identity-server`: 309 of 309 pass. The 4 new files under the moved clock (2027-03-15, "in worker_3"): 60 of 60 pass.
- `test:domain` 828 of 828; `test:scripts` 463 of 463; `test:delivery` 2721 of 2721 (207 files).
- Coverage: domain 99.40 lines / 95.17 branches / 97.50 functions; delivery 94.71 lines / 88.45 branches / 94.33 functions. Thresholds 80/80/80 unchanged.
- Toolchain, manifests, format, lint, stylelint, typecheck, security scans, production build, bundle (5 of 5) and start smoke pass.
- Browser (`test:browser`, Chromium, Firefox and mobile Chrome on `worker_1` to `worker_3`): 840 passed, 108 skipped (the screenshot and timing specs that run only when their setting is given), 0 failed.
- Owner screenshots: `tests/browser/data-safety-screenshots.spec.ts` on Chromium wrote 12 pictures (6 screens, phone and desktop) to the git-ignored `.verification/u2-screenshots/`; each was checked for error, denied and not-found pages. The load report's blocked row is console text, not a screen: `families rows 7: family_blocked (egy korábbi eltávolítás letiltotta ennek a családnak az újbóli betöltését; ha mégis kell, vegye fel kézzel)`.
- Not run: `test:database:stack`, `identity`, `directory`, `notifications`, `seed` and `shuffled` as whole lists, because they also run in the default schema (`public`) and empty the owner's local app data. `npm run verify:local` was started once and stopped during its early stages for the same reason (see the report).
