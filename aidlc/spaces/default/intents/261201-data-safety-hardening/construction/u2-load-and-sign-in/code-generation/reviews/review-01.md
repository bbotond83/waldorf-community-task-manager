## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-05
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | aidlc/spaces/default/intents/261201-data-safety-hardening/construction/u2-load-and-sign-in/code-generation/code-summary.md > Test counts | The full pre-merge check (`npm run verify:local`) was never completed, and the whole database lists `test:database:stack`, `identity`, `directory`, `notifications`, `seed` and `shuffled` were not run as lists, because they also run against the owner's main data. Every stage was run on its own and passed (this review re-ran the unit's four database files on `worker_3`: 60 of 60 pass). Still, no single run shows the whole suite passing together. That matters here because the unit changes functions many other files call: `lifecycle_run`, `migration_load_family`, the shared address check and `parent_remove`. | Before merging, get one complete run: either the pull request's `Validate` job passing on CI, or a run on the owner's computer after the owner agrees to wipe the main data. Record the result in the code summary. | New |
| R-02 | Minor | supabase/migrations/20261081_family_fingerprint_block.sql and 20261082_sign_in_erasure.sql > `lifecycle_run_core`, fingerprint locks | The run takes the per-name fingerprint locks right after the family row, before the duty, place, account, parent and membership locks. The approved design (`nfr-design/reliability-design.md` R5) puts them after all of those locks. I found no deadlock: only the load and the run take fingerprint locks, and the load takes no row lock before its fingerprint lock. The lock-timing and forced two-at-once tests also pass. But the code and the design now disagree, and `code-summary.md` does not record this as a deviation. | Update R5 to match the code's order (family row, fingerprint locks ascending, then the existing locks), or record it as a deviation in `code-summary.md`. | New |
| R-03 | Minor | supabase/migrations/20261081_family_fingerprint_block.sql > `platform_fingerprint_key_ensure` | The single key-check row is locked in share mode, not with the update lock that plan Step 6 specifies. The reasoning in the code comment is sound: the row never changes, and the replace command locks the whole table exclusively. But this is another change from the approved plan that is not listed as a deviation. | Record it as a deviation in `code-summary.md`. | New |
| R-04 | Minor | supabase/migrations/20261082_sign_in_erasure.sql > `erasure_done` | `erasure_done` deletes rows directly from the sign-in service's own log table (`auth.audit_log_entries`). The functional spec allowed this step. But D5 rejected direct writes to the sign-in service's tables because a hosted sign-in service may not allow them. On a host that refuses this delete, `erasure_done` would fail every time, and every erasure would stay pending even though its sign-in user is gone. | Add a note to the hosting work's open points: check this delete on the hosted service, and decide what happens if it is refused (for example, mark the erasure done and handle the log rows separately). | New |
| R-05 | Minor | src/identity/invitations.ts > `acceptWithKeptAccount` | When the old account is reused, the database commit (account active, linked) happens before the new password is set. If the sign-in service then rejects the password as too weak, the account is active in the database while its sign-in user stays banned with the old password. The parent can recover: the same invitation answers again while the ban holds (`reuse_repeat`). Still, the person sees an error only after the account has already been changed. | Check the password rule before the database commit on this path, or add a test that a weak password followed by a valid one ends with a working sign-in. | New |
| R-06 | Minor | tests/database/sign-in-erasure.test.ts > kept link at removal | For the kept link written at removal, the "two at once" case (removal racing the member's own command) relies on the existing standing-lock tests. No forced test was added for the new insert into the kept-link table. Every other rule in the design's test table has its forced overlap in both orders. | Add one forced test where a family removal races a member's own command, and assert that exactly one kept link exists afterwards, or note in `code-summary.md` which existing test covers it. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| Unit database tests, `worker_3` only (4 new files) | PASS: 60 tests, 4 suites, 0 failed (32.6 s) | Every case in the design's test table passes on its own worker copy, including the forced two-at-once cases. |
| `npm run scan:privacy` | PASS: `PRIVACY_SCAN_PASS files=1703` | The test addresses use `example.test` (an allowed domain), and the placeholders appear only in migrations and tests; no real addresses. The allowlist needed no new entry. |
| `npm run scan:secrets` | PASS: `SECRETS_SCAN_PASS files=2562` | No key committed. `.env.example` has `FAMILY_FINGERPRINT_KEY=` with no value. The browser test servers get a new invented key on every run. |
| Test registration check | PASS | All four new files are in `test:database:directory` and in `scripts/db/shuffled-tests.ts`, and every listed path exists. |
| `npm run verify:local` | Not run | Not run on purpose: it wipes the owner's main data. See the Major finding. |

**What was checked and holds**

- FR3: the HMAC-SHA256 key never reaches the database, logs or JSON. The load checks the key before any write and refuses `family_blocked` without creating anything. The run blocks both the loaded and the current name and deletes the load record whichever outcome it reaches.
- FR5: the database part (placeholder address and pending erasure row) commits in the same transaction as the change. Deletion from the sign-in service happens only after commit, one user at a time, within the 20-second budget. A 404 answer counts as done. Other rejections are recorded as rejected, and network failures, timeouts, 5xx and 429 as unavailable. Failures never undo the action, and the action's message reports how many addresses are still pending.
- FR4: an invitation at the old address reuses the same sign-in account, with this order: database commit, new password, then lifting the ban. The reused user is never deleted. An acceptance at a different address erases the old account.
- The two new refusal codes go only to the super admin; everyone else gets `EMAIL_UNAVAILABLE`. The four new tables have row-level security with no policy, and all access rights are removed from every application role. New functions start with `revoke all` and the server-only answers are granted to `service_role` only. Retry calls the shared duplicate-request check before checking the caller.

### Summary

The code matches the approved design. FR3 blocks reloading a removed family by keyed fingerprint, FR5 erases sign-in addresses after commit with the 20-second budget and the answer mapping, and FR4 restores the old account through a new invitation. Access rights, privacy and secret handling hold, and the unit's database tests pass on `worker_3`. The main open point is evidence, not design: one complete `verify:local` or CI `Validate` run must pass before merge. Two plan deviations (lock order and lock mode) should be written down.
