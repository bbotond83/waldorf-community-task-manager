## Review

**Verdict:** NOT-READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-02T10:52:21Z
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Critical | package.json > scripts.test:database:directory (end of the new removal files) | The edit glued two paths together with no space: `tests/database/removal-lock-order.test.tstests/database/migration-load-family.test.ts`. The shell hands node one path that does not exist, and `node --test` skips it without failing. As a result the new forced-overlap lock-order file (`removal-lock-order.test.ts`, the one that proves no deadlock and the 2-second ceiling) does not run in `test:database:directory`. The existing `migration-load-family.test.ts` has silently dropped out of that script too; HEAD still had the space. A script check confirms exactly one listed path does not exist. `code-summary.md` says "every listed path exists", which is not true. The shuffled list is correct, so the gap shows only in the per-directory run. | Put a space between the two paths. Re-run the project's check that every file in the `test:*` scripts exists. Correct the "every listed path exists" line in `code-summary.md`. Then run the lock-order file and `migration-load-family` on a worker copy to show both run. | New |
| R-02 | Minor | supabase/migrations/20261079_removal_races_lock_order.sql > header, section 5 and the BR4.3 comments (and the matching text in `rules.md`) | The comments justify the no-key-update family and parent row lock by saying a swap or cancellation that writes a row pointing to the family would otherwise wait on the removal. `code-summary.md` says this reason does not reproduce for family rows, because `assignments` and `change_requests` have no foreign key to `families`. The comments therefore state a rationale the unit's own evidence contradicts, and the lock-mode change is shipped on reasoning that was not shown to apply. The parent-row case is not covered by the summary's explanation either. | Reword the migration comments to say what was shown: the lock-order cross was the real deadlock and the lighter mode is a precaution. Say whether any foreign key to the parent row makes the reference-check argument true. Alternatively add a test that fails without the lighter mode. | New |
| R-03 | Minor | tests/database (whole unit; not run by this review) | The 219-pass figure rests on one worker copy. The `public` copies of the new describe blocks were deliberately never run, and the `public` row counts were not re-checked afterwards because the check could not connect. | Before the gate closes, have Build and Test run the three new files through the shuffled run on a worker copy, and re-check that the owner's main data is intact. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `node --experimental-strip-types --test src/runtime/database/client.test.ts` | PASS: 15 tests, 0 failed | The `55P03` retryable mapping in `client.ts` is covered and the existing mappings are unchanged. |
| `npm run typecheck` | PASS (no errors) | The TypeScript side is clean. |
| Existence check of every path in `test:database:directory` | FAIL: `tests/database/removal-lock-order.test.tstests/database/migration-load-family.test.ts` does not exist | Confirms the Critical finding. |
| Per-function diff of each replaced function against its latest earlier body (13 functions) | Differences are small (9 to 55 changed lines each) and match the design: `lock_timeout`, the named-family entry, the status re-read, the choose-lock-choose loops, the lock mode, the duties-then-places pass | No sign of a later change being silently reverted. |
| Database tests | Not run by me | They must run only on worker copies, so the owner's main data was not touched. Database behaviour is judged from reading the migration and the tests, not from a run. |

### Summary

The migration matches D1 to D5 and BR1.1 to BR4.5. The three-input entry is unchanged, the swap answer is untouched, the new overload and helpers get `revoke all` only, each command gets its explicit grant, and no wrapper adds a row lock for standing. The blocker is a one-character packaging slip in `package.json`. It stops the forced-overlap lock-order tests, and an older migration-load test, from running in the per-directory script. The summary's claim that every listed path exists was wrong. Fix that, and soften the comments that give a reason the unit's own evidence did not reproduce.
