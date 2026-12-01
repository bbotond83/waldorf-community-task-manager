## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** not given in the dispatch brief
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Minor | aidlc/spaces/default/intents/261201-ovis-quick-fixes/construction/code-generation/code-summary.md > Tests not executed | Part of the evidence is still missing. This review did not run the database tests (it was told not to), so the 99/99 result on `worker_3` and the unchanged `public` checksum rest on the builder's report. `npm run verify:local` has not run, so these are unproven: the 80% coverage floor, production build, start smoke, browser and accessibility checks, security and privacy scans, and the full and shuffled database runs. `traceability.json` marks NFR4 and FR4.2 `OK`, but NFR4 and the FR4 acceptance both also require `npm run verify:local` to pass. | In Build and Test, with the owner's approval to wipe local `public` data, run `npm run verify:local` before commit and pull request, and record the results. Treat NFR4 and the FR4 acceptance as open until it passes. | New |
| R-02 | Minor | supabase/migrations/20261078_weekend_pick_assign_family.sql > function weekend_pick_assign, header comment and inner `exception when sqlstate 'U3R00'` handler | The comment says the family is compared after `weekend_pick_step` has taken its locks and while they are held. That is true only when the step succeeds or changes nothing. When the step refuses, leaving the inner block rolls back to its savepoint, which releases the row locks the step took, so the re-read in the handler runs without them (the family locks taken before the block stay). The plan's "its locks still held" has the same gap. From reading the code, no wrong write can result, because this path always ends in a refusal. At worst, a week move committed in that gap turns the step's refusal into `VERSION_CONFLICT`, which is also true by then. | Correct the comment to say that the locks are held only on the success and "nothing changed" paths, and that the refusal path reads the latest committed family. Do it before this migration is merged or applied to `public`, because an applied file is not edited afterwards. No logic change is needed. | New |
| R-03 | Minor | supabase/migrations/20261078_weekend_pick_assign_family.sql > function weekend_pick_assign, refusal-code exception list | FR1.3 says input checks still come first. The unchanged `weekend_pick_step` in `20261075_swap_pick_race_fixes.sql` answers "pick not needed" before it checks the slot. So if the week has moved to a family that needs no pick and the slot is unknown, missing or `shelter_cleaning`, the answer is `VERSION_CONFLICT`, not the input refusal. The test "but not over a refusal of the input" covers only a new family that does need a pick. This comes from reading the code and was not reproduced. The admin screen offers only valid slots, so only a hand-made request would hit it, and nothing is written. | Either accept this edge case and note it in the code summary, or check the slot value in `weekend_pick_assign` before calling the step and add a test with a week moved to a family that needs no pick. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `node --experimental-strip-types --test src/data/rota.test.ts src/application/rota-facade.test.ts src/data/notification-use-cases.test.ts` | PASS, 50/50 | Matches the builder's report |
| `vitest run --config vitest.config.ts` on the six screen, action and dependency test files in the test instructions | PASS, 91/91 in 6 files | Matches the builder's report. No coverage was measured |
| `tsc --noEmit --incremental false` | PASS | Run without `next typegen`, which `npm run typecheck` runs first |
| `npm run lint` | PASS | The updated lint packages work |
| `npm run format:check` | PASS | |
| `npm audit` | PASS, 0 vulnerabilities | Supports FR4.3 |
| `package-lock.json` diff, read by hand | 15 packages changed and 1 added; changed entries shown as development-only; `package.json` unchanged | Matches the code summary. The new `minimatch` major supports Node 20 and 22 or later, and the project uses Node 24 |
| Database tests, migrations, `npm run lint:css`, `npm run verify:local` | NOT RUN | Database tests, migrations and `verify:local` were excluded by the review instructions. The CSS lint was not run, and the change touches no CSS |

### Summary

No Critical or Major problem found. When the family-change check lets a pick through, it reads the family while the week row is locked; a missing family ID is refused; the old four-input function is dropped, and the searches of code and migrations found no caller still using it; and the forced-order race test, as written, targets the defect. What remains is the unrun full verification, one inaccurate comment in the new migration and one edge case in which refusal wins.
