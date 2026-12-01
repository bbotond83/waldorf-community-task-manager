## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-01
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | aidlc/spaces/default/intents/261201-ovis-quick-fixes/construction/code-generation/code-summary.md > Tests not executed | Part of the evidence is still missing. This review did not run the database tests (it was told not to), so the 99/99 result on `worker_3` and the unchanged `public` checksum rest on the builder's report. `npm run verify:local` has not run, so these are unproven: the 80% coverage floor, production build, start smoke, browser and accessibility checks, security and privacy scans, and the full and shuffled database runs. `traceability.json` marks NFR4 and FR4.2 `OK`, but NFR4 and the FR4 acceptance both also require `npm run verify:local` to pass. | In Build and Test, with the owner's approval to wipe local `public` data, run `npm run verify:local` before commit and pull request, and record the results. Treat NFR4 and the FR4 acceptance as open until it passes. | Unresolved |
| R-02 | Minor | supabase/migrations/20261078_weekend_pick_assign_family.sql > function weekend_pick_assign, header comment and inner `exception when sqlstate 'U3R00'` handler | The comment says the family is compared after `weekend_pick_step` has taken its locks and while they are held. That is true only when the step succeeds or changes nothing. When the step refuses, leaving the inner block rolls back to its savepoint, which releases the row locks the step took, so the re-read in the handler runs without them (the family locks taken before the block stay). The plan's "its locks still held" has the same gap. From reading the code, no wrong write can result, because this path always ends in a refusal. At worst, a week move committed in that gap turns the step's refusal into `VERSION_CONFLICT`, which is also true by then. | Correct the comment to say that the locks are held only on the success and "nothing changed" paths, and that the refusal path reads the latest committed family. Do it before this migration is merged or applied to `public`, because an applied file is not edited afterwards. No logic change is needed. | Resolved (reviewer) |
| R-03 | Minor | supabase/migrations/20261078_weekend_pick_assign_family.sql > function weekend_pick_assign, refusal-code exception list | FR1.3 says input checks still come first. The unchanged `weekend_pick_step` in `20261075_swap_pick_race_fixes.sql` answers "pick not needed" before it checks the slot. So if the week has moved to a family that needs no pick and the slot is unknown, missing or `shelter_cleaning`, the answer is `VERSION_CONFLICT`, not the input refusal. The test "but not over a refusal of the input" covers only a new family that does need a pick. This comes from reading the code and was not reproduced. The admin screen offers only valid slots, so only a hand-made request would hit it, and nothing is written. | Either accept this edge case and note it in the code summary, or check the slot value in `weekend_pick_assign` before calling the step and add a test with a week moved to a family that needs no pick. | Resolved (reviewer) |
| R-04 | Minor | aidlc/spaces/default/intents/261201-ovis-quick-fixes/construction/code-generation/code-summary.md > Decisions and Tests | The older sections were not updated after the review changes. Decisions still describes the earlier design, where the refusal handler makes an exception for input refusals; it does not say the function now checks the slot before calling the step. Tests still gives 99/99 for the five database files, while the Review changes section gives 100/100. A reader could take the wrong design or result from the summary. | In Decisions, say that the slot is checked before the step and that any step refusal becomes `VERSION_CONFLICT` when the family has moved. In Tests, mark 99/99 as the first round's result or replace it with 100/100. | New |

> R-01 Reviewer note: `npm run verify:local` has still not run, so the coverage floor, production build, start smoke, browser and accessibility checks, security and privacy scans, and the full and shuffled database runs are unproven. The database result, now 100/100 on `worker_3` with `public` unchanged, is the builder's report; this review did not run database tests. `traceability.json` still marks NFR4 and FR4.2 `OK`, although NFR4 and the FR4 acceptance need `verify:local` to pass. Run it in Build and Test with the owner's approval to wipe local `public` data, before commit and pull request.

> R-02 Reviewer note: The migration comment now says the step's locks are held when the step returns, and that after a refusal its row locks are released, the family locks stay, and the latest committed family is read. The plan says the same. This matches the code.

> R-03 Reviewer note: `weekend_pick_assign` now checks the slot after the access checks and before the family locks and the step. An unknown or missing slot gives `request_invalid` and `shelter_cleaning` gives `WEEKEND_SLOT_NOT_PICKABLE`, the same answers as the step. Removing the input-code exception from the refusal handler is consistent with this. The new test tries all three on a week moved to a family that needs no pick, with both the old and the current family, and compares a database snapshot before and after. It was read, not run, in this review. `weekend_pick_step` is unchanged and no lock is added.

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `node --experimental-strip-types --test src/data/rota.test.ts src/application/rota-facade.test.ts src/data/notification-use-cases.test.ts` | PASS, 50/50 | Matches the builder's report |
| `vitest run --config vitest.config.ts` on the six screen, action and dependency test files in the test instructions | PASS, 91/91 in 6 files | The builder did not rerun these in this round. No coverage was measured |
| `tsc --noEmit --incremental false` | PASS | Run without `next typegen`, which `npm run typecheck` runs first |
| `npm run lint` | PASS | |
| `npm run format:check` | PASS | |
| Database tests, migrations, database scripts, `npm run verify:local` | NOT RUN | Excluded by the review instructions |
| `npm test`, `npm audit`, `npm run lint:css` | NOT RUN in this round | The first review's `npm audit` showed 0 vulnerabilities |

### Summary

No Critical or Major problem found. Both requested fixes are in place and, from reading the migration and the new test, do what they say. What remains is the unrun full verification and a code summary that is partly out of date.
