# Code Generation Plan: U2 No re-load, restore and e-mail erasure

## Summary

- Builds: a keyed family-name fingerprint with a key check, a re-load block filled by every anonymise-or-delete run, kept links from removed members to their accounts, sign-in address erasure (database placeholder plus deletion through the sign-in service, with a pending list and retry), and restore through a new invitation that reuses the old account.
- Touches: three migrations `20261081` to `20261083`, a new fingerprint module under `src/`, key create and replace scripts, the load script (`source-keys.ts`, `tidy.ts`, runner, report), `src/identity/invitations.ts`, a new erasure runner beside it, `admin-client.ts`, `events.ts`, the removal and run actions, the data protection page, three new database test files, an end-to-end file, and the tests that pin the replaced behaviour.
- Tests: about 75 database tests (fixed list per rule, forced two-at-once in both orders), about 40 TypeScript unit and integration tests, 4 end-to-end flows against the local sign-in service; about 6 existing tests change because they pin the old behaviour.

## Sources and scope

- Unit: `u2-load-and-sign-in` (owns FR3.1 to FR3.5, FR4.1 to FR4.5, FR5.1 to FR5.9). No stories exist, so steps map to requirements and rules.
- Design: `functional-spec.md` (D1 to D7, W1 to W8, state tables, address-store table, test table, delivery order), `rules.md` (BR1.1 to BR5.9), `entities.md`, NFR design (`security-design.md` S1 to S6, `performance-design.md` P1 to P5, `reliability-design.md` R1 to R8, `observability-design.md` O1 to O3, `logical-components.md`). Infrastructure Design was skipped for this unit.
- Test strategy `standard`, scope `classic` (80% floor applies to TypeScript under `app/`, `src/`, `scripts/`; SQL is covered by the database tests).
- Database tests run only on the `worker_3` copy (`--test-name-pattern="worker_3"`), never on the main data (project rule).
- Base: `main` at `9ea9d26` (U1 #27 and U4 #28 merged). Each changed function is copied from its latest definition: `parent_remove`, `family_archive_core`, `lifecycle_run_core`, `lifecycle_run` from `20261079`; `migration_load_family` from `20261074`; `family_restore` from `20261073`; `directory_address_taken`, `directory_removal_apply`, `directory_remove_parent_core`, `identity_end_parent_sign_in`, `invitation_send`, `invitation_accept`, `invitation_accept_parent`, `directory_save` from `20261049`; `invitation_reserve` from `20261021`; `identity_housekeeping` from `20261045`. Step 1 confirms each is still the latest.
- Order follows the functional spec's delivery order (FR3, then FR5, then FR4), one migration per part and one commit per part, in one pull request. No real data exists yet, so FR3 merged together with the rest still lands before any real load.

## Stop conditions (surface to the owner, do not work around)

- S1. An existing test fails and the only fix is to change its assertion, other than the tests listed in Step 3 that pin the replaced behaviour.
- S2. A design target (lock timing tests, the 20-second deletion budget, the coverage floor) cannot be met without lowering it.
- S3. The local sign-in service refuses to reuse a banned user with a new password, or to delete a user, in a way the design did not expect.
- S4. An audit row or stored command result turns out to hold an address (would widen the unit).

## Steps

### Layer 0: Structure and test runner

- [x] Step 1. Confirm each function listed under "Sources and scope" has no later definition than the one named. Confirm the baseline on `worker_3`: run `migration-load-family`, `migration-run`, `migration-load-timing`, `removal-commands`, `removal-lifecycle`, `removal-lock-order`, `lifecycle`, `identity-invitation`, `identity-housekeeping`, `identity-email-change`, `directory-functions`, `directory-profile`, `identity-catalogue` and record that they are green. Run the load script's and identity unit tests (`scripts/spreadsheet-load/*.test.ts`, `src/identity/invitations.test.ts`, `src/identity/admin-client.test.ts`). Record the exact commands in `unit-test-instructions.md`. (NFR3.1)
- [x] Step 2. Create the three migration skeletons `20261081_family_fingerprint_block.sql`, `20261082_sign_in_erasure.sql`, `20261083_restore_reinvite.sql` as empty `begin; ... commit;`. Add `FAMILY_FINGERPRINT_KEY` with a comment and no value to `.env.example`. (S1)
- [x] Step 3. Find and list in `code-summary.md` the existing tests that pin replaced behaviour: BR35.2 (accounts keep addresses after anonymisation), the address staying taken after removal, the load tests asserting the plain-hash family key, and the deactivation loop over parent links in the run. These change in the step that changes the behaviour, and nowhere else. (NFR6.13; R7)
- [x] Step 4. Read the local sign-in service's audit log writes (`auth.audit_log_entries`) after an invitation, a sign-in and a user deletion on the local stack, and whether rows name the address; read the audit and stored-result writes of removal, the run and acceptance for any address. Record both findings in `code-summary.md`. If the sign-in service writes the address, Step 18 adds deleting those rows to `erasure_done`; otherwise no step. Stop (S4) if an app audit row holds an address. (FR5.5, FR5.9; S6)

### Part A, FR3: Layer 1 database behaviour - implement (`20261081`)

- [x] Step 5. Tables `fingerprint_key_check` (one row: `check_value` 64 lower-case hex, `recorded_at`; a check that holds a single row) and `blocked_family_names` (`organization_id`, `fingerprint` 64 lower-case hex, `blocked_at`; unique (`organization_id`, `fingerprint`)). Row-level security on, no policy, `revoke all` from application roles. (BR1.3, entities; S4, P1)
- [x] Step 6. Internal helpers: `platform_fingerprint_key_ensure(p_check_value)` (lock the row `for update`; with none, take a transaction advisory lock on a fixed key and look again; store if none; refuse `FINGERPRINT_KEY_MISMATCH` through `platform_abort` when different) and `platform_fingerprint_lock(p_fingerprint)` (transaction advisory lock from one shared key derivation). Both `security definer`, fixed `search_path`, `revoke all`, no grant. (BR1.3, BR1.4, BR2.5; S2, R5)
- [x] Step 7. `migration_load_key_check(p_check_value)`: system load role only, calls the ensure helper, answers `success` or the refusal. `migration_load_family` gains `p_check_value`: after its caller and input checks, the ensure helper, then `platform_fingerprint_lock` of the fingerprint taken from the `u15:family:` key, then refuse `family_blocked` when `blocked_family_names` holds it for the community, creating nothing; everything else as today. The old signature is dropped. (BR1.4, BR2.1, BR2.3, BR2.5; W1, W2; P1, P2)
- [x] Step 8. `lifecycle_run` and `lifecycle_run_core` gain `p_check_value` and `p_current_fingerprint`: after today's checks and before any write, the ensure helper; after today's locks, `platform_fingerprint_lock` for the loaded-name fingerprint (from the family's load record, if any) and the current-name fingerprint, ascending, before any task or assignment row; insert both into `blocked_family_names` (`on conflict do nothing`); delete the family's load records on both outcomes. Copy the bodies from `20261079`; keep the `revoke all` and grants. (BR3.1, BR3.3; W5 steps 1 to 5 and 8; R5)
- [x] Step 9. Test that saving an archived family under a new name is refused today (`directory_save`); if it is not refused, stop and report it as a defect (BR3.1 depends on it). (BR3.1)

### Part A, FR3: Layer 1 tests

- [x] Step 10. `tests/database/family-fingerprint-block.test.ts`, fixed list for each row of the test table: load with block (unblocked loads; blocked answers `family_blocked` and creates nothing; non-system caller refused; same key replays; load and run on one fingerprint, each order forced by holding the per-key lock); key check (first stored, same passes, different `FINGERPRINT_KEY_MISMATCH` with nothing written, non-system caller refused, same twice passes, two first uses with different values forced: one stored, the other refused); run blocks (anonymise and delete each block both names and delete the load record; missing or different key refused with nothing changed; another community's family answers as missing; stale version; same request key replays). Direct reads of both new tables as `anon`, `authenticated`, `service_role`: no row or permission refused. R-09 sequence at database level: load, rename, remove, delete, load again: blocked; the same with anonymisation and with a hand-added family. Change the existing load and run tests found in Step 3 for the new key and signatures. (FR3.1 to FR3.4; BR1.3 to BR3.3; NFR1, NFR2)

### Part A, FR3: Layers 2 and 3 - implement (TypeScript)

- [x] Step 11. Fingerprint module `src/data-protection/family-fingerprint.ts` (working name): `readFingerprintKey` (trimmed value must match `^[0-9a-fA-F]{64}$`, else `FINGERPRINT_KEY_MISSING`; bytes decoded once), `familyFingerprint` (HMAC-SHA256 over the comparison form, lower-case hex), `keyCheckValue` (HMAC over `family-fingerprint-key-check:v1`). Move `comparisonForm` and the single-line rule from `scripts/spreadsheet-load/tidy.ts` into this module; `tidy.ts` re-exports them. The key is never logged or serialised. (BR1.1, BR1.2; S1, P3)
- [x] Step 12. Load script: `source-keys.ts` builds `familyKey` from `familyFingerprint` (to-do and book keys unchanged); the runner reads the key before any database call (missing: run failure `fingerprint_key_invalid`, nothing written, not even the run record), calls `migration_load_key_check` once, and sends the check value with each family; `migration_load_family`'s `family_blocked` becomes a report row with its row number and the Hungarian text that an earlier removal blocked it and the family can be added by hand; to-dos and books of a blocked family keep their existing owner reason. (BR2.1 to BR2.4; W1, W2; O1)
- [x] Step 13. Key commands `scripts/fingerprint-key/create.ts` (writes `randomBytes(32)` hex into `.env.database.local` only when no key is there; never prints it; message says to keep a copy in the password manager) and `scripts/fingerprint-key/replace.ts` (system role; overwrites the stored check value; refused while any blocked fingerprint exists unless `--confirm-blocks-lost`; message says every earlier block stops matching). npm scripts `fingerprint-key:create` and `fingerprint-key:replace`. (BR1.2; S1, S3)
- [x] Step 14. Anonymise-or-delete run on the server (`src/data/admin-settings.ts` and its action): read the key before calling (missing: refused with the Hungarian BR3.2 text, nothing called), make the check value and the current-name fingerprint from the archived family's name, pass both; map `FINGERPRINT_KEY_MISMATCH` to the same BR3.2 text. (BR3.2; W5 step 1)

### Part A, FR3: Layers 2 and 3 tests

- [x] Step 15. Unit tests beside the module (same name and key same value; another key another value; upper-case hex equals lower-case; missing, 63, 65, non-hex and base64 each `FINGERPRINT_KEY_MISSING`; error text never holds the value; comparison form unchanged for the existing `tidy.test.ts` cases); key command tests (create writes once, never prints; replace refused with blocks unless confirmed); load runner and reporter tests (missing key and mismatch stop before any write; `family_blocked` row with row number; key not in the report); admin settings test (missing key and mismatch give the BR3.2 text; key not in the message). Commit Part A. (S1, O1)

### Part B, FR5: Layer 1 database behaviour - implement (`20261082`)

- [x] Step 16. Tables `removed_member_accounts` (`parent_id` unique, `account_id` unique, `family_id`, `organization_id`, `removed_at`) and `sign_in_erasures` (`id`, `organization_id`, `account_id` unique, `reason` in `family_anonymised`, `family_deleted`, `parent_removed`, `account_replaced`, `created_at`, `attempts >= 0`, `last_attempt_at`, `last_failure` in `unavailable`, `rejected`, `last_status`); indexes for the address lookups. Row-level security on, no policy, `revoke all`. Internal helper `identity_erase_account(p_account_id, p_reason)`: placeholder `erased-<account id>@erased.invalid`, status deactivated, one `sign_in_erasures` row; returns the erasure id. (BR5.1, BR5.6; entities; P5)
- [x] Step 17. Family removal (`directory_removal_apply` path called by `family_archive_core`): before each parent's sign-in link is cut, insert a `removed_member_accounts` row for each active parent with an account. Parent removed alone (`parent_remove` and `directory_remove_parent_core`): call `identity_erase_account` with `parent_removed` and delete every invitation of the parent; save no fingerprint, write no link; the answer carries the erasure list `[{erasureId, userId}]`. Run: take the accounts from `removed_member_accounts` instead of the cleared parent links, and after the outcome is decided erase each with `family_anonymised` or `family_deleted` and delete the link; the answer carries the erasure list. Remove the old deactivation loop over parent links. (BR3.4, BR4.1, BR5.1, BR5.2; W3, W5 steps 3, 6, 9, W7)
- [x] Step 18. `erasure_retry_start(p_idempotency_key, p_erasure_id)` (super admin of the community, use-case template, shared idempotency entry before checking the caller; answers the user id while the row exists, else `done`; another community's erasure answers as missing), `erasure_list()` (super admin; reason, date, attempts, last failure kind and status, no address, name or family), and admin-only `erasure_done(p_erasure_id)` (lock the row, delete it; none: `done`; plus the sign-in log rows if Step 4 found the address there) and `erasure_failed(p_erasure_id, p_kind, p_status)` (lock the row, add one try, record time, kind and status; none: `done`). `revoke all`, grants as in S4. (BR5.3, BR5.4, BR5.7; R3, R4; S4)
- [x] Step 19. Shared address check `directory_address_taken` gains the two new steps in order (held by a kept link: available only for that link's own parent in an active family; pending erasure: refused) and returns which step matched; every caller maps both to `EMAIL_UNAVAILABLE` except the super admin, who gets `EMAIL_HELD_BY_REMOVED_FAMILY` or `EMAIL_ERASURE_PENDING`. Update every caller copied from `20261049` (`invitation_send`, `family_add`, `parent_add`, `parent_edit`, `directory_save`, `email_change_request`, `email_change_confirm`, `profile_update_own`, `migration_load_family`). (BR4.3, BR5.5, BR5.8; W8; D6; P5)

### Part B, FR5: Layer 1 tests

- [x] Step 20. `tests/database/sign-in-erasure.test.ts`, fixed list: kept link at removal (one per member with an account; no row for a parent without one; removal against the member's own command keeps today's standing lock); run erases (placeholder, deactivated, erasure row, link deleted, for anonymise and delete; erasure list returned); parent removed alone (placeholder, erasure, every invitation deleted, no link, no block); erasure done and retry (done deletes; done twice answers done; late failure after done answers done; non-super-admin retry denied; another community's erasure answers as missing; two retries forced by holding the row lock, each order); list shows no address; address check (pending refused; erased address free after done; held address for another parent refused; coordinator and parent get `EMAIL_UNAVAILABLE`; super admin gets the specific code); direct reads of both new tables per role. Change the Step 3 tests that pinned BR35.2 and the address staying taken. (FR5.1 to FR5.8; BR4.1, BR5.1 to BR5.8; NFR1, NFR2, NFR5)

### Part B, FR5: Layers 2 to 4 - implement (TypeScript)

- [x] Step 21. Add `erasure_done` and `erasure_failed` to `ADMIN_FUNCTIONS` in `src/identity/admin-client.ts`. New erasure runner `src/identity/erasures.ts`: for each listed erasure, one at a time, check the time spent against a 20-second budget, call `AdminAccess.deleteUser`, map the answer (ok or 404: done; other rejected: failed `rejected` with status; unavailable: failed `unavailable`) and call `erasure_done` or `erasure_failed`; once the budget is used, leave the rest pending with no attempt; return erased and pending counts. Emit two new security events in `src/identity/events.ts` (erasure done, erasure failed), ids only. (BR5.3, BR5.4; R1 to R3; P4; O3)
- [x] Step 22. Callers: the parent removal action, the run action and retry run the erasure runner after the database answer; the result message says the action succeeded and, when any erasure is pending, how many addresses are not erased yet and that they are on the data protection page (Hungarian). Retry answers erased or still pending. (BR5.3, BR5.4; W6)

### Part B, FR5: Layers 2 to 4 tests

- [x] Step 23. `src/identity/erasures.test.ts` with a fake admin client and an injected clock: one test per answer-mapping row (ok, 404, 400, 403, 5xx, timeout); budget used stops calls and leaves the rest with no attempt; counts. Action tests for the pending message and the retry answers. Admin-client test that the two names are allowed. `tests/database/identity-catalogue.test.ts` (elevated-function list, policy-test list, scope-probe decisions) and `src/data/notification-use-cases.test.ts` extended for the new tables and functions of Parts A and B. Commit Part B. (BR5.3, BR5.4; P4; R3)

### Part B, FR5: Layer 5 frontend - implement and test

- [x] Step 24. Data protection page (`app/admin/adatvedelem/page.tsx`): a pending erasure list (reason, date, tries, last failure kind; no address, name or family) with a retry button per row, using the page's existing styles and an `admin-` class prefix, `data-testid` on the list and buttons. Integration test for the list, the empty state and the retry result messages. Owner checks by screenshot (no Stitch design, as `requirements.md` states). (BR5.7; O2)

### Part C, FR4: Layer 1 database behaviour - implement (`20261083`)

- [x] Step 25. `invitation_reserve`: when the invitation's target parent has a kept link whose account address equals the invited address, return that account as the reuse target (`reuse_user_id`) instead of today's search for a sign-in user without an account; today's "an account already exists" refusal does not apply to this one account. (BR4.4; W4 step 3)
- [x] Step 26. `invitation_accept` and `invitation_accept_parent`: same address as the kept account: reactivate the account, link the parent, delete the kept link, raise the access version; different address: create as today, erase the old account with `account_replaced` and delete the link, returning the erasure list. A second acceptance for the reused account (new request key, invitation already accepted for it) answers success so the server can repeat the two service steps. `family_restore` keeps every kept link (no change expected; confirm and add a comment). (BR4.2, BR4.4, BR4.5; W4; R6)

### Part C, FR4: Layer 1 tests

- [x] Step 27. `tests/database/restore-reinvite.test.ts`, fixed list: restore leaves accounts deactivated and links kept, old invitations invalid; own held address allowed for the restored parent, refused for another parent and before restore; acceptance reuse (account active, linked, link gone, access version raised); acceptance at a different address (old account erased with `account_replaced`, link gone); expired or revoked invitation refused (today); same request key replays; acceptance against a second removal of the family forced by holding the family's standing lock, each order; invitation to a held address against the run that erases it, forced, each order. (FR4.1 to FR4.5; BR4.2 to BR4.5; NFR1, NFR2)

### Part C, FR4: Layers 2 to 5 - implement and test

- [x] Step 28. `src/identity/invitations.ts` `acceptInvitation`: with `reuse_user_id`, skip `createUser`, call `invitation_accept` first, then `setPassword`, then `setBan(false)`; never run `compensate`'s delete for a reused user; a failure after commit leaves the ban and answers retryable; a repeat finds the acceptance committed and repeats only the two service steps. With an erasure list (different address), run the erasure runner after commit. (BR4.4, BR4.5; S5; R6)
- [x] Step 29. Hungarian texts: removal confirmation, restore result and parent invitation form say that removed members' sign-in ends and comes back only through a new invitation at their address (BR4.6); super admin texts for `EMAIL_HELD_BY_REMOVED_FAMILY` and `EMAIL_ERASURE_PENDING` in `src/data/copy.ts` (BR4.3, BR5.5). Keep class names and layouts. (BR4.6; FR4.4)
- [x] Step 30. Tests: `src/identity/invitations.test.ts` (reuse path order; failure after commit keeps the ban and never deletes; repeat finishes; different address runs the erasure runner; new-user path unchanged); copy tests for the two codes; integration tests for the changed texts. Commit Part C. (FR4; BR4.4 to BR4.6)

### End-to-end, environment, documentation

- [x] Step 31. `tests/database/load-and-sign-in-flows.test.ts` against the local stack and its sign-in service: R-09 (load, rename, remove, delete, load again: blocked and reported; with anonymisation; with a hand-added family); FR4 (load or add, invite, sign in, remove, restore, invite at the old address, accept: new password works, old password and old session do not); FR5.9 (remove then anonymise; delete; remove one parent: afterwards no member's address in any store marked erased, the sign-in service included); FR5.6 and FR5.7 (sign-in service unavailable: action done, message says so, erasure listed; retry with the service back empties the list). Test addresses go into `scripts/verification/privacy-allowlist.json`. (FR3.1, FR4, FR5.6, FR5.7, FR5.9; BR5.9)
- [x] Step 32. Register the four new database files by hand in their `test:database:*` script in `package.json` and in `scripts/db/shuffled-tests.ts`; confirm every listed path exists. Run all new and Step 1 files on `worker_3`, and the new files under `test:database:moved-clock`. Set a test key in the test and verification settings (invented, generated per run) so `verify:local` and CI have one. Run `npm run typecheck`, `npm run lint`, `npm run format:check`; before any full `npm run verify:local`, set `TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)"`, load `.env.database.local` and the app settings, and stop leftover `next-server` processes. (NFR3.1, NFR4.1; R8)
- [x] Step 33. Documentation and traceability: write `code-summary.md` (Step 3 and Step 4 findings, each changed existing test, test counts), `source-manifest.json`, `traceability.json` (every FR3.x, FR4.x, FR5.x, BR and NFR id with an existing file as target). Note in the setup docs how to create the key and keep a copy. Screenshots for the owner: removal confirmation, restore result, invitation form, data protection page with and without pending erasures, load report with a blocked row; checked for error pages before sending.

## Traceability (requirement to step)

| Requirement | Steps |
|---|---|
| FR3.1 re-load blocked | 7, 8, 10, 12, 31 |
| FR3.2 keyed fingerprint, no plain hash | 5, 11, 12 |
| FR3.3 missing or different key stops the load | 6, 7, 10, 12, 13, 15 |
| FR3.4 run blocks; no key, no run | 8, 9, 10, 14, 15 |
| FR3.5 report names blocked rows | 12, 15 |
| FR4.1, FR4.2 restore and reuse | 25, 26, 27, 28, 30, 31 |
| FR4.3, FR4.5 held address | 19, 20, 27 |
| FR4.4 screen texts | 29, 30 |
| FR5.1, FR5.3 run erases kept accounts | 16, 17, 20, 31 |
| FR5.2 parent removed alone | 17, 20, 31 |
| FR5.4, FR5.8 address free after erasure; pending holds it | 19, 20 |
| FR5.5, FR5.9 every store erased or kept for a reason | 4, 18, 31 |
| FR5.6, FR5.7 sign-in service deletion, pending list, retry | 18, 21, 22, 23, 24, 31 |

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "Implement each testable layer, then write and run its tests before moving to the next layer.",
  "scope": "classic",
  "test_strategy": "standard",
  "project_type": "brownfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra`, `classic` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "- **Methodology**: test-after\n- **Ordering**: Implement each testable layer, then write and run its tests before moving to the next layer.\n- **Methodology evidence**: Unchanged. Tests sit next to the code or in `tests/` in the same pull request, and each fix commit carries its regression test. Recent merges show this for screens (#2, #3, #6) and for the database (#45 added its migration and its test file together). No history shows tests written ahead of the code as a rule.\n\nWe write tests in the same change as the code and add a regression test for every defect. We enforce at least 80% line, branch, and function coverage across all production source (Vitest with the Istanbul provider, thresholds 80/80/80 in `vitest.config.ts`). That figure counts application code, meaning TypeScript and JavaScript under `app/`, `src/` and `scripts/`; it does not see SQL.\n\nBefore merge, we require strict type checking, tests, a production build, deterministic start smoke, the critical browser flow, and dependency scanning that blocks high and critical findings. All of these run through `npm run verify:local`, which the `Validate` job runs on every pull request in Chromium, Firefox and mobile Chrome. The critical browser flow must have no serious or critical automated accessibility violations. Provisioned integrations do not count as verified until they are exercised against their real targets.\n\nOur database rules are tested on the real local database stack in `tests/database/`, with the tests acting as the real database roles and signed-in accounts. Each new test file must be added by hand to its `test:database:*` script and to the shuffled run; a file listed in neither never runs.\n\nBecause the coverage figure cannot see the database, every database rule gets a fixed list of must-have tests: allowed; refused; out of reach; outdated screen; repeated click; and two people acting at once.\n\nThe one-off spreadsheet migration script lives in the repository. Its automatic checks use only an invented workbook in `tests/fixtures/fictitious/`. The owner additionally does trial runs against the anonymised workbook, on the owner's computer only, to prove the script reads the real layout. The anonymised workbook stays outside the repository and is not used for anything until the anonymiser has been fixed and re-run and the owner has checked the result.\n\nThe existing gates react to styling: browser specs assert computed styles, element sizes, layout at several widths and class hooks, and `tests/unit/design-tokens.test.ts` reads colour tokens only in the form `--name: #rrggbb` inside `:root` of `app/globals.css`. Changed screens keep those class names, measurements and token format, or the matching tests change in the same pull request. New screens follow `DESIGN.md`.\n\nWe design new screens in Stitch before building them. We check how new or restyled screens look by owner review: the owner compares each built screen with its Stitch design using screenshots provided by the assistant. We do not add automatic picture-comparison tests.\n\nStylelint checks `app/globals.css` as a blocking step of `npm run verify:local`. `react`, `react-dom`, `zod`, `@axe-core/playwright`, `@playwright/test`, `stylelint` and `stylelint-config-standard` stay on exact versions, guarded by `tests/unit/dependency-pins.test.ts`. CI installs from `package-lock.json`, so the development tools still marked `latest` change only when the lockfile is refreshed."
    },
    {
      "layer": "project",
      "text": "- ALWAYS treat current executable test and coverage results as authoritative when historical summaries contain stale counts (learned 2026-08-06) \n- ALWAYS include security and performance instructions when explicit NFR or privacy risks require them, even under Standard strategy (learned 2026-08-06) \n- ALWAYS report provisioned environment checks as outstanding evidence until they are executed against real integrations (learned 2026-08-06) \n- ALWAYS block CI on high and critical dependency vulnerabilities (learned 2026-08-06) \n- ALWAYS stop leftover app servers (pkill -f next-server) before a full npm run verify:local, because a leftover server on port 3100 can block the browser runs. (learned 2026-11-14) \n\n- ALWAYS add every phone number or e-mail address used in a test to scripts/verification/privacy-allowlist.json, or the privacy scan fails the verification run. (learned 2026-11-14) \n\n- ALWAYS check owner-review screenshots for error pages before sending them, because a wrong address in the screenshot script silently shows an error screen instead of the intended screen. (learned 2026-11-14) \n\n- ALWAYS extend tests/database/identity-catalogue.test.ts (elevated-function list, policy-test list, scope-probe decisions) and src/data/notification-use-cases.test.ts when a new database function or table is added, or they fail on the new objects. (learned 2026-11-17) \n\n- ALWAYS check that every file listed in the test:* scripts exists after editing those lists, because node --test skips a mistyped path without failing. (learned 2026-11-26) \n\n- ALWAYS set TMPDIR=\"$(getconf DARWIN_USER_TEMP_DIR)\" before the full check on the owner's Mac, because a long session TMPDIR likely stops the temporary test database from starting. (learned 2026-11-27) \n\n- ALWAYS run a unit's database tests only on separate worker copies unless the owner approves wiping the main (public) data, because an unfiltered test file can empty it. (learned 2026-11-27) \n\n- Speed checks must not depend on today's date: set up the dates they need in their own test data (learned 2026-11-28)"
    }
  ],
  "obligations": {
    "strategy": "standard",
    "strategy_volume": [
      "Five to eight tests per component.",
      "Unit tests plus integration tests for key boundaries.",
      "Add E2E, performance, or security tests when requirements demand them."
    ],
    "scope_floor": [
      "Keep the existing test suite green.",
      "This scope adds no extra new-test floor beyond the selected test strategy."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "test-after",
    "runner_step": "Verify the existing test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Verify the existing test runner/configuration and record the exact unit-scoped command.",
      "Data model / database behavior - implement.",
      "Data model / database behavior - write and run its tests after implementation.",
      "Repository / data access - implement.",
      "Repository / data access - write and run its tests after implementation.",
      "Business logic - implement.",
      "Business logic - write and run its tests after implementation.",
      "API / endpoint - implement.",
      "API / endpoint - write and run its tests after implementation.",
      "Frontend behavior - implement.",
      "Frontend behavior - write and run its tests after implementation.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:cb618ee4f559bf842694cbdd82431988b1746fea2e40bb69cbc91f11ebfa30df",
  "contract_sha256": "sha256:6d190d6612e9ec935d897ff07ba758c6e53617d1c0a48f0b837c98d14b2a16dc"
}
```
